import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import type { AuthUser } from '../../common/auth';
import { KnowledgeServiceClient } from '../../common/knowledge-service/knowledge-service.client';
import type {
  KnowledgeDocument,
  KnowledgeFolder,
  KnowledgeFolderTreeNode,
  KnowledgeWidgetKey,
  KnowledgeWidgetKeyInput,
} from '../../common/knowledge-service/knowledge-service.types';
import { TenantStaff, Website, WebsiteAiAssistant, type AiAssistantSettings } from '../../entities';
import { storeMcpConfig } from '../ai-store-mcp/store-mcp.config';
import { FREE_PLAN_LIMITS, PlanLimitService, type EffectivePlanLimits } from '../subscriptions/plan-limit.service';
import { createUploadTicket, uploadTicketSecret, verifyUploadTicket } from '../uploads/upload-ticket';
import { effectiveModules } from '../websites/business-profile.registry';

import {
  childrenOfRoot,
  isPathInRoot,
  parseExtraOrigins,
  rootFolderName,
  widgetOrigins,
} from './ai-assistant-scope';
import type {
  AiDailyUsageQueryDto,
  ListAiDocumentsQueryDto,
  UpdateAiAssistantSettingsDto,
  UpdateAiDocumentDto,
  UpdateAiFolderDto,
} from './dto/ai-assistant-request.dto';
import type {
  AiAskResponseDto,
  AiAssistantSettingsResponseDto,
  AiAssistantStatusResponseDto,
  AiDocumentResponseDto,
  AiFolderNodeDto,
  AiFolderResponseDto,
  AiFolderTreeResponseDto,
  KnowledgeUploadTicketResponseDto,
  PublicAiAssistantDto,
} from './dto/ai-assistant-response.dto';

const MB = 1024 * 1024;
/** Sama dengan MAX_UPLOAD_MB knowledge-service (multipart). */
export const KNOWLEDGE_UPLOAD_MAX_BYTES = 20 * MB;
export const KNOWLEDGE_UPLOAD_PURPOSE = 'knowledge';
export const KNOWLEDGE_ACCEPTED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
];
const KNOWLEDGE_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.markdown'];
const ROLE_RANK: Record<string, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

/**
 * Asisten AI per website (execution-plan knowledge-service Fase 2.5). Dokumen & widget disimpan di
 * bagdja-knowledge-service dengan satu App untuk semua tenant WB; modul ini yang menegakkan:
 * - isolasi antar-website: setiap folder/dokumen harus berada di bawah folder root website (D21),
 * - kuota paket pemilik website: dokumen/storage saat upload, pertanyaan per hari lewat widget key (D20, D24),
 * - origin widget persis per website, disinkron saat slug/domain berubah (D27).
 */
@Injectable()
export class AiAssistantService {
  private readonly logger = new Logger(AiAssistantService.name);

  constructor(
    @InjectRepository(WebsiteAiAssistant) private readonly assistantRepo: Repository<WebsiteAiAssistant>,
    @InjectRepository(Website) private readonly websiteRepo: Repository<Website>,
    @InjectRepository(TenantStaff) private readonly staffRepo: Repository<TenantStaff>,
    private readonly knowledge: KnowledgeServiceClient,
    private readonly planLimits: PlanLimitService,
    private readonly config: ConfigService,
  ) {}

  // ─── Status & lifecycle ──────────────────────────────────────────────

