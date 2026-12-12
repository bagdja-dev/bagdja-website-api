import type { KnowledgeFolderTreeNode } from '../../common/knowledge-service/knowledge-service.types';

/**
 * Aturan cakupan Asisten AI (knowledge-service Fase 2.5, D21). Semua tenant WB berbagi satu App knowledge, jadi
 * knowledge-service hanya tahu folder itu milik App WB, bukan milik website mana. website-api wajib memastikan setiap
 * folder/dokumen dari Studio berada di bawah folder root website itu; selain itu dijawab 404 (tidak membocorkan ada).
 */

/** Nama folder root sebuah website di knowledge-service. */
export function rootFolderName(websiteId: string): string {
  return `website-${websiteId}`;
}

/** Folder (dengan materialized path `/7/12/`) berada di bawah root (termasuk root itu sendiri). */
export function isPathInRoot(path: string | null | undefined, rootPath: string): boolean {
  if (!path || !rootPath || !rootPath.startsWith('/') || !rootPath.endsWith('/')) return false;
  return path.startsWith(rootPath);
}

/** Pohon folder untuk Studio: anak-anak folder root (root teknis tidak ditampilkan). */
export function childrenOfRoot(tree: KnowledgeFolderTreeNode[], rootId: number): KnowledgeFolderTreeNode[] {
  const root = tree.find((node) => node.id === rootId);
  return root ? root.children : [];
}

export interface WebsiteOriginSource {
  slug: string;
  domain: string | null;
  domain_verified_at: Date | null;
}

/** Host tanpa skema/path/port, huruf kecil; null bila bukan hostname yang wajar. */
function hostOf(value: string): string | null {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

/**
 * Origin persis yang boleh memakai widget website ini (D27): subdomain platform + custom domain yang sudah
 * terverifikasi + origin tambahan dari env (dev). Bukan wildcard `*.sites.bagdja.com`, supaya key satu tenant tidak
 * bisa dipakai di situs tenant lain untuk menghabiskan kuotanya.
 */
export function widgetOrigins(website: WebsiteOriginSource, platformHost: string, extraOrigins: string[] = []): string[] {
  const origins: string[] = [];
  const platform = hostOf(platformHost);
  if (platform && website.slug) origins.push(`https://${website.slug.toLowerCase()}.${platform}`);
  const domain = website.domain && website.domain_verified_at ? hostOf(website.domain) : null;
  if (domain) origins.push(`https://${domain}`);
  for (const extra of extraOrigins) {
    const trimmed = extra.trim().toLowerCase().replace(/\/+$/, '');
    if (/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(trimmed)) origins.push(trimmed);
  }
  return [...new Set(origins)];
}

/** `KNOWLEDGE_WIDGET_EXTRA_ORIGINS` (dipisah koma), mis. `http://localhost:5005` untuk storefront lokal (bagdja-website `npm run dev`). */
export function parseExtraOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
