import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';

import { Website } from './website.entity';

const bigintToNumber = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

export type AiAssistantPosition = 'bottom-right' | 'bottom-left';

/** Pengaturan widget yang diatur dari Studio; diteruskan ke widget key knowledge-service saat sinkron. */
export interface AiAssistantSettings {
  title?: string | null;
  welcome_message?: string | null;
  suggested_questions?: string[];
  system_prompt?: string | null;
  fallback_message?: string | null;
  primary_color?: string | null;
  position?: AiAssistantPosition;
  /** Tampilkan daftar "Sumber:" di bawah jawaban widget. Tidak diisi = true. */
  show_sources?: boolean;
}

/**
 * Asisten AI per website (knowledge-service Fase 2.5). Dokumen & widget ada di bagdja-knowledge-service;
 * baris ini memetakan website → folder root + widget key. Sengaja tanpa relasi balik di `Website`, supaya
 * kolom internal tidak ikut ter-spread ke respons website publik.
 */
@Entity('website_ai_assistant')
export class WebsiteAiAssistant {
  @PrimaryColumn({ type: 'uuid' })
  website_id: string;

  @OneToOne(() => Website, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'website_id' })
  website?: Website;

  @Column({ type: 'bigint', transformer: bigintToNumber })
  root_folder_id: number;

  @Column({ type: 'varchar', length: 255 })
  root_folder_path: string;

  @Column({ type: 'bigint', nullable: true, transformer: bigintToNumber })
  widget_key_id: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  widget_public_key: string | null;

  @Column({ type: 'boolean', default: false })
  is_enabled: boolean;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  settings: AiAssistantSettings;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
