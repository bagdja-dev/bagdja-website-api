import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  TenantStaffGuard,
  type AuthUser,
} from '../../common/auth';

import { AiAssistantService, KNOWLEDGE_UPLOAD_MAX_BYTES } from './ai-assistant.service';
import {
  AiAskDto,
  AiDailyUsageQueryDto,
  CreateAiFolderDto,
  CreateKnowledgeUploadTicketDto,
  AiKnowledgeSyncParamsDto,
  DeleteAiFolderQueryDto,
  ListAiDocumentsQueryDto,
  UpdateAiAssistantSettingsDto,
  UpdateAiDocumentDto,
  UpdateAiFolderDto,
} from './dto/ai-assistant-request.dto';
import {
  AiAskResponseDto,
  AiAssistantStatusResponseDto,
  AiDailyUsageResponseDto,
  AiDeleteFolderResponseDto,
  AiDocumentListResponseDto,
  AiDocumentReindexResponseDto,
  AiDocumentResponseDto,
  AiDocumentUploadResponseDto,
  AiDownloadUrlResponseDto,
  AiFolderResponseDto,
  AiFolderTreeResponseDto,
  AiKnowledgeSyncListResponseDto,
  AiKnowledgeSyncResultDto,
  AiSuccessResponseDto,
  KnowledgeUploadTicketResponseDto,
} from './dto/ai-assistant-response.dto';
import { KnowledgeSyncService } from './knowledge-sync/knowledge-sync.service';

const NOT_FOUND_SCOPE =
  'Folder/dokumen tidak ada atau bukan milik website ini (sengaja tidak dibedakan).';

/**
 * Asisten AI website (knowledge-service Fase 2.5). Folder & dokumen di sini selalu dibatasi ke folder root website;
 * id milik website lain dijawab 404.
 */
@ApiTags('Website AI Assistant')
@Controller('api/websites/:websiteId/ai-assistant')
@UseGuards(JwtAuthGuard, TenantStaffGuard, RolesGuard)
@ApiBearerAuth()
@ApiServiceUnavailableResponse({
  description: 'KNOWLEDGE_SERVICE_URL belum dikonfigurasi di server.',
})
export class AiAssistantController {
  constructor(
    private readonly service: AiAssistantService,
    private readonly sync: KnowledgeSyncService,
  ) {}

  @Get()
  @Roles('viewer')
  @ApiOperation({ summary: 'AI assistant status, settings, plan limits and usage of a website' })
  @ApiOkResponse({
    type: AiAssistantStatusResponseDto,
    description:
      'Status lengkap. `initialized=false` = belum pernah diaktifkan (folder belum dibuat). `usage` null bila belum ' +
      'disiapkan atau knowledge-service sedang tidak bisa dihubungi. `limits` dari paket langganan pemilik website.',
  })
  status(@Param('websiteId', ParseUUIDPipe) websiteId: string) {
    return this.service.status(websiteId);
  }

  @Post('enable')
  @Roles('admin')
  @ApiOperation({ summary: 'Prepare (first time) and show the AI assistant widget on the website' })
  @ApiOkResponse({
    type: AiAssistantStatusResponseDto,
    description:
      'Folder root & widget key sudah disiapkan; `is_enabled=true`, `widget_public_key` terisi.',
  })
  @ApiForbiddenResponse({ description: 'Paket pemilik website tidak termasuk Asisten AI.' })
  enable(@Param('websiteId', ParseUUIDPipe) websiteId: string) {
    return this.service.enable(websiteId);
  }

  @Post('disable')
  @Roles('admin')
  @ApiOperation({ summary: 'Hide the AI assistant widget (documents are kept)' })
  @ApiOkResponse({
    type: AiAssistantStatusResponseDto,
    description: 'Status setelah widget dinonaktifkan (`is_enabled=false`).',
  })
  @ApiNotFoundResponse({ description: 'Asisten AI belum pernah disiapkan.' })
  disable(@Param('websiteId', ParseUUIDPipe) websiteId: string) {
    return this.service.disable(websiteId);
  }

  @Patch('settings')
  @Roles('admin')
  @ApiOperation({ summary: 'Update widget texts, persona and appearance' })
  @ApiOkResponse({
    type: AiAssistantStatusResponseDto,
    description: 'Status dengan pengaturan baru; widget key ikut diperbarui bila sudah ada.',
  })
  updateSettings(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Body() dto: UpdateAiAssistantSettingsDto,
  ) {
    return this.service.updateSettings(websiteId, dto);
  }

  // ─── Folders ─────────────────────────────────────────────────────────

