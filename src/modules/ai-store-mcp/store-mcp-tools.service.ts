import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';

import { richTextToPlainText } from '../../common/rich-text';
import { WebsiteEventProductOption } from '../../entities/website-event-product-option.entity';
import { WebsiteLocation } from '../../entities/website-location.entity';
import { WebsiteProductLocation } from '../../entities/website-product-location.entity';
import { WebsiteProduct } from '../../entities/website-product.entity';
import { Website } from '../../entities/website.entity';
import { PublicService } from '../public/public.service';
import { effectiveWeightGrams } from '../shipping/shipping-calculation.service';
import { ShippingClientService } from '../shipping/shipping-client.service';

/** Argumen salah atau data tidak ada: dikembalikan ke AI sebagai hasil error (isError), bukan 500. */
export class StoreToolError extends Error {}

export interface StoreToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const PRODUCT_TYPES = ['product', 'service', 'package', 'digital', 'gathering'];
const SUMMARY_CHARS = 300;
const DETAIL_CHARS = 1500;
const MAX_LIST = 20;
const MAX_SHIPPING_ITEMS = 10;

/**
 * Tool MCP data toko (execution-plan knowledge-service §6.W): hanya baca, hanya data yang sudah publik di
 * storefront, dan selalu untuk SATU website — dari klaim konteks bertanda tangan, tidak pernah dari argumen.
 * Sengaja tidak ada: pesanan, pelanggan, pendaftaran/grup acara (milik pemesan), stok (WB tidak punya data stok).
 */
@Injectable()
export class StoreMcpToolsService {
  constructor(
    private readonly publicService: PublicService,
    private readonly shippingClient: ShippingClientService,
    @InjectRepository(WebsiteProduct) private readonly productRepo: Repository<WebsiteProduct>,
    @InjectRepository(WebsiteLocation) private readonly locationRepo: Repository<WebsiteLocation>,
    @InjectRepository(WebsiteProductLocation) private readonly productLocationRepo: Repository<WebsiteProductLocation>,
    @InjectRepository(WebsiteEventProductOption) private readonly eventOptionRepo: Repository<WebsiteEventProductOption>,
  ) {}

