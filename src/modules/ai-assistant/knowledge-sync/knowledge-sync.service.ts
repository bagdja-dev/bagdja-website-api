import { createHash } from 'crypto';

import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';

import { KnowledgeServiceClient } from '../../../common/knowledge-service/knowledge-service.client';
import type { KnowledgeDocument } from '../../../common/knowledge-service/knowledge-service.types';
import {
  AI_KNOWLEDGE_SYNC_MODULES,
  FulfillmentFlow,
  Website,
  WebsiteAiAssistant,
  WebsiteAiAssistantSync,
  WebsiteFaq,
  WebsiteLanguage,
  WebsiteLocation,
  WebsitePartner,
  WebsitePortfolioCategoryTranslation,
  WebsitePortfolioProject,
  WebsitePortfolioProjectCategory,
  WebsitePortfolioProjectTranslation,
  WebsiteProduct,
  type AiKnowledgeSyncModule,
} from '../../../entities';
import { AiAssistantService, KNOWLEDGE_UPLOAD_MAX_BYTES } from '../ai-assistant.service';
import { childrenOfRoot } from '../ai-assistant-scope';
import type {
  AiKnowledgeSyncItemDto,
  AiKnowledgeSyncResultDto,
} from '../dto/ai-assistant-response.dto';

import {
  buildCompanyProfileMarkdown,
  buildFaqsMarkdown,
  buildFlowsMarkdown,
  buildLocationsMarkdown,
  buildPortfolioMarkdown,
  buildProductsMarkdown,
  KNOWLEDGE_SYNC_FILES,
  withSyncDate,
  type GeneratedKnowledgeDocument,
  type KnowledgeWebsiteInput,
} from './knowledge-markdown';

/** Folder di bawah root website tempat dokumen hasil sinkron disimpan. */
export const AUTO_FOLDER_NAME = 'Otomatis';
const MARKDOWN_MIME = 'text/markdown';

/**
 * Tombol "Kirim ke Asisten AI" di daftar Studio (Fase 2.5b): data master publik satu modul → satu dokumen Markdown
 * di folder `Otomatis`. Dokumen yang sudah ada diganti isinya (id tetap), bukan dibuat baru; isi yang sama dilewati.
 */
@Injectable()
export class KnowledgeSyncService {
  constructor(
    @InjectRepository(WebsiteAiAssistantSync)
    private readonly syncRepo: Repository<WebsiteAiAssistantSync>,
    @InjectRepository(WebsiteProduct) private readonly productRepo: Repository<WebsiteProduct>,
    @InjectRepository(WebsiteFaq) private readonly faqRepo: Repository<WebsiteFaq>,
    @InjectRepository(FulfillmentFlow) private readonly flowRepo: Repository<FulfillmentFlow>,
    @InjectRepository(WebsiteLocation) private readonly locationRepo: Repository<WebsiteLocation>,
    @InjectRepository(WebsitePortfolioProject)
    private readonly portfolioRepo: Repository<WebsitePortfolioProject>,
    @InjectRepository(WebsitePortfolioProjectTranslation)
    private readonly portfolioTranslationRepo: Repository<WebsitePortfolioProjectTranslation>,
    @InjectRepository(WebsitePortfolioProjectCategory)
    private readonly portfolioAssignmentRepo: Repository<WebsitePortfolioProjectCategory>,
    @InjectRepository(WebsitePortfolioCategoryTranslation)
    private readonly portfolioCategoryTranslationRepo: Repository<WebsitePortfolioCategoryTranslation>,
    @InjectRepository(WebsitePartner) private readonly partnerRepo: Repository<WebsitePartner>,
    @InjectRepository(WebsiteLanguage) private readonly languageRepo: Repository<WebsiteLanguage>,
    private readonly assistant: AiAssistantService,
    private readonly knowledge: KnowledgeServiceClient,
  ) {}

