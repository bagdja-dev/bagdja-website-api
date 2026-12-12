import { BadRequestException, Controller, Get, Header, Headers, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';

import { CompanyProfileService } from '../company-profile/company-profile.service';

import { AndroidAssetLinksService } from './android-asset-links.service';
import { PublicService } from './public.service';

@ApiTags('Public (No Auth)')
@Controller('api/public')
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly androidAssetLinks: AndroidAssetLinksService,
    private readonly companyProfileService: CompanyProfileService,
  ) {}

  @Get('realtime/ws-token')
  async getRealtimeWsToken(): Promise<{ access_token: string; expires_in: number; channels: string[] }> {
    return this.publicService.getRealtimeWsToken();
  }

  @Get('resolve-domain')
  @ApiOperation({ summary: 'Resolve a verified custom domain to its website slug (for web renderer middleware)' })
  @ApiQuery({ name: 'host', required: true, example: 'www.mybusiness.com' })
  async resolveDomain(@Query('host') host: string) {
    return this.publicService.resolveDomain(host);
  }

  @Get('android-asset-links')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get Digital Asset Links for a verified website host' })
  @ApiQuery({ name: 'host', required: true, example: 'shop.sites.bagdja.com' })
  async getAndroidAssetLinks(@Query('host') host: string) {
    if (typeof host !== 'string' || !host.trim()) {
      throw new BadRequestException('host query parameter is required');
    }
    return this.androidAssetLinks.getAssetLinks(host);
  }

  @Get('sites/:slug/languages')
  async getWebsiteLanguages(@Param('slug') slug: string) {
    return this.companyProfileService.findPublicLanguages(slug);
  }

  @Get('sites/:slug/clients')
  @Header('Vary', 'Accept-Language')
  async getWebsiteClients(
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Query('category') category?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.companyProfileService.findPublicClients(slug, locale, category, acceptLanguage);
  }

  @Get('sites/:slug/portfolio-projects')
  @Header('Vary', 'Accept-Language')
  async getPortfolioProjects(
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.companyProfileService.findPublicPortfolioProjects(slug, locale, acceptLanguage);
  }

  @Get('sites/:slug/portfolio-categories')
  @Header('Vary', 'Accept-Language')
  async getPortfolioCategories(
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.companyProfileService.findPublicPortfolioCategories(slug, locale, acceptLanguage);
  }

  @Get('sites/:slug/portfolio-projects/:projectSlug')
  @Header('Vary', 'Accept-Language')
  async getPortfolioProject(
    @Param('slug') slug: string,
    @Param('projectSlug') projectSlug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.companyProfileService.findPublicPortfolioProject(slug, projectSlug, locale, acceptLanguage);
  }

  @Get('shipping/areas')
  @ApiOperation({ summary: 'Cari wilayah untuk autocomplete alamat checkout — proxy ke bagdja-shipping-service' })
  @ApiQuery({ name: 'q', required: true, example: 'jakarta' })
  async searchShippingAreas(@Query('q') q: string) {
    return this.publicService.searchShippingAreas(q ?? '');
  }

  @Get('sites/:slug')
  @ApiOperation({ summary: 'Get website profile by slug (for web renderer)' })
  @ApiOkResponse({
    description:
      'Profil website publik + `subscription_inactive` (paywall) + `ai_assistant` ' +
      '(`{ widget_key, script_url }` bila modul Asisten AI aktif & widget dinyalakan, selain itu null).',
  })
  async getWebsite(@Param('slug') slug: string) {
    return this.publicService.getWebsiteBySlug(slug);
  }

  @Get('sites/:slug/login-branding')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'Get public login branding for a website' })
  async getWebsiteLoginBranding(@Param('slug') slug: string) {
    return this.publicService.getLoginBrandingBySlug(slug);
  }

  @Get('sites/:slug/search-console-verification/:filename')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'Get an exact Google Search Console verification file for a website' })
  async getSearchConsoleVerification(
    @Param('slug') slug: string,
    @Param('filename') filename: string,
  ) {
    return this.publicService.getSearchConsoleVerification(slug, filename);
  }

  @Get('sites/:slug/home')
  @Header('Vary', 'Accept-Language')
  @ApiOperation({ summary: 'Get home page with sections' })
  async getHomePage(
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.publicService.getHomePage(slug, locale, acceptLanguage);
  }

  @Get('sites/:slug/pages/:pageSlug')
  @Header('Vary', 'Accept-Language')
  @ApiOperation({ summary: 'Get a specific page by slug with sections' })
  async getPage(
    @Param('slug') slug: string,
    @Param('pageSlug') pageSlug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.publicService.getPageBySlug(slug, pageSlug, locale, acceptLanguage);
  }

  @Get('sites/:slug/categories')
  @Header('Vary', 'Accept-Language')
  @ApiOperation({ summary: 'Get active categories for a website' })
  async getCategories(
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.publicService.getCategories(slug, locale, acceptLanguage);
  }

  @Get('sites/:slug/products')
  @Header('Vary', 'Accept-Language')
  @ApiOperation({
    summary:
      'List produk/layanan publik — paginated: page/size/sort/filter[type] (`all` = semua)/filter[category_id] (satu id atau beberapa dipisah koma)/search',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'size', required: false, example: 20 })
  @ApiQuery({ name: 'type', required: false, example: 'service', description: 'Alias filter[type] (backward-compat)' })
  async getProducts(
    @Param('slug') slug: string,
    @Query() query: Record<string, unknown>,
    @Query('locale') locale?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.publicService.getProducts(slug, query, locale, acceptLanguage);
  }

  @Get('sites/:slug/locations')
  @ApiOperation({ summary: 'Get public locations for a website' })
  @ApiQuery({ name: 'type', required: false, example: 'branch' })
  async getLocations(
    @Param('slug') slug: string,
    @Query('type') type?: string,
  ) {
    return this.publicService.getLocations(slug, type);
  }

  @Get('sites/:slug/faqs')
  @ApiOperation({ summary: 'Get public FAQs for a website' })
  @ApiQuery({ name: 'category', required: false, example: 'general' })
  async getFaqs(
    @Param('slug') slug: string,
    @Query('category') category?: string,
  ) {
    return this.publicService.getFaqs(slug, category);
  }

  @Get('sites/:slug/fulfillment-flows/:flowId')
  @ApiOperation({ summary: 'Get an active service fulfillment flow for a website' })
  async getFulfillmentFlow(
    @Param('slug') slug: string,
    @Param('flowId') flowId: string,
  ) {
    return this.publicService.getFulfillmentFlow(slug, flowId);
  }

  @Get('sites/:slug/blog-posts')
  @ApiOperation({ summary: 'Get published blog posts for a website (optional search / id filter)' })
  @ApiQuery({ name: 'search', required: false, example: 'rambut' })
  @ApiQuery({ name: 'ids', required: false, example: 'uuid1,uuid2', description: 'Comma-separated post IDs' })
  async getBlogPosts(
    @Param('slug') slug: string,
    @Query('search') search?: string,
    @Query('ids') ids?: string,
  ) {
    const idList = ids ? ids.split(',').map((id) => id.trim()).filter(Boolean) : undefined;
    return this.publicService.getBlogPosts(slug, search, idList);
  }

  @Get('sites/:slug/blog-posts/:postSlug')
  @ApiOperation({ summary: 'Get a published blog post by slug' })
  async getBlogPost(
    @Param('slug') slug: string,
    @Param('postSlug') postSlug: string,
  ) {
    return this.publicService.getBlogPostBySlug(slug, postSlug);
  }
}
