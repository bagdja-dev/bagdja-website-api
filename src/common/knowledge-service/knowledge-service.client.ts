import { BadGatewayException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type {
  KnowledgeAskResult,
  KnowledgeDailyUsageItem,
  KnowledgeDeleteFolderResult,
  KnowledgeDocument,
  KnowledgeDocumentList,
  KnowledgeDocumentStatus,
  KnowledgeDocumentUpload,
  KnowledgeDownloadUrl,
  KnowledgeFolder,
  KnowledgeFolderTreeNode,
  KnowledgeReindexResult,
  KnowledgeUsage,
  KnowledgeWidgetKey,
  KnowledgeWidgetKeyInput,
} from './knowledge-service.types';

/** Status 4xx dari knowledge-service yang diteruskan apa adanya (pesannya sudah jelas untuk pengguna). */
const FORWARDED_STATUSES = new Set([400, 402, 404, 409, 413, 415, 422, 429]);

/**
 * Client server-to-server ke bagdja-knowledge-service (execution-plan knowledge-service Fase 2.5).
 *
 * Pola token sama dengan ChatServiceClient/StorageClientService: credential client app website-api
 * (`CLIENT_APP_ID`/`CLIENT_APP_SECRET` → `POST /auth/client` → header `x-api-token`). Semua tenant WB memakai
 * satu App knowledge; isolasi antar-website ditegakkan modul ai-assistant (folder root per website), bukan di sini.
 *
 * Tidak seperti chat client, error 4xx knowledge-service (batas paket 402, 404, 409, kuota 429) diteruskan dengan
 * status & pesannya; hanya 5xx / jaringan yang menjadi 502.
 */
@Injectable()
export class KnowledgeServiceClient {
  private readonly logger = new Logger(KnowledgeServiceClient.name);
  private readonly baseUrl: string;
  private readonly authApiUrl: string;
  private readonly clientAppId: string;
  private readonly clientAppSecret: string;
  private tokenCache: { token: string; expiresAt: number } | null = null;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('KNOWLEDGE_SERVICE_URL') ?? '').trim().replace(/\/$/, '');
    this.authApiUrl = (config.get<string>('BAGDJA_AUTH_API') ?? 'http://localhost:4001').replace(/\/$/, '');
    this.clientAppId = config.get<string>('CLIENT_APP_ID') ?? '';
    this.clientAppSecret = config.get<string>('CLIENT_APP_SECRET') ?? '';
  }

  /** KNOWLEDGE_SERVICE_URL kosong = fitur Asisten AI mati (endpoint menjawab 503). */
  isConfigured(): boolean {
    return this.baseUrl.length > 0;
  }

  /** URL publik `widget.js` untuk disisipkan storefront. */
  widgetScriptUrl(): string {
    return `${this.baseUrl}/widget.js`;
  }

  // ─── Folders ─────────────────────────────────────────────────────────

  createFolder(name: string, parentId: number | null): Promise<KnowledgeFolder> {
    return this.request('/v1/folders', { method: 'POST', body: JSON.stringify({ name, parentId }) });
  }

  /** Folder tingkat teratas App (dipakai memulihkan folder root website bila pembuatan sebelumnya setengah jalan). */
  listRootFolders(): Promise<KnowledgeFolder[]> {
    return this.request('/v1/folders');
  }

  getFolder(folderId: number): Promise<KnowledgeFolder> {
    return this.request(`/v1/folders/${folderId}`);
  }

  async folderTree(rootId: number): Promise<KnowledgeFolderTreeNode[]> {
    const result = await this.request<{ items: KnowledgeFolderTreeNode[] }>(`/v1/folders/tree?rootId=${rootId}`);
    return result.items;
  }

  updateFolder(folderId: number, input: { name?: string; parentId?: number }): Promise<KnowledgeFolder> {
    return this.request(`/v1/folders/${folderId}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  deleteFolder(folderId: number, recursive: boolean): Promise<KnowledgeDeleteFolderResult> {
    return this.request(`/v1/folders/${folderId}?recursive=${recursive ? 'true' : 'false'}`, { method: 'DELETE' });
  }

  // ─── Documents ───────────────────────────────────────────────────────

  listDocuments(query: {
    folderId: number;
    status?: KnowledgeDocumentStatus;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<KnowledgeDocumentList> {
    const params = new URLSearchParams({ folderId: String(query.folderId) });
    if (query.status) params.set('status', query.status);
    if (query.q) params.set('q', query.q);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    return this.request(`/v1/documents?${params.toString()}`);
  }

  getDocument(documentId: number): Promise<KnowledgeDocument> {
    return this.request(`/v1/documents/${documentId}`);
  }

  uploadDocument(file: { buffer: Buffer; mimeType: string; name: string }, folderId: number): Promise<KnowledgeDocumentUpload> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.name);
    form.append('folderId', String(folderId));
    form.append('name', file.name);
    return this.request('/v1/documents', { method: 'POST', body: form });
  }

  /** Ganti isi dokumen (nama & folder tetap). Isi sama = knowledge-service tidak mengindeks ulang. */
  replaceDocumentFile(documentId: number, file: { buffer: Buffer; mimeType: string; name: string }): Promise<KnowledgeDocument> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.name);
    return this.request(`/v1/documents/${documentId}/file`, { method: 'PUT', body: form });
  }

  updateDocument(documentId: number, input: { name?: string; folderId?: number }): Promise<KnowledgeDocument> {
    return this.request(`/v1/documents/${documentId}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  reindexDocument(documentId: number): Promise<KnowledgeReindexResult> {
    return this.request(`/v1/documents/${documentId}/reindex`, { method: 'POST' });
  }

  documentDownloadUrl(documentId: number): Promise<KnowledgeDownloadUrl> {
    return this.request(`/v1/documents/${documentId}/download-url`);
  }

  async deleteDocument(documentId: number): Promise<void> {
    await this.request(`/v1/documents/${documentId}`, { method: 'DELETE' });
  }

  // ─── Ask & usage ─────────────────────────────────────────────────────

  ask(input: {
    question: string;
    folderIds: number[];
    includeSubfolders: boolean;
    systemPrompt?: string;
    /** Koneksi MCP yang boleh dipanggil (knowledge-service §6.B). */
    mcpConnectionIds?: number[];
    /** Tenant untuk tool data hidup: diteruskan ke server MCP sebagai klaim `external_ref` (website_id). */
    context?: { externalRef?: string };
  }): Promise<KnowledgeAskResult> {
    return this.request('/v1/ask', { method: 'POST', body: JSON.stringify(input) });
  }

  usage(folderId: number): Promise<KnowledgeUsage> {
    return this.request(`/v1/usage?folderId=${folderId}`);
  }

  async dailyUsage(days: number, widgetKeyId: number): Promise<KnowledgeDailyUsageItem[]> {
    const result = await this.request<{ items: KnowledgeDailyUsageItem[] }>(
      `/v1/usage/daily?days=${days}&widgetKeyId=${widgetKeyId}`,
    );
    return result.items;
  }

  // ─── Widget keys ─────────────────────────────────────────────────────

  createWidgetKey(input: KnowledgeWidgetKeyInput): Promise<KnowledgeWidgetKey> {
    return this.request('/v1/widget-keys', { method: 'POST', body: JSON.stringify(input) });
  }

  getWidgetKey(widgetKeyId: number): Promise<KnowledgeWidgetKey> {
    return this.request(`/v1/widget-keys/${widgetKeyId}`);
  }

  updateWidgetKey(widgetKeyId: number, input: KnowledgeWidgetKeyInput): Promise<KnowledgeWidgetKey> {
    return this.request(`/v1/widget-keys/${widgetKeyId}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  async deleteWidgetKey(widgetKeyId: number): Promise<void> {
    await this.request(`/v1/widget-keys/${widgetKeyId}`, { method: 'DELETE' });
  }

  // ─── Transport ───────────────────────────────────────────────────────

  private async getAuthToken(): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && this.tokenCache.expiresAt > now + 60_000) {
      return this.tokenCache.token;
    }
    if (!this.clientAppId || !this.clientAppSecret) {
      throw new BadGatewayException('CLIENT_APP_ID or CLIENT_APP_SECRET is not configured');
    }

    const response = await fetch(`${this.authApiUrl}/auth/client`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: this.clientAppId, app_secret: this.clientAppSecret }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new BadGatewayException(`Failed to get auth token: ${response.status} ${errorText.slice(0, 200)}`);
    }

    const data = (await response.json()) as { 'x-api-token': string; expires_in?: number };
    const expiresIn = data.expires_in || 3600;
    this.tokenCache = { token: data['x-api-token'], expiresAt: now + expiresIn * 1000 };
    return data['x-api-token'];
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException('Asisten AI belum dikonfigurasi (KNOWLEDGE_SERVICE_URL kosong).');
    }

    let token: string;
    try {
      token = await this.getAuthToken();
    } catch (error) {
      this.logger.error('Failed to obtain client token for knowledge-service', error);
      throw new BadGatewayException('Failed to authenticate with auth service');
    }

    const method = options.method ?? 'GET';
    const isMultipart = options.body instanceof FormData;
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          // FormData menentukan Content-Type (boundary) sendiri.
          ...(isMultipart || options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          'x-api-token': token,
          ...(options.headers ?? {}),
        },
      });
    } catch (error) {
      const cause = error instanceof Error ? (error as Error & { cause?: unknown }).cause : undefined;
      this.logger.error(
        `Knowledge service ${method} ${path} failed: ${error instanceof Error ? error.message : String(error)}${cause ? ` | cause: ${cause instanceof Error ? cause.message : String(cause)}` : ''}`,
      );
      throw new BadGatewayException('Knowledge service is unavailable');
    }

    const body = await response.text();
    let parsed: unknown = null;
    try {
      parsed = body ? JSON.parse(body) : null;
    } catch {
      parsed = null;
    }

    if (response.ok) return parsed as T;

    if (FORWARDED_STATUSES.has(response.status)) {
      throw new HttpException(
        { statusCode: response.status, message: errorMessage(parsed) ?? response.statusText },
        response.status,
      );
    }
    this.logger.error(
      `Knowledge service ${method} ${path} failed with ${response.status}: ${body.replace(/\s+/g, ' ').slice(0, 500)}`,
    );
    throw new BadGatewayException('Knowledge service request failed');
  }
}

/** Pesan dari body error NestJS (`message` string atau array validasi). */
export function errorMessage(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object' || !('message' in parsed)) return null;
  const message = (parsed as { message: unknown }).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join('; ') || null;
  return null;
}
