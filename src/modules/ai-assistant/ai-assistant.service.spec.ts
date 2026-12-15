import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';

import { KnowledgeServiceClient } from '../../common/knowledge-service/knowledge-service.client';
import type { KnowledgeDocument, KnowledgeFolder } from '../../common/knowledge-service/knowledge-service.types';
import { TenantStaff, Website, WebsiteAiAssistant } from '../../entities';
import { FREE_PLAN_LIMITS, PlanLimitService, type EffectivePlanLimits } from '../subscriptions/plan-limit.service';
import { createUploadTicket } from '../uploads/upload-ticket';

import { AiAssistantService, mergeSettings, settingsResponse, widgetOutOfSync } from './ai-assistant.service';

const SECRET = 'test-upload-ticket-secret';
const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';

const folder = (id: number, path: string, parentId: number | null = null): KnowledgeFolder => ({
  id,
  parentId,
  name: `f${id}`,
  path,
  documentCount: 0,
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
});

const document = (id: number, folderId: number): KnowledgeDocument => ({
  id,
  folderId,
  name: `doc-${id}.pdf`,
  mimeType: 'application/pdf',
  sizeBytes: 1000,
  status: 'ready',
  errorMessage: null,
  embedModel: 'embed',
  chunkCount: 3,
  indexedAt: null,
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
});

/** Folder root website uji = 7 (`/7/`); 12 = subfolder miliknya; 99 = root website tenant lain. */
const FOLDERS: Record<number, KnowledgeFolder> = {
  7: folder(7, '/7/'),
  12: folder(12, '/7/12/', 7),
  99: folder(99, '/99/'),
  100: folder(100, '/99/100/', 99),
};

const website = (overrides: Partial<Website> = {}): Website =>
  ({
    id: WEBSITE_ID,
    name: 'Toko Kopi',
    slug: 'tokokopi',
    domain: 'tokokopi.com',
    domain_verified_at: new Date('2026-12-01T00:00:00Z'),
    business_profile: 'store',
    enabled_modules: ['catalog', 'ai_assistant'],
    ...overrides,
  }) as unknown as Website;

const assistantRow = (overrides: Partial<WebsiteAiAssistant> = {}): WebsiteAiAssistant =>
  ({
    website_id: WEBSITE_ID,
    root_folder_id: 7,
    root_folder_path: '/7/',
    widget_key_id: 5,
    widget_public_key: 'bkw_public',
    is_enabled: true,
    settings: {},
    ...overrides,
  }) as WebsiteAiAssistant;

function notFound(): Error {
  return new NotFoundException('not found');
}

function setup(
  options: { row?: WebsiteAiAssistant | null; limits?: Partial<EffectivePlanLimits>; staffRole?: string | null; env?: Record<string, string> } = {},
) {
  const row = options.row === undefined ? assistantRow() : options.row;
  const assistantRepo = {
    findOne: jest.fn().mockResolvedValue(row),
    create: jest.fn((input: Partial<WebsiteAiAssistant>) => input),
    save: jest.fn(async (input: WebsiteAiAssistant) => input),
  };
  const websiteRepo = { findOne: jest.fn().mockResolvedValue(website()) };
  const staffRole = options.staffRole === undefined ? 'editor' : options.staffRole;
  const staffRepo = {
    findOne: jest.fn(async ({ where }: { where: { role?: string; user_id?: string } }) => {
      if (where.role === 'owner') return { user_id: 'owner-1', role: 'owner' };
      return staffRole ? { user_id: where.user_id, role: staffRole } : null;
    }),
  };
  const knowledge = {
    isConfigured: jest.fn().mockReturnValue(true),
    widgetScriptUrl: jest.fn().mockReturnValue('https://knowledge.bagdja.com/widget.js'),
    getFolder: jest.fn(async (id: number) => {
      if (!FOLDERS[id]) throw notFound();
      return FOLDERS[id];
    }),
    getDocument: jest.fn(async (id: number) => {
      if (id === 1) return document(1, 12);
      if (id === 2) return document(2, 100);
      throw notFound();
    }),
    createFolder: jest.fn(async (name: string, parentId: number | null) => ({ ...folder(13, '/7/13/', parentId), name })),
    listRootFolders: jest.fn().mockResolvedValue([]),
    folderTree: jest.fn().mockResolvedValue([]),
    updateFolder: jest.fn(async (id: number) => FOLDERS[id]),
    deleteFolder: jest.fn().mockResolvedValue({ success: true, deletedFolders: 1, deletedDocuments: 0 }),
    listDocuments: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }),
    updateDocument: jest.fn(async (id: number) => document(id, 12)),
    reindexDocument: jest.fn(),
    documentDownloadUrl: jest.fn(),
    deleteDocument: jest.fn().mockResolvedValue(undefined),
    uploadDocument: jest.fn(async () => ({ document: document(3, 12), duplicate: false })),
    usage: jest.fn().mockResolvedValue({ folder: { folderId: 7, documentCount: 2, storageBytes: 1024 } }),
    ask: jest.fn(),
    dailyUsage: jest.fn().mockResolvedValue([]),
    createWidgetKey: jest.fn().mockResolvedValue({ id: 5, publicKey: 'bkw_new' }),
    getWidgetKey: jest.fn(),
    updateWidgetKey: jest.fn().mockResolvedValue({}),
    deleteWidgetKey: jest.fn().mockResolvedValue(undefined),
  };
  const planLimits = {
    getEffectivePlanLimits: jest.fn().mockResolvedValue({ ...FREE_PLAN_LIMITS, ...options.limits }),
  };
  const env: Record<string, string> = { PLATFORM_HOST: 'sites.bagdja.com', UPLOAD_TICKET_SECRET: SECRET, ...options.env };
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;

  const service = new AiAssistantService(
    assistantRepo as unknown as Repository<WebsiteAiAssistant>,
    websiteRepo as unknown as Repository<Website>,
    staffRepo as unknown as Repository<TenantStaff>,
    knowledge as unknown as KnowledgeServiceClient,
    planLimits as unknown as PlanLimitService,
    config,
  );
  return { service, assistantRepo, websiteRepo, staffRepo, knowledge, planLimits };
}

