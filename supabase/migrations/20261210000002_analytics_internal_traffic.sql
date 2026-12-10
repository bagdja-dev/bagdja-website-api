-- Pemisahan trafik internal (tim website) vs organik di statistik website (10 Des 2026).
-- Aditif: kolom ber-default / nullable, aman untuk kode lama. Event lama = organik.
--
-- is_internal_device : event dari browser yang ditandai "perangkat tim" lewat Studio.
-- network_hash       : HMAC-SHA256 (ANALYTICS_NETWORK_SECRET + website_id) dari jaringan pengunjung
--                      (IPv4 penuh / IPv6 /64). Alamat IP mentah TIDAK disimpan.
-- ip_masked          : IP tersamar untuk bukti visual, mis. 103.21.xxx.xxx.
ALTER TABLE website_analytics_events
  ADD COLUMN IF NOT EXISTS is_internal_device boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS network_hash varchar(64),
  ADD COLUMN IF NOT EXISTS ip_masked varchar(45);

COMMENT ON COLUMN website_analytics_events.is_internal_device IS
  'Event sent from a browser marked as a team device in Studio (internal traffic).';
COMMENT ON COLUMN website_analytics_events.network_hash IS
  'HMAC-SHA256 of the visitor network (IPv4 or IPv6 /64) keyed by ANALYTICS_NETWORK_SECRET and website id. Raw IP is never stored.';
COMMENT ON COLUMN website_analytics_events.ip_masked IS
  'Masked visitor IP for display only (e.g. 103.21.xxx.xxx).';
