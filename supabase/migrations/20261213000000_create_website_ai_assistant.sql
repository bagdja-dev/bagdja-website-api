-- Asisten AI per website (knowledge-service Fase 2.5, 13 Des 2026). Aditif: tabel baru, kode lama tidak terpengaruh.
--
-- Satu baris per website yang pernah mengaktifkan Asisten AI. Dokumen dan widget disimpan di bagdja-knowledge-service
-- (satu App knowledge untuk semua tenant WB); tabel ini hanya memetakan website → folder root + widget key di sana.
--   root_folder_id    : folder `website-<uuid>` di knowledge-service; semua folder/dokumen tenant ada di bawahnya
--   root_folder_path  : materialized path folder root (mis. `/7/`), dipakai cek "folder ini milik website ini"
--   widget_key_id     : widget key (externalRef = website_id); kunci publiknya di widget_public_key
--   is_enabled        : widget tampil di website publik
--   settings          : pesan pembuka, saran pertanyaan, persona, pesan fallback, tampilan (sumber kebenaran Studio)
--
-- Rollback: DROP TABLE IF EXISTS website_ai_assistant;  (data di knowledge-service dihapus terpisah)

CREATE TABLE IF NOT EXISTS website_ai_assistant (
    website_id          uuid          PRIMARY KEY REFERENCES websites (id) ON DELETE CASCADE,
    root_folder_id      bigint        NOT NULL,
    root_folder_path    varchar(255)  NOT NULL,
    widget_key_id       bigint        NULL,
    widget_public_key   varchar(64)   NULL,
    is_enabled          boolean       NOT NULL DEFAULT false,
    settings            jsonb         NOT NULL DEFAULT '{}'::jsonb,
    created_at          timestamptz   NOT NULL DEFAULT now(),
    updated_at          timestamptz   NOT NULL DEFAULT now()
);

COMMENT ON TABLE website_ai_assistant IS
  'AI assistant of a website: root folder and widget key in bagdja-knowledge-service (one knowledge app for all tenants).';
COMMENT ON COLUMN website_ai_assistant.root_folder_path IS
  'Materialized path of the root folder in knowledge-service (e.g. /7/); every folder of this website starts with it.';