const file = (overrides: Partial<Express.Multer.File> = {}): Express.Multer.File =>
  ({
    originalname: 'menu.pdf',
    mimetype: 'application/pdf',
    size: 2048,
    buffer: Buffer.from('pdf'),
    ...overrides,
  }) as Express.Multer.File;

const ticket = (claims: { p?: string; f?: number; w?: string; u?: string } = {}) =>
  createUploadTicket({ w: WEBSITE_ID, u: 'user-1', p: 'knowledge', f: 12, ...claims }, SECRET).ticket;

describe('AiAssistantService scope (D21)', () => {
  it('accepts a folder under the website root', async () => {
    const { service } = setup();
    await expect(service.folderInScope(assistantRow(), 12)).resolves.toMatchObject({ id: 12 });
  });

  it.each([99, 100])('answers 404 for folder %s of another tenant', async (folderId) => {
    const { service } = setup();
    await expect(service.folderInScope(assistantRow(), folderId)).rejects.toThrow(NotFoundException);
  });

  it('answers 404 for a folder unknown to the knowledge App', async () => {
    const { service } = setup();
    await expect(service.folderInScope(assistantRow(), 4242)).rejects.toThrow(NotFoundException);
  });

  it('refuses to rename or delete the root folder', async () => {
    const { service, knowledge } = setup();
    await expect(service.updateFolder(WEBSITE_ID, 7, { name: 'x' })).rejects.toThrow(BadRequestException);
    await expect(service.deleteFolder(WEBSITE_ID, 7, true)).rejects.toThrow(BadRequestException);
    expect(knowledge.updateFolder).not.toHaveBeenCalled();
    expect(knowledge.deleteFolder).not.toHaveBeenCalled();
  });

  it('answers 404 for a document stored in another tenant folder, without touching it', async () => {
    const { service, knowledge } = setup();
    await expect(service.deleteDocument(WEBSITE_ID, 2)).rejects.toThrow(NotFoundException);
    await expect(service.documentDownloadUrl(WEBSITE_ID, 2)).rejects.toThrow(NotFoundException);
    expect(knowledge.deleteDocument).not.toHaveBeenCalled();
    expect(knowledge.documentDownloadUrl).not.toHaveBeenCalled();
  });

  it('refuses to move an own document into another tenant folder', async () => {
    const { service, knowledge } = setup();
    await expect(service.updateDocument(WEBSITE_ID, 1, { folder_id: 100 })).rejects.toThrow(NotFoundException);
    expect(knowledge.updateDocument).not.toHaveBeenCalled();
  });

  it('refuses to move an own folder under another tenant folder', async () => {
    const { service, knowledge } = setup();
    await expect(service.updateFolder(WEBSITE_ID, 12, { parent_id: 99 })).rejects.toThrow(NotFoundException);
    expect(knowledge.updateFolder).not.toHaveBeenCalled();
  });

  it('moving a folder to parent_id null puts it directly under the root', async () => {
    const { service, knowledge } = setup();
    await service.updateFolder(WEBSITE_ID, 12, { parent_id: null });
    expect(knowledge.updateFolder).toHaveBeenCalledWith(12, { parentId: 7 });
  });

  it('lists documents of the root folder by default and asks only within the root subtree', async () => {
    const { service, knowledge } = setup();
    knowledge.ask.mockResolvedValue({ answer: 'ok', sources: [], metrics: { chatModel: 'm' } });
    await service.listDocuments(WEBSITE_ID, {});
    await service.ask(WEBSITE_ID, 'Jam buka?');
    expect(knowledge.listDocuments).toHaveBeenCalledWith(expect.objectContaining({ folderId: 7 }));
    expect(knowledge.ask).toHaveBeenCalledWith(expect.objectContaining({ folderIds: [7], includeSubfolders: true }));
  });

  it('asks without live tools while the store MCP is not configured', async () => {
    const { service, knowledge } = setup();
    knowledge.ask.mockResolvedValue({ answer: 'ok', sources: [], metrics: { chatModel: 'm' } });
    await service.ask(WEBSITE_ID, 'Ongkir ke Coblong?');
    expect(knowledge.ask.mock.calls[0][0]).not.toHaveProperty('mcpConnectionIds');
    expect(knowledge.ask.mock.calls[0][0]).not.toHaveProperty('context');
  });

  it('asks with the store MCP scoped to this website when configured (§6.W)', async () => {
    const { service, knowledge } = setup({ env: { AI_STORE_MCP_CONNECTION_ID: '2' } });
    knowledge.ask.mockResolvedValue({ answer: 'ok', sources: [], metrics: { chatModel: 'm' } });
    await service.ask(WEBSITE_ID, 'Ongkir ke Coblong?');
    expect(knowledge.ask).toHaveBeenCalledWith(
      expect.objectContaining({ mcpConnectionIds: [2], context: { externalRef: WEBSITE_ID } }),
    );
  });

  it('asks without the store MCP when the owner plan excludes the AI assistant', async () => {
    const { service, knowledge } = setup({ env: { AI_STORE_MCP_CONNECTION_ID: '2' }, limits: { aiAssistantAllowed: false } });
    knowledge.ask.mockResolvedValue({ answer: 'ok', sources: [], metrics: { chatModel: 'm' } });
    await service.ask(WEBSITE_ID, 'Ongkir ke Coblong?');
    expect(knowledge.ask.mock.calls[0][0]).not.toHaveProperty('mcpConnectionIds');
  });

  it('answers 404 when the assistant was never initialized', async () => {
    const { service } = setup({ row: null });
    await expect(service.folderTree(WEBSITE_ID)).rejects.toThrow(NotFoundException);
  });
});

