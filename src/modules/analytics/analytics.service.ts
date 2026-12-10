import { createHash } from 'node:crypto';

import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, LessThan, Repository } from 'typeorm';

import { Website, WebsiteAnalyticsEvent } from '../../entities';

import { maskIp, networkHash, networkSecretFromEnv } from './client-network';
import { TrackAnalyticsEventDto } from './dto/track-analytics-event.dto';

/** Jenis trafik yang dihitung: semua, organik (bukan tim), atau internal (tim). */
export type AnalyticsTraffic = 'all' | 'organic' | 'internal';
export const ANALYTICS_TRAFFIC: readonly AnalyticsTraffic[] = ['all', 'organic', 'internal'];

interface DailyAnalyticsRow {
  date: string;
  page_views: string;
  unique_visitors: string;
  cta_clicks: string;
}

interface CountRow {
  label: string;
  count: string;
}

let lastRetentionCleanupAt = 0;
let retentionCleanup: Promise<void> | null = null;
const RETENTION_DAYS = 180;
const RECENT_VISITS_LIMIT = 50;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Website)
    private readonly websiteRepo: Repository<Website>,
    @InjectRepository(WebsiteAnalyticsEvent)
    private readonly eventRepo: Repository<WebsiteAnalyticsEvent>,
  ) {}

  async track(slug: string, input: TrackAnalyticsEventDto, clientIp: string | null = null): Promise<{ recorded: true }> {
    const website = await this.websiteRepo.findOne({ where: { slug, is_active: true } });
    if (!website) throw new NotFoundException('Website not found');

    await this.cleanupExpiredEvents();
    const pagePath = new URL(input.page_path, 'https://analytics.invalid').pathname;
    await this.eventRepo.save(this.eventRepo.create({
      website_id: website.id,
      event_type: input.event_type,
      visitor_hash: createHash('sha256').update(input.visitor_id).digest('hex'),
      page_path: pagePath.slice(0, 500),
      source: input.source?.trim() || 'Langsung',
      label: input.event_type === 'cta_click' ? input.label?.trim() || 'CTA' : null,
      is_internal_device: input.internal === true,
      network_hash: networkHash(website.id, clientIp, networkSecretFromEnv()),
      ip_masked: clientIp ? maskIp(clientIp) : null,
    }));

    return { recorded: true };
  }

  /**
   * Ringkasan statistik. `viewerIp` = IP orang yang sedang membuka Studio: event dari jaringan yang
   * sama dianggap internal ("jaringan Anda saat ini"), di samping event dari perangkat yang ditandai.
   */
  async getOverview(websiteId: string, days: 7 | 30 | 90, traffic: AnalyticsTraffic = 'all', viewerIp: string | null = null) {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const viewerHash = networkHash(websiteId, viewerIp, networkSecretFromEnv());
    const scoped = this.trafficCondition(traffic, viewerHash);

    const [summary, dailyRows, topPages, topSources, topCtas, split] = await Promise.all([
      this.eventRepo.createQueryBuilder('event')
        .select("COUNT(*) FILTER (WHERE event.event_type = 'page_view')", 'page_views')
        .addSelect("COUNT(DISTINCT event.visitor_hash) FILTER (WHERE event.event_type = 'page_view')", 'unique_visitors')
        .addSelect("COUNT(*) FILTER (WHERE event.event_type = 'cta_click')", 'cta_clicks')
        .where('event.website_id = :websiteId', { websiteId })
        .andWhere('event.created_at >= :start', { start })
        .andWhere(scoped)
        .getRawOne<{ page_views: string; unique_visitors: string; cta_clicks: string }>(),
      this.eventRepo.createQueryBuilder('event')
        .select("TO_CHAR(event.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')", 'date')
        .addSelect("COUNT(*) FILTER (WHERE event.event_type = 'page_view')", 'page_views')
        .addSelect("COUNT(DISTINCT event.visitor_hash) FILTER (WHERE event.event_type = 'page_view')", 'unique_visitors')
        .addSelect("COUNT(*) FILTER (WHERE event.event_type = 'cta_click')", 'cta_clicks')
        .where('event.website_id = :websiteId', { websiteId })
        .andWhere('event.created_at >= :start', { start })
        .andWhere(scoped)
        .groupBy("TO_CHAR(event.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')")
        .orderBy('date', 'ASC')
        .getRawMany<DailyAnalyticsRow>(),
      this.countBy(websiteId, start, 'page_path', 'page_view', traffic, viewerHash),
      this.countBy(websiteId, start, 'source', 'page_view', traffic, viewerHash),
      this.countBy(websiteId, start, 'label', 'cta_click', traffic, viewerHash),
      this.trafficSplit(websiteId, start, viewerHash),
    ]);

    const dailyByDate = new Map(dailyRows.map((row) => [row.date, row]));
    const daily: Array<{ date: string; pageViews: number; uniqueVisitors: number; ctaClicks: number }> = [];
    for (let offset = 0; offset < days; offset += 1) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + offset);
      const key = date.toISOString().slice(0, 10);
      const row = dailyByDate.get(key);
      daily.push({
        date: key,
        pageViews: Number(row?.page_views ?? 0),
        uniqueVisitors: Number(row?.unique_visitors ?? 0),
        ctaClicks: Number(row?.cta_clicks ?? 0),
      });
    }

    return {
      days,
      summary: {
        pageViews: Number(summary?.page_views ?? 0),
        uniqueVisitors: Number(summary?.unique_visitors ?? 0),
        ctaClicks: Number(summary?.cta_clicks ?? 0),
      },
      daily,
      topPages,
      topSources,
      topCtas,
      traffic,
      trafficSplit: split,
      viewer: {
        ipMasked: viewerIp ? maskIp(viewerIp) : null,
        networkMatching: viewerHash !== null,
      },
    };
  }

  /** Kunjungan terbaru (bukti per kunjungan): waktu, halaman, sumber, IP tersamar, penanda internal. */
  async getRecentVisits(websiteId: string, viewerIp: string | null = null) {
    const viewerHash = networkHash(websiteId, viewerIp, networkSecretFromEnv());
    const rows = await this.eventRepo.find({
      where: { website_id: websiteId, event_type: 'page_view' },
      order: { created_at: 'DESC' },
      take: RECENT_VISITS_LIMIT,
    });
    return {
      viewer: {
        ipMasked: viewerIp ? maskIp(viewerIp) : null,
        networkMatching: viewerHash !== null,
      },
      visits: rows.map((row) => ({
        createdAt: row.created_at.toISOString(),
        pagePath: row.page_path,
        source: row.source,
        ipMasked: row.ip_masked,
        internalDevice: row.is_internal_device,
        yourNetwork: viewerHash !== null && row.network_hash === viewerHash,
      })),
    };
  }

  /** Jumlah kunjungan halaman per jenis: perangkat tim, jaringan penonton saat ini, organik. */
  private async trafficSplit(websiteId: string, start: Date, viewerHash: string | null) {
    const builder = this.eventRepo.createQueryBuilder('event')
      .select('COUNT(*) FILTER (WHERE event.is_internal_device = true)', 'internal_device')
      .where('event.website_id = :websiteId', { websiteId })
      .andWhere('event.created_at >= :start', { start })
      .andWhere("event.event_type = 'page_view'");
    if (viewerHash) {
      builder
        .addSelect('COUNT(*) FILTER (WHERE event.is_internal_device = false AND event.network_hash = :viewerHash)', 'internal_network')
        .addSelect(
          'COUNT(*) FILTER (WHERE event.is_internal_device = false AND (event.network_hash IS NULL OR event.network_hash <> :viewerHash))',
          'organic',
        )
        .setParameter('viewerHash', viewerHash);
    } else {
      builder
        .addSelect('0', 'internal_network')
        .addSelect('COUNT(*) FILTER (WHERE event.is_internal_device = false)', 'organic');
    }
    const row = await builder.getRawOne<{ internal_device: string; internal_network: string; organic: string }>();
    return {
      organic: Number(row?.organic ?? 0),
      internalDevice: Number(row?.internal_device ?? 0),
      internalNetwork: Number(row?.internal_network ?? 0),
    };
  }

  /** Kondisi WHERE jenis trafik sebagai Brackets — dipasang lewat `andWhere` SETELAH `where()`. */
  private trafficCondition(traffic: AnalyticsTraffic, viewerHash: string | null): Brackets {
    return new Brackets((qb) => {
      if (traffic === 'organic') {
        qb.where('event.is_internal_device = false');
        if (viewerHash) qb.andWhere('(event.network_hash IS NULL OR event.network_hash <> :viewerHash)', { viewerHash });
      } else if (traffic === 'internal') {
        if (viewerHash) qb.where('(event.is_internal_device = true OR event.network_hash = :viewerHash)', { viewerHash });
        else qb.where('event.is_internal_device = true');
      } else {
        qb.where('1 = 1');
      }
    });
  }

  private async countBy(
    websiteId: string,
    start: Date,
    column: 'page_path' | 'source' | 'label',
    eventType: 'page_view' | 'cta_click',
    traffic: AnalyticsTraffic = 'all',
    viewerHash: string | null = null,
  ): Promise<Array<{ label: string; count: number }>> {
    const rows = await this.eventRepo.createQueryBuilder('event')
      .select(`event.${column}`, 'label')
      .addSelect('COUNT(*)', 'count')
      .where('event.website_id = :websiteId', { websiteId })
      .andWhere('event.created_at >= :start', { start })
      .andWhere('event.event_type = :eventType', { eventType })
      .andWhere(`event.${column} IS NOT NULL`)
      .andWhere(this.trafficCondition(traffic, viewerHash))
      .groupBy(`event.${column}`)
      .orderBy('count', 'DESC')
      .limit(10)
      .getRawMany<CountRow>();
    return rows.map((row) => ({ label: row.label, count: Number(row.count) }));
  }

  private async cleanupExpiredEvents(): Promise<void> {
    const now = Date.now();
    if (now - lastRetentionCleanupAt < CLEANUP_INTERVAL_MS) return;
    if (retentionCleanup) return retentionCleanup;
    const cutoff = new Date(now - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    retentionCleanup = this.eventRepo.delete({ created_at: LessThan(cutoff) })
      .then(() => {
        lastRetentionCleanupAt = Date.now();
      })
      .then(() => undefined)
      .finally(() => {
        retentionCleanup = null;
      });
    await retentionCleanup;
  }
}
