import { Prisma, PrismaClient } from '@prisma/client';
import { ANALYTICS_TIMEZONE, localDay } from './AnalyticsIngest';

export const ANALYTICS_PERIODS = [7, 30, 90] as const;
export type AnalyticsPeriod = typeof ANALYTICS_PERIODS[number];

type Db = Pick<PrismaClient, '$queryRaw'>;

const TZ = Prisma.raw(`'${ANALYTICS_TIMEZONE}'`);
const LOCAL_DAY = Prisma.sql`(s."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE ${TZ})::date`;
// Visitantes = soma dos visitantes únicos de cada dia (o hash muda todo dia por privacidade).
const VISITORS = Prisma.sql`count(DISTINCT ${LOCAL_DAY}::text || s."visitorHash")::int`;
// Rejeição no critério do GA4: sessão sem 2+ páginas, sem 10s engajados e sem cadastro.
const BOUNCES = Prisma.sql`count(*) FILTER (WHERE s."pageviews" < 2 AND s."engagedMs" < 10000 AND NOT s."converted")::int`;

interface Range { start: Date; end: Date }

interface SummaryRow {
  sessions: number; visitors: number; pageviews: number; avgEngagedMs: number; pagesPerSession: number;
  bounces: number; aiSessions: number; signups: number;
}
interface BreakdownRow { key: string; sessions: number; visitors: number; avgEngagedMs: number; bounces: number; signups: number }

function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

async function resolveRange(db: Db, fromDay: string, toDayExclusive: string): Promise<Range> {
  const [row] = await db.$queryRaw<Array<{ start: Date; end: Date }>>`
    SELECT (${fromDay}::date::timestamp AT TIME ZONE ${TZ}) AT TIME ZONE 'UTC' AS "start",
           (${toDayExclusive}::date::timestamp AT TIME ZONE ${TZ}) AT TIME ZONE 'UTC' AS "end"`;
  return row;
}

const inRange = (range: Range) => Prisma.sql`s."startedAt" >= ${range.start} AND s."startedAt" < ${range.end}`;

async function summary(db: Db, range: Range) {
  const [row] = await db.$queryRaw<SummaryRow[]>`
    SELECT count(*)::int AS "sessions",
           ${VISITORS} AS "visitors",
           coalesce(sum(s."pageviews"), 0)::int AS "pageviews",
           coalesce(avg(s."engagedMs"), 0)::float AS "avgEngagedMs",
           coalesce(avg(s."pageviews"), 0)::float AS "pagesPerSession",
           ${BOUNCES} AS "bounces",
           count(*) FILTER (WHERE s."channel" = 'AI')::int AS "aiSessions",
           count(*) FILTER (WHERE s."converted")::int AS "signups"
    FROM "AnalyticsSession" s WHERE ${inRange(range)}`;
  const crawler = await db.$queryRaw<Array<{ hits: number }>>`
    SELECT count(*)::int AS "hits" FROM "AnalyticsCrawlerHit" c
    WHERE c."createdAt" >= ${range.start} AND c."createdAt" < ${range.end}`;
  return {
    sessions: row.sessions,
    visitors: row.visitors,
    pageviews: row.pageviews,
    avgEngagedSeconds: Math.round(row.avgEngagedMs / 100) / 10,
    pagesPerSession: Math.round(row.pagesPerSession * 100) / 100,
    bounceRate: row.sessions ? row.bounces / row.sessions : 0,
    aiSessions: row.aiSessions,
    aiShare: row.sessions ? row.aiSessions / row.sessions : 0,
    signups: row.signups,
    conversionRate: row.sessions ? row.signups / row.sessions : 0,
    crawlerHits: crawler[0]?.hits ?? 0,
  };
}

const BREAKDOWN_COLUMNS = {
  channel: Prisma.sql`s."channel"`,
  aiSource: Prisma.sql`s."aiSource"`,
  referrer: Prisma.sql`s."referrerHost"`,
  device: Prisma.sql`s."deviceType"`,
  browser: Prisma.sql`s."browser"`,
  os: Prisma.sql`s."os"`,
  entryPath: Prisma.sql`s."entryPath"`,
  utm: Prisma.sql`concat_ws(' / ', s."utmSource", coalesce(s."utmMedium", '—'), coalesce(s."utmCampaign", '—'))`,
} as const;