describe('AiAssistantService.enable', () => {
  it('refuses when the owner plan excludes the AI assistant', async () => {
    const { service, knowledge } = setup({ row: null, limits: { aiAssistantAllowed: false } });
    await expect(service.enable(WEBSITE_ID)).rejects.toThrow(ForbiddenException);
    expect(knowledge.createFolder).not.toHaveBeenCalled();
  });

  it('creates the root folder and a widget key bound to exact origins and plan quotas', async () => {
    const { service, knowledge, assistantRepo } = setup({ row: null });
    knowledge.createFolder.mockResolvedValue({ ...folder(7, '/7/'), name: `website-${WEBSITE_ID}` });
    await service.enable(WEBSITE_ID);

    expect(knowledge.createFolder).toHaveBeenCalledWith(`website-${WEBSITE_ID}`, null);
    expect(knowledge.createWidgetKey).toHaveBeenCalledWith(
      expect.objectContaining({
        externalRef: WEBSITE_ID,
        folderIds: [7],
        includeSubfolders: true,
        allowedOrigins: ['https://tokokopi.sites.bagdja.com', 'https://tokokopi.com'],
        dailyQuota: FREE_PLAN_LIMITS.maxAiAsksPerDay,
        rateLimitPerMinute: FREE_PLAN_LIMITS.aiRateLimitPerMinute,
        isActive: true,
      }),
    );
    expect(assistantRepo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ root_folder_path: '/7/', widget_key_id: 5, widget_public_key: 'bkw_new', is_enabled: true }),
    );
  });

  it('does not send mcpConnectionIds while the store MCP is not configured', async () => {
    const { service, knowledge } = setup({ row: null });
    knowledge.createFolder.mockResolvedValue({ ...folder(7, '/7/'), name: `website-${WEBSITE_ID}` });
    await service.enable(WEBSITE_ID);
    expect(knowledge.createWidgetKey.mock.calls[0][0]).not.toHaveProperty('mcpConnectionIds');
  });

  it('attaches the platform store MCP connection when configured (§6.W)', async () => {
    const { service, knowledge } = setup({ row: null, env: { AI_STORE_MCP_CONNECTION_ID: '9' } });
    knowledge.createFolder.mockResolvedValue({ ...folder(7, '/7/'), name: `website-${WEBSITE_ID}` });
    await service.enable(WEBSITE_ID);
    expect(knowledge.createWidgetKey).toHaveBeenCalledWith(expect.objectContaining({ mcpConnectionIds: [9] }));
  });

  it('reuses an existing root folder after an earlier half-finished attempt (409)', async () => {
    const { service, knowledge } = setup({ row: null });
    knowledge.createFolder.mockRejectedValue(new ConflictException('exists'));
    knowledge.listRootFolders.mockResolvedValue([{ ...folder(7, '/7/'), name: `website-${WEBSITE_ID}` }]);
    await service.enable(WEBSITE_ID);
    expect(knowledge.createWidgetKey).toHaveBeenCalledWith(expect.objectContaining({ folderIds: [7] }));
  });

  it('reactivates the existing widget key instead of creating another one', async () => {
    const { service, knowledge } = setup({ row: assistantRow({ is_enabled: false }) });
    await service.enable(WEBSITE_ID);
    expect(knowledge.createWidgetKey).not.toHaveBeenCalled();
    expect(knowledge.updateWidgetKey).toHaveBeenCalledWith(5, expect.objectContaining({ isActive: true }));
  });

  it('leaves unverified custom domains out of the allowed origins', async () => {
    const { service, websiteRepo } = setup();
    websiteRepo.findOne.mockResolvedValue(website({ domain_verified_at: null }));
    const status = await service.status(WEBSITE_ID);
    expect(status.allowed_origins).toEqual(['https://tokokopi.sites.bagdja.com']);
  });
});

