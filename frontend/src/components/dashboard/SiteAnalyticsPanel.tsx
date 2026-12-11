'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bot, Clock, Compass, Eye, FileText, Globe2, Layers, MousePointerClick, RefreshCw, Sparkles, TrendingDown, TrendingUp, UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { SiteAnalyticsAnalyst } from './SiteAnalyticsAnalyst';

type Period = 7 | 30 | 90;

interface Summary {
  sessions: number; visitors: number; pageviews: number; avgEngagedSeconds: number; pagesPerSession: number;
  bounceRate: number; aiSessions: number; aiShare: number; signups: number; conversionRate: number; crawlerHits: number;
}
interface BreakdownRow { key: string; sessions: number; visitors: number; avgEngagedSeconds: number; bounceRate: number; signups: number }
interface FunnelRow { sessions: number; reachedSignup: number; codeRequested: number; completed: number }
interface AnalyticsReport {
  period: { days: number; from: string; to: string; timezone: string };
  summary: Summary;
  previous: Summary;
  series: Array<{ day: string; sessions: number; visitors: number; aiSessions: number; pageviews: number }>;
  channels: BreakdownRow[];
  aiSources: BreakdownRow[];
  referrers: BreakdownRow[];
  utms: BreakdownRow[];
  devices: BreakdownRow[];
  browsers: BreakdownRow[];
  systems: BreakdownRow[];
  entryPages: BreakdownRow[];
  pages: Array<{ path: string; views: number; sessions: number; avgEngagedSeconds: number }>;
  funnel: { total: FunnelRow; channels: Array<FunnelRow & { channel: string }>; aiSources: Array<FunnelRow & { aiSource: string }> };
  ctas: Array<{ label: string; clicks: number }>;
  crawlers: {
    bots: Array<{ bot: string; vendor: string; kind: string; hits: number; paths: number; lastSeen: string }>;
    paths: Array<{ path: string; hits: number; bots: number }>;
  };
}

const CHANNEL_LABELS: Record<string, string> = {
  AI: 'IA', SEARCH: 'Busca', SOCIAL: 'Redes sociais', EMAIL: 'E-mail', PAID: 'Mídia paga', REFERRAL: 'Outros sites', DIRECT: 'Direto',
};
const CRAWLER_KINDS: Record<string, string> = { TRAINING: 'Treino de modelo', SEARCH: 'Índice de busca', USER: 'Pedido de usuário' };
const DEVICE_LABELS: Record<string, string> = { desktop: 'Computador', mobile: 'Celular', tablet: 'Tablet' };

const integer = new Intl.NumberFormat('pt-BR');
const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const percent = (value: number) => `${decimal.format(value * 100)}%`;
const duration = (seconds: number) => seconds < 60 ? `${decimal.format(seconds)}s` : `${Math.floor(seconds / 60)}min ${String(Math.round(seconds % 60)).padStart(2, '0')}s`;
const shortDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const rate = (part: number, total: number) => (total ? part / total : 0);

function delta(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return (current - previous) / previous;
}

function Kpi({ icon: Icon, label, value, hint, change, invert = false, accent = false }: {
  icon: typeof Users; label: string; value: string; hint: string; change: number | null; invert?: boolean; accent?: boolean;
}) {
  const good = change !== null && (invert ? change < 0 : change > 0);
  const bad = change !== null && (invert ? change > 0 : change < 0);
  return <div className="dash-card relative min-w-0 overflow-hidden p-4">
    <div className="mb-2 flex items-center justify-between text-[var(--studio-muted)]">
      <span className="text-[11px] font-semibold uppercase tracking-wider">{label}</span>
      <span className={`grid h-7 w-7 place-items-center rounded-lg border ${accent ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400' : 'border-white/[0.08] bg-white/[0.04]'}`}><Icon size={14} /></span>
    </div>
    <div className={`truncate font-mono text-2xl font-bold tabular-nums sm:text-3xl ${accent ? 'text-emerald-400' : 'text-white'}`}>{value}</div>
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--studio-muted)]">
      {change === null
        ? <span className="text-emerald-400/80">novo no período</span>
        : <span className={`inline-flex items-center gap-1 font-mono ${good ? 'text-emerald-400' : bad ? 'text-rose-300' : ''}`}>
          {change >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{change > 0 ? '+' : ''}{decimal.format(change * 100)}%
        </span>}
      <span className="truncate">{hint}</span>
    </div>
  </div>;
}