  /** Status kirim terakhir semua modul (modul yang belum pernah dikirim: synced_at null). */
  async list(websiteId: string): Promise<{ items: AiKnowledgeSyncItemDto[] }> {
    await this.assistant.findWebsite(websiteId);
    const rows = await this.syncRepo.find({ where: { website_id: websiteId } });
    const byModule = new Map(rows.map((row) => [row.module, row]));
    return {
      items: AI_KNOWLEDGE_SYNC_MODULES.map((module) =>
        toItem(module, byModule.get(module) ?? null),
      ),
    };
  }

  async sync(
    websiteId: string,
    module: AiKnowledgeSyncModule,
    userId: string | null,
  ): Promise<AiKnowledgeSyncResultDto> {
    if (!AI_KNOWLEDGE_SYNC_MODULES.includes(module))
      throw new NotFoundException(`Unknown module ${module}`);
    const website = await this.assistant.findWebsite(websiteId);
    const row = await this.assistant.ensureInitialized(website);
    const generated = await this.generate(website, module);
    const existing = await this.syncRepo.findOne({ where: { website_id: websiteId, module } });
    const current = await this.findCurrentDocument(row, generated.fileName, existing);

    if (generated.itemCount === 0) {
      // Semua item dinonaktifkan/dihapus: dokumen lama jangan terus menjawab dengan data basi.
      if (current) await this.knowledge.deleteDocument(current.id);
      if (existing) await this.syncRepo.delete({ website_id: websiteId, module });
      if (!current && !existing) {
        throw new BadRequestException(
          'Belum ada data publik di menu ini untuk dikirim ke Asisten AI.',
        );
      }
      return { ...toItem(module, null), status: 'removed' };
    }

    const hash = createHash('sha256').update(generated.body).digest('hex');
    if (
      current &&
      existing &&
      existing.content_hash === hash &&
      existing.document_id === current.id
    ) {
      return { ...toItem(module, existing), status: 'unchanged' };
    }

    const now = new Date();
    const buffer = Buffer.from(withSyncDate(generated.body, now), 'utf8');
    if (buffer.length > KNOWLEDGE_UPLOAD_MAX_BYTES) {
      throw new BadRequestException(
        'Data di menu ini terlalu besar untuk satu dokumen Asisten AI (maks. 20 MB).',
      );
    }
    const file = { buffer, mimeType: MARKDOWN_MIME, name: generated.fileName };

    let document: KnowledgeDocument;
    let status: AiKnowledgeSyncResultDto['status'];
    if (current) {
      await this.assistant.assertCanStore(row, Math.max(0, buffer.length - current.sizeBytes), {
        newDocument: false,
      });
      document = await this.knowledge.replaceDocumentFile(current.id, file);
      status = 'updated';
    } else {
      await this.assistant.assertCanStore(row, buffer.length);
      const folderId = (await this.autoFolder(row)) as number;
      document = (await this.knowledge.uploadDocument(file, folderId)).document;
      status = 'created';
    }

    const saved = await this.syncRepo.save(
      this.syncRepo.create({
        website_id: websiteId,
        module,
        document_id: document.id,
        document_name: generated.fileName,
        content_hash: hash,
        item_count: generated.itemCount,
        synced_at: now,
        synced_by: userId,
      }),
    );
    return { ...toItem(module, saved), status };
  }

  // ─── Dokumen & folder ────────────────────────────────────────────────