describe('AiAssistantService.uploadWithTicket', () => {
  it('rejects a media upload ticket (no purpose)', async () => {
    const { service } = setup();
    const mediaTicket = createUploadTicket({ w: WEBSITE_ID, u: 'user-1' }, SECRET).ticket;
    await expect(service.uploadWithTicket(mediaTicket, file())).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a tampered ticket', async () => {
    const { service } = setup();
    await expect(service.uploadWithTicket(`${ticket()}x`, file())).rejects.toThrow(UnauthorizedException);
  });

  it('re-checks the role: a viewer cannot upload with an old ticket', async () => {
    const { service, knowledge } = setup({ staffRole: 'viewer' });
    await expect(service.uploadWithTicket(ticket(), file())).rejects.toThrow(ForbiddenException);
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
  });

  it('rejects a ticket whose folder is outside the website root', async () => {
    const { service, knowledge } = setup();
    await expect(service.uploadWithTicket(ticket({ f: 100 }), file())).rejects.toThrow(NotFoundException);
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
  });

  it('rejects unsupported file types', async () => {
    const { service } = setup();
    await expect(service.uploadWithTicket(ticket(), file({ originalname: 'run.exe' }))).rejects.toThrow(BadRequestException);
  });

  it('enforces the plan document quota per website', async () => {
    const { service, knowledge } = setup({ limits: { maxKnowledgeDocuments: 2 } });
    await expect(service.uploadWithTicket(ticket(), file())).rejects.toThrow(ForbiddenException);
    expect(knowledge.usage).toHaveBeenCalledWith(7);
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
  });

  it('enforces the plan storage quota per website', async () => {
    const { service, knowledge } = setup({ limits: { maxKnowledgeStorageMb: 1 } });
    await expect(service.uploadWithTicket(ticket(), file({ size: 1024 * 1024 }))).rejects.toThrow(ForbiddenException);
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
  });

  it('uploads into the ticket folder', async () => {
    const { service, knowledge } = setup();
    const result = await service.uploadWithTicket(ticket(), file());
    expect(knowledge.uploadDocument).toHaveBeenCalledWith(expect.objectContaining({ name: 'menu.pdf' }), 12);
    expect(result).toMatchObject({ document: { id: 3, folder_id: 12 }, duplicate: false });
  });
});