  definitions(): StoreToolDefinition[] {
    return [
      {
        name: 'search_products',
        title: 'Cari produk & layanan',
        description:
          'Cari produk/layanan yang sedang dijual di toko ini, dengan harga terkini. Pakai untuk pertanyaan "ada X?", ' +
          '"harga X berapa?", "produk apa saja?". Semua argumen opsional; tanpa argumen = daftar teratas.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', maxLength: 100, description: 'Kata kunci nama produk, mis. "kopi arabika"' },
            type: { type: 'string', enum: PRODUCT_TYPES, description: 'Jenis: product, service (jasa), package, digital, gathering (acara)' },
            category: { type: 'string', maxLength: 100, description: 'Nama kategori persis seperti di list_categories' },
            limit: { type: 'integer', minimum: 1, maximum: MAX_LIST, default: 10 },
          },
          additionalProperties: false,
        },
      },
      {
        name: 'list_services',
        title: 'Daftar layanan',
        description: 'Daftar layanan/jasa yang ditawarkan toko ini beserta harganya.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', maxLength: 100, description: 'Kata kunci nama layanan (opsional)' },
            limit: { type: 'integer', minimum: 1, maximum: MAX_LIST, default: 10 },
          },
          additionalProperties: false,
        },
      },
      {
        name: 'get_product',
        title: 'Detail produk',
        description:
          'Detail satu produk/layanan: deskripsi, spesifikasi, varian dan harganya, lokasi tersedia. Slug diambil dari ' +
          'hasil search_products.',
        inputSchema: {
          type: 'object',
          properties: { slug: { type: 'string', maxLength: 200, description: 'Slug produk dari search_products' } },
          required: ['slug'],
          additionalProperties: false,
        },
      },
      {
        name: 'list_categories',
        title: 'Daftar kategori',
        description: 'Kategori produk/layanan di toko ini.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      {
        name: 'estimate_shipping',
        title: 'Cek ongkir',
        description:
          'Perkiraan ongkos kirim dari lokasi toko ke tujuan pembeli, per kurir dan layanan. Butuh produk (slug dari ' +
          'search_products) dan tujuan (nama kecamatan atau kota). Hasilnya perkiraan; ongkir final dihitung saat checkout.',
        inputSchema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_SHIPPING_ITEMS,
              items: {
                type: 'object',
                properties: {
                  product_slug: { type: 'string', maxLength: 200 },
                  quantity: { type: 'integer', minimum: 1, maximum: 999, default: 1 },
                },
                required: ['product_slug'],
                additionalProperties: false,
              },
            },
            destination: { type: 'string', minLength: 3, maxLength: 100, description: 'Kecamatan/kota tujuan, mis. "Coblong, Bandung"' },
          },
          required: ['items', 'destination'],
          additionalProperties: false,
        },
      },
      {
        name: 'list_event_packages',
        title: 'Paket acara',
        description:
          'Paket acara/gathering yang bisa dipesan: pilihan paket, harga per orang, uang muka, jumlah peserta minimal-' +
          'maksimal, tempat, dan jadwal yang tersedia. Tanpa slug = semua produk acara.',
        inputSchema: {
          type: 'object',
          properties: { product_slug: { type: 'string', maxLength: 200, description: 'Slug produk acara (opsional)' } },
          additionalProperties: false,
        },
      },
    ];
  }

  async call(website: Website, name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case 'search_products':
        return this.searchProducts(website, {
          query: optionalText(args.query, 'query', 100),
          type: optionalEnum(args.type, 'type', PRODUCT_TYPES),
          category: optionalText(args.category, 'category', 100),
          limit: limitOf(args.limit),
        });
      case 'list_services':
        return this.searchProducts(website, {
          query: optionalText(args.query, 'query', 100),
          type: 'service',
          limit: limitOf(args.limit),
        });
      case 'get_product':
        return this.getProduct(website, requiredText(args.slug, 'slug', 200));
      case 'list_categories':
        return this.listCategories(website);
      case 'estimate_shipping':
        return this.estimateShipping(website, args);
      case 'list_event_packages':
        return this.listEventPackages(website, optionalText(args.product_slug, 'product_slug', 200));
      default:
        throw new StoreToolError(`Tool ${name} tidak dikenal`);
    }
  }

  // ─── Produk ──────────────────────────────────────────────────────────

  private async searchProducts(
    website: Website,
    input: { query?: string; type?: string; category?: string; limit: number },
  ) {
    const filter: Record<string, string> = { top_level: 'true' };
    if (input.type) filter.type = input.type;
    if (input.category) {
      const categories = await this.publicService.getCategories(website.slug);
      const wanted = input.category.toLowerCase();
      const match = categories.find((category) => category.label?.toLowerCase() === wanted)
        ?? categories.find((category) => category.label?.toLowerCase().includes(wanted));
      if (!match) {
        return { items: [], total: 0, note: `Kategori "${input.category}" tidak ada. Lihat list_categories.` };
      }
      filter.category_id = match.id;
    }
    const result = await this.publicService.getProducts(website.slug, {
      page: '1',
      size: String(input.limit),
      ...(input.query ? { search: input.query } : {}),
      filter,
    });
    return {
      items: result.data.map((product) =>
        compactProduct(product as unknown as WebsiteProduct & { category: string | null }),
      ),
      total: result.meta?.totalItems ?? result.data.length,
    };
  }

  private async getProduct(website: Website, slug: string) {
    const product = await this.productRepo.findOne({
      where: { website_id: website.id, slug, is_active: true },
      relations: { category: true, uom: true },
    });
    if (!product) throw new StoreToolError(`Produk "${slug}" tidak ditemukan atau tidak dijual`);

    let description = product.description;
    let detail = product.detail;
    if (product.parent_product_id && product.metadata?.inherit_description === true) {
      const parent = await this.productRepo.findOne({ where: { id: product.parent_product_id, website_id: website.id } });
      description = parent?.description ?? description;
      detail = parent?.detail ?? detail;
    }
    const [variants, locationRows] = await Promise.all([
      this.productRepo.find({
        where: { website_id: website.id, parent_product_id: product.id, is_active: true },
        order: { sort_order: 'ASC', name: 'ASC' },
        take: 30,
      }),
      this.productLocationRepo.find({ where: { product_id: product.id } }),
    ]);
    const locations = locationRows.length
      ? await this.locationRepo.find({
          where: { website_id: website.id, id: In(locationRows.map((row) => row.location_id)), is_active: true, is_public: true },
          order: { sort_order: 'ASC', name: 'ASC' },
        })
      : [];

    return {
      name: product.name,
      slug: product.slug,
      type: product.type,
      category: product.category?.label ?? null,
      price: product.price,
      price_note: priceNote(product),
      unit: product.uom?.label ?? null,
      description: clip(richTextToPlainText(description), DETAIL_CHARS),
      detail: clip(richTextToPlainText(detail), DETAIL_CHARS) || null,
      specifications: product.specifications && Object.keys(product.specifications).length ? product.specifications : null,
      price_estimates: product.estimation?.length ? product.estimation : null,
      variants: variants.map((variant) => ({ name: variant.name, slug: variant.slug, price: variant.price })),
      available_at: locations.map((location) => ({ name: location.name, city: location.city })),
      requires_shipping: product.requires_shipping !== false,
    };
  }

  private async listCategories(website: Website) {
    const categories = await this.publicService.getCategories(website.slug);
    return {
      items: categories.map((category) => ({
        name: category.label,
        description: clip(richTextToPlainText(category.description), SUMMARY_CHARS) || null,
      })),
    };
  }

  // ─── Ongkir ──────────────────────────────────────────────────────────

  private async estimateShipping(website: Website, args: Record<string, unknown>) {
    const destination = requiredText(args.destination, 'destination', 100);
    if (destination.length < 3) throw new StoreToolError('Tujuan terlalu pendek; sebutkan kecamatan atau kota');
    if (!Array.isArray(args.items) || args.items.length === 0) throw new StoreToolError('items wajib diisi');
    if (args.items.length > MAX_SHIPPING_ITEMS) throw new StoreToolError(`Maksimal ${MAX_SHIPPING_ITEMS} produk`);
    const quantities = new Map<string, number>();
    for (const raw of args.items) {
      const item = (raw ?? {}) as Record<string, unknown>;
      const slug = requiredText(item.product_slug, 'product_slug', 200);
      const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new StoreToolError('quantity harus 1–999');
      quantities.set(slug, (quantities.get(slug) ?? 0) + quantity);
    }

    const products = await this.productRepo.find({
      where: { website_id: website.id, slug: In([...quantities.keys()]), is_active: true },
    });
    const missing = [...quantities.keys()].filter((slug) => !products.some((product) => product.slug === slug));
    if (missing.length) throw new StoreToolError(`Produk tidak ditemukan: ${missing.join(', ')}`);

    const shippable = products.filter((product) => product.requires_shipping !== false);
    if (shippable.length === 0) {
      return { needs_shipping: false, note: 'Produk ini tidak dikirim (jasa/digital), jadi tidak ada ongkir.' };
    }
    const weightGrams = Math.max(
      1,
      Math.round(shippable.reduce((total, product) => total + quantities.get(product.slug) * effectiveWeightGrams(product), 0)),
    );

    const origin = await this.locationRepo.findOne({
      where: { website_id: website.id, is_active: true, shipping_area_name: Not(IsNull()) },
      order: { is_primary: 'DESC', sort_order: 'ASC', name: 'ASC' },
    });
    if (!origin?.shipping_area_name) {
      throw new StoreToolError('Toko ini belum mengatur lokasi asal pengiriman, jadi ongkir belum bisa dihitung');
    }
    const [originAreas, destinationAreas] = await Promise.all([
      this.shippingClient.searchArea(origin.shipping_area_name),
      this.shippingClient.searchArea(destination),
    ]);
    if (!originAreas[0]) throw new StoreToolError('Area asal toko tidak dikenali layanan ongkir');
    const target = destinationAreas[0];
    if (!target) throw new StoreToolError(`Tujuan "${destination}" tidak ditemukan; minta nama kecamatan dan kota`);

    const options = await this.shippingClient.getCost({
      origin_area_id: originAreas[0].providerAreaId,
      destination_area_id: target.providerAreaId,
      weight_grams: weightGrams,
      courier_code: origin.active_couriers?.length ? origin.active_couriers.join(':') : undefined,
    });
    return {
      needs_shipping: true,
      origin: origin.city ?? origin.name,
      destination: target.name,
      weight_grams: weightGrams,
      options: [...options]
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 10)
        .map((option) => ({
          courier: option.courierCode,
          service: option.serviceName,
          cost: option.cost,
          etd_days:
            option.etdMinDays !== undefined || option.etdMaxDays !== undefined
              ? [option.etdMinDays, option.etdMaxDays].filter((day) => day !== undefined).join('–')
              : null,
        })),
      note: 'Perkiraan. Ongkir final dihitung saat checkout.',
    };
  }

  // ─── Paket acara ─────────────────────────────────────────────────────

  private async listEventPackages(website: Website, productSlug?: string) {
    const products = await this.productRepo.find({
      where: { website_id: website.id, type: 'gathering', is_active: true, ...(productSlug ? { slug: productSlug } : {}) },
      order: { sort_order: 'ASC', name: 'ASC' },
      take: MAX_LIST,
    });
    if (productSlug && products.length === 0) throw new StoreToolError(`Produk acara "${productSlug}" tidak ditemukan`);
    const options = products.length
      ? await this.eventOptionRepo.find({
          where: { website_id: website.id, product_id: In(products.map((product) => product.id)), is_active: true },
          order: { sort_order: 'ASC', option_group_key: 'ASC', label: 'ASC' },
        })
      : [];
    return {
      items: products.map((product) => ({
        name: product.name,
        slug: product.slug,
        summary: clip(richTextToPlainText(product.description), SUMMARY_CHARS) || null,
        packages: options
          .filter((option) => option.product_id === product.id)
          .map((option) => ({
            group: option.option_group_key,
            label: option.label,
            description: clip(option.description ?? '', SUMMARY_CHARS) || null,
            price_per_person: Number(option.price_per_seat),
            deposit_per_person: Number(option.deposit_amount_per_seat),
            currency: option.currency,
            min_people: option.min_attendees,
            max_people: option.max_attendees,
            venue: option.venue_location,
            venue_address: option.venue_address,
            availability: option.availability_window && Object.keys(option.availability_window).length ? option.availability_window : null,
          })),
      })),
    };
  }
}