  /**
   * Dokumen yang sudah ada untuk modul ini: id tersimpan (bila masih ada dan milik website ini), lalu nama file di
   * folder `Otomatis` (baris sinkron hilang atau dokumen dibuat ulang manual).
   */
  private async findCurrentDocument(
    row: WebsiteAiAssistant,
    fileName: string,
    existing: WebsiteAiAssistantSync | null,
  ): Promise<KnowledgeDocument | null> {
    if (existing) {
      try {
        return await this.assistant.documentInScope(row, existing.document_id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    const folderId = await this.autoFolder(row, { create: false });
    if (folderId === null) return null;
    const list = await this.knowledge.listDocuments({ folderId, q: fileName, pageSize: 50 });
    return (
      list.items.find((document) => document.name === fileName && document.folderId === folderId) ??
      null
    );
  }

  /** Id folder `Otomatis` di bawah root website; dibuat bila belum ada (kecuali `create: false`). */
  private async autoFolder(
    row: WebsiteAiAssistant,
    options: { create?: boolean } = {},
  ): Promise<number | null> {
    const find = async (): Promise<number | null> =>
      childrenOfRoot(await this.knowledge.folderTree(row.root_folder_id), row.root_folder_id).find(
        (node) => node.name === AUTO_FOLDER_NAME,
      )?.id ?? null;
    const found = await find();
    if (found !== null || options.create === false) return found;
    try {
      return (await this.knowledge.createFolder(AUTO_FOLDER_NAME, row.root_folder_id)).id;
    } catch (error) {
      // Dua kiriman bersamaan: folder sudah dibuat oleh yang lain.
      if (!(error instanceof HttpException) || error.getStatus() !== 409) throw error;
      const raced = await find();
      if (raced === null)
        throw new ConflictException('Folder Otomatis tidak bisa disiapkan. Coba lagi.');
      return raced;
    }
  }

  // ─── Data → Markdown (hanya data publik, bahasa utama) ───────────────

  private async generate(
    website: Website,
    module: AiKnowledgeSyncModule,
  ): Promise<GeneratedKnowledgeDocument> {
    const info = websiteInput(website);
    switch (module) {
      case 'products':
        return buildProductsMarkdown(info, await this.products(website.id));
      case 'faqs':
        return buildFaqsMarkdown(info, await this.faqs(website.id));
      case 'fulfillment_flows':
        return buildFlowsMarkdown(info, await this.flows(website.id));
      case 'company_profile':
        return buildCompanyProfileMarkdown(info);
      case 'locations':
        return buildLocationsMarkdown(info, await this.locations(website.id));
      case 'portfolio':
        return buildPortfolioMarkdown(info, await this.portfolio(website.id));
    }
  }

  private async products(websiteId: string) {
    const products = await this.productRepo.find({
      where: { website_id: websiteId, is_active: true, parent_product_id: IsNull() },
      relations: { category: true, uom: true, variants: true },
      order: { sort_order: 'ASC', created_at: 'ASC' },
    });
    return products.map((product) => ({
      name: product.name,
      type: product.type,
      category: product.category?.is_active === false ? null : (product.category?.label ?? null),
      description: product.description,
      detail: product.detail,
      price: Number(product.price),
      quotable: product.quotable,
      unit: product.uom?.label ?? null,
      specifications: product.specifications,
      estimation: product.estimation,
      variants: (product.variants ?? [])
        .filter((variant) => variant.is_active)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((variant) => ({ name: variant.name, price: Number(variant.price) })),
    }));
  }

  private async faqs(websiteId: string) {
    const faqs = await this.faqRepo.find({
      where: { website_id: websiteId, is_active: true, is_public: true },
      order: { sort_order: 'ASC', created_at: 'ASC' },
    });
    return faqs.map((faq) => ({
      question: faq.question,
      answer: faq.answer,
      category: faq.category,
    }));
  }

  private async flows(websiteId: string) {
    const flows = await this.flowRepo.find({
      where: { website_id: websiteId, is_active: true },
      relations: { steps: true },
      order: { created_at: 'ASC' },
    });
    if (!flows.length) return [];
    const products = await this.productRepo.find({
      select: { name: true, fulfillment_flow_id: true },
      where: {
        website_id: websiteId,
        is_active: true,
        fulfillment_flow_id: In(flows.map((flow) => flow.id)),
      },
      order: { sort_order: 'ASC' },
    });
    return flows.map((flow) => ({
      name: flow.name,
      description: flow.description,
      products: products
        .filter((product) => product.fulfillment_flow_id === flow.id)
        .map((product) => product.name),
      steps: [...(flow.steps ?? [])]
        .sort((a, b) => a.sequence - b.sequence)
        .map((step) => ({
          status_name: step.status_name,
          description: step.description,
          phase: step.phase,
          filled_by: step.filled_by,
          process_day: step.process_day,
          guaranty_days: step.guaranty_days,
        })),
    }));
  }

  private async locations(websiteId: string) {
    const locations = await this.locationRepo.find({
      where: { website_id: websiteId, is_active: true, is_public: true },
      order: { is_primary: 'DESC', sort_order: 'ASC' },
    });
    return locations.map((location) => ({
      name: location.name,
      type: location.type,
      is_primary: location.is_primary,
      address_line: location.address_line,
      city: location.city,
      province: location.province,
      postal_code: location.postal_code,
      phone: location.phone,
      whatsapp: location.whatsapp,
      opening_hours: location.opening_hours,
      maps_url: location.maps_url,
    }));
  }

  private async portfolio(websiteId: string) {
    const projects = await this.portfolioRepo.find({
      where: { website_id: websiteId, is_published: true },
      order: { sort_order: 'ASC', created_at: 'ASC' },
    });
    if (!projects.length) return [];
    const projectIds = projects.map((project) => project.id);
    const clientIds = projects
      .map((project) => project.client_id)
      .filter((id): id is string => Boolean(id));
    const [locale, translations, assignments, categoryNames, clients] = await Promise.all([
      this.mainLocale(websiteId),
      this.portfolioTranslationRepo.find({
        where: { website_id: websiteId, project_id: In(projectIds) },
      }),
      this.portfolioAssignmentRepo.find({
        where: { website_id: websiteId, project_id: In(projectIds) },
      }),
      this.portfolioCategoryTranslationRepo.find({ where: { website_id: websiteId } }),
      clientIds.length
        ? this.partnerRepo.find({ where: { website_id: websiteId, id: In(clientIds) } })
        : Promise.resolve([]),
    ]);
    const pick = <T extends { locale: string }>(items: T[]): T | undefined =>
      items.find((item) => item.locale === locale) ?? items[0];
    return projects.map((project) => {
      const translation = pick(translations.filter((item) => item.project_id === project.id));
      const categories = assignments
        .filter((item) => item.project_id === project.id)
        .map(
          (item) =>
            pick(categoryNames.filter((name) => name.category_id === item.category_id))?.name,
        )
        .filter((name): name is string => Boolean(name));
      return {
        title: translation?.title || project.name,
        client: clients.find((client) => client.id === project.client_id)?.name ?? null,
        project_type: project.project_type,
        year: project.year,
        categories,
        tags: translation?.tags?.length ? translation.tags : (project.tags ?? []),
        summary: translation?.summary || translation?.excerpt || null,
        description: translation?.description || translation?.detail || null,
        project_url: project.project_url,
      };
    });
  }

  /** Bahasa utama website (`website_languages.is_default`), bawaan `id`. */
  private async mainLocale(websiteId: string): Promise<string> {
    const language = await this.languageRepo.findOne({
      where: { website_id: websiteId, is_default: true },
    });
    return language?.locale ?? 'id';
  }
}

function websiteInput(website: Website): KnowledgeWebsiteInput {
  return {
    name: website.name,
    tagline: website.tagline,
    description: website.description,
    domain: website.domain && website.domain_verified_at ? website.domain : null,
    slug: website.slug,
    whatsapp: website.whatsapp,
    phone: website.phone,
    email: website.email,
    social_links: website.social_links,
    opening_hours: website.opening_hours,
  };
}

function toItem(
  module: AiKnowledgeSyncModule,
  row: WebsiteAiAssistantSync | null,
): AiKnowledgeSyncItemDto {
  return {
    module,
    document_name: row?.document_name ?? KNOWLEDGE_SYNC_FILES[module].fileName,
    document_id: row?.document_id ?? null,
    item_count: row?.item_count ?? 0,
    synced_at: row?.synced_at ? row.synced_at.toISOString() : null,
  };
}
