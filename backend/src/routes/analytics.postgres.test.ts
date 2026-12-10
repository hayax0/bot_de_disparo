import '../config/env'; // carrega o .env antes do Prisma escolher o banco de teste
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { prisma } from '../lib/prisma';
import router, { analyticsRuntime } from './analytics';
import { createDailySaltProvider, hashVisitor, localDay, purgeOldAnalytics } from '../services/analytics/AnalyticsIngest';
import { buildAnalyticsReport } from '../services/analytics/AnalyticsReport';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

test('Analytics do site: ingestão, privacidade e relatório no PostgreSQL real', async t => {
  const [database] = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  assert.equal(database.name, 'bot_prospeccao_test');
  await prisma.analyticsSession.deleteMany({});
  await prisma.analyticsCrawlerHit.deleteMany({});

  // Escritas em segundo plano são coletadas para o teste aguardar.
  const pending: Array<Promise<unknown>> = [];
  const originalSchedule = analyticsRuntime.schedule;
  const originalDeps = analyticsRuntime.deps;
  analyticsRuntime.schedule = task => { pending.push(task()); };
  analyticsRuntime.deps = { db: prisma, getSalt: createDailySaltProvider() };
  const flush = async () => { await Promise.all(pending.splice(0)); };

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/analytics', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/analytics`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': CHROME, 'X-Forwarded-For': '203.0.113.10', ...headers },
    body: JSON.stringify(body),
  });

  t.after(async () => {
    analyticsRuntime.schedule = originalSchedule;
    analyticsRuntime.deps = originalDeps;
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    await prisma.analyticsSession.deleteMany({});
    await prisma.analyticsCrawlerHit.deleteMany({});
    await prisma.$disconnect();
  });

  const aiSession = randomUUID();
  const aiLanding = randomUUID();

  await t.test('Rejeita payloads inválidos sem gravar nada', async () => {
    for (const body of [
      {},
      { type: 'pageview', sid: 'abc', pvid: randomUUID(), path: '/' },
      { type: 'pageview', sid: randomUUID(), pvid: randomUUID(), path: 'https://evil.test/' },
      { type: 'pageview', sid: randomUUID(), pvid: randomUUID(), path: '//evil.test' },
      { type: 'pageview', sid: randomUUID(), pvid: randomUUID(), path: '/?q=1' },
      { type: 'event', sid: randomUUID(), name: 'purchase', path: '/' },
      { type: 'ping', sid: randomUUID(), pvid: randomUUID(), engagedMs: -5 },
    ]) assert.equal((await post('/collect', body)).status, 400, JSON.stringify(body));
    assert.equal((await post('/collect', { type: 'pageview', sid: randomUUID(), pvid: randomUUID(), path: '/', referrer: 'x'.repeat(9000) })).status, 413);
    await flush();
    assert.equal(await prisma.analyticsSession.count(), 0);
  });

  await t.test('Respeita DNT/GPC e ignora bots', async () => {
    const payload = { type: 'pageview', sid: randomUUID(), pvid: randomUUID(), path: '/' };
    assert.equal((await post('/collect', payload, { DNT: '1' })).status, 204);
    assert.equal((await post('/collect', { ...payload, pvid: randomUUID() }, { 'Sec-GPC': '1' })).status, 204);
    assert.equal((await post('/collect', { ...payload, pvid: randomUUID() }, { 'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)' })).status, 204);
    await flush();
    assert.equal(await prisma.analyticsSession.count(), 0);
  });

  await t.test('Page view vindo do ChatGPT cria a sessão com origem IA, sem IP bruto', async () => {
    const response = await post('/collect', {
      type: 'pageview', sid: aiSession, pvid: aiLanding, path: '/',
      referrer: 'https://chatgpt.com/', utmSource: 'chatgpt.com', lang: 'pt-BR',
    });
    assert.equal(response.status, 204);
    // Reenvio (retry) do mesmo page view não duplica
    await post('/collect', { type: 'pageview', sid: aiSession, pvid: aiLanding, path: '/', referrer: 'https://chatgpt.com/' });
    await flush();
    const session = await prisma.analyticsSession.findUniqueOrThrow({ where: { id: aiSession } });
    assert.equal(session.channel, 'AI');
    assert.equal(session.aiSource, 'ChatGPT');
    assert.equal(session.firstChannel, 'AI');
    assert.equal(session.utmSource, 'chatgpt.com');
    assert.equal(session.pageviews, 1);
    assert.equal(session.deviceType, 'desktop');
    assert.equal(session.browser, 'Chrome');
    assert.equal(session.language, 'pt-br');
    assert.match(session.visitorHash, /^[a-f0-9]{32}$/);
    assert.equal(JSON.stringify(session).includes('203.0.113.10'), false);
  });

  await t.test('Navegação interna, pings de tempo engajado e funil de cadastro', async () => {
    const registerView = randomUUID();
    await post('/collect', { type: 'pageview', sid: aiSession, pvid: registerView, path: '/register', referrer: 'https://chatgpt.com/' });
    await flush();
    await post('/collect', { type: 'ping', sid: aiSession, pvid: aiLanding, engagedMs: 15_000 });
    await post('/collect', { type: 'ping', sid: aiSession, pvid: registerView, engagedMs: 600_000 }); // limitado a 120s
    await post('/collect', { type: 'ping', sid: randomUUID(), pvid: registerView, engagedMs: 15_000 }); // sessão errada: ignorado
    await post('/collect', { type: 'event', sid: aiSession, name: 'cta_click', path: '/', label: 'register:PRO' });
    await post('/collect', { type: 'event', sid: aiSession, name: 'signup_code_requested', path: '/register' });
    await post('/collect', { type: 'event', sid: aiSession, name: 'signup_completed', path: '/register', label: 'PRO' });
    await post('/collect', { type: 'event', sid: randomUUID(), name: 'signup_completed', path: '/register' }); // sem sessão: descartado
    await flush();

    const session = await prisma.analyticsSession.findUniqueOrThrow({ where: { id: aiSession }, include: { views: true, events: true } });
    assert.equal(session.pageviews, 2);
    assert.equal(session.exitPath, '/register');
    assert.equal(session.channel, 'AI', 'a origem da sessão não muda na navegação interna');
    assert.equal(session.engagedMs, 135_000);
    assert.equal(session.views.find(view => view.id === registerView)?.engagedMs, 120_000);
    assert.equal(session.converted, true);
    assert.equal(session.events.length, 3);
    assert.equal(await prisma.analyticsEvent.count(), 3);
  });

  await t.test('Primeiro contato via IA é preservado numa volta direta; busca e direto são separados', async () => {
    const returning = randomUUID();
    await post('/collect', { type: 'pageview', sid: returning, pvid: randomUUID(), path: '/', firstTouch: { referrer: 'https://www.perplexity.ai/' } }, { 'User-Agent': IPHONE, 'X-Forwarded-For': '198.51.100.7' });
    const search = randomUUID();
    await post('/collect', { type: 'pageview', sid: search, pvid: randomUUID(), path: '/privacidade', referrer: 'https://www.google.com.br/' }, { 'X-Forwarded-For': '198.51.100.8' });
    await flush();
    const back = await prisma.analyticsSession.findUniqueOrThrow({ where: { id: returning } });
    assert.equal(back.channel, 'DIRECT');
    assert.equal(back.firstChannel, 'AI');
    assert.equal(back.firstAiSource, 'Perplexity');
    assert.equal(back.deviceType, 'mobile');
    assert.equal((await prisma.analyticsSession.findUniqueOrThrow({ where: { id: search } })).channel, 'SEARCH');
  });

  await t.test('Crawlers de IA são registrados à parte; user-agent comum é ignorado', async () => {
    assert.equal((await post('/crawler', { userAgent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', path: '/llms.txt' })).status, 204);
    assert.equal((await post('/crawler', { userAgent: 'Mozilla/5.0 (compatible; PerplexityBot/1.0)', path: '/' })).status, 204);
    assert.equal((await post('/crawler', { userAgent: CHROME, path: '/' })).status, 204);
    assert.equal((await post('/crawler', { userAgent: 'GPTBot', path: 'sem-barra' })).status, 400);
    await flush();
    const hits = await prisma.analyticsCrawlerHit.findMany({ orderBy: { bot: 'asc' } });
    assert.deepEqual(hits.map(hit => [hit.bot, hit.vendor, hit.kind, hit.path]), [
      ['ClaudeBot', 'Anthropic', 'TRAINING', '/llms.txt'],
      ['PerplexityBot', 'Perplexity', 'SEARCH', '/'],
    ]);
    assert.equal(await prisma.analyticsSession.count(), 3, 'crawler não vira sessão de humano');
  });

  await t.test('Relatório agrega no banco: KPIs, IA, funil, páginas e crawlers', async () => {
    const report = await buildAnalyticsReport(prisma, 7);
    assert.equal(report.series.length, 7);
    assert.equal(report.series.at(-1)?.day, localDay(new Date()));
    assert.equal(report.summary.sessions, 3);
    assert.equal(report.summary.visitors, 3);
    assert.equal(report.summary.pageviews, 4);
    assert.equal(report.summary.aiSessions, 1);
    assert.equal(report.summary.signups, 1);
    assert.equal(report.summary.crawlerHits, 2);
    // Sessão do ChatGPT foi engajada; as outras duas têm 1 página e 0s → rejeição
    assert.equal(report.summary.bounceRate, 2 / 3);
    assert.deepEqual(report.aiSources.map(row => [row.key, row.sessions, row.signups]), [['ChatGPT', 1, 1]]);
    assert.deepEqual(Object.fromEntries(report.channels.map(row => [row.key, row.sessions])), { AI: 1, DIRECT: 1, SEARCH: 1 });
    const aiFunnel = report.funnel.channels.find(row => row.channel === 'AI');
    assert.deepEqual(aiFunnel, { channel: 'AI', sessions: 2, reachedSignup: 1, codeRequested: 1, completed: 1 });
    assert.deepEqual(report.funnel.aiSources.map(row => [row.aiSource, row.sessions, row.completed]), [['ChatGPT', 1, 1], ['Perplexity', 1, 0]]);
    assert.deepEqual(report.funnel.total, { sessions: 3, reachedSignup: 1, codeRequested: 1, completed: 1 });
    assert.equal(report.pages[0].path, '/');
    assert.deepEqual(report.ctas, [{ label: 'register:PRO', clicks: 1 }]);
    assert.equal(report.crawlers.bots.length, 2);
    assert.equal(report.previous.sessions, 0);
  });

  await t.test('Retenção remove apenas dados com mais de 13 meses', async () => {
    const old = new Date(Date.now() - 400 * 24 * 3600 * 1000);
    await prisma.analyticsSession.create({ data: { id: randomUUID(), visitorHash: 'x', startedAt: old, lastSeenAt: old, entryPath: '/', exitPath: '/', channel: 'DIRECT', firstChannel: 'DIRECT', deviceType: 'desktop', browser: 'Chrome', os: 'Windows' } });
    await prisma.analyticsCrawlerHit.create({ data: { bot: 'GPTBot', vendor: 'OpenAI', kind: 'TRAINING', path: '/', createdAt: old } });
    assert.deepEqual(await purgeOldAnalytics(prisma), { sessions: 1, crawlerHits: 1 });
    assert.equal(await prisma.analyticsSession.count(), 3);
  });
});

test('Analytics: hash do visitante muda com o salt diário e não expõe o IP', async () => {
  const salts = createDailySaltProvider();
  const today = await salts('2026-12-10');
  assert.equal(await salts('2026-12-10'), today);
  const tomorrow = await salts('2026-12-11');
  assert.notEqual(today, tomorrow);
  const a = hashVisitor(today, '203.0.113.10', CHROME);
  assert.equal(a, hashVisitor(today, '203.0.113.10', CHROME));
  assert.notEqual(a, hashVisitor(tomorrow, '203.0.113.10', CHROME));
  assert.equal(a.includes('203.0.113.10'), false);
});
