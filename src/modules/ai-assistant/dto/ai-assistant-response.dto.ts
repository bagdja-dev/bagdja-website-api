import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { AI_KNOWLEDGE_SYNC_MODULES, type AiKnowledgeSyncModule } from '../../../entities';

import { AI_DOCUMENT_STATUSES, AI_WIDGET_POSITIONS } from './ai-assistant-request.dto';

export class AiAssistantSettingsResponseDto {
  @ApiProperty({ example: 'Tanya Toko Kopi', nullable: true })
  title: string | null;

  @ApiProperty({ example: 'Halo! Ada yang bisa kami bantu?', nullable: true })
  welcome_message: string | null;

  @ApiProperty({ example: ['Jam buka?', 'Bisa kirim ke luar kota?'], type: [String] })
  suggested_questions: string[];

  @ApiProperty({ example: 'Kamu asisten Toko Kopi Nusantara.', nullable: true })
  system_prompt: string | null;

  @ApiProperty({ example: 'Maaf, kami belum punya info itu.', nullable: true })
  fallback_message: string | null;

  @ApiProperty({ example: '#7A1E48', nullable: true })
  primary_color: string | null;

  @ApiProperty({ enum: AI_WIDGET_POSITIONS, example: 'bottom-right' })
  position: (typeof AI_WIDGET_POSITIONS)[number];

  @ApiProperty({
    example: true,
    description:
      'Tampilkan daftar "Sumber:" di bawah jawaban widget (hanya dokumen yang dikutip jawaban).',
  })
  show_sources: boolean;
}

export class AiAssistantLimitsDto {
  @ApiProperty({ example: true, description: 'Paket pemilik website mengizinkan Asisten AI' })
  allowed: boolean;

  @ApiProperty({ example: 10 })
  max_documents: number;

  @ApiProperty({ example: 20, description: 'MB' })
  max_storage_mb: number;

  @ApiProperty({ example: 30, description: 'Pertanyaan pengunjung per hari (WIB) lewat widget' })
  max_asks_per_day: number;

  @ApiProperty({ example: 20971520, description: 'Ukuran maksimal satu file' })
  max_upload_bytes: number;
}

export class AiAssistantUsageDto {
  @ApiProperty({ example: 4 })
  document_count: number;

  @ApiProperty({ example: 3145728 })
  storage_bytes: number;

  @ApiProperty({ example: 12, description: 'Pertanyaan lewat widget sejak 00:00 WIB' })
  asks_today: number;
}

export class AiAssistantStatusResponseDto {
  @ApiProperty({
    example: true,
    description: 'false = KNOWLEDGE_SERVICE_URL belum diisi di server; fitur tidak bisa dipakai',
  })
  configured: boolean;

  @ApiProperty({
    example: true,
    description: 'Asisten AI sudah pernah disiapkan (folder root dibuat)',
  })
  initialized: boolean;

  @ApiProperty({ example: true, description: 'Widget tampil di website publik' })
  is_enabled: boolean;

  @ApiProperty({
    example: 'wk_9f…',
    nullable: true,
    description: 'Kunci publik widget (terlihat di HTML website)',
  })
  widget_public_key: string | null;

  @ApiProperty({ type: AiAssistantSettingsResponseDto })
  settings: AiAssistantSettingsResponseDto;

  @ApiProperty({ type: AiAssistantLimitsDto })
  limits: AiAssistantLimitsDto;

  @ApiProperty({
    type: AiAssistantUsageDto,
    nullable: true,
    description: 'null bila belum disiapkan atau service tidak terjangkau',
  })
  usage: AiAssistantUsageDto | null;

  @ApiProperty({
    example: ['https://toko-kopi.sites.bagdja.com', 'https://tokokopi.id'],
    type: [String],
  })
  allowed_origins: string[];
}

export class AiFolderNodeDto {
  @ApiProperty({ example: 14 })
  id: number;

  @ApiProperty({
    example: null,
    nullable: true,
    description: 'null = langsung di bawah root website',
  })
  parent_id: number | null;

  @ApiProperty({ example: 'Produk' })
  name: string;

  @ApiProperty({ example: 3, description: 'Dokumen langsung di folder ini' })
  document_count: number;

  @ApiProperty({ type: () => [AiFolderNodeDto] })
  children: AiFolderNodeDto[];
}

export class AiFolderTreeResponseDto {
  @ApiProperty({ example: 13, description: 'Folder root website (tujuan default upload)' })
  root_folder_id: number;

  @ApiProperty({ example: 2, description: 'Dokumen langsung di root' })
  root_document_count: number;

  @ApiProperty({ type: [AiFolderNodeDto] })
  items: AiFolderNodeDto[];
}

export class AiFolderResponseDto {
  @ApiProperty({ example: 14 })
  id: number;

  @ApiProperty({
    example: null,
    nullable: true,
    description: 'null = langsung di bawah root website',
  })
  parent_id: number | null;

  @ApiProperty({ example: 'Produk' })
  name: string;

  @ApiProperty({ example: 0 })
  document_count: number;
}

export class AiDeleteFolderResponseDto {
  @ApiProperty({ example: 2 })
  deleted_folders: number;

  @ApiProperty({ example: 5 })
  deleted_documents: number;
}

export class AiDocumentResponseDto {
  @ApiProperty({ example: 31 })
  id: number;

  @ApiProperty({ example: 14, description: 'Folder dokumen (root website = root_folder_id)' })
  folder_id: number;

  @ApiProperty({ example: 'katalog.pdf' })
  name: string;

  @ApiProperty({ example: 'application/pdf' })
  mime_type: string;

  @ApiProperty({ example: 524288 })
  size_bytes: number;

  @ApiProperty({ enum: AI_DOCUMENT_STATUSES, example: 'ready' })
  status: string;