  async status(websiteId: string): Promise<AiAssistantStatusResponseDto> {
    const website = await this.findWebsite(websiteId);
    const [row, limits] = await Promise.all([
      this.assistantRepo.findOne({ where: { website_id: websiteId } }),
      this.ownerLimits(websiteId),
    ]);
    const configured = this.knowledge.isConfigured();

    let usage: AiAssistantStatusResponseDto['usage'] = null;
    if (row && configured) {
      try {
        const [folderUsage, widget] = await Promise.all([
          this.knowledge.usage(row.root_folder_id),
          row.widget_key_id ? this.knowledge.getWidgetKey(row.widget_key_id) : Promise.resolve(null),
        ]);
        usage = {
          document_count: folderUsage.folder?.documentCount ?? 0,
          storage_bytes: folderUsage.folder?.storageBytes ?? 0,
          asks_today: widget?.asksToday ?? 0,
        };
        // Paket owner, env origin tambahan, atau domain bisa berubah tanpa lewat Studio: samakan widget saat Studio
        // membuka halaman ini (self-healing, tanpa event).
        if (widget && widgetOutOfSync(widget, limits, this.originsFor(website), this.storeMcpConnectionIds(limits))) {
          await this.syncWebsite(websiteId);
        }
      } catch (error) {
        this.logger.warn(`AI assistant usage of ${websiteId} unavailable: ${describe(error)}`);
      }
    }

    return {
      configured,
      initialized: Boolean(row),
      is_enabled: row?.is_enabled ?? false,
      widget_public_key: row?.widget_public_key ?? null,
      settings: settingsResponse(row?.settings ?? {}, website),
      limits: {
        allowed: limits.aiAssistantAllowed,
        max_documents: limits.maxKnowledgeDocuments,
        max_storage_mb: limits.maxKnowledgeStorageMb,
        max_asks_per_day: limits.maxAiAsksPerDay,
        max_upload_bytes: KNOWLEDGE_UPLOAD_MAX_BYTES,
      },
      usage,
      allowed_origins: this.originsFor(website),
    };
  }

  /** Siapkan (bila belum) folder root + widget key, lalu tampilkan widget di website. */
  async enable(websiteId: string): Promise<AiAssistantStatusResponseDto> {
    this.assertConfigured();
    const website = await this.findWebsite(websiteId);
    const limits = await this.ownerLimits(websiteId);
    if (!limits.aiAssistantAllowed) {
      throw new ForbiddenException('Paket Anda belum termasuk Asisten AI. Silakan upgrade paket.');
    }

    const row = await this.ensureInitialized(website);
    const input = this.widgetInput(website, row, limits, true);
    if (row.widget_key_id) {
      await this.knowledge.updateWidgetKey(row.widget_key_id, input);
    } else {
      const widget = await this.knowledge.createWidgetKey(input);
      row.widget_key_id = widget.id;
      row.widget_public_key = widget.publicKey;
    }
    row.is_enabled = true;
    await this.assistantRepo.save(row);
    return this.status(websiteId);
  }

  /** Sembunyikan widget dari website; dokumen tetap ada. */
  async disable(websiteId: string): Promise<AiAssistantStatusResponseDto> {
    const row = await this.requireRow(websiteId);
    if (row.widget_key_id) {
      await this.knowledge.updateWidgetKey(row.widget_key_id, { isActive: false });
    }
    row.is_enabled = false;
    await this.assistantRepo.save(row);
    return this.status(websiteId);
  }

  async updateSettings(websiteId: string, dto: UpdateAiAssistantSettingsDto): Promise<AiAssistantStatusResponseDto> {
    const website = await this.findWebsite(websiteId);
    const row = await this.ensureInitialized(website);
    row.settings = mergeSettings(row.settings ?? {}, dto);
    await this.assistantRepo.save(row);
    if (row.widget_key_id) {
      const limits = await this.ownerLimits(websiteId);
      await this.knowledge.updateWidgetKey(row.widget_key_id, this.widgetInput(website, row, limits, row.is_enabled));
    }
    return this.status(websiteId);
  }

  /**
   * Samakan widget key dengan kondisi website saat ini (origin dari slug & domain terverifikasi, kuota paket,
   * pengaturan). Dipanggil setelah slug/domain berubah; best-effort, tidak pernah melempar error ke pemanggil.
   */
  async syncWebsite(websiteId: string): Promise<void> {
    if (!this.knowledge.isConfigured()) return;
    try {
      const row = await this.assistantRepo.findOne({ where: { website_id: websiteId } });
      if (!row?.widget_key_id) return;
      const website = await this.websiteRepo.findOne({ where: { id: websiteId } });
      if (!website) return;
      const limits = await this.ownerLimits(websiteId);
      await this.knowledge.updateWidgetKey(row.widget_key_id, this.widgetInput(website, row, limits, row.is_enabled));
    } catch (error) {
      this.logger.warn(`AI assistant widget sync of ${websiteId} failed: ${describe(error)}`);
    }
  }

