import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

const bigintToNumber = {
  to: (value: number) => value,
  from: (value: string) => Number(value),
};

export const AI_KNOWLEDGE_SYNC_MODULES = [
  'products',
  'faqs',
  'fulfillment_flows',
  'company_profile',
  'locations',
  'portfolio',
] as const;

export type AiKnowledgeSyncModule = (typeof AI_KNOWLEDGE_SYNC_MODULES)[number];

/** Data master website yang dikirim ke Asisten AI sebagai dokumen Markdown (satu dokumen per modul). */
@Entity('website_ai_assistant_sync')
export class WebsiteAiAssistantSync {
  @PrimaryColumn({ type: 'uuid' })
  website_id: string;

  @PrimaryColumn({ type: 'varchar', length: 40 })
  module: AiKnowledgeSyncModule;

  @Column({ type: 'bigint', transformer: bigintToNumber })
  document_id: number;

  @Column({ type: 'varchar', length: 255 })
  document_name: string;

  @Column({ type: 'varchar', length: 64 })
  content_hash: string;

  @Column({ type: 'int', default: 0 })
  item_count: number;

  @Column({ type: 'timestamptz' })
  synced_at: Date;

  @Column({ type: 'varchar', length: 100, nullable: true })
  synced_by: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