  @ApiProperty({ example: null, nullable: true })
  error_message: string | null;

  @ApiProperty({ example: 42 })
  chunk_count: number;

  @ApiProperty({ example: '2026-12-13T03:00:00.000Z', nullable: true })
  indexed_at: string | null;

  @ApiProperty({ example: '2026-12-13T02:59:00.000Z' })
  created_at: string;

  @ApiProperty({ example: '2026-12-13T03:00:00.000Z' })
  updated_at: string;
}

export class AiDocumentListResponseDto {
  @ApiProperty({ type: [AiDocumentResponseDto] })
  items: AiDocumentResponseDto[];

  @ApiProperty({ example: 4 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  page_size: number;
}

export class AiDocumentUploadResponseDto {
  @ApiProperty({ type: AiDocumentResponseDto })
  document: AiDocumentResponseDto;

  @ApiProperty({
    example: false,
    description: 'true = isi file sama dengan dokumen yang sudah ada di folder itu',
  })
  duplicate: boolean;
}

export class AiDocumentReindexResponseDto {
  @ApiProperty({ type: AiDocumentResponseDto })
  document: AiDocumentResponseDto;

  @ApiProperty({ example: true })
  queued: boolean;
}

export class AiDownloadUrlResponseDto {
  @ApiProperty({ example: 'https://storage.example/…' })
  url: string;

  @ApiProperty({ example: '2026-12-13T03:10:00.000Z' })
  expires_at: string;
}

export class KnowledgeUploadTicketResponseDto {
  @ApiProperty({
    example: 'eyJ3Ijoi….sig',
    description: 'Header X-Upload-Ticket untuk POST /api/uploads/knowledge-document',
  })
  ticket: string;

  @ApiProperty({ example: '2026-12-13T03:10:00.000Z' })
  expires_at: string;

  @ApiProperty({ example: 20971520 })
  max_bytes: number;

  @ApiProperty({ example: ['application/pdf', 'text/markdown'], type: [String] })
  accepted_types: string[];
}

export class AiAskSourceDto {
  @ApiProperty({ example: 31 })
  document_id: number;

  @ApiProperty({ example: 'faq.md' })
  document_name: string;

  @ApiProperty({ example: 0.82 })
  score: number;

  @ApiProperty({ example: 'Toko buka setiap hari pukul 08.00–21.00…' })
  excerpt: string;

  @ApiProperty({
    example: true,
    description:
      'true bila jawaban mengutip sumber ini; sumber lain hanya ikut terambil saat pencarian.',
  })
  cited: boolean;
}

export class AiAskResponseDto {
  @ApiProperty({ example: 'Toko buka setiap hari, termasuk Minggu, pukul 08.00–21.00.' })
  answer: string;

  @ApiProperty({ type: [AiAskSourceDto] })
  sources: AiAskSourceDto[];

  @ApiProperty({ example: 1840, description: 'Waktu total (pencarian + jawaban), ms' })
  duration_ms: number;

  @ApiPropertyOptional({ example: 'nvidia/nemotron-3.5-lightning-30b-a3b' })
  chat_model: string;
}

export class AiDailyUsageItemDto {
  @ApiProperty({ example: '2026-12-13', description: 'Hari (WIB)' })
  date: string;

  @ApiProperty({ example: 12, description: 'Pertanyaan pengunjung lewat widget' })
  asks: number;
}

export class AiDailyUsageResponseDto {
  @ApiProperty({ type: [AiDailyUsageItemDto], description: 'Satu entri per hari, terlama dulu' })
  items: AiDailyUsageItemDto[];
}

export class AiSuccessResponseDto {
  @ApiProperty({ example: true })
  success: boolean;
}

export class PublicAiAssistantDto {
  @ApiProperty({ example: 'wk_9f…', description: 'data-key untuk widget.js' })
  widget_key: string;

  @ApiProperty({ example: 'https://knowledge.bagdja.com/widget.js' })
  script_url: string;
}

export class AiKnowledgeSyncItemDto {
  @ApiProperty({ enum: AI_KNOWLEDGE_SYNC_MODULES, example: 'products' })
  module: AiKnowledgeSyncModule;

  @ApiProperty({
    example: 'produk-dan-jasa.md',
    description: 'Nama dokumen di folder `Otomatis` Asisten AI.',
  })
  document_name: string;

  @ApiProperty({
    example: 412,
    nullable: true,
    description: 'Id dokumen di Asisten AI; null = belum pernah dikirim.',
  })
  document_id: number | null;

  @ApiProperty({
    example: 24,
    description: 'Jumlah item publik yang masuk dokumen saat kiriman terakhir.',
  })
  item_count: number;

  @ApiProperty({
    example: '2026-12-13T09:30:00.000Z',
    nullable: true,
    description: 'Waktu kiriman terakhir; null = belum pernah.',
  })
  synced_at: string | null;
}

export class AiKnowledgeSyncListResponseDto {
  @ApiProperty({
    type: [AiKnowledgeSyncItemDto],
    description: 'Satu baris per menu yang bisa dikirim, urutan tetap.',
  })
  items: AiKnowledgeSyncItemDto[];
}

export class AiKnowledgeSyncResultDto extends AiKnowledgeSyncItemDto {
  @ApiProperty({
    enum: ['created', 'updated', 'unchanged', 'removed'],
    example: 'updated',
    description:
      '`created` = dokumen baru dibuat; `updated` = isi dokumen lama diganti (diindeks ulang di latar); ' +
      '`unchanged` = isi sama dengan kiriman terakhir, tidak diunggah; `removed` = tidak ada lagi data publik, dokumen dihapus.',
  })
  status: 'created' | 'updated' | 'unchanged' | 'removed';
}
