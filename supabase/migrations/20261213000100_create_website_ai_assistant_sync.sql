-- Sinkron data master website → dokumen Markdown Asisten AI (knowledge-service Fase 2.5b, 13 Des 2026).
-- Aditif: tabel baru, kode lama tidak terpengaruh. Idempoten.
--
-- Satu baris per (website, modul) yang pernah dikirim ke Asisten AI dari tombol "Kirim ke Asisten AI" di Studio.
--   module         : products | faqs | fulfillment_flows | company_profile | locations | portfolio
--   document_id    : dokumen di knowledge-service (folder `Otomatis` di bawah folder root website); diganti isinya
--                    saat dikirim ulang, bukan dibuat baru
--   document_name  : nama file, mis. `produk-dan-jasa.md`; dipakai mencari ulang bila document_id hilang
--   content_hash   : sha256 isi Markdown (tanpa baris tanggal); sama = upload dilewati
--   item_count     : jumlah item publik yang masuk dokumen
--
-- Rollback: DROP TABLE IF EXISTS website_ai_assistant_sync;  (dokumen di knowledge-service dihapus terpisah)

CREATE TABLE IF NOT EXISTS website_ai_assistant_sync (
    website_id      uuid          NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
    module          varchar(40)   NOT NULL,
    document_id     bigint        NOT NULL,
    document_name   varchar(255)  NOT NULL,
    content_hash    varchar(64)   NOT NULL,
    item_count      integer       NOT NULL DEFAULT 0,
    synced_at       timestamptz   NOT NULL DEFAULT now(),
    synced_by       varchar(100)  NULL,
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now(),
    PRIMARY KEY (website_id, module)
);

COMMENT ON TABLE website_ai_assistant_sync IS
  'Website master data (products, FAQ, flows, ...) sent to the AI assistant as generated Markdown documents.';
COMMENT ON COLUMN website_ai_assistant_sync.content_hash IS
  'sha256 of the generated Markdown without its date line; unchanged content skips the upload.';
