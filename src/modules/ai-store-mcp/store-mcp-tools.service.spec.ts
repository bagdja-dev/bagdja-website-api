import type { Repository } from 'typeorm';

import type { WebsiteEventProductOption } from '../../entities/website-event-product-option.entity';
import type { WebsiteLocation } from '../../entities/website-location.entity';
import type { WebsiteProductLocation } from '../../entities/website-product-location.entity';
import type { WebsiteProduct } from '../../entities/website-product.entity';
import type { Website } from '../../entities/website.entity';
import type { PublicService } from '../public/public.service';
import type { ShippingClientService } from '../shipping/shipping-client.service';

import { StoreMcpToolsService, StoreToolError } from './store-mcp-tools.service';

const WEBSITE = { id: 'w-1', slug: 'tokokopi' } as Website;

const product = (overrides: Partial<WebsiteProduct> = {}) =>
  ({
    id: 'p-1',
    website_id: 'w-1',
    name: 'Kopi Arabika',
    slug: 'kopi-arabika',
    type: 'product',
    price: 50000,
    quotable: false,
    description: '<p>Kopi enak</p>',
    detail: null,
    requires_shipping: true,
    weight_grams: 250,
    length_cm: 10,
    width_cm: 10,
    height_cm: 10,
    metadata: {},
    ...overrides,
  }) as unknown as WebsiteProduct;

function setup() {
  const publicService = {
    getProducts: jest.fn().mockResolvedValue({ data: [{ ...product(), category: 'Minuman' }], meta: { totalItems: 1 } }),
    getCategories: jest.fn().mockResolvedValue([
      { id: 'c-1', label: 'Minuman', description: null },
      { id: 'c-2', label: 'Makanan Ringan', description: '<p>Camilan</p>' },
    ]),
  };
  const shipping = {
    searchArea: jest.fn(async (query: string) => [{ providerAreaId: `area:${query}`, name: query }]),
    getCost: jest.fn().mockResolvedValue([
      { courierCode: 'jne', serviceName: 'REG', cost: 20000, etdMinDays: 2, etdMaxDays: 3 },
      { courierCode: 'sicepat', serviceName: 'BEST', cost: 15000, etdMinDays: 1, etdMaxDays: 2 },
    ]),
  };
  const qb = {
    wheres: [] as Array<{ sql: unknown; params?: Record<string, unknown> }>,
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn(function (this: unknown, sql: unknown, params?: Record<string, unknown>) {
      qb.wheres.push({ sql, params });
      return qb;
    }),
    andWhere: jest.fn(function (this: unknown, sql: unknown, params?: Record<string, unknown>) {
      qb.wheres.push({ sql, params });
      return qb;
    }),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    setParameter: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[product({ category: { label: 'Minuman' } as never })], 1]),
  };
  const params = () => Object.assign({}, ...qb.wheres.map((entry) => entry.params ?? {}));
  const productRepo = { findOne: jest.fn(), find: jest.fn().mockResolvedValue([]), createQueryBuilder: jest.fn(() => qb) };
  const locationRepo = {
    findOne: jest.fn().mockResolvedValue({ name: 'Toko Pusat', city: 'Bandung', shipping_area_name: 'Coblong, Bandung', active_couriers: ['jne'] }),
    find: jest.fn().mockResolvedValue([]),
  };
  const productLocationRepo = { find: jest.fn().mockResolvedValue([]) };
  const eventOptionRepo = { find: jest.fn().mockResolvedValue([]) };
  const service = new StoreMcpToolsService(
    publicService as unknown as PublicService,
    shipping as unknown as ShippingClientService,
    productRepo as unknown as Repository<WebsiteProduct>,
    locationRepo as unknown as Repository<WebsiteLocation>,
    productLocationRepo as unknown as Repository<WebsiteProductLocation>,
    eventOptionRepo as unknown as Repository<WebsiteEventProductOption>,
  );
  return { service, publicService, shipping, productRepo, locationRepo, eventOptionRepo, qb, params };
}