async function breakdown(db: Db, range: Range, column: keyof typeof BREAKDOWN_COLUMNS, limit: number, where = Prisma.empty) {
  const expr = BREAKDOWN_COLUMNS[column];
  const rows = await db.$queryRaw<BreakdownRow[]>`
    SELECT coalesce(${expr}, '(não definido)') AS "key",
           count(*)::int AS "sessions",
           ${VISITORS} AS "visitors",
           coalesce(avg(s."engagedMs"), 0)::float AS "avgEngagedMs",
           ${BOUNCES} AS "bounces",
           count(*) FILTER (WHERE s."converted")::int AS "signups"
    FROM "AnalyticsSession" s
    WHERE ${inRange(range)} ${where}
    GROUP BY 1 ORDER BY "sessions" DESC, "key" ASC LIMIT ${limit}`;
  return rows.map(row => ({
    key: row.key,
    sessions: row.sessions,
    visitors: row.visitors,
    avgEngagedSeconds: Math.round(row.avgEngagedMs / 100) / 10,
    bounceRate: row.sessions ? row.bounces / row.sessions : 0,
    signups: row.signups,
  }));
}

export async function buildAnalyticsReport(db: Db, days: AnalyticsPeriod, now = new Date()) {
  const today = localDay(now);
  const fromDay = shiftDay(today, -(days - 1));
  const [current, previous] = await Promise.all([
    resolveRange(db, fromDay, shiftDay(today, 1)),
    resolveRange(db, shiftDay(fromDay, -days), fromDay),
  ]);

  const [
    currentSummary, previousSummary, daily, channels, aiSources, referrers, utms, devices, browsers, systems, entryPages,
    pages, funnel, ctas, crawlerBots, crawlerPaths,
  ] = await Promise.all([
    summary(db, current),
    summary(db, previous),
    db.$queryRaw<Array<{ day: string; sessions: number; visitors: number; aiSessions: number; pageviews: number }>>`
      SELECT to_char(${LOCAL_DAY}, 'YYYY-MM-DD') AS "day", count(*)::int AS "sessions",
             count(DISTINCT s."visitorHash")::int AS "visitors",
             count(*) FILTER (WHERE s."channel" = 'AI')::int AS "aiSessions",
             coalesce(sum(s."pageviews"), 0)::int AS "pageviews"
      FROM "AnalyticsSession" s WHERE ${inRange(current)} GROUP BY 1 ORDER BY 1`,
    breakdown(db, current, 'channel', 10),
    breakdown(db, current, 'aiSource', 20, Prisma.sql`AND s."channel" = 'AI'`),
    breakdown(db, current, 'referrer', 15, Prisma.sql`AND s."referrerHost" IS NOT NULL`),
    breakdown(db, current, 'utm', 15, Prisma.sql`AND s."utmSource" IS NOT NULL`),
    breakdown(db, current, 'device', 5),
    breakdown(db, current, 'browser', 8),
    breakdown(db, current, 'os', 8),
    breakdown(db, current, 'entryPath', 10),
    db.$queryRaw<Array<{ path: string; views: number; sessions: number; avgEngagedMs: number }>>`
      SELECT p."path", count(*)::int AS "views", count(DISTINCT p."sessionId")::int AS "sessions",
             coalesce(avg(p."engagedMs"), 0)::float AS "avgEngagedMs"
      FROM "AnalyticsPageview" p
      WHERE p."createdAt" >= ${current.start} AND p."createdAt" < ${current.end}
      GROUP BY 1 ORDER BY "views" DESC, 1 ASC LIMIT 15`,
    // Funil pela origem do primeiro contato (até 30 dias): quem chegou por IA e voltou depois conta como IA.
    db.$queryRaw<Array<{ channel: string; aiSource: string | null; sessions: number; reachedSignup: number; codeRequested: number; completed: number }>>`
      SELECT s."firstChannel" AS "channel", s."firstAiSource" AS "aiSource", count(*)::int AS "sessions",
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM "AnalyticsPageview" p WHERE p."sessionId" = s."id" AND (p."path" = '/register' OR p."path" LIKE '/register/%')
             ))::int AS "reachedSignup",
             count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM "AnalyticsEvent" e WHERE e."sessionId" = s."id" AND e."name" = 'signup_code_requested'
             ))::int AS "codeRequested",
             count(*) FILTER (WHERE s."converted")::int AS "completed"
      FROM "AnalyticsSession" s WHERE ${inRange(current)}
      GROUP BY 1, 2 ORDER BY "sessions" DESC`,
    db.$queryRaw<Array<{ label: string; clicks: number }>>`
      SELECT coalesce(e."label", '(sem rótulo)') AS "label", count(*)::int AS "clicks"
      FROM "AnalyticsEvent" e
      WHERE e."name" = 'cta_click' AND e."createdAt" >= ${current.start} AND e."createdAt" < ${current.end}
      GROUP BY 1 ORDER BY "clicks" DESC LIMIT 10`,
    db.$queryRaw<Array<{ bot: string; vendor: string; kind: string; hits: number; paths: number; lastSeen: Date }>>`
      SELECT c."bot", c."vendor", c."kind", count(*)::int AS "hits", count(DISTINCT c."path")::int AS "paths", max(c."createdAt") AS "lastSeen"
      FROM "AnalyticsCrawlerHit" c
      WHERE c."createdAt" >= ${current.start} AND c."createdAt" < ${current.end}
      GROUP BY 1, 2, 3 ORDER BY "hits" DESC LIMIT 30`,
    db.$queryRaw<Array<{ path: string; hits: number; bots: number }>>`
      SELECT c."path", count(*)::int AS "hits", count(DISTINCT c."bot")::int AS "bots"
      FROM "AnalyticsCrawlerHit" c
      WHERE c."createdAt" >= ${current.start} AND c."createdAt" < ${current.end}
      GROUP BY 1 ORDER BY "hits" DESC, 1 ASC LIMIT 15`,
  ]);

  // Série diária completa (dias sem visita aparecem zerados).
  const byDay = new Map(daily.map(row => [row.day, row]));
  const series = Array.from({ length: days }, (_, index) => {
    const day = shiftDay(fromDay, index);
    return byDay.get(day) ?? { day, sessions: 0, visitors: 0, aiSessions: 0, pageviews: 0 };
  });

  // Agrupa o funil por canal e, à parte, por IA.
  const funnelByChannel = new Map<string, { channel: string; sessions: number; reachedSignup: number; codeRequested: number; completed: number }>();
  const funnelByAi = new Map<string, { aiSource: string; sessions: number; reachedSignup: number; codeRequested: number; completed: number }>();
  for (const row of funnel) {
    const channelRow = funnelByChannel.get(row.channel) ?? { channel: row.channel, sessions: 0, reachedSignup: 0, codeRequested: 0, completed: 0 };
    channelRow.sessions += row.sessions; channelRow.reachedSignup += row.reachedSignup; channelRow.codeRequested += row.codeRequested; channelRow.completed += row.completed;
    funnelByChannel.set(row.channel, channelRow);
    if (row.channel === 'AI' && row.aiSource) {
      const aiRow = funnelByAi.get(row.aiSource) ?? { aiSource: row.aiSource, sessions: 0, reachedSignup: 0, codeRequested: 0, completed: 0 };
      aiRow.sessions += row.sessions; aiRow.reachedSignup += row.reachedSignup; aiRow.codeRequested += row.codeRequested; aiRow.completed += row.completed;
      funnelByAi.set(row.aiSource, aiRow);
    }
  }
  const funnelChannels = [...funnelByChannel.values()].sort((a, b) => b.sessions - a.sessions);
  const funnelTotal = funnelChannels.reduce(
    (acc, row) => ({ sessions: acc.sessions + row.sessions, reachedSignup: acc.reachedSignup + row.reachedSignup, codeRequested: acc.codeRequested + row.codeRequested, completed: acc.completed + row.completed }),
    { sessions: 0, reachedSignup: 0, codeRequested: 0, completed: 0 },
  );

  return {
    period: { days, from: fromDay, to: today, timezone: ANALYTICS_TIMEZONE },
    summary: currentSummary,
    previous: previousSummary,
    series,
    channels,
    aiSources,
    referrers,
    utms,
    devices,
    browsers,
    systems,
    entryPages,
    pages: pages.map(row => ({ path: row.path, views: row.views, sessions: row.sessions, avgEngagedSeconds: Math.round(row.avgEngagedMs / 100) / 10 })),
    funnel: { total: funnelTotal, channels: funnelChannels, aiSources: [...funnelByAi.values()].sort((a, b) => b.sessions - a.sessions) },
    ctas,
    crawlers: { bots: crawlerBots, paths: crawlerPaths },
  };
}
