import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';

import { TenantStaff } from './tenant-staff.entity';
import { WebsiteCategory } from './website-category.entity';
import { WebsiteFaq } from './website-faq.entity';
import { WebsiteLocation } from './website-location.entity';
import { WebsitePage } from './website-page.entity';
import { WebsitePartner } from './website-partner.entity';
import { WebsiteProduct } from './website-product.entity';
import { WebsiteTemplate } from './website-template.entity';

@Entity('websites')
export class Website {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  slug: string;

  @Column({ type: 'varchar', length: 4, unique: true })
  website_initial: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  domain: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  domain_verification_token: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  domain_verified_at: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  search_console_verification_filename: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  search_console_verification_content: string | null;

  @Column({ type: 'uuid', nullable: true })
  template_id: string | null;

  /** Salinan `website_template_version.version` untuk renderer; NULL = renderer bawaan. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  template_runtime_version: string | null;

  /** Versi template eksternal yang dipasang; hanya berubah lewat aksi pasang/update eksplisit. */
  @Column({ type: 'uuid', nullable: true })
  template_version_id: string | null;

  /**
   * Pengajuan template (kandidat belum terbit) yang sedang diuji di website ini.
   * Hanya dirender untuk designer/reviewer yang berhak; pengunjung lain melihat pin publik.
   */
  @Column({ type: 'uuid', nullable: true })
  trial_submission_id: string | null;

  @ManyToOne(() => WebsiteTemplate, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'template_id' })
  template: WebsiteTemplate | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  tagline: string | null;

  /** Deskripsi usaha (identitas). Dipakai renderer sebagai meta description cadangan untuk SEO. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  logo_url: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  login_background_url: string | null;

  /** Ikon situs persegi (favicon & ikon hasil pencarian Google). Kosong = renderer memakai logo yang dijadikan persegi. */
  @Column({ type: 'varchar', length: 2048, nullable: true })
  favicon_url: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  whatsapp: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 320, nullable: true })
  email: string | null;

  @Column({ type: 'jsonb', default: {} })
  social_links: Record<string, unknown>;

  @Column({ type: 'jsonb', default: {} })
  opening_hours: Record<string, unknown>;

  @Column({ type: 'jsonb', default: {} })
  theme: Record<string, unknown>;

  @Column({ type: 'jsonb', default: {} })
  footer_settings: Record<string, unknown>;

  @Column({ type: 'boolean', default: true })
  notification_sound_enabled: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notification_sound_url: string | null;

  @Column({ type: 'boolean', default: true })
  is_active: boolean;

  /**
   * Studio S1 — preset jenis bisnis saat onboarding (`BusinessProfileId`).
   * `legacy` = website sebelum Studio. Tidak dipakai sebagai pengecekan runtime.
   */
  @Column({ type: 'varchar', length: 50, default: 'legacy' })
  business_profile: string;

  /**
   * Studio S1 — snapshot modul aktif (`ModuleKey[]`). Untuk `legacy`, array
   * kosong berarti semua modul `available` aktif (lihat `effectiveModules`).
   */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  enabled_modules: string[];

  /**
   * Escrow Product canonical (bagdja-payment-service `escrow_products`) milik
   * website ini — satu untuk SEMUA produknya, bukan per-produk. Auto-provision
   * (nama = nama website) di `EscrowClientService.ensureEscrowProductForWebsite`
   * kalau masih kosong.
   */
  @Column({ type: 'uuid', nullable: true })
  escrow_product_id: string | null;

  /** Canonical dynamic payment-service product used for this website's direct checkout. */
  @Column({ type: 'uuid', nullable: true })
  direct_payment_product_id: string | null;

  /**
   * Studio Beranda — pertama kali link website disalin (checklist "Bagikan link").
   * Diisi sekali oleh POST onboarding-status/link-shared (migration 20261105000004).
   */
  @Column({ type: 'timestamptz', nullable: true })
  link_shared_at: Date | null;

  @OneToMany(() => WebsitePage, (page) => page.website)
  pages: WebsitePage[];

  @OneToMany(() => TenantStaff, (staff) => staff.website)
  staff: TenantStaff[];

  @OneToMany(() => WebsiteProduct, (product) => product.website)
  products: WebsiteProduct[];

  @OneToMany(() => WebsiteLocation, (location) => location.website)
  locations: WebsiteLocation[];

  @OneToMany(() => WebsiteFaq, (faq) => faq.website)
  faqs: WebsiteFaq[];

  @OneToMany(() => WebsiteCategory, (category) => category.website)
  categories: WebsiteCategory[];

  @OneToMany(() => WebsitePartner, (partner) => partner.website)
  partners: WebsitePartner[];

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