function Section({ icon: Icon, title, description, children, className = '' }: { icon: typeof Users; title: string; description?: string; children: React.ReactNode; className?: string }) {
  return <section className={`dash-card min-w-0 p-4 sm:p-5 ${className}`}>
    <header className="mb-4 flex items-start gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-[var(--studio-muted)]"><Icon size={15} /></span>
      <div className="min-w-0"><h3 className="text-sm font-semibold text-white">{title}</h3>{description && <p className="mt-0.5 text-xs text-[var(--studio-muted)]">{description}</p>}</div>
    </header>
    {children}
  </section>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-xs text-[var(--studio-muted)]">{children}</p>;
}

/** Lista com barra proporcional (estilo ranking). */
function BarList({ rows, empty, highlight }: {
  rows: Array<{ key: string; label: string; value: number; detail?: string }>; empty: string; highlight?: (key: string) => boolean;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const max = Math.max(...rows.map(row => row.value), 1);
  return <ul className="space-y-1.5">
    {rows.map(row => <li key={row.key} className="relative overflow-hidden rounded-lg px-3 py-2">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 rounded-lg ${highlight?.(row.key) ? 'bg-emerald-500/15' : 'bg-white/[0.05]'}`} style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} />
      <div className="relative flex items-center justify-between gap-3 text-xs">
        <span className="min-w-0 truncate text-white" title={row.label}>{row.label}</span>
        <span className="shrink-0 font-mono tabular-nums text-[var(--studio-muted)]">{row.detail && <span className="mr-2 hidden sm:inline">{row.detail}</span>}<strong className="text-white">{integer.format(row.value)}</strong></span>
      </div>
    </li>)}
  </ul>;
}

function DailyChart({ series }: { series: AnalyticsReport['series'] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const max = Math.max(1, ...series.map(point => point.sessions));
  const point = series.find(item => item.day === selected) ?? series[series.length - 1];
  const stride = Math.max(1, Math.ceil(series.length / 10));
  const total = series.reduce((sum, item) => sum + item.sessions, 0);
  return <div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />Sessões vindas de IA</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-white/25" />Outras origens</span>
      </div>
      {point && <p role="status">{shortDate(point.day)} · <strong className="text-white">{integer.format(point.visitors)}</strong> visitantes · {integer.format(point.sessions)} sessões · <span className="text-emerald-400">{integer.format(point.aiSessions)} de IA</span></p>}
    </div>
    {!total ? <Empty>Nenhuma visita registrada neste período ainda.</Empty> : <div className="overflow-x-auto pb-1">
      <div role="list" aria-label="Sessões por dia" className="flex h-48 items-stretch gap-[3px] border-b border-l border-white/[0.08] px-1.5 pt-2" style={{ minWidth: `${Math.max(560, series.length * 14)}px` }}>
        {series.map((item, index) => {
          const height = (item.sessions / max) * 100;
          const aiHeight = item.sessions ? (item.aiSessions / item.sessions) * 100 : 0;
          const showLabel = series.length <= 14 || index % stride === 0 || index === series.length - 1;
          return <button key={item.day} type="button" role="listitem" onMouseEnter={() => setSelected(item.day)} onFocus={() => setSelected(item.day)} onClick={() => setSelected(item.day)}
            aria-label={`${shortDate(item.day)}: ${item.sessions} sessões, ${item.aiSessions} de IA`}
            className={`group relative flex min-w-0 flex-1 flex-col justify-end rounded-t focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--studio-accent)] ${point?.day === item.day ? 'bg-white/[0.04]' : ''}`}>
            <span className="flex w-full flex-col justify-end overflow-hidden rounded-t-[3px]" style={{ height: `${item.sessions ? Math.max(2, height) : 0.5}%` }}>
              <span className="w-full bg-white/25 transition group-hover:bg-white/35" style={{ height: `${100 - aiHeight}%` }} />
              <span className="w-full bg-emerald-400" style={{ height: `${aiHeight}%` }} />
            </span>
            <span className={`absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-[var(--studio-muted)] ${showLabel ? '' : 'invisible'}`}>{shortDate(item.day)}</span>
          </button>;
        })}
      </div>
      <div className="h-5" />
    </div>}
  </div>;
}

function FunnelBars({ total }: { total: FunnelRow }) {
  const steps = [
    { label: 'Sessões', value: total.sessions },
    { label: 'Abriram o cadastro', value: total.reachedSignup },
    { label: 'Pediram o código', value: total.codeRequested },
    { label: 'Criaram a conta', value: total.completed },
  ];
  return <ol className="grid gap-2 sm:grid-cols-4">
    {steps.map((step, index) => <li key={step.label} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
      <p className="text-[11px] text-[var(--studio-muted)]">{index + 1}. {step.label}</p>
      <p className="mt-1 font-mono text-xl font-bold tabular-nums text-white">{integer.format(step.value)}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${rate(step.value, steps[0].value) * 100}%` }} /></div>
      <p className="mt-1 text-[11px] text-[var(--studio-muted)]">{index === 0 ? 'base do funil' : `${percent(rate(step.value, steps[index - 1].value))} da etapa anterior`}</p>
    </li>)}
  </ol>;
}

