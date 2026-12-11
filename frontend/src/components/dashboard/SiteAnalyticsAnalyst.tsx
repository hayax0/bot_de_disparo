'use client';

import { useState } from 'react';
import { AlertTriangle, Bot, FlaskConical, Lightbulb, Loader2, Sparkles, Target } from 'lucide-react';
import { api } from '@/lib/api';

type Level = 'ALTO' | 'MEDIO' | 'BAIXO';

interface AnalystInsights {
  summary: string;
  answer: string;
  highlights: string[];
  issues: Array<{ title: string; evidence: string; impact: Level }>;
  recommendations: Array<{ title: string; why: string; how: string; impact: Level; effort: Level; metric: string }>;
  experiments: Array<{ hypothesis: string; test: string; metric: string }>;
  dataCaveats: string[];
}

interface AnalystResponse {
  period: { days: number; from: string; to: string };
  question: string;
  insights: AnalystInsights;
  generatedAt: string;
  cached: boolean;
}

const QUICK_QUESTIONS = [
  'O que devo melhorar primeiro para ter mais cadastros?',
  'Como estão as visitas vindas de IA e dos crawlers?',
  'Quais páginas precisam de atenção e por quê?',
  'Quais canais estão trazendo visitas que não convertem?',
];

const LEVEL_LABEL: Record<Level, string> = { ALTO: 'Alto', MEDIO: 'Médio', BAIXO: 'Baixo' };
const LEVEL_CLASS: Record<Level, string> = {
  ALTO: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  MEDIO: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  BAIXO: 'border-white/10 bg-white/[0.04] text-[var(--studio-muted)]',
};

function Tag({ label, level }: { label: string; level: Level }) {
  return <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL_CLASS[level]}`}>{label}: {LEVEL_LABEL[level]}</span>;
}

function Block({ icon: Icon, title, children }: { icon: typeof Bot; title: string; children: React.ReactNode }) {
  return <div className="space-y-2.5">
    <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--studio-muted)]"><Icon size={14} className="text-emerald-400" />{title}</h4>
    {children}
  </div>;
}

export function SiteAnalyticsAnalyst({ period, addToast }: {
  period: 7 | 30 | 90;
  addToast: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalystResponse | null>(null);
  const [error, setError] = useState('');

  async function analyze(text = question) {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post<AnalystResponse>('/admin/analytics/insights', { period, question: text.trim() });
      setResult(data);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Não foi possível gerar a análise agora.';
      setError(message);
      addToast('error', message);
    } finally {
      setLoading(false);
    }
  }

  const insights = result?.insights;

  return <section aria-label="Analista de IA" className="dash-card min-w-0 space-y-4 border border-emerald-500/20 p-4 sm:p-5">
    <div className="flex flex-col gap-1">
      <h3 className="flex items-center gap-2 text-sm font-bold text-white"><Bot size={16} className="text-emerald-400" />Analista de IA</h3>
      <p className="text-xs text-[var(--studio-muted)]">
        Lê as métricas dos últimos {period} dias e aponta o que melhorar no site, com prioridade e a métrica para acompanhar. Usa só dados agregados, sem dados pessoais.
      </p>
    </div>

    <form className="space-y-2" onSubmit={event => { event.preventDefault(); void analyze(); }}>
      <label htmlFor="analyst-question" className="sr-only">Pergunta para o analista</label>
      <textarea
        id="analyst-question"
        value={question}
        onChange={event => setQuestion(event.target.value.slice(0, 500))}
        rows={2}
        placeholder="Opcional: pergunte algo específico (ex.: por que /planos tem rejeição alta?). Em branco, faz o diagnóstico geral."
        className="w-full resize-y rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-sm text-white placeholder:text-[var(--studio-muted)] focus:border-emerald-500/50 focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={loading} className="dash-btn-primary flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {loading ? 'Analisando…' : 'Analisar com IA'}
        </button>
        {QUICK_QUESTIONS.map(item => <button key={item} type="button" disabled={loading}
          onClick={() => { setQuestion(item); void analyze(item); }}
          className="rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-[11px] text-[var(--studio-muted)] transition hover:border-emerald-500/40 hover:text-white disabled:opacity-60">
          {item}
        </button>)}
      </div>
    </form>

    {error && !loading && <p role="alert" className="text-xs text-amber-200">{error}</p>}

    {insights && <div className="space-y-5 border-t border-white/[0.06] pt-4 text-sm leading-relaxed text-[var(--studio-ink)]">
      <p className="text-[11px] text-[var(--studio-muted)]">
        Análise de {new Date(result!.generatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{result!.cached ? ' (reaproveitada, válida por 30 min)' : ''}{result!.question ? ` · Pergunta: “${result!.question}”` : ''}
      </p>

      {insights.answer && <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 text-white">{insights.answer}</div>}
      <p className="text-white">{insights.summary}</p>

      {insights.highlights.length > 0 && <Block icon={Lightbulb} title="Destaques">
        <ul className="list-disc space-y-1 pl-5 marker:text-emerald-400">{insights.highlights.map(item => <li key={item}>{item}</li>)}</ul>
      </Block>}

      {insights.issues.length > 0 && <Block icon={AlertTriangle} title="Pontos de atenção">
        <div className="grid gap-2 sm:grid-cols-2">{insights.issues.map(issue => <div key={issue.title} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-white">{issue.title}</span><Tag label="Impacto" level={issue.impact} /></div>
          <p className="mt-1 text-xs text-[var(--studio-muted)]">{issue.evidence}</p>
        </div>)}</div>
      </Block>}

      {insights.recommendations.length > 0 && <Block icon={Target} title="O que fazer">
        <ol className="space-y-2">{insights.recommendations.map((rec, index) => <li key={rec.title} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">{index + 1}. {rec.title}</span>
            <Tag label="Impacto" level={rec.impact} /><Tag label="Esforço" level={rec.effort} />
          </div>
          <p className="mt-1.5 text-xs"><span className="text-[var(--studio-muted)]">Por quê: </span>{rec.why}</p>
          <p className="mt-1 text-xs"><span className="text-[var(--studio-muted)]">Como: </span>{rec.how}</p>
          <p className="mt-1 text-xs"><span className="text-[var(--studio-muted)]">Acompanhe: </span>{rec.metric}</p>
        </li>)}</ol>
      </Block>}

      {insights.experiments.length > 0 && <Block icon={FlaskConical} title="Experimentos sugeridos">
        <ul className="space-y-2">{insights.experiments.map(exp => <li key={exp.hypothesis} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs">
          <p className="text-white">{exp.hypothesis}</p>
          <p className="mt-1"><span className="text-[var(--studio-muted)]">Teste: </span>{exp.test}</p>
          <p className="mt-1"><span className="text-[var(--studio-muted)]">Métrica: </span>{exp.metric}</p>
        </li>)}</ul>
      </Block>}

      {insights.dataCaveats.length > 0 && <p className="text-[11px] text-[var(--studio-muted)]">Limitações dos dados: {insights.dataCaveats.join(' · ')}</p>}
    </div>}
  </section>;
}
