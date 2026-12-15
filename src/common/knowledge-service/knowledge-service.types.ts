/**
 * Tipe respons bagdja-knowledge-service (`/v1/*`), sama persis dengan DTO-nya
 * (core/bagdja-knowledge-service/src/{folders,documents,ask,widgets,limits}/dto).
 */

export type KnowledgeDocumentStatus = 'uploading' | 'pending' | 'processing' | 'ready' | 'failed';

export interface KnowledgeFolder {
  id: number;
  parentId: number | null;
  name: string;
  /** Materialized path dari id, mis. `/7/12/`. Stabil walau folder di-rename. */
  path: string;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeFolderTreeNode {
  id: number;
  parentId: number | null;
  name: string;
  path: string;
  documentCount: number;
  children: KnowledgeFolderTreeNode[];
}

export interface KnowledgeDeleteFolderResult {
  success: boolean;
  deletedFolders: number;
  deletedDocuments: number;
}

export interface KnowledgeDocument {
  id: number;
  folderId: number;
  name: string;
  mimeType: string;
  sizeBytes: number;
  status: KnowledgeDocumentStatus;
  errorMessage: string | null;
  embedModel: string | null;
  chunkCount: number;
  indexedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeDocumentList {
  items: KnowledgeDocument[];
  total: number;
  page: number;
  pageSize: number;
}

export interface KnowledgeDocumentUpload {
  document: KnowledgeDocument;
  /** true = isi file sama dengan dokumen yang sudah ada di folder itu (tidak dibuat baru). */
  duplicate: boolean;
}

export interface KnowledgeDownloadUrl {
  url: string;
  expiresAt: string;
}

export interface KnowledgeReindexResult {
  document: KnowledgeDocument;
  queued: boolean;
}

export interface KnowledgeAskSource {
  documentId: number;
  documentName: string;
  folderId: number | null;
  chunkIndex: number;
  score: number;
  excerpt: string;
  /** true bila jawaban mengutip sumber ini dengan penanda [n]. */
  cited: boolean;
}

export interface KnowledgeAskMetrics {
  chatModel: string;
  embedModel: string;
  retrievalMs: number;
  generationMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  topScore: number | null;
}

export interface KnowledgeAskResult {
  answer: string;
  sources: KnowledgeAskSource[];
  metrics: KnowledgeAskMetrics;
}

export type KnowledgeWidgetLanguage = 'id' | 'en';
export type KnowledgeWidgetPosition = 'bottom-right' | 'bottom-left';
export type KnowledgeWidgetMode = 'light' | 'dark' | 'auto';

export interface KnowledgeWidgetTheme {
  title?: string | null;
  primaryColor?: string | null;
  position?: KnowledgeWidgetPosition;
  avatarUrl?: string | null;
  mode?: KnowledgeWidgetMode;
}

/** Body create/update widget key (update = semua opsional). */
export interface KnowledgeWidgetKeyInput {
  name?: string;
  folderIds?: number[];
  includeSubfolders?: boolean;
  allowedOrigins?: string[];
  rateLimitPerMinute?: number;
  dailyQuota?: number;
  systemPrompt?: string | null;
  language?: KnowledgeWidgetLanguage;
  welcomeMessage?: string | null;
  suggestedQuestions?: string[] | null;
  fallbackMessage?: string | null;
  theme?: KnowledgeWidgetTheme | null;
  externalRef?: string | null;
  metadata?: Record<string, unknown> | null;
  isActive?: boolean;
  showSources?: boolean;
  /** Koneksi MCP yang boleh dipanggil widget (knowledge-service §6.B). Dikirim hanya bila MCP toko dikonfigurasi. */
  mcpConnectionIds?: number[];
}

export interface KnowledgeWidgetKey {
  id: number;
  orgId: string;
  appId: string;
  publicKey: string;
  name: string;
  externalRef: string | null;
  metadata: Record<string, unknown> | null;
  folderIds: number[];
  includeSubfolders: boolean;
  allowedOrigins: string[];
  rateLimitPerMinute: number;
  dailyQuota: number;
  systemPrompt: string | null;
  language: KnowledgeWidgetLanguage;
  welcomeMessage: string | null;
  suggestedQuestions: string[];
  fallbackMessage: string | null;
  theme: Required<KnowledgeWidgetTheme>;
  isActive: boolean;
  showSources: boolean;
  /** Opsional: knowledge-service sebelum §6.B tidak mengirimnya. */
  mcpConnectionIds?: number[];
  asksToday: number;
  snippet: string;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeFolderUsage {
  folderId: number;
  documentCount: number;
  storageBytes: number;
}

export interface KnowledgeUsage {
  documentCount: number;
  folderCount: number;
  storageBytes: number;
  asksToday: number;
  limits: {
    tier: string;
    maxDocuments: number;
    maxFolders: number;
    maxStorageBytes: number;
    maxAsksPerDay: number;
    maxUploadBytes: number;
    maxDirectUploadBytes: number;
  };
  folder: KnowledgeFolderUsage | null;
}

export interface KnowledgeDailyUsageItem {
  date: string;
  total: number;
  api: number;
  widget: number;
  console: number;
  tokens: number;
}
