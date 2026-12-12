import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsHexColor,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { AI_KNOWLEDGE_SYNC_MODULES, type AiKnowledgeSyncModule } from '../../../entities';

export const AI_DOCUMENT_STATUSES = ['pending', 'processing', 'ready', 'failed'] as const;
export const AI_WIDGET_POSITIONS = ['bottom-right', 'bottom-left'] as const;

/** Pengaturan widget dari Studio (admin). Field tidak dikirim = tidak diubah, null = kosongkan. */
export class UpdateAiAssistantSettingsDto {
  @ApiPropertyOptional({
    example: 'Tanya Toko Kopi',
    maxLength: 60,
    nullable: true,
    description: 'Judul panel chat',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  title?: string | null;

  @ApiPropertyOptional({
    example: 'Halo! Ada yang bisa kami bantu?',
    maxLength: 500,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  welcome_message?: string | null;

  @ApiPropertyOptional({
    example: ['Jam buka?', 'Bisa kirim ke luar kota?', 'Cara retur?'],
    maxItems: 5,
    description: 'Saran pertanyaan di panel chat',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(120, { each: true })
  suggested_questions?: string[];

  @ApiPropertyOptional({
    example: 'Kamu asisten Toko Kopi Nusantara. Jawab ramah dan singkat.',
    maxLength: 2000,
    nullable: true,
    description: 'Persona; ditambahkan setelah aturan grounding platform, tidak menggantikannya',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  system_prompt?: string | null;

  @ApiPropertyOptional({
    example: 'Maaf, kami belum punya info itu. Hubungi WhatsApp kami ya.',
    maxLength: 500,
    nullable: true,
    description: 'Dipakai saat dokumen tidak menjawab dan saat kuota harian habis',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  fallback_message?: string | null;

  @ApiPropertyOptional({ example: '#7A1E48', nullable: true })
  @IsOptional()
  @IsHexColor()
  primary_color?: string | null;

  @ApiPropertyOptional({ enum: AI_WIDGET_POSITIONS, example: 'bottom-right' })
  @IsOptional()
  @IsIn(AI_WIDGET_POSITIONS)
  position?: (typeof AI_WIDGET_POSITIONS)[number];

  @ApiPropertyOptional({
    example: true,
    description:
      'Tampilkan daftar "Sumber:" di bawah jawaban widget (hanya dokumen yang dikutip jawaban).',
  })
  @IsOptional()
  @IsBoolean()
  show_sources?: boolean;
}

export class CreateAiFolderDto {
  @ApiProperty({ example: 'Produk', maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({
    example: 13,
    nullable: true,
    description: 'Folder induk; kosong = langsung di bawah root website',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  parent_id?: number | null;
}

export class UpdateAiFolderDto {
  @ApiPropertyOptional({ example: 'Katalog', maxLength: 100 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({
    example: 13,
    nullable: true,
    description: 'Pindah ke folder ini; null = ke root website',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  parent_id?: number | null;
}

export class DeleteAiFolderQueryDto {
  @ApiPropertyOptional({
    default: false,
    description: 'true = ikut hapus subfolder dan dokumen di dalamnya',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  recursive?: boolean;
}

export class ListAiDocumentsQueryDto {
  @ApiPropertyOptional({
    example: 13,
    description: 'Folder; kosong = dokumen langsung di root website',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  folder_id?: number;

  @ApiPropertyOptional({ enum: AI_DOCUMENT_STATUSES })
  @IsOptional()
  @IsIn(AI_DOCUMENT_STATUSES)
  status?: (typeof AI_DOCUMENT_STATUSES)[number];

  @ApiPropertyOptional({ example: 'katalog', maxLength: 100, description: 'Cari di nama dokumen' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  page_size?: number;
}

export class UpdateAiDocumentDto {
  @ApiPropertyOptional({ example: 'Katalog 2026.pdf', maxLength: 200 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({
    example: 14,
    description: 'Pindahkan ke folder ini (harus milik website yang sama)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  folder_id?: number;
}

export class CreateKnowledgeUploadTicketDto {
  @ApiPropertyOptional({ example: 13, description: 'Folder tujuan; kosong = root website' })
  @IsOptional()
  @IsInt()
  @Min(1)
  folder_id?: number;
}

export class AiAskDto {
  @ApiProperty({ example: 'Jam buka toko hari Minggu?', maxLength: 1000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  question: string;
}

export class AiDailyUsageQueryDto {
  @ApiPropertyOptional({ example: 30, default: 30, minimum: 1, maximum: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class AiKnowledgeSyncParamsDto {
  @ApiProperty({ format: 'uuid', example: '267e0feb-0f90-49bf-bb92-6d0f715f16f1' })
  @IsUUID()
  websiteId: string;

  @ApiProperty({
    enum: AI_KNOWLEDGE_SYNC_MODULES,
    example: 'products',
    description: 'Menu Studio yang datanya dikirim ke Asisten AI sebagai satu dokumen Markdown.',
  })
  @IsIn(AI_KNOWLEDGE_SYNC_MODULES)
  module: AiKnowledgeSyncModule;
}
