import { createHash } from 'crypto';

import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import type { KnowledgeServiceClient } from '../../../common/knowledge-service/knowledge-service.client';
import type { WebsiteAiAssistantSync } from '../../../entities';
import type { AiAssistantService } from '../ai-assistant.service';

import { buildFaqsMarkdown } from './knowledge-markdown';
import { AUTO_FOLDER_NAME, KnowledgeSyncService } from './knowledge-sync.service';

const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';
const ROOT = { website_id: WEBSITE_ID, root_folder_id: 7, root_folder_path: '/7/' };
const WEBSITE = {
  id: WEBSITE_ID,
  name: 'Kopi Senja',
  slug: 'kopisenja',
  tagline: null,
  description: null,
  domain: null,
  domain_verified_at: null,
  whatsapp: null,
  phone: null,
  email: null,
  social_links: {},
  opening_hours: {},
};
const FAQ = { question: 'Buka Minggu?', answer: 'Ya.', category: null, is_active: true, is_public: true };

function repo<T extends object>(overrides: Partial<Record<keyof Repository<T>, jest.Mock>> = {}) {
  return {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    save: jest.fn(async (value: unknown) => value),
    create: jest.fn((value: unknown) => value),
    delete: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function setup(options: { faqs?: unknown[]; syncRow?: Partial<WebsiteAiAssistantSync> | null; documentInScope?: jest.Mock } = {}) {
  const syncRepo = repo({ findOne: jest.fn().mockResolvedValue(options.syncRow ?? null) });
  const faqRepo = repo({ find: jest.fn().mockResolvedValue(options.faqs ?? [FAQ]) });
  const assistant = {
    findWebsite: jest.fn().mockResolvedValue(WEBSITE),
    ensureInitialized: jest.fn().mockResolvedValue(ROOT),
    documentInScope: options.documentInScope ?? jest.fn().mockRejectedValue(new NotFoundException()),
    assertCanStore: jest.fn().mockResolvedValue(undefined),
  };
  const knowledge = {
    folderTree: jest.fn().mockResolvedValue([{ id: 7, children: [] }]),
    createFolder: jest.fn().mockResolvedValue({ id: 9 }),
    listDocuments: jest.fn().mockResolvedValue({ items: [] }),
    uploadDocument: jest.fn().mockResolvedValue({ document: { id: 41, folderId: 9, name: 'faq.md' }, duplicate: false }),
    replaceDocumentFile: jest.fn().mockResolvedValue({ id: 40, folderId: 9, name: 'faq.md' }),
    deleteDocument: jest.fn().mockResolvedValue(undefined),
  };
  const other = () => repo();
  const service = new KnowledgeSyncService(
    syncRepo as never,
    other() as never,
    faqRepo as never,
    other() as never,
    other() as never,
    other() as never,
    other() as never,
    other() as never,
    other() as never,
    other() as never,
    other() as never,
    assistant as unknown as AiAssistantService,
    knowledge as unknown as KnowledgeServiceClient,
  );
  return { service, syncRepo, assistant, knowledge };
}

function faqHash(): string {
  const body = buildFaqsMarkdown({ ...WEBSITE, domain: null }, [{ question: FAQ.question, answer: FAQ.answer, category: null }]).body;
  return createHash('sha256').update(body).digest('hex');
}

describe('KnowledgeSyncService.sync', () => {
  it('creates the Otomatis folder and uploads a new Markdown document the first time', async () => {
    const { service, knowledge, syncRepo, assistant } = setup();
    const result = await service.sync(WEBSITE_ID, 'faqs', 'user-1');

    expect(knowledge.createFolder).toHaveBeenCalledWith(AUTO_FOLDER_NAME, 7);
    expect(assistant.assertCanStore).toHaveBeenCalledWith(ROOT, expect.any(Number));
    const [file, folderId] = knowledge.uploadDocument.mock.calls[0];
    expect(folderId).toBe(9);
    expect(file.name).toBe('faq.md');
    expect(file.mimeType).toBe('text/markdown');
    expect(file.buffer.toString('utf8')).toContain('### Buka Minggu?');
    expect(syncRepo.save).toHaveBeenCalledWith(expect.objectContaining({ module: 'faqs', document_id: 41, item_count: 1, synced_by: 'user-1' }));
    expect(result).toMatchObject({ status: 'created', document_id: 41, document_name: 'faq.md', item_count: 1 });
  });

  it('replaces the existing document (same id) when the content changed', async () => {
    const { service, knowledge, assistant } = setup({
      syncRow: { module: 'faqs', document_id: 40, content_hash: 'old', document_name: 'faq.md' },
      documentInScope: jest.fn().mockResolvedValue({ id: 40, folderId: 9, name: 'faq.md', sizeBytes: 10 }),
    });
    const result = await service.sync(WEBSITE_ID, 'faqs', null);

    expect(knowledge.replaceDocumentFile).toHaveBeenCalledWith(40, expect.objectContaining({ name: 'faq.md' }));
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
    expect(assistant.assertCanStore).toHaveBeenCalledWith(ROOT, expect.any(Number), { newDocument: false });
    expect(result.status).toBe('updated');
  });

  it('finds the document by name in Otomatis when the stored id is gone', async () => {
    const { service, knowledge } = setup();
    knowledge.folderTree.mockResolvedValue([{ id: 7, children: [{ id: 9, name: AUTO_FOLDER_NAME, children: [] }] }]);
    knowledge.listDocuments.mockResolvedValue({ items: [{ id: 55, folderId: 9, name: 'faq.md', sizeBytes: 5 }] });

    const result = await service.sync(WEBSITE_ID, 'faqs', null);

    expect(knowledge.listDocuments).toHaveBeenCalledWith(expect.objectContaining({ folderId: 9, q: 'faq.md' }));
    expect(knowledge.replaceDocumentFile).toHaveBeenCalledWith(55, expect.anything());
    expect(knowledge.createFolder).not.toHaveBeenCalled();
    expect(result.status).toBe('updated');
  });

  it('skips the upload when the content is the same as last time', async () => {
    const { service, knowledge, syncRepo } = setup({
      syncRow: { module: 'faqs', document_id: 40, content_hash: faqHash(), document_name: 'faq.md', item_count: 1, synced_at: new Date() },
      documentInScope: jest.fn().mockResolvedValue({ id: 40, folderId: 9, name: 'faq.md', sizeBytes: 10 }),
    });
    const result = await service.sync(WEBSITE_ID, 'faqs', null);

    expect(result.status).toBe('unchanged');
    expect(knowledge.replaceDocumentFile).not.toHaveBeenCalled();
    expect(knowledge.uploadDocument).not.toHaveBeenCalled();
    expect(syncRepo.save).not.toHaveBeenCalled();
  });

  it('deletes the document when the menu has no public data any more', async () => {
    const { service, knowledge, syncRepo } = setup({
      faqs: [],
      syncRow: { module: 'faqs', document_id: 40, content_hash: 'x', document_name: 'faq.md' },
      documentInScope: jest.fn().mockResolvedValue({ id: 40, folderId: 9, name: 'faq.md', sizeBytes: 10 }),
    });
    const result = await service.sync(WEBSITE_ID, 'faqs', null);

    expect(knowledge.deleteDocument).toHaveBeenCalledWith(40);
    expect(syncRepo.delete).toHaveBeenCalledWith({ website_id: WEBSITE_ID, module: 'faqs' });
    expect(result).toMatchObject({ status: 'removed', document_id: null });
  });

  it('refuses an empty menu that was never sent', async () => {
    const { service } = setup({ faqs: [] });
    await expect(service.sync(WEBSITE_ID, 'faqs', null)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists every module, including ones never sent', async () => {
    const { service, syncRepo } = setup();
    syncRepo.find.mockResolvedValue([
      { module: 'faqs', document_id: 40, document_name: 'faq.md', item_count: 3, synced_at: new Date('2026-12-13T00:00:00Z') },
    ]);
    const { items } = await service.list(WEBSITE_ID);
    expect(items).toHaveLength(6);
    expect(items.find((item) => item.module === 'faqs')).toEqual({
      module: 'faqs',
      document_name: 'faq.md',
      document_id: 40,
      item_count: 3,
      synced_at: '2026-12-13T00:00:00.000Z',
    });
    expect(items.find((item) => item.module === 'products')).toMatchObject({ document_id: null, synced_at: null });
  });
});
