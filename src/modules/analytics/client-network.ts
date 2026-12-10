import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

/**
 * Identitas jaringan pengunjung untuk memisahkan trafik internal (milik tim website) dari organik.
 * Alamat IP mentah TIDAK disimpan: yang disimpan hanya
 * - `network_hash`: HMAC-SHA256 (kunci rahasia server + id website) dari jaringan pengunjung —
 *   IPv4 penuh, IPv6 prefix /64 (akhiran IPv6 berganti-ganti karena privacy extensions);
 * - `ip_masked`: IP tersamar (IPv4 dua oktet pertama, IPv6 dua grup pertama) untuk bukti visual.
 */

/** Header yang dipasang proxy Bagdja (renderer & Studio BFF) berisi IP pengunjung asli. */
export const CLIENT_IP_HEADER = 'x-bagdja-client-ip';

type HeaderValue = string | string[] | undefined;

function firstHeader(value: HeaderValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Normalisasi & validasi satu alamat IP; `::ffff:1.2.3.4` → `1.2.3.4`. */
export function normalizeIp(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.startsWith('[') && value.includes(']')) value = value.slice(1, value.indexOf(']'));
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(':'));
  if (value.toLowerCase().startsWith('::ffff:') && isIP(value.slice(7)) === 4) value = value.slice(7);
  return isIP(value) ? value.toLowerCase() : null;
}

/**
 * IP klien dari request: header proxy Bagdja → `x-forwarded-for` (entri pertama) → `x-real-ip` →
 * alamat socket. Header bisa dipalsukan pemanggil langsung, tapi akibatnya hanya pada penanda
 * internal/organik milik pemanggil itu sendiri — bukan kontrol keamanan.
 */
export function clientIpFrom(headers: Record<string, HeaderValue>, socketIp?: string | null): string | null {
  const candidates = [
    firstHeader(headers[CLIENT_IP_HEADER]),
    firstHeader(headers['x-forwarded-for'])?.split(',')[0],
    firstHeader(headers['x-real-ip']),
    socketIp ?? undefined,
  ];
  for (const candidate of candidates) {
    const ip = normalizeIp(candidate);
    if (ip) return ip;
  }
  return null;
}

function expandIpv6(ip: string): string[] {
  const [head, tail = ''] = ip.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  // IPv6 dengan IPv4 di akhir (mis. ::ffff:1.2.3.4) — cukup ambil grup heksadesimal di depan.
  const missing = ip.includes('::') ? Math.max(0, 8 - headParts.length - tailParts.length) : 0;
  return [...headParts, ...Array(missing).fill('0'), ...tailParts].map((part) => part.padStart(4, '0'));
}

/** Bagian IP yang mewakili "jaringan": IPv4 penuh, IPv6 /64. */
export function networkKey(ip: string): string {
  if (isIP(ip) === 6) return `${expandIpv6(ip).slice(0, 4).join(':')}::/64`;
  return ip;
}

/** IP tersamar untuk ditampilkan: `103.21.xxx.xxx` / `2001:db8:…`. */
export function maskIp(ip: string): string {
  if (isIP(ip) === 6) return `${expandIpv6(ip).slice(0, 2).map((part) => part.replace(/^0+(?=.)/, '')).join(':')}:…`;
  const parts = ip.split('.');
  return `${parts[0]}.${parts[1]}.xxx.xxx`;
}

/** Kunci HMAC dari env `ANALYTICS_NETWORK_SECRET`; kosong → sidik jaringan dimatikan. */
export function networkSecretFromEnv(): string | null {
  const secret = process.env.ANALYTICS_NETWORK_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

/** Sidik jaringan per website — sidik yang sama di website lain tidak bisa dicocokkan. */
export function networkHash(websiteId: string, ip: string | null, secret: string | null): string | null {
  if (!ip || !secret) return null;
  return createHmac('sha256', secret).update(`${websiteId}|${networkKey(ip)}`).digest('hex');
}
