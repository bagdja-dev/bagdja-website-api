import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsCountDto {
  @ApiProperty({ example: '/produk/kopi' })
  label: string;

  @ApiProperty({ example: 42 })
  count: number;
}

export class AnalyticsSummaryDto {
  @ApiProperty({ example: 1240, description: 'Kunjungan halaman pada rentang & jenis trafik terpilih.' })
  pageViews: number;

  @ApiProperty({ example: 830, description: 'Perkiraan pengunjung unik (dari ID sesi sementara).' })
  uniqueVisitors: number;

  @ApiProperty({ example: 57, description: 'Klik tombol penting (WhatsApp, pesan, booking, dll).' })
  ctaClicks: number;
}

export class AnalyticsDailyDto {
  @ApiProperty({ example: '2026-12-10', description: 'Tanggal UTC (YYYY-MM-DD).' })
  date: string;

  @ApiProperty({ example: 120 })
  pageViews: number;

  @ApiProperty({ example: 80 })
  uniqueVisitors: number;

  @ApiProperty({ example: 6 })
  ctaClicks: number;
}

export class AnalyticsTrafficSplitDto {
  @ApiProperty({ example: 1154, description: 'Kunjungan halaman organik (bukan perangkat tim, bukan jaringan penonton saat ini).' })
  organic: number;

  @ApiProperty({ example: 52, description: 'Kunjungan halaman dari browser yang ditandai "perangkat tim".' })
  internalDevice: number;

  @ApiProperty({ example: 34, description: 'Kunjungan halaman dari jaringan yang sama dengan penonton Studio saat ini (selain perangkat tim).' })
  internalNetwork: number;
}

export class AnalyticsViewerDto {
  @ApiProperty({ example: '103.21.xxx.xxx', nullable: true, type: String, description: 'IP tersamar penonton Studio saat ini.' })
  ipMasked: string | null;

  @ApiProperty({ example: true, description: 'false bila ANALYTICS_NETWORK_SECRET belum diatur (pencocokan jaringan nonaktif).' })
  networkMatching: boolean;
}

export class AnalyticsOverviewResponseDto {
  @ApiProperty({ enum: [7, 30, 90], example: 7 })
  days: 7 | 30 | 90;

  @ApiProperty({ type: AnalyticsSummaryDto })
  summary: AnalyticsSummaryDto;

  @ApiProperty({ type: [AnalyticsDailyDto] })
  daily: AnalyticsDailyDto[];

  @ApiProperty({ type: [AnalyticsCountDto], description: 'Maks. 10 halaman teratas.' })
  topPages: AnalyticsCountDto[];

  @ApiProperty({ type: [AnalyticsCountDto], description: 'Maks. 10 sumber kunjungan teratas.' })
  topSources: AnalyticsCountDto[];

  @ApiProperty({ type: [AnalyticsCountDto], description: 'Maks. 10 CTA teratas.' })
  topCtas: AnalyticsCountDto[];

  @ApiProperty({ enum: ['all', 'organic', 'internal'], example: 'organic', description: 'Jenis trafik yang dihitung di summary/daily/top*.' })
  traffic: 'all' | 'organic' | 'internal';

  @ApiProperty({ type: AnalyticsTrafficSplitDto, description: 'Rincian kunjungan halaman per jenis trafik (selalu dari semua trafik).' })
  trafficSplit: AnalyticsTrafficSplitDto;

  @ApiProperty({ type: AnalyticsViewerDto })
  viewer: AnalyticsViewerDto;
}

export class AnalyticsVisitDto {
  @ApiProperty({ example: '2026-12-10T08:15:00.000Z' })
  createdAt: string;

  @ApiProperty({ example: '/produk/kopi' })
  pagePath: string;

  @ApiProperty({ example: 'instagram' })
  source: string;

  @ApiProperty({ example: '103.21.xxx.xxx', nullable: true, type: String, description: 'IP tersamar; null untuk event sebelum fitur ini.' })
  ipMasked: string | null;

  @ApiProperty({ example: false, description: 'Dari browser yang ditandai "perangkat tim".' })
  internalDevice: boolean;

  @ApiProperty({ example: true, description: 'Dari jaringan yang sama dengan penonton Studio saat ini.' })
  yourNetwork: boolean;
}

export class AnalyticsRecentVisitsResponseDto {
  @ApiProperty({ type: AnalyticsViewerDto })
  viewer: AnalyticsViewerDto;

  @ApiProperty({ type: [AnalyticsVisitDto], description: '50 kunjungan halaman terbaru, terbaru dulu.' })
  visits: AnalyticsVisitDto[];
}