  /**
   * Baris Asisten AI sebelum website dihapus (barisnya ikut terhapus lewat ON DELETE CASCADE), untuk
   * `cleanupWebsite` setelah penghapusan berhasil. Null bila tidak ada atau tidak terbaca.
   */
  async snapshotForCleanup(websiteId: string): Promise<WebsiteAiAssistant | null> {
    try {
      return await this.assistantRepo.findOne({ where: { website_id: websiteId } });
    } catch (error) {
      this.logger.warn(`AI assistant of ${websiteId} unreadable before delete: ${describe(error)}`);
      return null;
    }
  }

  /** Website sudah dihapus: hapus widget key dan folder root (beserta dokumen) di knowledge-service. Best-effort. */
  async cleanupWebsite(row: WebsiteAiAssistant | null): Promise<void> {
    if (!row || !this.knowledge.isConfigured()) return;
    try {
      if (row.widget_key_id) await this.knowledge.deleteWidgetKey(row.widget_key_id);
      await this.knowledge.deleteFolder(row.root_folder_id, true);
    } catch (error) {
      // Data yatim di knowledge-service tidak membocorkan apa pun (widget sudah tidak punya website); catat saja.
      this.logger.error(
        `AI assistant cleanup of website ${row.website_id} failed (root folder ${row.root_folder_id}, widget ${row.widget_key_id}): ${describe(error)}`,
      );
    }
  }

  /** Untuk respons website publik: hanya bila modul aktif, widget aktif, dan langganan tidak nonaktif. */
  async publicWidget(website: Website, subscriptionInactive: boolean): Promise<PublicAiAssistantDto | null> {
    if (subscriptionInactive || !this.knowledge.isConfigured()) return null;
    if (!effectiveModules(website).includes('ai_assistant')) return null;
    const row = await this.assistantRepo.findOne({ where: { website_id: website.id } });
    if (!row?.is_enabled || !row.widget_public_key) return null;
    return { widget_key: row.widget_public_key, script_url: this.knowledge.widgetScriptUrl() };
  }

  // ─── Folders ─────────────────────────────────────────────────────────

  async folderTree(websiteId: string): Promise<AiFolderTreeResponseDto> {
    const row = await this.requireRow(websiteId);
    const tree = await this.knowledge.folderTree(row.root_folder_id);
    const root = tree.find((node) => node.id === row.root_folder_id);
    return {
      root_folder_id: row.root_folder_id,
      root_document_count: root?.documentCount ?? 0,
      items: childrenOfRoot(tree, row.root_folder_id).map((node) => toFolderNode(node, row.root_folder_id)),
    };
  }

  async createFolder(websiteId: string, name: string, parentId?: number | null): Promise<AiFolderResponseDto> {
    const row = await this.requireRow(websiteId);
    const parent = parentId ? (await this.folderInScope(row, parentId)).id : row.root_folder_id;
    const folder = await this.knowledge.createFolder(name, parent);
    return toFolderResponse(folder, row.root_folder_id);
  }

  async updateFolder(websiteId: string, folderId: number, dto: UpdateAiFolderDto): Promise<AiFolderResponseDto> {
    const row = await this.requireRow(websiteId);
    await this.folderInScope(row, folderId, { allowRoot: false });
    const input: { name?: string; parentId?: number } = {};
    if (dto.name !== undefined) input.name = dto.name;
    if (dto.parent_id !== undefined) {
      input.parentId = dto.parent_id === null ? row.root_folder_id : (await this.folderInScope(row, dto.parent_id)).id;
    }
    const folder = await this.knowledge.updateFolder(folderId, input);
    return toFolderResponse(folder, row.root_folder_id);
  }

  async deleteFolder(websiteId: string, folderId: number, recursive: boolean) {
    const row = await this.requireRow(websiteId);
    await this.folderInScope(row, folderId, { allowRoot: false });
    const result = await this.knowledge.deleteFolder(folderId, recursive);
    return { deleted_folders: result.deletedFolders, deleted_documents: result.deletedDocuments };
  }

  // ─── Documents ───────────────────────────────────────────────────────

  async listDocuments(websiteId: string, query: ListAiDocumentsQueryDto) {
    const row = await this.requireRow(websiteId);
    const folderId = query.folder_id ? (await this.folderInScope(row, query.folder_id)).id : row.root_folder_id;
    const list = await this.knowledge.listDocuments({
      folderId,
      status: query.status,
      q: query.q,
      page: query.page,
      pageSize: query.page_size,
    });
    return { items: list.items.map(toDocumentResponse), total: list.total, page: list.page, page_size: list.pageSize };
  }

