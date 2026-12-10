import crypto from 'crypto';
import { z } from 'zod';
import { Prisma, PrismaClient } from '@prisma/client';
import { classifySource } from './sourceClassifier';
import { classifyAiCrawler, parseDevice } from './userAgent';

export const ANALYTICS_TIMEZONE = 'America/Sao_Paulo';
/** Tempo engajado máximo aceito por ping (o navegador envia a cada ~15s). */
export const MAX_PING_MS = 120_000;
/** Teto de tempo engajado por página (30 min), contra abas esquecidas. */
export const MAX_PAGE_ENGAGED_MS = 30 * 60_000;

const path = z.string().max(300).regex(/^\/(?!\/)[^\s?#]*$/, 'Caminho inválido.');
const uuid = z.string().uuid();
const shortText = z.string().trim().max(150).optional();

const sourceFields = {
  referrer: z.string().max(1000).optional(),
  utmSource: shortText,
  utmMedium: shortText,
  utmCampaign: shortText,
  utmTerm: shortText,
  utmContent: shortText,
  paid: z.boolean().optional(),
};

export const ANALYTICS_EVENTS = ['cta_click', 'signup_code_requested', 'signup_completed'] as const;

export const collectSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('pageview'),
    sid: uuid,
    pvid: uuid,
    path,
    ...sourceFields,
    firstTouch: z.object({ referrer: sourceFields.referrer, utmSource: shortText, utmMedium: shortText, paid: z.boolean().optional() }).optional(),
    lang: z.string().max(35).regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/).optional(),
  }),
  z.object({
    type: z.literal('ping'),
    sid: uuid,
    pvid: uuid,
    engagedMs: z.number().int().min(0).max(10 * 60_000),
  }),
  z.object({
    type: z.literal('event'),
    sid: uuid,
    name: z.enum(ANALYTICS_EVENTS),
    path,
    label: z.string().trim().max(80).optional(),
  }),
]);
export type CollectPayload = z.infer<typeof collectSchema>;

