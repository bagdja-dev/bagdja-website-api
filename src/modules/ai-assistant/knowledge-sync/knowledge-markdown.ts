import { richTextToPlainText } from '../../../common/rich-text';
import type { AiKnowledgeSyncModule } from '../../../entities';

/**
 * Pembentuk dokumen Markdown dari data master website untuk Asisten AI (Fase 2.5b). Fungsi murni: data sudah
 * difilter ke yang publik oleh pemanggil; di sini hanya disusun jadi teks yang mudah dipotong (chunk) dan dicari.
 * Bahasa: bahasa utama website saja.
 */

export interface GeneratedKnowledgeDocument {
  module: AiKnowledgeSyncModule;
  fileName: string;
  /** Isi tanpa baris tanggal: dasar hash, supaya isi yang sama tidak diunggah ulang hanya karena hari berganti. */
  body: string;
  itemCount: number;
}

export const KNOWLEDGE_SYNC_FILES: Record<
  AiKnowledgeSyncModule,
  { fileName: string; title: string }
> = {
  products: { fileName: 'produk-dan-jasa.md', title: 'Produk & Jasa' },
  faqs: { fileName: 'faq.md', title: 'Pertanyaan yang Sering Diajukan (FAQ)' },
  fulfillment_flows: { fileName: 'alur-layanan.md', title: 'Alur Layanan' },
  company_profile: { fileName: 'profil-perusahaan.md', title: 'Profil Perusahaan' },
  locations: { fileName: 'lokasi.md', title: 'Lokasi' },
  portfolio: { fileName: 'portofolio.md', title: 'Portofolio' },
};

// ─── Input (bentuk minimal, terlepas dari entity) ─────────────────────

export interface KnowledgeWebsiteInput {
  name: string;
  tagline: string | null;
  description: string | null;
  domain: string | null;
  slug: string;
  whatsapp: string | null;
  phone: string | null;
  email: string | null;
  social_links: Record<string, unknown> | null;
  opening_hours: Record<string, unknown> | null;
}

export interface KnowledgeProductInput {
  name: string;
  type: string;
  category: string | null;
  description: string | null;
  detail: string | null;
  price: number;
  quotable: boolean;
  unit: string | null;
  specifications: Record<string, string> | null;
  estimation: Array<{ label: string; price: number | string }> | null;
  variants: Array<{ name: string; price: number }>;
}

export interface KnowledgeFaqInput {
  question: string;
  answer: string;
  category: string | null;
}

export interface KnowledgeFlowInput {
  name: string;
  description: string | null;
  products: string[];
  steps: Array<{
    status_name: string;
    description: string | null;
    phase: 'PRAORDER' | 'PASCAORDER';
    filled_by: 'admin' | 'buyer';
    process_day: number | null;
    guaranty_days: number | null;
  }>;
}

export interface KnowledgeLocationInput {
  name: string;
  type: string;
  is_primary: boolean;
  address_line: string | null;
  city: string | null;
  province: string | null;
  postal_code: string | null;
  phone: string | null;
  whatsapp: string | null;
  opening_hours: Record<string, unknown> | null;
  maps_url: string | null;
}

export interface KnowledgePortfolioInput {
  title: string;
  client: string | null;
  project_type: string | null;
  year: number | null;
  categories: string[];
  tags: string[];
  summary: string | null;
  description: string | null;
  project_url: string | null;
}

// ─── Builders ────────────────────────────────────────────────────────

export function buildProductsMarkdown(
  website: KnowledgeWebsiteInput,
  products: KnowledgeProductInput[],
): GeneratedKnowledgeDocument {
  const groups = groupBy(products, (product) => product.category ?? 'Tanpa kategori');
  const sections = [...groups.entries()].map(([category, items]) => {
    const blocks = items.map((product) => {
      const lines = [`### ${product.name}`, ''];
      lines.push(`- Jenis: ${productTypeLabel(product.type)}`);
      lines.push(`- Harga: ${priceLabel(product)}`);
      if (product.variants.length) {
        lines.push('- Pilihan / varian:');
        for (const variant of product.variants)
          lines.push(`  - ${variant.name}: ${rupiahOrQuote(variant.price)}`);
      }
      for (const entry of product.estimation ?? []) {
        if (entry?.label)
          lines.push(`- Estimasi ${entry.label}: ${rupiahOrQuote(Number(entry.price))}`);
      }
      for (const [key, value] of Object.entries(product.specifications ?? {})) {
        if (key.trim() && String(value ?? '').trim())
          lines.push(`- ${key.trim()}: ${String(value).trim()}`);
      }
      const description = htmlToText(product.description);
      const detail = htmlToText(product.detail);
      if (description) lines.push('', description);
      if (detail && detail !== description) lines.push('', detail);
      return lines.join('\n');
    });
    return [`## ${category}`, '', blocks.join('\n\n')].join('\n');
  });
  return finish(
    'products',
    website,
    products.length,
    sections,
    `Daftar produk dan jasa yang ditawarkan ${website.name}.`,
  );
}

