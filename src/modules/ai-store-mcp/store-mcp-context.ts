import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Header `X-Bagdja-Context` dari knowledge-service (execution-plan knowledge-service Fase 6.B, D34): JWT HS256
 * berumur 60 detik, ditandatangani dengan rahasia konteks koneksi MCP. Tenant (website) diambil dari klaim ini,
 * TIDAK dari argumen tool — argumen diisi AI dan bisa dibujuk pengunjung.
 */
export const CONTEXT_HEADER = 'x-bagdja-context';

export interface StoreMcpContextClaims {
  org: string;
  app: string;
  /** website_id (widget key WB memakai externalRef = website.id). */
  external_ref: string | null;
  widget: number | null;
  channel: string | null;
  aud: string;
  iat: number;
  exp: number;
}

/** Klaim bila tanda tangan, algoritma, audience, dan masa berlaku valid; selain itu null. */
export function verifyStoreMcpContext(
  token: string | undefined,
  secret: string,
  audience: string,
  now: number = Date.now(),
): StoreMcpContextClaims | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url'));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const head = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string };
    if (head.alg !== 'HS256') return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as StoreMcpContextClaims;
    if (claims.aud !== audience) return null;
    if (typeof claims.exp !== 'number' || claims.exp < Math.floor(now / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

/** Perbandingan token tanpa bocor lewat waktu. */
export function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
