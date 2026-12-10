import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, IsUrl, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';

import { CUSTOM_DOMAIN_INPUT_MESSAGE, CUSTOM_DOMAIN_INPUT_PATTERN, normalizeDomainInput } from './custom-domain-input';

import { WebsiteFooterSettingsDto } from './website-footer-settings.dto';
import { WebsiteThemeDto } from './website-theme.dto';

export class UpdateWebsiteDto {
  @ApiPropertyOptional({ description: 'Active website template UUID' })
  @IsOptional()
  @IsUUID('4')
  template_id?: string;

  @ApiPropertyOptional({ example: 'My New Barber Shop' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ example: 'my-new-barber-shop' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'Slug must be lowercase alphanumeric with hyphens' })
  slug?: string;

  @ApiPropertyOptional({ example: 'mynewshop.com', description: 'Custom domain hostname without protocol; empty string or null clears it' })
  @IsOptional()
  @Transform(normalizeDomainInput)
  @IsString()
  @MaxLength(255)
  @Matches(CUSTOM_DOMAIN_INPUT_PATTERN, { message: CUSTOM_DOMAIN_INPUT_MESSAGE })
  domain?: string;

  @ApiPropertyOptional({
    example: 'google9bbe81680154a078.html',
    nullable: true,
    description: 'Google Search Console HTML-file verification filename. Send null to clear.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^google[a-zA-Z0-9_-]+\.html$/)
  search_console_verification_filename?: string | null;

  @ApiPropertyOptional({
    example: 'google-site-verification: google9bbe81680154a078.html',
    nullable: true,
    description: 'Exact Google Search Console verification file content. Send null to clear.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Matches(/^google-site-verification: google[a-zA-Z0-9_-]+\.html$/)
  search_console_verification_content?: string | null;

  @ApiPropertyOptional({ example: 'Premium Barbershop sejak 2020' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  tagline?: string;

  @ApiPropertyOptional({
    example: 'Barbershop pria di Bandung sejak 2020: potong rambut, cukur, dan perawatan janggut. Booking online, buka setiap hari.',
    nullable: true,
    maxLength: 500,
    description:
      'Deskripsi usaha (owner saja). Dipakai sebagai meta description website di hasil pencarian Google bila halaman tidak punya deskripsi SEO sendiri. Ideal 120–160 karakter. Kirim null atau string kosong untuk mengosongkan.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/logo.png' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  logo_url?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/login-background.jpg', nullable: true })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2048)
  login_background_url?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.example.com/favicon-192.png',
    nullable: true,
    maxLength: 2048,
    description:
      'Ikon situs persegi (owner saja): favicon browser dan ikon di hasil pencarian Google. Gambar HTTPS rasio 1:1, disarankan 192×192 px atau lebih (kelipatan 48 px). Kirim null untuk memakai logo yang otomatis dijadikan persegi.',
  })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2048)
  favicon_url?: string | null;

  @ApiPropertyOptional({ example: '6281234567890' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  whatsapp?: string;

  @ApiPropertyOptional({ example: '+62 812 3456 7890' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiPropertyOptional({ example: 'hello@myshop.com' })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional({ example: { instagram: 'myshop', facebook: 'myshop' } })
  @IsOptional()
  @IsObject()
  social_links?: Record<string, unknown>;

  @ApiPropertyOptional({ example: { note: 'Senin-Sabtu 09:00-21:00' } })
  @IsOptional()
  @IsObject()
  opening_hours?: Record<string, unknown>;

  @ApiPropertyOptional({ example: { mode: 'dark', accent: 'amber', font: 'system-ui' } })
  @IsOptional()
  @ValidateNested()
  @Type(() => WebsiteThemeDto)
  theme?: WebsiteThemeDto;

  @ApiPropertyOptional({
    type: WebsiteFooterSettingsDto,
    example: { blocks: [{ id: 'b1', type: 'brand', content: { show_logo: true } }, { id: 'b2', type: 'copyright', content: { text: '© Toko Saya' } }] },
    description: 'Komponen footer global, disusun dari blok. `{}` atau blocks kosong = tanpa footer.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => WebsiteFooterSettingsDto)
  footer_settings?: WebsiteFooterSettingsDto;

  @ApiPropertyOptional({ description: 'Play a sound when an in-app notification arrives.' })
  @IsOptional()
  @IsBoolean()
  notification_sound_enabled?: boolean;

  @ApiPropertyOptional({ description: 'Custom notification sound URL. Empty uses the default chime.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notification_sound_url?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