function compactProduct(product: WebsiteProduct & { category: string | null }) {
  return {
    name: product.name,
    slug: product.slug,
    type: product.type,
    category: product.category ?? null,
    price: product.price,
    price_note: priceNote(product),
    unit: product.uom?.label ?? null,
    summary: clip(richTextToPlainText(product.description), SUMMARY_CHARS) || null,
  };
}

function priceNote(product: Pick<WebsiteProduct, 'quotable' | 'price'>): string | null {
  if (product.quotable) return 'Harga final lewat penawaran (minta quotation)';
  if (!product.price) return 'Harga belum dicantumkan';
  return null;
}

function clip(text: string, max: number): string {
  const value = text.replace(/\s+\n/g, '\n').trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function limitOf(value: unknown): number {
  if (value === undefined || value === null) return 10;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > MAX_LIST) throw new StoreToolError(`limit harus 1–${MAX_LIST}`);
  return number;
}

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new StoreToolError(`${field} harus teks`);
  const text = value.trim();
  if (text.length > max) throw new StoreToolError(`${field} terlalu panjang`);
  return text || undefined;
}

function requiredText(value: unknown, field: string, max: number): string {
  const text = optionalText(value, field, max);
  if (!text) throw new StoreToolError(`${field} wajib diisi`);
  return text;
}

function optionalEnum(value: unknown, field: string, allowed: string[]): string | undefined {
  const text = optionalText(value, field, 50);
  if (text && !allowed.includes(text)) throw new StoreToolError(`${field} harus salah satu dari: ${allowed.join(', ')}`);
  return text;
}
