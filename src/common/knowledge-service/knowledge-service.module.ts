import { Global, Module } from '@nestjs/common';

import { KnowledgeServiceClient } from './knowledge-service.client';

@Global()
@Module({
  providers: [KnowledgeServiceClient],
  exports: [KnowledgeServiceClient],
})
export class KnowledgeServiceModule {}
