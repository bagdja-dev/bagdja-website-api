-- Identitas tenant untuk SEO (Website Builder, 10 Des 2026). Aditif: kolom nullable tanpa default,
-- aman untuk kode lama.
--
-- description : deskripsi usaha, meta description cadangan untuk mesin pencari
--               (deskripsi SEO halaman -> websites.description -> tagline).
-- favicon_url : ikon situs persegi (favicon browser & ikon hasil pencarian Google).
--               Kosong = renderer memakai logo yang dijadikan persegi.
ALTER TABLE websites
  ADD COLUMN IF NOT EXISTS description varchar(500),
  ADD COLUMN IF NOT EXISTS favicon_url varchar(2048);

COMMENT ON COLUMN websites.description IS
  'Business description (tenant identity). Fallback meta description for search engines when a page has no SEO description. Ideal 120-160 characters.';

COMMENT ON COLUMN websites.favicon_url IS
  'Square site icon (browser favicon and Google search result icon), HTTPS, 1:1, ideally >= 192px. NULL = renderer squares the logo.';
