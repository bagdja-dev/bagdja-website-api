import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../../common/auth';
import {
  FulfillmentFlow,
  TenantStaff,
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
} from '../../entities';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';

import {
  AiAssistantController,
  KnowledgeDocumentUploadController,
} from './ai-assistant.controller';
import { AiAssistantService } from './ai-assistant.service';
import { KnowledgeSyncService } from './knowledge-sync/knowledge-sync.service';

/**
 * Global supaya WebsitesService, DomainsService, dan PublicService bisa memanggil sinkron/cleanup/widget publik
 * tanpa impor melingkar antar-modul.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      WebsiteAiAssistant,
      WebsiteAiAssistantSync,
      Website,
      TenantStaff,
      WebsiteProduct,
      WebsiteFaq,
      FulfillmentFlow,
      WebsiteLocation,
      WebsitePortfolioProject,
      WebsitePortfolioProjectTranslation,
      WebsitePortfolioProjectCategory,
      WebsitePortfolioCategoryTranslation,
      WebsitePartner,
      WebsiteLanguage,
    ]),
    AuthModule,
    SubscriptionsModule,
  ],
  controllers: [AiAssistantController, KnowledgeDocumentUploadController],
  providers: [AiAssistantService, KnowledgeSyncService],
  exports: [AiAssistantService],
})
export class AiAssistantModule {}
