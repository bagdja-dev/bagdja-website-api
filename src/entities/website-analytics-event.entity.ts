import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

@Entity('website_analytics_events')
@Index('idx_website_analytics_events_created', ['created_at'])
@Index('idx_website_analytics_events_website_created', ['website_id', 'created_at'])
@Index('idx_website_analytics_events_website_type_created', ['website_id', 'event_type', 'created_at'])
export class WebsiteAnalyticsEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  website_id: string;

  @Column({ type: 'varchar', length: 20 })
  event_type: 'page_view' | 'cta_click';

  @Column({ type: 'varchar', length: 64 })
  visitor_hash: string;

  @Column({ type: 'varchar', length: 500 })
  page_path: string;

  @Column({ type: 'varchar', length: 120, default: 'Langsung' })
  source: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  label: string | null;

  /** Dari browser yang ditandai "perangkat tim" di Studio. */
  @Column({ type: 'boolean', default: false })
  is_internal_device: boolean;

  /** HMAC jaringan pengunjung (lihat analytics/client-network.ts). IP mentah tidak disimpan. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  network_hash: string | null;

  /** IP tersamar untuk ditampilkan, mis. `103.21.xxx.xxx`. */
  @Column({ type: 'varchar', length: 45, nullable: true })
  ip_masked: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
