// Analytics first-party do site público. Sem cookies e sem terceiros:
// - sessão: UUID aleatório no sessionStorage, renovado após 30 min ocioso;
// - origem do primeiro contato (referrer/UTM, sem identificador) no localStorage por 30 dias;
// - respeita Do Not Track / Global Privacy Control e não roda no painel nem para quem está logado.

const ENDPOINT = `${(process.env.NEXT_PUBLIC_API_URL || '/api').replace(/\/$/, '')}/analytics/collect`;
const SESSION_KEY = 'abordai_analytics_session';
const FIRST_TOUCH_KEY = 'abordai_analytics_first_touch';
const SESSION_IDLE_MS = 30 * 60_000;
const FIRST_TOUCH_TTL_MS = 30 * 24 * 3600_000;
const HEARTBEAT_MS = 15_000;
const IDLE_AFTER_MS = 2 * 60_000;
const EXCLUDED_PATHS = ['/dashboard', '/recuperar-senha'];

export type AnalyticsEventName = 'cta_click' | 'signup_code_requested' | 'signup_completed';

interface Touch { referrer?: string; utmSource?: string; utmMedium?: string; paid?: boolean; at: number }
interface StoredSession { id: string; last: number }

let memorySession: StoredSession | null = null;
let current: { sid: string; pvid: string; path: string; at: number } | null = null;
let pendingMs = 0;
let lastTick = 0;
let lastInput = 0;
let visible = true;

function uuid(): string {
  // crypto.randomUUID só existe em contexto seguro (HTTPS/localhost).
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function storage(kind: 'local' | 'session'): Storage | null {
  try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; }
}

function readJson<T>(store: Storage | null, key: string): T | null {
  try { const raw = store?.getItem(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; }
}

function writeJson(store: Storage | null, key: string, value: unknown) {
  try { store?.setItem(key, JSON.stringify(value)); } catch { /* storage bloqueado */ }
}

export function analyticsOptedOut(): boolean {
  if (typeof window === 'undefined') return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const legacyDnt = (window as Window & { doNotTrack?: string }).doNotTrack;
  return nav.doNotTrack === '1' || legacyDnt === '1' || nav.globalPrivacyControl === true;
}

function isLoggedIn(): boolean {
  try { return Boolean(window.localStorage.getItem('token')); } catch { return false; }
}

function isTrackedPath(path: string): boolean {
  return !EXCLUDED_PATHS.some(prefix => path === prefix || path.startsWith(`${prefix}/`));
}

function trackingEnabled(path: string): boolean {
  return !analyticsOptedOut() && !isLoggedIn() && isTrackedPath(path);
}

function send(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) return;
  } catch { /* cai para fetch */ }
  fetch(ENDPOINT, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true, credentials: 'omit' }).catch(() => {});
}

function readSession(now: number): StoredSession | null {
  const stored = readJson<StoredSession>(storage('session'), SESSION_KEY) ?? memorySession;
  return stored && typeof stored.id === 'string' && now - stored.last < SESSION_IDLE_MS ? stored : null;
}

function saveSession(session: StoredSession) {
  memorySession = session;
  writeJson(storage('session'), SESSION_KEY, session);
}

function externalReferrer(): string | undefined {
  try {
    if (!document.referrer) return undefined;
    const ref = new URL(document.referrer);
    return ref.host === window.location.host ? undefined : document.referrer.slice(0, 1000);
  } catch { return undefined; }
}

function currentTouch(now: number): Touch {
  const params = new URLSearchParams(window.location.search);
  const pick = (key: string) => params.get(key)?.trim().slice(0, 150) || undefined;
  const touch: Touch = { at: now };
  const referrer = externalReferrer();
  if (referrer) touch.referrer = referrer;
  const utmSource = pick('utm_source');
  const utmMedium = pick('utm_medium');
  if (utmSource) touch.utmSource = utmSource;
  if (utmMedium) touch.utmMedium = utmMedium;
  if (['gclid', 'gbraid', 'wbraid', 'msclkid'].some(key => params.has(key))) touch.paid = true;
  return touch;
}

function withoutTimestamp(touch: Touch): Omit<Touch, 'at'> {
  const copy: Partial<Touch> = { ...touch };
  delete copy.at;
  return copy;
}

const hasSource = (touch: Touch) => Boolean(touch.referrer || touch.utmSource || touch.paid);

