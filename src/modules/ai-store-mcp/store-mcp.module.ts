import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { WebsiteAiAssistant } from '../../entities/website-ai-assistant.entity';
import { WebsiteEventProductOption } from '../../entities/website-event-product-option.entity';
import { WebsiteLocation } from '../../entities/website-location.entity';
import { WebsiteProductLocation } from '../../entities/website-product-location.entity';
import { WebsiteProduct } from '../../entities/website-product.entity';
import { Website } from '../../entities/website.entity';
import { PublicModule } from '../public/public.module';
import { ShippingModule } from '../shipping/shipping.module';

import { StoreMcpToolsService } from './store-mcp-tools.service';
import { StoreMcpController } from './store-mcp.controller';

/** MCP data toko untuk Asisten AI website (execution-plan knowledge-service §6.W). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Website,
      WebsiteAiAssistant,
      WebsiteProduct,
      WebsiteLocation,
      WebsiteProductLocation,
      WebsiteEventProductOption,
    ]),
    PublicModule,
    ShippingModule,
  ],
  controllers: [StoreMcpController],
  providers: [StoreMcpToolsService],
})
export class StoreMcpModule {}
