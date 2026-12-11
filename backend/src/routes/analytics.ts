import { Router, Request, Response } from 'express';
import { Sentry } from '../lib/sentry';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { connection as redisConnection } from '../services/queue';
import { analyticsCollectLimiter, analyticsCrawlerLimiter } from '../middlewares/rateLimiter';
import { collectSchema, crawlerHitSchema, createDailySaltProvider, ingestCollect, recordCrawlerHit } from '../services/analytics/AnalyticsIngest';
import { isBotUserAgent } from '../services/analytics/userAgent';

const router = Router();
const MAX_BODY_BYTES = 8 * 1024;

/** Execução em segundo plano: a resposta sai antes da escrita no banco. Substituível nos testes. */
export const analyticsRuntime = {
  schedule(task: () => Promise<unknown>) {
    setImmediate(() => {
      task().catch(error => Sentry.captureException(error, { tags: { area: 'analytics' } }));
    });
  },
  deps: { db: prisma, getSalt: createDailySaltProvider(redisConnection) },
};

function siteHosts(req: Request): string[] {
  const hosts = new Set<string>(['abordai.cmpx.tec.br']);
  if (req.hostname) hosts.add(req.hostname);
  for (const origin of [ENV.PLATFORM_URL, ...ENV.CORS_ORIGIN.split(',')]) {
    try { hosts.add(new URL(origin.trim()).hostname); } catch { /* origem inválida ou "*" */ }
  }
  return [...hosts];
}

/** Do Not Track / Global Privacy Control: o script já não envia, e o servidor também descarta. */
function optedOut(req: Request): boolean {
  return req.get('dnt') === '1' || req.get('sec-gpc') === '1';
}

router.post('/collect', analyticsCollectLimiter, (req: Request, res: Response): any => {
  if (Number(req.get('content-length') || 0) > MAX_BODY_BYTES) return res.status(413).json({ error: 'Carga muito grande.' });
  const parsed = collectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Evento de analytics inválido.' });

  const userAgent = req.get('user-agent') || '';
  if (optedOut(req) || isBotUserAgent(userAgent)) return res.status(204).end();

  const context = { ip: req.ip || req.socket.remoteAddress || '', userAgent: userAgent.slice(0, 512), siteHosts: siteHosts(req), now: new Date() };
  res.status(204).end();
  analyticsRuntime.schedule(() => ingestCollect(parsed.data, context, analyticsRuntime.deps));
});

router.post('/crawler', analyticsCrawlerLimiter, (req: Request, res: Response): any => {
  const parsed = crawlerHitSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Registro de crawler inválido.' });
  res.status(204).end();
  const now = new Date();
  analyticsRuntime.schedule(() => recordCrawlerHit(parsed.data, analyticsRuntime.deps.db, now));
});

export default router;
