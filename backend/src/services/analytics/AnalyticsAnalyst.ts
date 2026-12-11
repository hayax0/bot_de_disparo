import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ENV } from '../../config/env';
import type { buildAnalyticsReport } from './AnalyticsReport';

/**
 * Analista de IA do painel admin: lê o relatório agregado do analytics do site
 * (sem dados pessoais) e devolve um diagnóstico estruturado com prioridades.
 * Usa o mesmo Gemini já configurado na plataforma (GEMINI_API_KEY / GEMINI_MODEL).
 * Uso exclusivo de administradores: não consome créditos de clientes.
 */

export type AnalyticsReportData = Awaited<ReturnType<typeof buildAnalyticsReport>>;

const level = z.enum(['ALTO', 'MEDIO', 'BAIXO']);

export const analystInsightsSchema = z.object({
  summary: z.string().min(1).max(1500),
  answer: z.string().max(2000).optional().default(''),
  highlights: z.array(z.string().min(1).max(400)).max(6).default([]),
  issues: z.array(z.object({
    title: z.string().min(1).max(160),
    evidence: z.string().min(1).max(500),
    impact: level,
  })).max(6).default([]),
  recommendations: z.array(z.object({
    title: z.string().min(1).max(160),
    why: z.string().min(1).max(600),
    how: z.string().min(1).max(800),
    impact: level,
    effort: level,
    metric: z.string().min(1).max(200),
  })).max(6).default([]),
  experiments: z.array(z.object({
    hypothesis: z.string().min(1).max(400),
    test: z.string().min(1).max(500),
    metric: z.string().min(1).max(200),
  })).max(4).default([]),
  dataCaveats: z.array(z.string().min(1).max(400)).max(5).default([]),
});

export type AnalystInsights = z.infer<typeof analystInsightsSchema>;

/** Esquema de resposta pedido ao Gemini (formato OpenAPI aceito por responseSchema). */
const LEVEL_SCHEMA = { type: 'STRING', enum: ['ALTO', 'MEDIO', 'BAIXO'] };
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    answer: { type: 'STRING' },
    highlights: { type: 'ARRAY', items: { type: 'STRING' } },
    issues: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, evidence: { type: 'STRING' }, impact: LEVEL_SCHEMA }, required: ['title', 'evidence', 'impact'] } },
    recommendations: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { title: { type: 'STRING' }, why: { type: 'STRING' }, how: { type: 'STRING' }, impact: LEVEL_SCHEMA, effort: LEVEL_SCHEMA, metric: { type: 'STRING' } },
        required: ['title', 'why', 'how', 'impact', 'effort', 'metric'],
      },
    },
    experiments: { type: 'ARRAY', items: { type: 'OBJECT', properties: { hypothesis: { type: 'STRING' }, test: { type: 'STRING' }, metric: { type: 'STRING' } }, required: ['hypothesis', 'test', 'metric'] } },
    dataCaveats: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['summary', 'highlights', 'issues', 'recommendations', 'experiments', 'dataCaveats'],
};

/** O que o analista precisa saber sobre o site para interpretar os números. */
const SITE_CONTEXT = `Abordai é um SaaS brasileiro de prospecção pelo WhatsApp (busca de empresas por segmento e região, abordagens com IA, campanhas e CRM).
Site público (abordai.cmpx.tec.br), todo em pt-BR:
- "/" landing: hero, como funciona, recursos, planos e FAQ. CTA principal: criar conta gratuita.
- "/planos" comparação de planos: Gratuito (2 buscas, sem cartão), Essencial R$ 27,99, Profissional R$ 55,99 (3.000 disparos e 150 créditos de IA/mês), Premium R$ 95,99.
- "/prospeccao-whatsapp" guia de prospecção (conteúdo de SEO).
- "/para" e "/para/<nicho>" páginas por segmento: agências de marketing, criação de sites, contabilidade, serviços B2B.
- "/termos" e "/privacidade" páginas legais.
- Versões Markdown (.md) e /llms.txt para assistentes de IA; robots.txt libera os crawlers de IA.
Funil: sessão -> chega ao cadastro (/register) -> pede o código de verificação -> conclui o cadastro.
Canais: AI (vindos de assistentes de IA), SEARCH, SOCIAL, EMAIL, PAID, REFERRAL, DIRECT.
Crawlers: TRAINING (treino de modelo), SEARCH (índice de busca de IA), USER (busca feita a pedido de um usuário).`;

const SYSTEM_PROMPT = `Você é o analista de growth, SEO e conversão do Abordai. Fala com o dono da empresa, em português do Brasil, de forma direta e prática.
Regras:
- Baseie cada afirmação nos números do relatório. Cite os números (ex.: "62% de rejeição em /planos").
- Nunca invente dados, páginas, campanhas ou resultados. Se algo não está no relatório, diga que não dá para saber.
- Compare com o período anterior usando summaryVsPreviousPeriod (changePct já calculado em %; null = sem base de comparação). Não recalcule.
- Se a amostra for pequena (poucas sessões ou cadastros), diga isso em dataCaveats e trate conclusões como hipóteses.
- Recomendações: no máximo 5, ordenadas por impacto e menor esforço primeiro. Devem ser ações concretas no site (texto, páginas, CTA, SEO, conteúdo, distribuição), com a métrica do painel que vai mostrar se funcionou.
- Não recomende ferramentas ou fornecedores externos.
- Não prometa resultados nem "garantia contra bloqueio" do WhatsApp.
- Se houver uma pergunta do dono, responda-a em "answer" usando os dados; sem pergunta, deixe "answer" vazio.
Responda só com o JSON pedido.`;