describe('AiAssistantService public widget & lifecycle hooks', () => {
  it('exposes the widget only when the module is on, enabled and the subscription is active', async () => {
    const { service } = setup();
    await expect(service.publicWidget(website(), false)).resolves.toEqual({
      widget_key: 'bkw_public',
      script_url: 'https://knowledge.bagdja.com/widget.js',
    });
    await expect(service.publicWidget(website(), true)).resolves.toBeNull();
    await expect(service.publicWidget(website({ enabled_modules: ['catalog'] }), false)).resolves.toBeNull();
  });

  it('hides a disabled widget', async () => {
    const { service } = setup({ row: assistantRow({ is_enabled: false }) });
    await expect(service.publicWidget(website(), false)).resolves.toBeNull();
  });

  it('syncWebsite never throws', async () => {
    const { service, knowledge } = setup();
    knowledge.updateWidgetKey.mockRejectedValue(new Error('down'));
    await expect(service.syncWebsite(WEBSITE_ID)).resolves.toBeUndefined();
  });

  it('cleanupWebsite removes the widget key and the whole root folder, and never throws', async () => {
    const { service, knowledge } = setup();
    await service.cleanupWebsite(assistantRow());
    expect(knowledge.deleteWidgetKey).toHaveBeenCalledWith(5);
    expect(knowledge.deleteFolder).toHaveBeenCalledWith(7, true);

    knowledge.deleteWidgetKey.mockRejectedValue(new Error('down'));
    await expect(service.cleanupWebsite(assistantRow())).resolves.toBeUndefined();
  });
});

describe('mergeSettings', () => {
  it('keeps omitted fields, clears empty ones and trims questions', () => {
    const merged = mergeSettings(
      { title: 'Lama', welcome_message: 'Halo', suggested_questions: ['a'] },
      { welcome_message: '  ', suggested_questions: [' Jam buka? ', ''] },
    );
    expect(merged).toEqual({ title: 'Lama', welcome_message: null, suggested_questions: ['Jam buka?'] });
  });

  it('stores show_sources and settingsResponse defaults it to true', () => {
    expect(mergeSettings({}, { show_sources: false })).toEqual({ show_sources: false });
    expect(settingsResponse({}, { name: 'Toko' }).show_sources).toBe(true);
    expect(settingsResponse({ show_sources: false }, { name: 'Toko' }).show_sources).toBe(false);
  });
});

describe('widgetOutOfSync', () => {
  const limits = { maxAiAsksPerDay: 30, aiRateLimitPerMinute: 10 };
  const widget = { dailyQuota: 30, rateLimitPerMinute: 10, allowedOrigins: ['https://b.com', 'https://a.sites.bagdja.com'] };

  it('is in sync when quotas match and origins match in any order', () => {
    expect(widgetOutOfSync(widget, limits, ['https://a.sites.bagdja.com', 'https://b.com'])).toBe(false);
  });

  it('detects a missing origin (e.g. KNOWLEDGE_WIDGET_EXTRA_ORIGINS added later)', () => {
    expect(widgetOutOfSync(widget, limits, ['https://a.sites.bagdja.com', 'https://b.com', 'http://localhost:5005'])).toBe(true);
  });

  it('ignores MCP connections when the store MCP is not configured', () => {
    expect(widgetOutOfSync({ ...widget, mcpConnectionIds: [4] }, limits, widget.allowedOrigins)).toBe(false);
  });

  it('detects a missing or extra store MCP connection', () => {
    expect(widgetOutOfSync(widget, limits, widget.allowedOrigins, [9])).toBe(true);
    expect(widgetOutOfSync({ ...widget, mcpConnectionIds: [9] }, limits, widget.allowedOrigins, [])).toBe(true);
    expect(widgetOutOfSync({ ...widget, mcpConnectionIds: [9] }, limits, widget.allowedOrigins, [9])).toBe(false);
  });

  it('detects a changed plan quota', () => {
    expect(widgetOutOfSync(widget, { ...limits, maxAiAsksPerDay: 300 }, ['https://a.sites.bagdja.com', 'https://b.com'])).toBe(true);
  });
});
