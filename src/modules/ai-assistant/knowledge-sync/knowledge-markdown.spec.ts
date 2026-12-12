import {
  buildCompanyProfileMarkdown,
  buildFaqsMarkdown,
  buildFlowsMarkdown,
  buildProductsMarkdown,
  htmlToText,
  withSyncDate,
  type KnowledgeProductInput,
  type KnowledgeWebsiteInput,
} from './knowledge-markdown';

const website: KnowledgeWebsiteInput = {
  name: 'Kopi Senja',
  tagline: 'Kopi lokal',
  description: '<p>Kedai kopi di Bandung.</p>',
  domain: 'kopisenja.com',
  slug: 'kopisenja',
  whatsapp: '62812',
  phone: null,
  email: 'halo@kopisenja.com',
  social_links: { instagram: 'https://instagram.com/kopisenja', empty: '' },
  opening_hours: { note: 'Setiap hari 08.00–21.00' },
};

function product(overrides: Partial<KnowledgeProductInput> = {}): KnowledgeProductInput {
  return {
    name: 'Jasa Barista',
    type: 'service',
    category: 'Layanan',
    description: '<p>Barista untuk acara &amp; pesta.</p>',
    detail: '<ul><li>2 barista</li><li>Alat lengkap</li></ul>',
    price: 1500000,
    quotable: false,
    unit: 'Hari',
    specifications: { Durasi: '6 jam' },
    estimation: null,
    variants: [],
    ...overrides,
  };
}

describe('knowledge markdown builders', () => {
  it('turns editor HTML into plain text with list items kept', () => {
    expect(htmlToText('<p>Halo &amp; selamat</p><ul><li>Satu</li><li>Dua</li></ul>')).toBe('Halo & selamat\n• Satu\n• Dua');
    expect(htmlToText(null)).toBe('');
  });

  it('groups products by category with type, price, specs and text', () => {
    const doc = buildProductsMarkdown(website, [
      product(),
      product({ name: 'Biji Kopi', type: 'product', category: null, price: 0, quotable: true, detail: null }),
    ]);
    expect(doc.fileName).toBe('produk-dan-jasa.md');
    expect(doc.itemCount).toBe(2);
    expect(doc.body).toContain('# Produk & Jasa — Kopi Senja');
    expect(doc.body).toContain('## Layanan\n\n### Jasa Barista');
    expect(doc.body).toContain('- Jenis: Jasa');
    expect(doc.body).toContain('- Harga: Rp 1.500.000 / Hari');
    expect(doc.body).toContain('- Durasi: 6 jam');
    expect(doc.body).toContain('Barista untuk acara & pesta.');
    expect(doc.body).toContain('• 2 barista');
    expect(doc.body).toContain('## Tanpa kategori');
    expect(doc.body).toContain('- Harga: sesuai penawaran (hubungi kami)');
  });

  it('lists variants and marks the base price as a starting price', () => {
    const doc = buildProductsMarkdown(website, [product({ variants: [{ name: 'Setengah hari', price: 900000 }] })]);
    expect(doc.body).toContain('- Harga: mulai Rp 1.500.000 / Hari');
    expect(doc.body).toContain('  - Setengah hari: Rp 900.000');
  });

  it('writes FAQ as question headings under their category', () => {
    const doc = buildFaqsMarkdown(website, [
      { question: 'Buka hari Minggu?', answer: '<p>Ya, buka.</p>', category: null },
      { question: 'Bisa DP?', answer: 'Bisa 50%.', category: 'Pembayaran' },
    ]);
    expect(doc.body).toContain('## Umum\n\n### Buka hari Minggu?\n\nYa, buka.');
    expect(doc.body).toContain('## Pembayaran\n\n### Bisa DP?\n\nBisa 50%.');
  });

  it('numbers flow steps with who does them and how long', () => {
    const doc = buildFlowsMarkdown(website, [
      {
        name: 'Sewa Barista',
        description: null,
        products: ['Jasa Barista'],
        steps: [
          { status_name: 'Konsultasi', description: 'Bahas menu.', phase: 'PRAORDER', filled_by: 'buyer', process_day: null, guaranty_days: null },
          { status_name: 'Pelaksanaan', description: null, phase: 'PASCAORDER', filled_by: 'admin', process_day: 1, guaranty_days: 3 },
        ],
      },
    ]);
    expect(doc.body).toContain('Dipakai untuk: Jasa Barista.');
    expect(doc.body).toContain('1. **Konsultasi** (sebelum pesanan dibuat, dilakukan oleh pelanggan)\n   Bahas menu.');
    expect(doc.body).toContain('2. **Pelaksanaan** (setelah pesanan dibuat, dilakukan oleh Kopi Senja, perkiraan 1 hari, garansi 3 hari)');
  });

  it('builds the company profile with contacts and opening hours', () => {
    const doc = buildCompanyProfileMarkdown(website);
    expect(doc.itemCount).toBe(1);
    expect(doc.body).toContain('Kedai kopi di Bandung.');
    expect(doc.body).toContain('- Website: https://kopisenja.com');
    expect(doc.body).toContain('- Instagram: https://instagram.com/kopisenja');
    expect(doc.body).not.toContain('Empty');
    expect(doc.body).toContain('## Jam operasional\n\nSetiap hari 08.00–21.00');
  });

  it('has no items for an empty company profile', () => {
    const empty = buildCompanyProfileMarkdown({
      ...website,
      tagline: null,
      description: null,
      domain: null,
      whatsapp: null,
      email: null,
      social_links: {},
      opening_hours: {},
    });
    expect(empty.itemCount).toBe(0);
  });

  it('adds the date line after the intro without changing the body used for the hash', () => {
    const doc = buildFaqsMarkdown(website, [{ question: 'Q?', answer: 'A.', category: null }]);
    const dated = withSyncDate(doc.body, new Date('2026-12-13T03:00:00Z'));
    expect(dated).toContain('# Pertanyaan yang Sering Diajukan (FAQ) — Kopi Senja\n\n_Data per 13 Desember 2026._\n\n');
    expect(doc.body).not.toContain('Data per');
  });
});