describe('StoreMcpToolsService', () => {
  it('defines only the six read-only store tools with object schemas', () => {
    const { service } = setup();
    const names = service.definitions().map((tool) => tool.name);
    expect(names.sort()).toEqual(
      ['estimate_shipping', 'get_product', 'list_categories', 'list_event_packages', 'list_services', 'search_products'],
    );
    for (const tool of service.definitions()) expect(tool.inputSchema).toMatchObject({ type: 'object' });
  });

  it('searches active top-level products of this website only, mapping a category label to its id', async () => {
    const { service, qb, params } = setup();
    const result = await service.call(WEBSITE, 'search_products', { query: 'Kopi', category: 'minuman' });
    expect(qb.where).toHaveBeenCalledWith('p.website_id = :websiteId', { websiteId: 'w-1' });
    expect(qb.andWhere).toHaveBeenCalledWith('p.is_active = true');
    expect(qb.andWhere).toHaveBeenCalledWith('p.parent_product_id IS NULL');
    expect(params()).toMatchObject({ categoryId: 'c-1', term0: '%kopi%' });
    expect(qb.limit).toHaveBeenCalledWith(10);
    expect(result).toMatchObject({
      items: [{ name: 'Kopi Arabika', category: 'Minuman', summary: 'Kopi enak', price: 50000, matched_in: ['nama', 'keterangan'] }],
      total: 1,
    });
  });

  it('requires every keyword, escaping LIKE wildcards from the input', async () => {
    const { service, params } = setup();
    await service.call(WEBSITE, 'search_products', { query: 'kaos 50%_off  kaos x' });
    expect(params()).toEqual(expect.objectContaining({ term0: '%kaos%', term1: '%50\\%\\_off%' }));
    expect(params()).not.toHaveProperty('term2');
  });

  it('finds a product through its variant and lists the matching variants with their specifications', async () => {
    const { service, productRepo, qb } = setup();
    qb.getManyAndCount.mockResolvedValue([[product({ name: 'Kaos Polos', slug: 'kaos-polos', description: null })], 1]);
    productRepo.find.mockResolvedValue([
      product({ id: 'v-1', parent_product_id: 'p-1', name: 'Hitam XL', slug: 'kaos-polos-hitam-xl', specifications: { Ukuran: 'XL' } }),
      product({ id: 'v-2', parent_product_id: 'p-1', name: 'Putih M', slug: 'kaos-polos-putih-m', specifications: { Ukuran: 'M' } }),
    ]);
    const result = (await service.call(WEBSITE, 'search_products', { query: 'kaos xl' })) as { items: Array<Record<string, unknown>> };
    expect(result.items[0]).toMatchObject({
      name: 'Kaos Polos',
      variant_count: 2,
      matched_in: ['nama', 'varian'],
      matched_variants: [{ name: 'Hitam XL', slug: 'kaos-polos-hitam-xl', specifications: { Ukuran: 'XL' } }],
    });
  });

  it('marks matches found in specifications and descriptions', async () => {
    const { service, qb } = setup();
    qb.getManyAndCount.mockResolvedValue([
      [product({ name: 'Biji Kopi', description: '<p>Proses natural</p>', specifications: { Asal: 'Gayo' } })],
      1,
    ]);
    const result = (await service.call(WEBSITE, 'search_products', { query: 'gayo natural' })) as { items: Array<Record<string, unknown>> };
    expect(result.items[0]).toMatchObject({ matched_in: ['keterangan', 'spesifikasi'], specifications: { Asal: 'Gayo' } });
  });

  it('answers an empty list with a hint for an unknown category, without querying products', async () => {
    const { service, qb } = setup();
    const result = await service.call(WEBSITE, 'search_products', { category: 'Elektronik' });
    expect(result).toMatchObject({ items: [], total: 0 });
    expect(qb.getManyAndCount).not.toHaveBeenCalled();
  });

  it('lists services with type=service', async () => {
    const { service, params } = setup();
    await service.call(WEBSITE, 'list_services', {});
    expect(params()).toMatchObject({ type: 'service' });
  });

  it.each([
    ['an unknown type', 'search_products', { type: 'weapon' }],
    ['a limit above 20', 'search_products', { limit: 50 }],
    ['a non-text query', 'search_products', { query: 42 }],
    ['a missing slug', 'get_product', {}],
    ['an unknown tool', 'list_orders', {}],
  ])('rejects %s as a tool error', async (_label, name, args) => {
    const { service } = setup();
    await expect(service.call(WEBSITE, name, args)).rejects.toThrow(StoreToolError);
  });

  it('looks up a product only within the website and among active products', async () => {
    const { service, productRepo } = setup();
    productRepo.findOne.mockResolvedValue(null);
    await expect(service.call(WEBSITE, 'get_product', { slug: 'kopi-arabika' })).rejects.toThrow(StoreToolError);
    expect(productRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { website_id: 'w-1', slug: 'kopi-arabika', is_active: true } }),
    );
  });

  it('returns product detail with variants', async () => {
    const { service, productRepo } = setup();
    productRepo.findOne.mockResolvedValue(product({ category: { label: 'Minuman' } as never }));
    productRepo.find.mockResolvedValue([product({ id: 'p-2', name: 'Kopi Arabika 1kg', slug: 'kopi-arabika-1kg', price: 180000 })]);
    const result = await service.call(WEBSITE, 'get_product', { slug: 'kopi-arabika' });
    expect(result).toMatchObject({
      name: 'Kopi Arabika',
      category: 'Minuman',
      description: 'Kopi enak',
      variants: [{ name: 'Kopi Arabika 1kg', slug: 'kopi-arabika-1kg', price: 180000, specifications: null }],
      requires_shipping: true,
    });
  });

  it('estimates shipping from the store origin, cheapest first', async () => {
    const { service, productRepo, shipping } = setup();
    productRepo.find.mockResolvedValue([product()]);
    const result = await service.call(WEBSITE, 'estimate_shipping', {
      items: [{ product_slug: 'kopi-arabika', quantity: 2 }],
      destination: 'Gubeng, Surabaya',
    });
    expect(shipping.getCost).toHaveBeenCalledWith({
      origin_area_id: 'area:Coblong, Bandung',
      destination_area_id: 'area:Gubeng, Surabaya',
      weight_grams: 500,
      courier_code: 'jne',
    });
    expect(result).toMatchObject({
      needs_shipping: true,
      origin: 'Bandung',
      options: [
        { courier: 'sicepat', cost: 15000, etd_days: '1–2' },
        { courier: 'jne', cost: 20000, etd_days: '2–3' },
      ],
    });
  });

  it('says no shipping is needed for services', async () => {
    const { service, productRepo, shipping } = setup();
    productRepo.find.mockResolvedValue([product({ type: 'service', requires_shipping: false })]);
    const result = await service.call(WEBSITE, 'estimate_shipping', { items: [{ product_slug: 'kopi-arabika' }], destination: 'Bandung' });
    expect(result).toMatchObject({ needs_shipping: false });
    expect(shipping.getCost).not.toHaveBeenCalled();
  });

  it('refuses shipping for products of another website or unknown slugs', async () => {
    const { service, productRepo } = setup();
    productRepo.find.mockResolvedValue([]);
    await expect(
      service.call(WEBSITE, 'estimate_shipping', { items: [{ product_slug: 'punya-orang' }], destination: 'Bandung' }),
    ).rejects.toThrow('Produk tidak ditemukan: punya-orang');
  });

  it('refuses shipping while the store has no origin area', async () => {
    const { service, productRepo, locationRepo } = setup();
    productRepo.find.mockResolvedValue([product()]);
    locationRepo.findOne.mockResolvedValue(null);
    await expect(
      service.call(WEBSITE, 'estimate_shipping', { items: [{ product_slug: 'kopi-arabika' }], destination: 'Bandung' }),
    ).rejects.toThrow(StoreToolError);
  });

  it('lists event packages without private registrations', async () => {
    const { service, productRepo, eventOptionRepo } = setup();
    productRepo.find.mockResolvedValue([product({ id: 'g-1', type: 'gathering', name: 'Cupping Class', slug: 'cupping' })]);
    eventOptionRepo.find.mockResolvedValue([
      {
        product_id: 'g-1',
        option_group_key: 'paket',
        label: 'Reguler',
        description: null,
        price_per_seat: '150000',
        deposit_amount_per_seat: '50000',
        currency: 'IDR',
        min_attendees: 5,
        max_attendees: 20,
        venue_location: 'Toko Pusat',
        venue_address: 'Jl. Dago 1',
        availability_window: {},
      },
    ]);
    const result = await service.call(WEBSITE, 'list_event_packages', {});
    expect(result).toEqual({
      items: [
        expect.objectContaining({
          name: 'Cupping Class',
          packages: [expect.objectContaining({ label: 'Reguler', price_per_person: 150000, deposit_per_person: 50000, min_people: 5, availability: null })],
        }),
      ],
    });
  });
});