  async updateDocument(websiteId: string, documentId: number, dto: UpdateAiDocumentDto): Promise<AiDocumentResponseDto> {
    const row = await this.requireRow(websiteId);
    await this.documentInScope(row, documentId);
    const input: { name?: string; folderId?: number } = {};
    if (dto.name !== undefined) input.name = dto.name;
    if (dto.folder_id !== undefined) input.folderId = (await this.folderInScope(row, dto.folder_id)).id;
    return toDocumentResponse(await this.knowledge.updateDocument(documentId, input));
  }

  async reindexDocument(websiteId: string, documentId: number) {
    const row = await this.requireRow(websiteId);
    await this.documentInScope(row, documentId);
    const result = await this.knowledge.reindexDocument(documentId);
    return { document: toDocumentResponse(result.document), queued: result.queued };
  }

  async documentDownloadUrl(websiteId: string, documentId: number) {
    const row = await this.requireRow(websiteId);
    await this.documentInScope(row, documentId);
    const result = await this.knowledge.documentDownloadUrl(documentId);
    return { url: result.url, expires_at: result.expiresAt };
  }

  async deleteDocument(websiteId: string, documentId: number) {
    const row = await this.requireRow(websiteId);
    await this.documentInScope(row, documentId);
    await this.knowledge.deleteDocument(documentId);
    return { success: true };
  }

  /** Tiket unggah langsung (melewati batas body Vercel Studio), terikat ke website, user, dan folder tujuan. */
  async createUploadTicket(user: AuthUser, websiteId: string, folderId?: number): Promise<KnowledgeUploadTicketResponseDto> {
    const row = await this.requireRow(websiteId);
    const target = folderId ? (await this.folderInScope(row, folderId)).id : row.root_folder_id;
    const { ticket, expiresAt } = createUploadTicket(
      { w: websiteId, u: user.userId, p: KNOWLEDGE_UPLOAD_PURPOSE, f: target },
      this.ticketSecret(),
    );
    return {
      ticket,
      expires_at: expiresAt.toISOString(),
      max_bytes: KNOWLEDGE_UPLOAD_MAX_BYTES,
      accepted_types: [...KNOWLEDGE_ACCEPTED_TYPES],
    };
  }