function FunnelTable({ rows }: { rows: Array<FunnelRow & { name: string; ai?: boolean }> }) {
  if (!rows.length) return <Empty>Sem sessões no período.</Empty>;
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[520px] text-left text-xs">
      <thead className="text-[11px] uppercase tracking-wider text-[var(--studio-muted)]">
        <tr><th className="py-2 pr-3 font-semibold">Origem (1º contato)</th><th className="px-3 py-2 text-right font-semibold">Sessões</th><th className="px-3 py-2 text-right font-semibold">Cadastro aberto</th><th className="px-3 py-2 text-right font-semibold">Código</th><th className="px-3 py-2 text-right font-semibold">Contas</th><th className="py-2 pl-3 text-right font-semibold">Conversão</th></tr>
      </thead>
      <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
        {rows.map(row => <tr key={row.name}>
          <td className={`py-2 pr-3 font-sans ${row.ai ? 'text-emerald-300' : 'text-white'}`}>{row.name}</td>
          <td className="px-3 py-2 text-right">{integer.format(row.sessions)}</td>
          <td className="px-3 py-2 text-right">{integer.format(row.reachedSignup)}</td>
          <td className="px-3 py-2 text-right">{integer.format(row.codeRequested)}</td>
          <td className="px-3 py-2 text-right text-white">{integer.format(row.completed)}</td>
          <td className="py-2 pl-3 text-right">{percent(rate(row.completed, row.sessions))}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

export function SiteAnalyticsPanel({ addToast }: { addToast: (type: 'success' | 'error' | 'info', message: string) => void }) {
  const [period, setPeriod] = useState<Period>(30);
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);

  const load = useCallback(async (target: Period) => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const { data } = await api.get<AnalyticsReport>('/admin/analytics', { params: { period: target } });
      if (id !== requestId.current) return;
      setReport(data);
      setFailed(false);
    } catch {
      if (id !== requestId.current) return;
      setFailed(true);
      addToast('error', 'Não foi possível carregar as métricas do site.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [addToast]);

  useEffect(() => { void Promise.resolve().then(() => load(period)); }, [load, period]);

  const s = report?.summary;
  const p = report?.previous;
  const channelRows = (report?.channels ?? []).map(row => ({ key: row.key, label: CHANNEL_LABELS[row.key] ?? row.key, value: row.sessions, detail: `${percent(row.bounceRate)} rejeição · ${row.signups} cad.` }));

  return <div className="space-y-5">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-white sm:text-xl">Tráfego do site</h2>
        <p className="mt-1 text-xs text-[var(--studio-muted)]">
          Analytics próprio do site público (sem cookies nem terceiros). {report && `${shortDate(report.period.from)} a ${shortDate(report.period.to)} · horário de Brasília.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Período" className="flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
          {([7, 30, 90] as Period[]).map(days => <button key={days} type="button" aria-pressed={period === days} onClick={() => setPeriod(days)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${period === days ? 'dash-btn-primary' : 'text-[var(--studio-muted)] hover:bg-white/[0.05] hover:text-white'}`}>{days} dias</button>)}
        </div>
        <button type="button" disabled={loading} onClick={() => void load(period)} className="dash-btn-secondary flex items-center gap-2 rounded-xl px-3 py-2 text-xs disabled:opacity-60">
          <RefreshCw size={14} className={loading ? 'animate-spin text-emerald-400' : ''} />Atualizar
        </button>
      </div>
    </div>

    <SiteAnalyticsAnalyst key={period} period={period} addToast={addToast} />

    {failed && !report && <div role="alert" className="dash-card border border-amber-500/25 p-4 text-sm text-amber-200">As métricas do site estão indisponíveis agora. Use Atualizar para tentar novamente.</div>}

    {!report ? (!failed && <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div key={index} className="dash-card h-28 animate-pulse" />)}</div>) : <>
      <section aria-label="Indicadores do site" className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <Kpi icon={Users} label="Visitantes" value={integer.format(s!.visitors)} hint="únicos por dia, somados" change={delta(s!.visitors, p!.visitors)} />
        <Kpi icon={Activity} label="Sessões" value={integer.format(s!.sessions)} hint={`${integer.format(s!.pageviews)} páginas vistas`} change={delta(s!.sessions, p!.sessions)} />
        <Kpi icon={Sparkles} label="Vindos de IA" value={integer.format(s!.aiSessions)} hint={`${percent(s!.aiShare)} das sessões`} change={delta(s!.aiSessions, p!.aiSessions)} accent />
        <Kpi icon={UserPlus} label="Cadastros" value={integer.format(s!.signups)} hint={`${percent(s!.conversionRate)} das sessões`} change={delta(s!.signups, p!.signups)} accent />
        <Kpi icon={Clock} label="Tempo médio" value={duration(s!.avgEngagedSeconds)} hint="engajado por sessão" change={delta(s!.avgEngagedSeconds, p!.avgEngagedSeconds)} />
        <Kpi icon={Layers} label="Páginas/sessão" value={decimal.format(s!.pagesPerSession)} hint="média" change={delta(s!.pagesPerSession, p!.pagesPerSession)} />
        <Kpi icon={TrendingDown} label="Rejeição" value={percent(s!.bounceRate)} hint="1 página, <10s, sem cadastro" change={delta(s!.bounceRate, p!.bounceRate)} invert />
        <Kpi icon={Bot} label="Crawlers de IA" value={integer.format(s!.crawlerHits)} hint="visitas de robôs (fora dos humanos)" change={delta(s!.crawlerHits, p!.crawlerHits)} />
      </section>

      <Section icon={Activity} title="Sessões por dia" description="Passe o mouse ou toque numa barra para ver o dia.">
        <DailyChart series={report.series} />
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section icon={Compass} title="Origem das visitas" description="Canal da sessão (referrer + UTM).">
          <BarList rows={channelRows} empty="Sem sessões no período." highlight={key => key === 'AI'} />
        </Section>
        <Section icon={Sparkles} title="Assistentes de IA" description="ChatGPT, Perplexity, Claude, Gemini, Copilot etc.">
          <BarList rows={report.aiSources.map(row => ({ key: row.key, label: row.key, value: row.sessions, detail: `${duration(row.avgEngagedSeconds)} · ${row.signups} cad.` }))}
            empty="Nenhuma visita identificada como vinda de IA ainda. Apps de IA no celular nem sempre informam a origem; essas visitas aparecem como Direto." highlight={() => true} />
        </Section>
      </div>

      <Section icon={UserPlus} title="Funil de cadastro" description="Origem pelo primeiro contato nos últimos 30 dias: quem chegou por IA e voltou depois direto continua contando como IA.">
        <div className="space-y-4">
          <FunnelBars total={report.funnel.total} />
          <FunnelTable rows={[
            ...report.funnel.channels.map(row => ({ ...row, name: CHANNEL_LABELS[row.channel] ?? row.channel, ai: row.channel === 'AI' })),
            ...report.funnel.aiSources.map(row => ({ ...row, name: `↳ ${row.aiSource}`, ai: true })),
          ]} />
          {report.ctas.length > 0 && <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white"><MousePointerClick size={13} />Cliques em botões de cadastro</p>
            <BarList rows={report.ctas.map(row => ({ key: row.label, label: row.label === 'register:sem-plano' ? 'Cadastro · sem plano escolhido' : row.label.replace('register:', 'Cadastro · plano '), value: row.clicks }))} empty="" />
          </div>}
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section icon={Eye} title="Páginas mais vistas">
          <BarList rows={report.pages.map(row => ({ key: row.path, label: row.path, value: row.views, detail: `${duration(row.avgEngagedSeconds)} média` }))} empty="Sem páginas vistas no período." />
        </Section>
        <Section icon={FileText} title="Páginas de entrada">
          <BarList rows={report.entryPages.map(row => ({ key: row.key, label: row.key, value: row.sessions, detail: `${percent(row.bounceRate)} rejeição` }))} empty="Sem sessões no período." />
        </Section>
        <Section icon={Globe2} title="Sites que enviaram visitas" description="Domínio do referrer (sem caminho nem parâmetros).">
          <BarList rows={report.referrers.map(row => ({ key: row.key, label: row.key, value: row.sessions }))} empty="Nenhum referrer externo no período." />
        </Section>
        <Section icon={Compass} title="Campanhas (UTM)" description="origem / mídia / campanha">
          <BarList rows={report.utms.map(row => ({ key: row.key, label: row.key, value: row.sessions, detail: `${row.signups} cad.` }))} empty="Nenhuma visita com UTM no período." />
        </Section>
      </div>

      <Section icon={Layers} title="Dispositivos e navegadores">
        <div className="grid gap-5 md:grid-cols-3">
          <div><p className="mb-2 text-xs font-semibold text-[var(--studio-muted)]">Dispositivo</p><BarList rows={report.devices.map(row => ({ key: row.key, label: DEVICE_LABELS[row.key] ?? row.key, value: row.sessions }))} empty="—" /></div>
          <div><p className="mb-2 text-xs font-semibold text-[var(--studio-muted)]">Navegador</p><BarList rows={report.browsers.map(row => ({ key: row.key, label: row.key, value: row.sessions }))} empty="—" /></div>
          <div><p className="mb-2 text-xs font-semibold text-[var(--studio-muted)]">Sistema</p><BarList rows={report.systems.map(row => ({ key: row.key, label: row.key, value: row.sessions }))} empty="—" /></div>
        </div>
      </Section>

      <Section icon={Bot} title="Crawlers de IA" description="Robôs que leem o site para treinar modelos, montar índices de busca ou responder a um usuário. Contados à parte dos visitantes.">
        {!report.crawlers.bots.length ? <Empty>Nenhum crawler de IA registrado no período.</Empty> : <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-[var(--studio-muted)]">
                <tr><th className="py-2 pr-3 font-semibold">Robô</th><th className="px-3 py-2 font-semibold">Tipo</th><th className="px-3 py-2 text-right font-semibold">Visitas</th><th className="px-3 py-2 text-right font-semibold">Páginas</th><th className="py-2 pl-3 text-right font-semibold">Última</th></tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {report.crawlers.bots.map(row => <tr key={row.bot}>
                  <td className="py-2 pr-3"><span className="text-white">{row.bot}</span> <span className="text-[var(--studio-muted)]">· {row.vendor}</span></td>
                  <td className="px-3 py-2 text-[var(--studio-muted)]">{CRAWLER_KINDS[row.kind] ?? row.kind}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-white">{integer.format(row.hits)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{integer.format(row.paths)}</td>
                  <td className="py-2 pl-3 text-right font-mono text-[var(--studio-muted)]">{new Date(row.lastSeen).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <div><p className="mb-2 text-xs font-semibold text-[var(--studio-muted)]">Páginas mais lidas por robôs</p>
            <BarList rows={report.crawlers.paths.map(row => ({ key: row.path, label: row.path, value: row.hits, detail: `${row.bots} robôs` }))} empty="—" />
          </div>
        </div>}
      </Section>

      <p className="text-[11px] leading-relaxed text-[var(--studio-muted)]">
        Como ler: visitantes são contados por dia com um identificador anônimo que muda a cada 24h (sem IP guardado). Visitas de usuários logados, do painel e de quem ativa Do Not Track/GPC não entram. Apps de IA no celular e alguns navegadores omitem a origem, então parte do tráfego de IA aparece como Direto.
      </p>
    </>}
  </div>;
}
