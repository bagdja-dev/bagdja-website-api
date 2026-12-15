import { createHmac } from 'crypto';
import type { Server as HttpServer } from 'http';
import type { AddressInfo } from 'net';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ConfigService } from '@nestjs/config';
import * as express from 'express';
import type { Repository } from 'typeorm';

import type { WebsiteAiAssistant } from '../../entities/website-ai-assistant.entity';
import type { Website } from '../../entities/website.entity';

import { StoreMcpToolsService, StoreToolError } from './store-mcp-tools.service';
import { StoreMcpController } from './store-mcp.controller';

const TOKEN = 'store-mcp-test-token';
const SECRET = 'bkctx_test-secret';
const APP_ID = 'wb-app';
const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';

function sign(claims: Record<string, unknown>, secret = SECRET): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

describe('StoreMcpController', () => {
  let server: HttpServer;
  let url: string;
  let env: Record<string, string>;
  const tools = {
    definitions: jest.fn(() => [
      { name: 'list_categories', title: 'Kategori', description: 'Daftar kategori', inputSchema: { type: 'object', properties: {} } },
    ]),
    call: jest.fn(),
  };
  const websiteRepo = { findOne: jest.fn() };
  const assistantRepo = { findOne: jest.fn() };

  const claims = (overrides: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return { org: 'org-1', app: APP_ID, external_ref: WEBSITE_ID, widget: 3, channel: 'widget', aud: url, iat: now, exp: now + 60, ...overrides };
  };

  async function connect(options: { token?: string; context?: string } = {}) {
    const client = new Client({ name: 'test', version: '1' });
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: {
        headers: { authorization: `Bearer ${options.token ?? TOKEN}`, 'x-bagdja-context': options.context ?? sign(claims()) },
      },
    });
    await client.connect(transport);
    return client;
  }

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    env = {};
    const config = { get: (key: string) => env[key] } as unknown as ConfigService;
    // Controller dibuat per request agar env yang diubah tiap tes terbaca.
    app.all('/ai-store/mcp', (req, res) => {
      const controller = new StoreMcpController(
        config,
        tools as unknown as StoreMcpToolsService,
        websiteRepo as unknown as Repository<Website>,
        assistantRepo as unknown as Repository<WebsiteAiAssistant>,
      );
      controller.handle(req, res).catch((error: { status?: number }) => res.status(error.status ?? 500).end());
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ai-store/mcp`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(env, {
      AI_STORE_MCP_TOKEN: TOKEN,
      AI_STORE_MCP_CONTEXT_SECRET: SECRET,
      AI_STORE_MCP_URL: url,
      CLIENT_APP_ID: APP_ID,
    });
    websiteRepo.findOne.mockResolvedValue({ id: WEBSITE_ID, slug: 'tokokopi', is_active: true });
    assistantRepo.findOne.mockResolvedValue({ website_id: WEBSITE_ID, is_enabled: true });
  });

  it('answers 404 while the store MCP is not configured', async () => {
    env.AI_STORE_MCP_TOKEN = '';
    const response = await fetch(url, { method: 'POST' });
    expect(response.status).toBe(404);
  });

  it('rejects a wrong bearer token', async () => {
    await expect(connect({ token: 'wrong' })).rejects.toThrow();
  });

  it.each([
    ['another secret', () => sign(claims(), 'bkctx_other')],
    ['another audience', () => sign(claims({ aud: 'https://evil.example/mcp' }))],
    ['an expired context', () => sign(claims({ exp: Math.floor(Date.now() / 1000) - 1 }))],
    ['another app', () => sign(claims({ app: 'other-app' }))],
  ])('rejects a context signed for %s', async (_label, context) => {
    await expect(connect({ context: context() })).rejects.toThrow();
  });

  it('lists tools as read-only', async () => {
    const client = await connect();
    const { tools: listed } = await client.listTools();
    expect(listed).toEqual([expect.objectContaining({ name: 'list_categories', annotations: expect.objectContaining({ readOnlyHint: true }) })]);
    await client.close();
  });

  it('calls a tool for the website named in the signed context, not in the arguments', async () => {
    tools.call.mockResolvedValue({ items: [{ name: 'Kopi' }] });
    const client = await connect();
    const result = await client.callTool({ name: 'list_categories', arguments: { website_id: 'someone-else' } });
    expect(websiteRepo.findOne).toHaveBeenCalledWith({ where: { id: WEBSITE_ID, is_active: true } });
    expect(tools.call).toHaveBeenCalledWith(expect.objectContaining({ id: WEBSITE_ID }), 'list_categories', { website_id: 'someone-else' });
    expect(result.structuredContent).toEqual({ items: [{ name: 'Kopi' }] });
    expect(result.isError).toBeFalsy();
    await client.close();
  });

  it('refuses tool calls when the website AI assistant is disabled', async () => {
    assistantRepo.findOne.mockResolvedValue({ website_id: WEBSITE_ID, is_enabled: false });
    const client = await connect();
    const result = await client.callTool({ name: 'list_categories', arguments: {} });
    expect(result.isError).toBe(true);
    expect(tools.call).not.toHaveBeenCalled();
    await client.close();
  });

  it('refuses tool calls without a website in the context', async () => {
    const client = await connect({ context: sign(claims({ external_ref: null })) });
    const result = await client.callTool({ name: 'list_categories', arguments: {} });
    expect(result.isError).toBe(true);
    expect(websiteRepo.findOne).not.toHaveBeenCalled();
    await client.close();
  });

  it('returns tool input errors as text and hides unexpected errors', async () => {
    const client = await connect();
    tools.call.mockRejectedValueOnce(new StoreToolError('slug wajib diisi'));
    const bad = await client.callTool({ name: 'list_categories', arguments: {} });
    expect(bad).toMatchObject({ isError: true, content: [{ type: 'text', text: 'slug wajib diisi' }] });

    tools.call.mockRejectedValueOnce(new Error('connection refused 10.0.0.5'));
    const failed = await client.callTool({ name: 'list_categories', arguments: {} });
    expect(failed).toMatchObject({ isError: true, content: [{ type: 'text', text: 'Data toko sedang tidak bisa diambil' }] });
    await client.close();
  });
});