  async uploadWithTicket(ticket: string | undefined, file: Express.Multer.File | undefined) {
    const claims = verifyUploadTicket(ticket, this.ticketSecret());
    if (!claims || claims.p !== KNOWLEDGE_UPLOAD_PURPOSE || typeof claims.f !== 'number') {
      throw new UnauthorizedException('Tiket unggah tidak valid atau sudah kedaluwarsa. Coba unggah ulang.');
    }
    if (!file) throw new BadRequestException('File dokumen wajib diunggah');
    const name = (file.originalname || '').trim();
    if (!KNOWLEDGE_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))) {
      throw new BadRequestException('Dokumen harus PDF, DOCX, TXT, atau Markdown.');
    }
    if (file.size > KNOWLEDGE_UPLOAD_MAX_BYTES) throw new BadRequestException('Ukuran dokumen maksimal 20 MB.');

    // Akses dicek ulang saat unggah: staf bisa dinonaktifkan atau diturunkan perannya setelah tiket dibuat.
    await this.assertMinRole(claims.u, claims.w, 'editor');
    const row = await this.requireRow(claims.w);
    const folder = await this.folderInScope(row, claims.f);
    await this.assertCanStore(row, file.size);

    const result = await this.knowledge.uploadDocument(
      { buffer: file.buffer, mimeType: file.mimetype || 'application/octet-stream', name },
      folder.id,
    );
    return { document: toDocumentResponse(result.document), duplicate: result.duplicate };
  }

  // ─── Ask & usage ─────────────────────────────────────────────────────

  async ask(websiteId: string, question: string): Promise<AiAskResponseDto> {
    const [row, limits] = await Promise.all([this.requireRow(websiteId), this.ownerLimits(websiteId)]);
    // Uji Tanya memakai sumber yang sama dengan widget: dokumen + MCP data toko (§6.W) bila paket mengizinkan.
    const mcpConnectionIds = this.storeMcpConnectionIds(limits);
    const started = Date.now();
    const result = await this.knowledge.ask({
      question,
      folderIds: [row.root_folder_id],
      includeSubfolders: true,
      ...(row.settings?.system_prompt ? { systemPrompt: row.settings.system_prompt } : {}),
      ...(mcpConnectionIds?.length ? { mcpConnectionIds, context: { externalRef: websiteId } } : {}),
    });
    return {
      answer: result.answer,
      sources: result.sources.map((source) => ({
        document_id: source.documentId,
        document_name: source.documentName,
        score: source.score,
        excerpt: source.excerpt,
        cited: source.cited ?? false,
      })),
      duration_ms: Date.now() - started,
      chat_model: result.metrics.chatModel,
    };
  }

  async dailyUsage(websiteId: string, query: AiDailyUsageQueryDto) {
    const row = await this.requireRow(websiteId);
    if (!row.widget_key_id) return { items: [] };
    const items = await this.knowledge.dailyUsage(query.days ?? 30, row.widget_key_id);
    return { items: items.map((item) => ({ date: item.date, asks: item.widget })) };
  }

  // ─── Scope (D21) ─────────────────────────────────────────────────────

  /**
   * Folder milik website ini (di bawah folder root), atau 404. Folder App lain sudah 404 dari knowledge-service;
   * folder tenant WB lain dijawab sama persis, supaya keberadaannya tidak bocor.
   */
  async folderInScope(row: WebsiteAiAssistant, folderId: number, options: { allowRoot?: boolean } = {}): Promise<KnowledgeFolder> {
    const notFound = new NotFoundException(`Folder ${folderId} not found`);
    if (folderId === row.root_folder_id && options.allowRoot === false) {
      throw new BadRequestException('Folder utama Asisten AI tidak bisa diubah atau dihapus.');
    }
    let folder: KnowledgeFolder;
    try {
      folder = await this.knowledge.getFolder(folderId);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 404) throw notFound;
      throw error;
    }
    if (!isPathInRoot(folder.path, row.root_folder_path)) throw notFound;
    return folder;
  }

  async documentInScope(row: WebsiteAiAssistant, documentId: number): Promise<KnowledgeDocument> {
    const notFound = new NotFoundException(`Document ${documentId} not found`);
    let document: KnowledgeDocument;
    try {
      document = await this.knowledge.getDocument(documentId);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 404) throw notFound;
      throw error;
    }
    try {
      await this.folderInScope(row, document.folderId);
    } catch (error) {
      if (error instanceof NotFoundException) throw notFound;
      throw error;
    }
    return document;
  }

  // ─── Internals ───────────────────────────────────────────────────────

  /** Baris Asisten AI website; dibuat (folder root) bila belum ada. */
  async ensureInitialized(website: Website): Promise<WebsiteAiAssistant> {
    this.assertConfigured();
    const existing = await this.assistantRepo.findOne({ where: { website_id: website.id } });
    if (existing) return existing;

    const root = await this.createOrRecoverRoot(website.id);
    const row = this.assistantRepo.create({
      website_id: website.id,
      root_folder_id: root.id,
      root_folder_path: root.path,
      widget_key_id: null,
      widget_public_key: null,
      is_enabled: false,
      settings: {},
    });
    return this.assistantRepo.save(row);
  }

  /** Folder root baru; bila sudah ada (percobaan sebelumnya gagal setelah membuat folder), pakai yang itu. */
  private async createOrRecoverRoot(websiteId: string): Promise<KnowledgeFolder> {
    const name = rootFolderName(websiteId);
    try {
      return await this.knowledge.createFolder(name, null);
    } catch (error) {
      if (!(error instanceof HttpException) || error.getStatus() !== 409) throw error;
      const existing = (await this.knowledge.listRootFolders()).find((folder) => folder.name === name);
      if (!existing) throw new ConflictException('Folder Asisten AI tidak bisa disiapkan. Coba lagi.');
      return existing;
    }
  }

  private widgetInput(
    website: Website,
    row: WebsiteAiAssistant,
    limits: EffectivePlanLimits,
    isActive: boolean,
  ): KnowledgeWidgetKeyInput {
    const settings = settingsResponse(row.settings ?? {}, website);
    return {
      name: `Website ${website.slug}`.slice(0, 100),
      externalRef: website.id,
      folderIds: [row.root_folder_id],
      includeSubfolders: true,
      allowedOrigins: this.originsFor(website),
      dailyQuota: limits.maxAiAsksPerDay,
      rateLimitPerMinute: limits.aiRateLimitPerMinute,
      language: 'id',
      systemPrompt: settings.system_prompt,
      welcomeMessage: settings.welcome_message,
      suggestedQuestions: settings.suggested_questions,
      fallbackMessage: settings.fallback_message,
      theme: {
        title: settings.title,
        primaryColor: settings.primary_color,
        position: settings.position,
      },
      isActive: isActive && limits.aiAssistantAllowed,
      showSources: settings.show_sources,
      ...(this.storeMcpConnectionIds(limits) ? { mcpConnectionIds: this.storeMcpConnectionIds(limits) } : {}),
    };
  }

  /**
   * MCP data toko (§6.W): koneksi platform ikut ke widget bila paket mengizinkan Asisten AI. `undefined` = MCP toko
   * tidak dikonfigurasi, field tidak dikirim (aman untuk knowledge-service sebelum §6.B).
   */
  private storeMcpConnectionIds(limits: Pick<EffectivePlanLimits, 'aiAssistantAllowed'>): number[] | undefined {
    const connectionId = storeMcpConfig(this.config).connectionId;
    if (!connectionId) return undefined;
    return limits.aiAssistantAllowed ? [connectionId] : [];
  }

  private originsFor(website: Website): string[] {
    return widgetOrigins(
      website,
      this.config.get<string>('PLATFORM_HOST') || 'sites.bagdja.com',
      parseExtraOrigins(this.config.get<string>('KNOWLEDGE_WIDGET_EXTRA_ORIGINS')),
    );
  }

  async assertCanStore(row: WebsiteAiAssistant, addBytes: number, options: { newDocument?: boolean } = {}): Promise<void> {
    const [limits, usage] = await Promise.all([this.ownerLimits(row.website_id), this.knowledge.usage(row.root_folder_id)]);
    const folder = usage.folder ?? { documentCount: 0, storageBytes: 0 };
    if (options.newDocument !== false && folder.documentCount >= limits.maxKnowledgeDocuments) {
      throw new ForbiddenException(
        `Batas dokumen Asisten AI di paket Anda tercapai (${folder.documentCount}/${limits.maxKnowledgeDocuments}). Silakan upgrade paket.`,
      );
    }
    if (folder.storageBytes + addBytes > limits.maxKnowledgeStorageMb * MB) {
      throw new ForbiddenException(
        `Batas penyimpanan Asisten AI di paket Anda tercapai (${limits.maxKnowledgeStorageMb} MB). Silakan upgrade paket.`,
      );
    }
  }

  /** Batas paket milik owner website (langganan melekat ke akun owner). */
  private async ownerLimits(websiteId: string): Promise<EffectivePlanLimits> {
    const owner = await this.staffRepo.findOne({ where: { website_id: websiteId, role: 'owner', is_active: true } });
    if (!owner) return FREE_PLAN_LIMITS;
    return this.planLimits.getEffectivePlanLimits(owner.user_id);
  }

  private async assertMinRole(userId: string, websiteId: string, minRole: 'editor'): Promise<void> {
    const staff = await this.staffRepo.findOne({ where: { website_id: websiteId, user_id: userId, is_active: true } });
    if (!staff || (ROLE_RANK[staff.role] ?? -1) < ROLE_RANK[minRole]) {
      throw new ForbiddenException('You do not have access to this website');
    }
  }

  private async requireRow(websiteId: string): Promise<WebsiteAiAssistant> {
    this.assertConfigured();
    const row = await this.assistantRepo.findOne({ where: { website_id: websiteId } });
    if (!row) throw new NotFoundException('Asisten AI belum disiapkan untuk website ini.');
    return row;
  }

  async findWebsite(websiteId: string): Promise<Website> {
    const website = await this.websiteRepo.findOne({ where: { id: websiteId } });
    if (!website) throw new NotFoundException('Website not found');
    return website;
  }

  private assertConfigured(): void {
    if (!this.knowledge.isConfigured()) {
      throw new ServiceUnavailableException('Asisten AI belum tersedia di server ini.');
    }
  }

  private ticketSecret(): string {
    const secret = uploadTicketSecret({
      UPLOAD_TICKET_SECRET: this.config.get<string>('UPLOAD_TICKET_SECRET'),
      CLIENT_APP_SECRET: this.config.get<string>('CLIENT_APP_SECRET'),
    });
    if (!secret) throw new ServiceUnavailableException('Unggah dokumen belum dikonfigurasi (secret tiket).');
    return secret;
  }
}

