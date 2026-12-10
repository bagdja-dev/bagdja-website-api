import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';

import { JwtAuthGuard, Roles, RolesGuard, TenantStaffGuard } from '../../common/auth';

import { ANALYTICS_TRAFFIC, AnalyticsService, type AnalyticsTraffic } from './analytics.service';
import { clientIpFrom } from './client-network';
import { AnalyticsOverviewResponseDto, AnalyticsRecentVisitsResponseDto } from './dto/analytics-response.dto';
import { TrackAnalyticsEventDto } from './dto/track-analytics-event.dto';

@ApiTags('Website Analytics')
@Controller('api/websites/:websiteId/analytics')
@UseGuards(JwtAuthGuard, TenantStaffGuard, RolesGuard)
@ApiBearerAuth()
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get()
  @Roles('viewer')
  @ApiOperation({
    summary: 'Get website analytics overview for the last 7, 30, or 90 days',
    description:
      'Trafik internal = event dari browser yang ditandai "perangkat tim" ATAU dari jaringan yang sama dengan pemanggil saat ini (dicocokkan lewat HMAC jaringan, IP mentah tidak disimpan).',
  })
  @ApiQuery({ name: 'days', required: false, enum: ['7', '30', '90'] })
  @ApiQuery({ name: 'traffic', required: false, enum: ['all', 'organic', 'internal'], description: 'Default all.' })
  @ApiOkResponse({ type: AnalyticsOverviewResponseDto, description: 'Ringkasan, tren harian, peringkat, dan rincian trafik internal/organik.' })
  getOverview(
    @Param('websiteId') websiteId: string,
    @Req() request: Request,
    @Query('days') days?: string,
    @Query('traffic') traffic?: string,
  ): Promise<AnalyticsOverviewResponseDto> {
    const period = this.parsePeriod(days);
    return this.analyticsService.getOverview(websiteId, period, this.parseTraffic(traffic), clientIpFrom(request.headers, request.ip));
  }

  @Get('visits')
  @Roles('admin')
  @ApiOperation({
    summary: 'List the 50 most recent page visits with masked IP and internal-traffic markers (admin+)',
    description: 'Untuk membuktikan kunjungan organik vs milik tim: IP tersamar, penanda perangkat tim, dan apakah dari jaringan pemanggil saat ini.',
  })
  @ApiOkResponse({ type: AnalyticsRecentVisitsResponseDto, description: '50 kunjungan halaman terbaru beserta penanda internal.' })
  getRecentVisits(@Param('websiteId') websiteId: string, @Req() request: Request): Promise<AnalyticsRecentVisitsResponseDto> {
    return this.analyticsService.getRecentVisits(websiteId, clientIpFrom(request.headers, request.ip));
  }

  private parseTraffic(traffic?: string): AnalyticsTraffic {
    if (traffic === undefined) return 'all';
    if ((ANALYTICS_TRAFFIC as readonly string[]).includes(traffic)) return traffic as AnalyticsTraffic;
    throw new BadRequestException('traffic must be all, organic, or internal');
  }

  private parsePeriod(days?: string): 7 | 30 | 90 {
    if (days === undefined || days === '7') return 7;
    if (days === '30') return 30;
    if (days === '90') return 90;
    throw new BadRequestException('days must be 7, 30, or 90');
  }
}

@ApiTags('Public (No Auth)')
@Controller('api/public/sites/:slug/analytics')
export class PublicAnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Post('events')
  @ApiOperation({
    summary: 'Record a privacy-conscious public website analytics event',
    description: 'IP pengunjung (header x-bagdja-client-ip dari proxy renderer) hanya dipakai untuk HMAC jaringan & IP tersamar; IP mentah tidak disimpan.',
  })
  @ApiOkResponse({ description: 'Event tercatat.', schema: { example: { recorded: true } } })
  track(@Param('slug') slug: string, @Body() event: TrackAnalyticsEventDto, @Req() request: Request) {
    return this.analyticsService.track(slug, event, clientIpFrom(request.headers, request.ip));
  }
}