export function buildFaqsMarkdown(
  website: KnowledgeWebsiteInput,
  faqs: KnowledgeFaqInput[],
): GeneratedKnowledgeDocument {
  const groups = groupBy(faqs, (faq) => faq.category?.trim() || 'Umum');
  const sections = [...groups.entries()].map(([category, items]) => {
    const blocks = items.map((faq) => `### ${oneLine(faq.question)}\n\n${htmlToText(faq.answer)}`);
    return [`## ${category}`, '', blocks.join('\n\n')].join('\n');
  });
  return finish(
    'faqs',
    website,
    faqs.length,
    sections,
    `Pertanyaan yang sering diajukan pelanggan ${website.name} beserta jawabannya.`,
  );
}

export function buildFlowsMarkdown(
  website: KnowledgeWebsiteInput,
  flows: KnowledgeFlowInput[],
): GeneratedKnowledgeDocument {
  const sections = flows.map((flow) => {
    const lines = [`## ${flow.name}`, ''];
    const description = htmlToText(flow.description);
    if (description) lines.push(description, '');
    if (flow.products.length) lines.push(`Dipakai untuk: ${flow.products.join(', ')}.`, '');
    flow.steps.forEach((step, index) => {
      const facts = [
        step.phase === 'PRAORDER' ? 'sebelum pesanan dibuat' : 'setelah pesanan dibuat',
        step.filled_by === 'buyer' ? 'dilakukan oleh pelanggan' : `dilakukan oleh ${website.name}`,
      ];
      if (step.process_day) facts.push(`perkiraan ${step.process_day} hari`);
      if (step.guaranty_days) facts.push(`garansi ${step.guaranty_days} hari`);
      lines.push(`${index + 1}. **${oneLine(step.status_name)}** (${facts.join(', ')})`);
      const stepDescription = htmlToText(step.description);
      if (stepDescription) lines.push(`   ${stepDescription.replace(/\n/g, '\n   ')}`);
    });
    return lines.join('\n');
  });
  return finish(
    'fulfillment_flows',
    website,
    flows.length,
    sections,
    `Tahapan layanan ${website.name}, dari pemesanan sampai selesai.`,
  );
}

export function buildCompanyProfileMarkdown(
  website: KnowledgeWebsiteInput,
): GeneratedKnowledgeDocument {
  const about = [`## Tentang ${website.name}`, ''];
  if (website.tagline?.trim()) about.push(`*${oneLine(website.tagline)}*`, '');
  const description = htmlToText(website.description);
  if (description) about.push(description);

  const contact = ['## Kontak', ''];
  const address = website.domain ? `https://${website.domain}` : null;
  if (address) contact.push(`- Website: ${address}`);
  if (website.whatsapp?.trim()) contact.push(`- WhatsApp: ${website.whatsapp.trim()}`);
  if (website.phone?.trim()) contact.push(`- Telepon: ${website.phone.trim()}`);
  if (website.email?.trim()) contact.push(`- Email: ${website.email.trim()}`);
  for (const [network, value] of Object.entries(website.social_links ?? {})) {
    const link = typeof value === 'string' ? value.trim() : '';
    if (link) contact.push(`- ${capitalize(network)}: ${link}`);
  }

  const sections = [about.join('\n').trim()];
  if (contact.length > 2) sections.push(contact.join('\n'));
  const hours = openingHoursText(website.opening_hours);
  if (hours) sections.push(['## Jam operasional', '', hours].join('\n'));
  const itemCount = description || website.tagline?.trim() || contact.length > 2 || hours ? 1 : 0;
  return finish(
    'company_profile',
    website,
    itemCount,
    sections,
    `Profil, kontak, dan jam operasional ${website.name}.`,
  );
}