/** Kuota, origin, atau koneksi MCP toko widget key berbeda dari yang seharusnya (paket owner + origin website saat ini). */
export function widgetOutOfSync(
  widget: Pick<KnowledgeWidgetKey, 'dailyQuota' | 'rateLimitPerMinute' | 'allowedOrigins' | 'mcpConnectionIds'>,
  limits: Pick<EffectivePlanLimits, 'maxAiAsksPerDay' | 'aiRateLimitPerMinute'>,
  origins: string[],
  mcpConnectionIds?: number[],
): boolean {
  if (widget.dailyQuota !== limits.maxAiAsksPerDay || widget.rateLimitPerMinute !== limits.aiRateLimitPerMinute) return true;
  if (mcpConnectionIds && sortedKey(widget.mcpConnectionIds ?? []) !== sortedKey(mcpConnectionIds)) return true;
  return sortedKey(widget.allowedOrigins) !== sortedKey(origins);
}

function sortedKey(values: Array<string | number>): string {
  return values.map(String).sort().join(' ');
}

/** Pengaturan tersimpan + nilai bawaan (judul = nama website). */
export function settingsResponse(settings: AiAssistantSettings, website: Pick<Website, 'name'>): AiAssistantSettingsResponseDto {
  return {
    title: settings.title ?? (website.name ? website.name.slice(0, 60) : null),
    welcome_message: settings.welcome_message ?? null,
    suggested_questions: settings.suggested_questions ?? [],
    system_prompt: settings.system_prompt ?? null,
    fallback_message: settings.fallback_message ?? null,
    primary_color: settings.primary_color ?? null,
    position: settings.position ?? 'bottom-right',
    show_sources: settings.show_sources ?? true,
  };
}

