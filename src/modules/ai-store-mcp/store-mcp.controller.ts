import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { All, Controller, HttpCode, Logger, NotFoundException, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { Repository } from 'typeorm';

import { WebsiteAiAssistant } from '../../entities/website-ai-assistant.entity';
import { Website } from '../../entities/website.entity';

import { CONTEXT_HEADER, sameSecret, verifyStoreMcpContext } from './store-mcp-context';
import { StoreMcpToolsService, StoreToolError } from './store-mcp-tools.service';
import { storeMcpConfig, storeMcpServerEnabled, type StoreMcpConfig } from './store-mcp.config';

const SERVER_INFO = { name: 'bagdja-website-store', version: '1.0.0' };

/**
 * Server MCP data toko (execution-plan knowledge-service §6.W), dipanggil HANYA oleh knowledge-service saat
 * Asisten AI website menjawab. Satu koneksi MCP untuk semua tenant; website dipilih dari klaim `external_ref`
 * header `X-Bagdja-Context` yang ditandatangani — argumen tool tidak bisa memilih website lain.
 * Stateless (tanpa sesi): setiap request membuat server baru.
 */
@ApiExcludeController()
@Controller('ai-store/mcp')
export class StoreMcpController {
  private readonly logger = new Logger(StoreMcpController.name);
  private readonly config: StoreMcpConfig;

  constructor(
    configService: ConfigService,
    private readonly tools: StoreMcpToolsService,
    @InjectRepository(Website) private readonly websiteRepo: Repository<Website>,
    @InjectRepository(WebsiteAiAssistant) private readonly assistantRepo: Repository<WebsiteAiAssistant>,
  ) {
    this.config = storeMcpConfig(configService);
  }

  @All()
  @HttpCode(200)
  async handle(@Req() request: Request, @Res() response: Response): Promise<void> {
    // Fitur mati → seolah tidak ada.
    if (!storeMcpServerEnabled(this.config)) throw new NotFoundException();

    const authorization = request.header('authorization') ?? '';
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization)?.[1] ?? '';
    if (!bearer || !sameSecret(bearer, this.config.token)) {
      response.status(401).json({ error: 'unauthorized' });
      return;
    }

    const contextHeader = request.header(CONTEXT_HEADER);
    const claims = verifyStoreMcpContext(contextHeader, this.config.contextSecret, this.config.publicUrl);
    if (!claims || claims.app !== this.config.appId) {
      response.status(401).json({ error: 'invalid context' });
      return;
    }

    const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: this.tools.definitions().map((tool) => ({
        ...tool,
        annotations: { title: tool.title, readOnlyHint: true, openWorldHint: false },
      })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (call) => {
      const name = call.params.name;
      try {
        // tools/list tidak butuh website (sinkron dari console); tools/call selalu butuh.
        const website = await this.websiteFor(claims.external_ref);
        const data = await this.tools.call(website, name, (call.params.arguments ?? {}) as Record<string, unknown>);
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data as Record<string, unknown> };
      } catch (error) {
        if (error instanceof StoreToolError) {
          return { isError: true, content: [{ type: 'text' as const, text: error.message }] };
        }
        this.logger.warn(`Store MCP tool ${name} failed for ${claims.external_ref ?? '-'}: ${describe(error)}`);
        return { isError: true, content: [{ type: 'text' as const, text: 'Data toko sedang tidak bisa diambil' }] };
      }
    });

    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      void transport.close().finally(() => server.close());
    };
    response.once('finish', cleanup);
    response.once('close', cleanup);

    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch (error) {
      cleanup();
      this.logger.error(`Store MCP request failed: ${describe(error)}`);
      if (!response.headersSent) {
        response.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'MCP request failed' }, id: null });
      }
    }
  }

  /** Website dari klaim: harus aktif dan Asisten AI-nya menyala (sama dengan syarat widget tampil). */
  private async websiteFor(websiteId: string | null): Promise<Website> {
    if (!websiteId || !/^[0-9a-f-]{36}$/i.test(websiteId)) {
      throw new StoreToolError('Pertanyaan ini tidak terhubung ke website mana pun');
    }
    const [website, assistant] = await Promise.all([
      this.websiteRepo.findOne({ where: { id: websiteId, is_active: true } }),
      this.assistantRepo.findOne({ where: { website_id: websiteId } }),
    ]);
    if (!website || !assistant?.is_enabled) throw new StoreToolError('Data toko website ini tidak tersedia');
    return website;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
