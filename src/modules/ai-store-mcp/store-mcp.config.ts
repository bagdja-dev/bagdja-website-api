import type { ConfigService } from '@nestjs/config';

/**
 * Konfigurasi MCP data toko (execution-plan knowledge-service §6.W). Semua kosong = fitur mati: endpoint 404 dan
 * widget tidak membawa koneksi MCP. Cara mengisi: plan/knowledge-service/manual-setup-guide.md §G.
 */
export interface StoreMcpConfig {
  /** Bearer yang dikirim knowledge-service (auth koneksi MCP di console = Bearer token). */
  token: string;
  /** Rahasia konteks `bkctx_…` yang tampil sekali saat koneksi MCP dibuat. */
  contextSecret: string;
  /** URL publik endpoint ini, persis seperti didaftarkan di knowledge-service (klaim `aud`). */
  publicUrl: string;
  /** Id koneksi MCP platform di knowledge-service; ikut ke widget key setiap website. */
  connectionId: number | null;
  /** App WB di knowledge-service (klaim `app` wajib sama). */
  appId: string;
}

export function storeMcpConfig(config: ConfigService): StoreMcpConfig {
  const read = (key: string) => (config.get<string>(key) ?? '').trim();
  const id = Number(read('AI_STORE_MCP_CONNECTION_ID'));
  return {
    token: read('AI_STORE_MCP_TOKEN'),
    contextSecret: read('AI_STORE_MCP_CONTEXT_SECRET'),
    publicUrl: read('AI_STORE_MCP_URL'),
    connectionId: Number.isInteger(id) && id > 0 ? id : null,
    appId: read('CLIENT_APP_ID'),
  };
}

/** Server MCP hanya dibuka bila token, rahasia konteks, dan URL publik terisi. */
export function storeMcpServerEnabled(config: StoreMcpConfig): boolean {
  return Boolean(config.token && config.contextSecret && config.publicUrl && config.appId);
}