/** Field tidak dikirim = tetap; null/string kosong = kosongkan. */
export function mergeSettings(current: AiAssistantSettings, dto: UpdateAiAssistantSettingsDto): AiAssistantSettings {
  const next: AiAssistantSettings = { ...current };
  const text = (value: string | null | undefined): string | null => (value?.trim() ? value.trim() : null);
  if (dto.title !== undefined) next.title = text(dto.title);
  if (dto.welcome_message !== undefined) next.welcome_message = text(dto.welcome_message);
  if (dto.system_prompt !== undefined) next.system_prompt = text(dto.system_prompt);
  if (dto.fallback_message !== undefined) next.fallback_message = text(dto.fallback_message);
  if (dto.primary_color !== undefined) next.primary_color = dto.primary_color || null;
  if (dto.position !== undefined) next.position = dto.position;
  if (dto.show_sources !== undefined) next.show_sources = dto.show_sources;
  if (dto.suggested_questions !== undefined) {
    next.suggested_questions = dto.suggested_questions.map((q) => q.trim()).filter(Boolean);
  }
  return next;
}

function toFolderNode(node: KnowledgeFolderTreeNode, rootId: number): AiFolderNodeDto {
  return {
    id: node.id,
    parent_id: node.parentId === rootId ? null : node.parentId,
    name: node.name,
    document_count: node.documentCount,
    children: node.children.map((child) => toFolderNode(child, rootId)),
  };
}

function toFolderResponse(folder: KnowledgeFolder, rootId: number): AiFolderResponseDto {
  return {
    id: folder.id,
    parent_id: folder.parentId === rootId ? null : folder.parentId,
    name: folder.name,
    document_count: folder.documentCount,
  };
}

export function toDocumentResponse(document: KnowledgeDocument): AiDocumentResponseDto {
  return {
    id: document.id,
    folder_id: document.folderId,
    name: document.name,
    mime_type: document.mimeType,
    size_bytes: document.sizeBytes,
    status: document.status,
    error_message: document.errorMessage,
    chunk_count: document.chunkCount,
    indexed_at: document.indexedAt,
    created_at: document.createdAt,
    updated_at: document.updatedAt,
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