/** Guarda o primeiro contato com origem conhecida (um acesso direto é substituído pela próxima origem real). */
function rememberFirstTouch(touch: Touch, now: number): Touch {
  const store = storage('local');
  const saved = readJson<Touch>(store, FIRST_TOUCH_KEY);
  const valid = saved && now - saved.at < FIRST_TOUCH_TTL_MS ? saved : null;
  if (!valid || (!hasSource(valid) && hasSource(touch))) {
    writeJson(store, FIRST_TOUCH_KEY, touch);
    return touch;
  }
  return valid;
}

function accrue(now: number) {
  if (visible && lastTick) {
    const until = Math.min(now, lastInput + IDLE_AFTER_MS);
    if (until > lastTick) pendingMs += until - lastTick;
  }
  lastTick = now;
}

function flush() {
  const now = Date.now();
  accrue(now);
  if (current && pendingMs >= 1000) {
    send({ type: 'ping', sid: current.sid, pvid: current.pvid, engagedMs: Math.min(Math.round(pendingMs), 10 * 60_000) });
    const session = readSession(now);
    if (session?.id === current.sid) saveSession({ id: session.id, last: now });
  }
  pendingMs = 0;
}

export function trackPageview(path: string) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (current && current.path === path && now - current.at < 1500) return; // StrictMode/dupla renderização
  flush();
  if (!trackingEnabled(path)) { current = null; return; }

  const existing = readSession(now);
  const sid = existing?.id ?? uuid();
  saveSession({ id: sid, last: now });
  const pvid = uuid();
  const payload: Record<string, unknown> = { type: 'pageview', sid, pvid, path: path.slice(0, 300) };
  if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(navigator.language || '')) payload.lang = navigator.language;

  if (!existing) {
    const touch = currentTouch(now);
    const params = new URLSearchParams(window.location.search);
    for (const [param, field] of [['utm_campaign', 'utmCampaign'], ['utm_term', 'utmTerm'], ['utm_content', 'utmContent']] as const) {
      const value = params.get(param)?.trim().slice(0, 150);
      if (value) payload[field] = value;
    }
    Object.assign(payload, withoutTimestamp(touch));
    const first = rememberFirstTouch(touch, now);
    if (first !== touch) payload.firstTouch = withoutTimestamp(first);
  }

  send(payload);
  current = { sid, pvid, path, at: now };
  lastTick = now;
  lastInput = now;
  pendingMs = 0;
}

/** Eventos do funil. Funciona mesmo logo antes do login (o cadastro salva o token depois). */
export function trackEvent(name: AnalyticsEventName, label?: string) {
  if (typeof window === 'undefined' || analyticsOptedOut()) return;
  const session = readSession(Date.now());
  if (!session) return;
  send({ type: 'event', sid: session.id, name, path: window.location.pathname.slice(0, 300), ...(label ? { label: label.slice(0, 80) } : {}) });
}

function ctaLabel(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const tagged = target.closest<HTMLElement>('[data-analytics-cta]');
  if (tagged?.dataset.analyticsCta) return tagged.dataset.analyticsCta;
  const link = target.closest<HTMLAnchorElement>('a[href]');
  if (!link) return null;
  try {
    const url = new URL(link.href, window.location.href);
    if (url.pathname !== '/register' && !url.pathname.startsWith('/register/')) return null;
    return `register:${url.searchParams.get('plan')?.toUpperCase() || 'sem-plano'}`;
  } catch { return null; }
}

/** Liga heartbeat, visibilidade e cliques em CTA. Retorna a função de limpeza. */
export function startEngagementTracking(): () => void {
  const markInput = () => { lastInput = Date.now(); };
  const onVisibility = () => {
    accrue(Date.now());
    visible = document.visibilityState === 'visible';
    if (visible) { lastTick = Date.now(); lastInput = lastTick; } else flush();
  };
  const onClick = (event: MouseEvent) => {
    markInput();
    if (!trackingEnabled(window.location.pathname)) return;
    const label = ctaLabel(event.target);
    if (label) trackEvent('cta_click', label);
  };
  visible = document.visibilityState === 'visible';
  const timer = window.setInterval(() => { if (visible) flush(); }, HEARTBEAT_MS);
  const inputEvents = ['pointerdown', 'keydown', 'scroll', 'mousemove', 'touchstart'] as const;
  inputEvents.forEach(type => window.addEventListener(type, markInput, { passive: true }));
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flush);
  document.addEventListener('click', onClick, true);
  return () => {
    flush();
    window.clearInterval(timer);
    inputEvents.forEach(type => window.removeEventListener(type, markInput));
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('click', onClick, true);
  };
}