export function buildLocationsMarkdown(
  website: KnowledgeWebsiteInput,
  locations: KnowledgeLocationInput[],
): GeneratedKnowledgeDocument {
  const sections = locations.map((location) => {
    const lines = [`## ${location.name}${location.is_primary ? ' (lokasi utama)' : ''}`, ''];
    const address = [location.address_line, location.city, location.province, location.postal_code]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(', ');
    if (address) lines.push(`- Alamat: ${address}`);
    if (location.type?.trim()) lines.push(`- Jenis: ${location.type.trim()}`);
    if (location.phone?.trim()) lines.push(`- Telepon: ${location.phone.trim()}`);
    if (location.whatsapp?.trim()) lines.push(`- WhatsApp: ${location.whatsapp.trim()}`);
    if (location.maps_url?.trim()) lines.push(`- Peta: ${location.maps_url.trim()}`);
    const hours = openingHoursText(location.opening_hours);
    if (hours) lines.push(`- Jam operasional: ${hours.replace(/\n/g, '; ')}`);
    return lines.join('\n');
  });
  return finish(
    'locations',
    website,
    locations.length,
    sections,
    `Alamat dan kontak lokasi ${website.name}.`,
  );
}

export function buildPortfolioMarkdown(
  website: KnowledgeWebsiteInput,
  projects: KnowledgePortfolioInput[],
): GeneratedKnowledgeDocument {
  const sections = projects.map((project) => {
    const lines = [`## ${project.title}`, ''];
    if (project.client) lines.push(`- Klien: ${project.client}`);
    if (project.project_type) lines.push(`- Jenis proyek: ${project.project_type}`);
    if (project.year) lines.push(`- Tahun: ${project.year}`);
    if (project.categories.length) lines.push(`- Kategori: ${project.categories.join(', ')}`);
    if (project.tags.length) lines.push(`- Tag: ${project.tags.join(', ')}`);
    if (project.project_url) lines.push(`- Tautan: ${project.project_url}`);
    const summary = htmlToText(project.summary);
    const description = htmlToText(project.description);
    if (summary) lines.push('', summary);
    if (description && description !== summary) lines.push('', description);
    return lines.join('\n');
  });
  return finish(
    'portfolio',
    website,
    projects.length,
    sections,
    `Proyek yang pernah dikerjakan ${website.name} (pengalaman dan portofolio).`,
  );
}

/** Baris tanggal ditambahkan saat unggah; tidak ikut hash. */
export function withSyncDate(body: string, at: Date): string {
  const date = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(at);
  return body.replace(/\n\n/, `\n\n_Data per ${date}._\n\n`);
}

// ─── Helpers ─────────────────────────────────────────────────────────

function finish(
  module: AiKnowledgeSyncModule,
  website: KnowledgeWebsiteInput,
  itemCount: number,
  sections: string[],
  intro: string,
): GeneratedKnowledgeDocument {
  const { fileName, title } = KNOWLEDGE_SYNC_FILES[module];
  const body =
    [`# ${title} — ${website.name}`, intro, ...sections.filter((section) => section.trim())].join(
      '\n\n',
    ) + '\n';
  return { module, fileName, body, itemCount };
}

/** HTML editor → teks polos (pakai konversi yang sama dengan notifikasi), spasi dirapikan per baris. */
export function htmlToText(value: string | null | undefined): string {
  return richTextToPlainText(value)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function openingHoursText(hours: Record<string, unknown> | null | undefined): string {
  if (!hours) return '';
  const lines: string[] = [];
  for (const [key, value] of Object.entries(hours)) {
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'string' || typeof value === 'number') {
      lines.push(
        key === 'note' ? String(value).trim() : `${capitalize(key)}: ${String(value).trim()}`,
      );
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      const parts = Object.values(value as Record<string, unknown>).filter(
        (part) => typeof part === 'string' && part.trim(),
      );
      if (parts.length) lines.push(`${capitalize(key)}: ${parts.join(' – ')}`);
    }
  }
  return lines.join('\n');
}

function productTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    product: 'Produk',
    physical: 'Produk fisik',
    service: 'Jasa',
    digital: 'Produk digital',
    event: 'Acara',
    gathering: 'Acara / gathering',
  };
  return labels[type] ?? capitalize(type);
}

function priceLabel(product: KnowledgeProductInput): string {
  const price = Number(product.price);
  if (!price || price <= 0)
    return product.quotable ? 'sesuai penawaran (hubungi kami)' : 'hubungi kami';
  const unit = product.unit?.trim() ? ` / ${product.unit.trim()}` : '';
  return `${product.variants.length ? 'mulai ' : ''}${rupiah(price)}${unit}${product.quotable ? ' (bisa minta penawaran)' : ''}`;
}

function rupiahOrQuote(value: number): string {
  return Number.isFinite(value) && value > 0 ? rupiah(value) : 'hubungi kami';
}

export function rupiah(value: number): string {
  return `Rp ${Math.round(value).toLocaleString('id-ID')}`;
}

function oneLine(value: string): string {
  return htmlToText(value).replace(/\s*\n\s*/g, ' ');
}

function capitalize(value: string): string {
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}