  @Get('folders/tree')
  @Roles('viewer')
  @ApiOperation({ summary: 'Folder tree under the website root folder' })
  @ApiOkResponse({
    type: AiFolderTreeResponseDto,
    description:
      'Anak-anak folder root (root teknis tidak ditampilkan; `parent_id` null = langsung di bawah root).',
  })
  folderTree(@Param('websiteId', ParseUUIDPipe) websiteId: string) {
    return this.service.folderTree(websiteId);
  }

  @Post('folders')
  @Roles('editor')
  @ApiOperation({ summary: 'Create a folder' })
  @ApiOkResponse({ type: AiFolderResponseDto, description: 'Folder baru.' })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  createFolder(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Body() dto: CreateAiFolderDto,
  ) {
    return this.service.createFolder(websiteId, dto.name, dto.parent_id);
  }

  @Patch('folders/:folderId')
  @Roles('editor')
  @ApiOperation({ summary: 'Rename or move a folder' })
  @ApiOkResponse({ type: AiFolderResponseDto, description: 'Folder setelah diubah.' })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  updateFolder(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('folderId', ParseIntPipe) folderId: number,
    @Body() dto: UpdateAiFolderDto,
  ) {
    return this.service.updateFolder(websiteId, folderId, dto);
  }

  @Delete('folders/:folderId')
  @Roles('editor')
  @ApiOperation({ summary: 'Delete a folder (recursive=true also deletes its contents)' })
  @ApiOkResponse({
    type: AiDeleteFolderResponseDto,
    description: 'Jumlah folder & dokumen yang terhapus.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  deleteFolder(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('folderId', ParseIntPipe) folderId: number,
    @Query() query: DeleteAiFolderQueryDto,
  ) {
    return this.service.deleteFolder(websiteId, folderId, query.recursive ?? false);
  }

  // ─── Documents ───────────────────────────────────────────────────────

  @Get('documents')
  @Roles('viewer')
  @ApiOperation({ summary: 'List documents of a folder (default: root folder)' })
  @ApiOkResponse({
    type: AiDocumentListResponseDto,
    description: 'Dokumen dalam folder itu (tidak termasuk subfolder), berhalaman.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  listDocuments(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Query() query: ListAiDocumentsQueryDto,
  ) {
    return this.service.listDocuments(websiteId, query);
  }

  @Post('documents/upload-ticket')
  @Roles('editor')
  @ApiOperation({ summary: 'Create a short-lived ticket for a direct document upload' })
  @ApiOkResponse({
    type: KnowledgeUploadTicketResponseDto,
    description:
      'Tiket 10 menit untuk website, user, dan folder ini; dipakai sebagai header X-Upload-Ticket pada POST /api/uploads/knowledge-document.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  createUploadTicket(
    @CurrentUser() user: AuthUser,
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Body() dto: CreateKnowledgeUploadTicketDto,
  ) {
    return this.service.createUploadTicket(user, websiteId, dto.folder_id);
  }

  @Patch('documents/:documentId')
  @Roles('editor')
  @ApiOperation({ summary: 'Rename or move a document' })
  @ApiOkResponse({ type: AiDocumentResponseDto, description: 'Dokumen setelah diubah.' })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  updateDocument(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('documentId', ParseIntPipe) documentId: number,
    @Body() dto: UpdateAiDocumentDto,
  ) {
    return this.service.updateDocument(websiteId, documentId, dto);
  }

  @Post('documents/:documentId/reindex')
  @Roles('editor')
  @ApiOperation({ summary: 'Re-run indexing of a document' })
  @ApiOkResponse({
    type: AiDocumentReindexResponseDto,
    description: 'Dokumen dengan status `pending`; `queued` = masuk antrean.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  reindexDocument(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('documentId', ParseIntPipe) documentId: number,
  ) {
    return this.service.reindexDocument(websiteId, documentId);
  }

  @Get('documents/:documentId/download-url')
  @Roles('viewer')
  @ApiOperation({ summary: 'Short-lived URL to download the original file' })
  @ApiOkResponse({
    type: AiDownloadUrlResponseDto,
    description: 'URL bertanda tangan, berlaku singkat.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  documentDownloadUrl(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('documentId', ParseIntPipe) documentId: number,
  ) {
    return this.service.documentDownloadUrl(websiteId, documentId);
  }

  @Delete('documents/:documentId')
  @Roles('editor')
  @ApiOperation({ summary: 'Delete a document' })
  @ApiOkResponse({
    type: AiSuccessResponseDto,
    description: 'Dokumen & potongan indeksnya terhapus.',
  })
  @ApiNotFoundResponse({ description: NOT_FOUND_SCOPE })
  deleteDocument(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Param('documentId', ParseIntPipe) documentId: number,
  ) {
    return this.service.deleteDocument(websiteId, documentId);
  }

  // ─── Ask & usage ─────────────────────────────────────────────────────

  @Post('ask')
  @Roles('editor')
  @ApiOperation({ summary: 'Test question against the website documents (Studio, not streamed)' })
  @ApiOkResponse({
    type: AiAskResponseDto,
    description: 'Jawaban beserta sumber potongan dokumen yang dipakai.',
  })
  ask(@Param('websiteId', ParseUUIDPipe) websiteId: string, @Body() dto: AiAskDto) {
    return this.service.ask(websiteId, dto.question);
  }

  // ─── Kirim data master ke Asisten AI (Fase 2.5b) ─────────────────────

  @Get('knowledge-sync')
  @Roles('viewer')
  @ApiOperation({
    summary: 'Last time each Studio menu (products, FAQ, flows, ...) was sent to the AI assistant',
  })
  @ApiOkResponse({
    type: AiKnowledgeSyncListResponseDto,
    description: 'Status kiriman terakhir per menu, termasuk yang belum pernah dikirim.',
  })
  listKnowledgeSync(@Param('websiteId', ParseUUIDPipe) websiteId: string) {
    return this.sync.list(websiteId);
  }

  @Post('knowledge-sync/:module')
  @Roles('editor')
  @ApiOperation({
    summary: 'Send the public data of a Studio menu to the AI assistant as a Markdown document',
    description:
      'Dokumen disimpan di folder `Otomatis`. Bila dokumen menu ini sudah ada, isinya diganti (id tetap); isi yang sama tidak diunggah ulang. ' +
      'Hanya data publik dalam bahasa utama website.',
  })
  @ApiOkResponse({
    type: AiKnowledgeSyncResultDto,
    description:
      'Hasil kiriman: dibuat, diganti, tidak berubah, atau dihapus karena tidak ada lagi data publik.',
  })
  @ApiForbiddenResponse({ description: 'Batas dokumen/penyimpanan Asisten AI di paket tercapai.' })
  syncKnowledge(@Param() params: AiKnowledgeSyncParamsDto, @CurrentUser() user: AuthUser) {
    return this.sync.sync(params.websiteId, params.module, user?.userId ?? null);
  }

  @Get('usage/daily')
  @Roles('viewer')
  @ApiOperation({ summary: 'Daily widget questions of this website' })
  @ApiOkResponse({
    type: AiDailyUsageResponseDto,
    description: 'Jumlah pertanyaan pengunjung per hari (zona UTC), terlama dulu.',
  })
  dailyUsage(
    @Param('websiteId', ParseUUIDPipe) websiteId: string,
    @Query() query: AiDailyUsageQueryDto,
  ) {
    return this.service.dailyUsage(websiteId, query);
  }
}

/**
 * Unggah dokumen Asisten AI (maks. 20 MB) langsung dari browser, melewati batas body Vercel Studio.
 * Kelas terpisah karena otorisasinya tiket, bukan JwtAuthGuard.
 */
@ApiTags('Website AI Assistant')
@Controller('api/uploads/knowledge-document')
export class KnowledgeDocumentUploadController {
  constructor(private readonly service: AiAssistantService) {}

  @Post()
  @ApiOperation({
    summary: 'Upload a document (max 20 MB) to the AI assistant using an upload ticket',
    description:
      'Tanpa Bearer token — otorisasi lewat header `X-Upload-Ticket` dari POST .../ai-assistant/documents/upload-ticket.',
  })
  @ApiHeader({
    name: 'X-Upload-Ticket',
    required: true,
    description: 'Tiket dari POST .../ai-assistant/documents/upload-ticket.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'PDF, DOCX, TXT, atau Markdown, maks. 20 MB.',
        },
      },
      required: ['file'],
    },
  })
  @ApiOkResponse({
    type: AiDocumentUploadResponseDto,
    description:
      'Dokumen tersimpan berstatus `pending` (diindeks di latar). `duplicate=true` = isi sama dengan dokumen yang sudah ada di folder itu.',
  })
  @ApiUnauthorizedResponse({ description: 'Tiket tidak valid atau kedaluwarsa.' })
  @ApiForbiddenResponse({
    description: 'Bukan editor aktif lagi, atau batas dokumen/penyimpanan paket tercapai.',
  })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: KNOWLEDGE_UPLOAD_MAX_BYTES } }))
  upload(
    @Headers('x-upload-ticket') ticket: string | undefined,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.service.uploadWithTicket(ticket, file);
  }
}