function top<T>(rows: T[], limit = 10): T[] {
  return rows.slice(0, limit);
}

/** Variação já calculada: o modelo erra contas de porcentagem com frequência. */
export function summaryChanges(report: AnalyticsReportData) {
  const current = report.summary as Record<string, number>;
  const previous = report.previous as Record<string, number>;
  return Object.fromEntries(Object.keys(current).map(key => {
    const now = current[key] ?? 0;
    const before = previous[key] ?? 0;
    const changePct = before ? Math.round(((now - before) / before) * 1000) / 10 : null;
    return [key, { current: now, previous: before, changePct }];
  }));
}

/** Recorta o relatório para o que importa à análise (menos tokens, sem perder sinal). */
export function compactReport(report: AnalyticsReportData) {
  return {
    period: report.period,
    summaryVsPreviousPeriod: summaryChanges(report),
    series: report.series,
    channels: report.channels,
    aiSources: top(report.aiSources),
    referrers: top(report.referrers),
    utms: top(report.utms),
    devices: report.devices,
    browsers: top(report.browsers, 6),
    systems: top(report.systems, 6),
    entryPages: top(report.entryPages, 15),
    pages: top(report.pages, 20),
    funnel: report.funnel,
    ctas: top(report.ctas, 15),
    crawlers: { bots: top(report.crawlers.bots, 15), paths: top(report.crawlers.paths, 15) },
  };
}

export function buildAnalystPrompt(report: AnalyticsReportData, question?: string) {
  const userPrompt = [
    'Contexto do site:',
    SITE_CONTEXT,
    '',
    'Relatório do analytics (JSON; taxas entre 0 e 1, tempos em segundos):',
    JSON.stringify(compactReport(report)),
    '',
    question?.trim() ? `Pergunta do dono: ${question.trim()}` : 'Sem pergunta específica: faça o diagnóstico geral do período.',
  ].join('\n');
  return { systemPrompt: SYSTEM_PROMPT, userPrompt };
}

type AnalystProvider = (prompts: { systemPrompt: string; userPrompt: string }) => Promise<string>;
let testProvider: AnalystProvider | null = null;

/** Só para testes: substitui a chamada ao Gemini. */
export function setTestAnalystProvider(provider: AnalystProvider | null) {
  testProvider = provider;
}

function apiKey() {
  return (ENV.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
}

export function isAnalystAvailable() {
  return Boolean((process.env.NODE_ENV === 'test' && testProvider) || apiKey());
}

function problem(message: string, statusCode: number) {
  return Object.assign(new Error(message), { statusCode });
}

/** Corpo da chamada generateContent (exportado para diagnóstico manual). */
export function geminiRequestBody(prompts: { systemPrompt: string; userPrompt: string }) {
  return {
    systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 4096, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
  };
}

async function callGemini(prompts: { systemPrompt: string; userPrompt: string }): Promise<string> {
  if (process.env.NODE_ENV === 'test' && testProvider) return testProvider(prompts);
  const key = apiKey();
  if (!key) throw problem('O analista de IA está indisponível: GEMINI_API_KEY não configurada.', 503);
  const model = (ENV.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim();
  let response: Response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(geminiRequestBody(prompts)),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error: any) {
    if (error?.name === 'TimeoutError') throw problem('O analista de IA demorou demais para responder. Tente novamente.', 504);
    throw problem('Não foi possível falar com o analista de IA agora.', 502);
  }
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).split(key).join('[REDACTED]');
    console.error('[ANALYTICS ANALYST] Gemini HTTP', response.status, body.slice(0, 200));
    throw problem(`O analista de IA falhou (HTTP ${response.status}). Tente novamente em instantes.`, 502);
  }
  const data: any = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((part: any) => part?.text ?? '').join('').trim();
  if (!text) throw problem('O analista de IA não retornou conteúdo.', 502);
  return text;
}

export function parseInsights(raw: string): AnalystInsights {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch {
    throw problem('O analista de IA respondeu em um formato inválido. Tente novamente.', 502);
  }
  const parsed = analystInsightsSchema.safeParse(json);
  if (!parsed.success) throw problem('O analista de IA respondeu em um formato inválido. Tente novamente.', 502);
  return parsed.data;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { expiresAt: number; value: AnalystInsights; generatedAt: string }>();

export function clearAnalystCache() {
  cache.clear();
}

/**
 * Gera (ou reaproveita por 30 min) a análise do período. O cache é por período,
 * janela de datas e pergunta, para não pagar de novo pela mesma análise.
 */
export async function analyzeSiteAnalytics(report: AnalyticsReportData, question?: string, now = Date.now()) {
  const normalized = (question ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  const cacheKey = createHash('sha256')
    .update(JSON.stringify([report.period.days, report.period.from, report.period.to, normalized.toLowerCase()]))
    .digest('hex');
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > now) return { insights: hit.value, generatedAt: hit.generatedAt, cached: true };

  if (!isAnalystAvailable()) throw problem('O analista de IA está indisponível: GEMINI_API_KEY não configurada.', 503);
  const insights = parseInsights(await callGemini(buildAnalystPrompt(report, normalized)));
  const generatedAt = new Date(now).toISOString();
  cache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, value: insights, generatedAt });
  if (cache.size > 50) {
    for (const [key, entry] of cache) if (entry.expiresAt <= now) cache.delete(key);
  }
  return { insights, generatedAt, cached: false };
}