export const crawlerHitSchema = z.object({
  userAgent: z.string().max(512),
  path: z.string().max(300).regex(/^\/(?!\/)[^\s?#]*$/),
});

export interface RequestContext {
  ip: string;
  userAgent: string;
  siteHosts: string[];
  now?: Date;
}

export interface SaltStore {
  set(key: string, value: string, mode: 'EX', seconds: number, flag: 'NX'): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export function localDay(date: Date, timeZone = ANALYTICS_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/**
 * Salt aleatório por dia (fuso de São Paulo), guardado no Redis por 48h e depois descartado:
 * sem ele não é possível recalcular o hash, e o mesmo visitante gera hashes diferentes em dias diferentes.
 * Se o Redis falhar, cai para um salt em memória (pode contar o mesmo visitante duas vezes após um restart).
 */
export function createDailySaltProvider(store?: SaltStore) {
  const memory = new Map<string, string>();
  return async (day: string): Promise<string> => {
    const fallback = () => {
      if (!memory.has(day)) {
        memory.clear();
        memory.set(day, crypto.randomBytes(32).toString('hex'));
      }
      return memory.get(day)!;
    };
    if (!store) return fallback();
    try {
      const key = `analytics:salt:${day}`;
      await store.set(key, crypto.randomBytes(32).toString('hex'), 'EX', 48 * 3600, 'NX');
      return (await store.get(key)) || fallback();
    } catch {
      return fallback();
    }
  };
}

export function hashVisitor(salt: string, ip: string, userAgent: string): string {
  return crypto.createHash('sha256').update(`${salt}|${ip}|${userAgent}`).digest('hex').slice(0, 32);
}

type Db = Pick<PrismaClient, '$executeRaw' | 'analyticsEvent' | 'analyticsCrawlerHit' | 'analyticsSession'>;

export interface IngestDeps {
  db: Db;
  getSalt: (day: string) => Promise<string>;
}

function isMissingSession(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

export async function ingestCollect(payload: CollectPayload, ctx: RequestContext, deps: IngestDeps): Promise<void> {
  const now = ctx.now ?? new Date();
  const { db } = deps;

  if (payload.type === 'pageview') {
    const current = classifySource({ referrer: payload.referrer, utmSource: payload.utmSource, utmMedium: payload.utmMedium, paidClickId: payload.paid, siteHosts: ctx.siteHosts });
    const first = payload.firstTouch
      ? classifySource({ referrer: payload.firstTouch.referrer, utmSource: payload.firstTouch.utmSource, utmMedium: payload.firstTouch.utmMedium, paidClickId: payload.firstTouch.paid, siteHosts: ctx.siteHosts })
      : current;
    const device = parseDevice(ctx.userAgent);
    const visitorHash = hashVisitor(await deps.getSalt(localDay(now)), ctx.ip, ctx.userAgent);
    const utm = (value?: string) => value?.trim().toLowerCase().slice(0, 150) || null;

    // A primeira página cria a sessão com a origem; as seguintes só incrementam.
    await db.$executeRaw`
      INSERT INTO "AnalyticsSession" (
        "id", "visitorHash", "startedAt", "lastSeenAt", "engagedMs", "pageviews", "entryPath", "exitPath",
        "channel", "source", "aiSource", "referrerHost", "utmSource", "utmMedium", "utmCampaign", "utmTerm", "utmContent",
        "firstChannel", "firstSource", "firstAiSource", "deviceType", "browser", "os", "language", "converted"
      ) VALUES (
        ${payload.sid}, ${visitorHash}, ${now}, ${now}, 0, 0, ${payload.path}, ${payload.path},
        ${current.channel}, ${current.source}, ${current.aiSource}, ${current.referrerHost},
        ${utm(payload.utmSource)}, ${utm(payload.utmMedium)}, ${utm(payload.utmCampaign)}, ${utm(payload.utmTerm)}, ${utm(payload.utmContent)},
        ${first.channel}, ${first.source}, ${first.aiSource}, ${device.deviceType}, ${device.browser}, ${device.os},
        ${payload.lang?.toLowerCase() ?? null}, false
      ) ON CONFLICT ("id") DO NOTHING`;

    const inserted = await db.$executeRaw`
      INSERT INTO "AnalyticsPageview" ("id", "sessionId", "path", "createdAt", "engagedMs")
      VALUES (${payload.pvid}, ${payload.sid}, ${payload.path}, ${now}, 0)
      ON CONFLICT ("id") DO NOTHING`;
    if (inserted === 1) {
      await db.$executeRaw`
        UPDATE "AnalyticsSession"
        SET "pageviews" = "pageviews" + 1, "lastSeenAt" = ${now}, "exitPath" = ${payload.path}
        WHERE "id" = ${payload.sid}`;
    }
    return;
  }

  if (payload.type === 'ping') {
    const delta = Math.min(payload.engagedMs, MAX_PING_MS);
    if (delta <= 0) return;
    const updated = await db.$executeRaw`
      UPDATE "AnalyticsPageview"
      SET "engagedMs" = LEAST("engagedMs" + ${delta}, ${MAX_PAGE_ENGAGED_MS})
      WHERE "id" = ${payload.pvid} AND "sessionId" = ${payload.sid} AND "engagedMs" < ${MAX_PAGE_ENGAGED_MS}`;
    if (updated === 1) {
      await db.$executeRaw`
        UPDATE "AnalyticsSession" SET "engagedMs" = "engagedMs" + ${delta}, "lastSeenAt" = ${now}
        WHERE "id" = ${payload.sid}`;
    }
    return;
  }

  try {
    await db.analyticsEvent.create({
      data: { sessionId: payload.sid, name: payload.name, path: payload.path, label: payload.label || null, createdAt: now },
    });
    if (payload.name === 'signup_completed') {
      await db.analyticsSession.update({ where: { id: payload.sid }, data: { converted: true, lastSeenAt: now } });
    }
  } catch (error) {
    if (isMissingSession(error)) return; // evento sem sessão registrada (ex.: page view bloqueado) é descartado
    throw error;
  }
}

/** Registra uma visita de crawler de IA; user-agents comuns são ignorados. */
export async function recordCrawlerHit(input: z.infer<typeof crawlerHitSchema>, db: Pick<PrismaClient, 'analyticsCrawlerHit'>, now = new Date()): Promise<boolean> {
  const crawler = classifyAiCrawler(input.userAgent);
  if (!crawler) return false;
  await db.analyticsCrawlerHit.create({ data: { ...crawler, path: input.path, createdAt: now } });
  return true;
}

/** Retenção: remove dados brutos com mais de 13 meses. */
export async function purgeOldAnalytics(db: Pick<PrismaClient, 'analyticsSession' | 'analyticsCrawlerHit'>, now = new Date()) {
  const cutoff = new Date(now.getTime() - 395 * 24 * 3600 * 1000);
  const [sessions, crawlerHits] = await Promise.all([
    db.analyticsSession.deleteMany({ where: { startedAt: { lt: cutoff } } }),
    db.analyticsCrawlerHit.deleteMany({ where: { createdAt: { lt: cutoff } } }),
  ]);
  return { sessions: sessions.count, crawlerHits: crawlerHits.count };
}
