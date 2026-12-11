import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSiteAnalytics,
  buildAnalystPrompt,
  clearAnalystCache,
  parseInsights,
  setTestAnalystProvider,
  type AnalyticsReportData,
} from './AnalyticsAnalyst';

const summary = { sessions: 120, visitors: 100, pageviews: 300, avgEngagedSeconds: 42, pagesPerSession: 2.5, bounceRate: 0.55, aiSessions: 12, aiShare: 0.1, signups: 6, conversionRate: 0.05, crawlerHits: 80 };
const row = (key: string) => ({ key, sessions: 10, visitors: 9, avgEngagedSeconds: 30, bounceRate: 0.5, signups: 1 });
const report = {
  period: { days: 30, from: '2026-11-11', to: '2026-12-10', timezone: 'America/Sao_Paulo' },
  summary,
  previous: { ...summary, sessions: 100, signups: 4 },
  series: [{ day: '2026-12-10', sessions: 5, visitors: 4, aiSessions: 1, pageviews: 12 }],
  channels: [row('SEARCH'), row('AI')],
  aiSources: [row('ChatGPT')],
  referrers: Array.from({ length: 30 }, (_, index) => row(`site${index}.com`)),
  utms: [], devices: [row('mobile')], browsers: [row('Chrome')], systems: [row('Android')],
  entryPages: [row('/'), row('/planos')],
  pages: [{ path: '/planos', views: 40, sessions: 30, avgEngagedSeconds: 50 }],
  funnel: { total: { sessions: 120, reachedSignup: 20, codeRequested: 10, completed: 6 }, channels: [], aiSources: [] },
  ctas: [{ label: 'Criar conta gratuita', clicks: 15 }],
  crawlers: { bots: [], paths: [] },
} as unknown as AnalyticsReportData;

const validResponse = JSON.stringify({
  summary: 'Tráfego subiu 20% e cadastros 50% frente ao período anterior.',
  answer: '',
  highlights: ['12 sessões vieram de IA (10%).'],
  issues: [{ title: 'Rejeição alta', evidence: '55% de rejeição no período.', impact: 'ALTO' }],
  recommendations: [{ title: 'Reforçar CTA em /planos', why: '40 visualizações e poucas conversões.', how: 'Destacar o plano Gratuito no topo.', impact: 'ALTO', effort: 'BAIXO', metric: 'Cadastros a partir de /planos' }],
  experiments: [{ hypothesis: 'CTA acima da dobra aumenta cliques', test: 'Mover o CTA para o hero', metric: 'Cliques no CTA' }],
  dataCaveats: ['Amostra de 6 cadastros: trate como hipótese.'],
});

afterEach(() => {
  setTestAnalystProvider(null);
  clearAnalystCache();
});

test('Analista: prompt traz contexto do site, relatório recortado e a pergunta', () => {
  const { systemPrompt, userPrompt } = buildAnalystPrompt(report, 'Por que a conversão caiu?');
  assert.match(systemPrompt, /Nunca invente dados/);
  assert.match(userPrompt, /\/prospeccao-whatsapp/);
  assert.match(userPrompt, /Pergunta do dono: Por que a conversão caiu\?/);
  // referrers recortados para os 10 primeiros
  assert.ok(userPrompt.includes('site9.com'));
  assert.ok(!userPrompt.includes('site10.com'));
});

test('Analista: variação frente ao período anterior vai pronta no prompt', () => {
  const { userPrompt } = buildAnalystPrompt(report);
  assert.match(userPrompt, /"sessions":\{"current":120,"previous":100,"changePct":20\}/);
  assert.match(userPrompt, /"signups":\{"current":6,"previous":4,"changePct":50\}/);
});

test('Analista: sem pergunta pede diagnóstico geral', () => {
  const { userPrompt } = buildAnalystPrompt(report);
  assert.match(userPrompt, /diagnóstico geral/);
});

test('Analista: resposta válida é aceita, inclusive dentro de bloco ```json', () => {
  const parsed = parseInsights('```json\n' + validResponse + '\n```');
  assert.equal(parsed.recommendations[0].impact, 'ALTO');
  assert.equal(parsed.issues.length, 1);
});

test('Analista: resposta inválida vira erro 502 sem vazar conteúdo', () => {
  assert.throws(() => parseInsights('não é json'), (error: any) => error.statusCode === 502);
  assert.throws(() => parseInsights(JSON.stringify({ summary: '' })), (error: any) => error.statusCode === 502);
  assert.throws(
    () => parseInsights(JSON.stringify({ ...JSON.parse(validResponse), recommendations: [{ title: 'x', why: 'y', how: 'z', impact: 'ENORME', effort: 'BAIXO', metric: 'm' }] })),
    (error: any) => error.statusCode === 502,
  );
});

test('Analista: reaproveita a mesma análise por 30 minutos e separa por pergunta', async () => {
  let calls = 0;
  setTestAnalystProvider(async () => { calls += 1; return validResponse; });
  const now = Date.UTC(2026, 11, 10, 12);

  const first = await analyzeSiteAnalytics(report, '', now);
  const second = await analyzeSiteAnalytics(report, '  ', now + 60_000);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  await analyzeSiteAnalytics(report, 'Como estão as visitas de IA?', now + 60_000);
  assert.equal(calls, 2);

  const expired = await analyzeSiteAnalytics(report, '', now + 31 * 60_000);
  assert.equal(expired.cached, false);
  assert.equal(calls, 3);
});

test('Analista: falha do modelo não é guardada no cache', async () => {
  let calls = 0;
  setTestAnalystProvider(async () => { calls += 1; return calls === 1 ? '{quebrado' : validResponse; });
  await assert.rejects(() => analyzeSiteAnalytics(report, ''), (error: any) => error.statusCode === 502);
  const retry = await analyzeSiteAnalytics(report, '');
  assert.equal(retry.cached, false);
  assert.equal(calls, 2);
});
