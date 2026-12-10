// Classificação de origem das visitas do site público (first-party).
// Domínios e UTMs de IA levantados em dez/2026; apps móveis costumam omitir o
// referrer, então parte do tráfego real de IA chega como "direto".

export const CHANNELS = ['AI', 'SEARCH', 'SOCIAL', 'EMAIL', 'PAID', 'REFERRAL', 'DIRECT'] as const;
export type Channel = typeof CHANNELS[number];

export interface Attribution {
  channel: Channel;
  /** Fonte legível: nome da IA, utm_source ou domínio do referrer. */
  source: string | null;
  aiSource: string | null;
  referrerHost: string | null;
}

export interface SourceInput {
  referrer?: string | null | undefined;
  utmSource?: string | null | undefined;
  utmMedium?: string | null | undefined;
  /** Presença de gclid/gbraid/wbraid/msclkid na URL de entrada. */
  paidClickId?: boolean | undefined;
  /** Hosts do próprio site: referrer interno não conta como origem. */
  siteHosts?: string[] | undefined;
}

interface AiAssistant {
  name: string;
  hosts: string[];
  /** Hosts que só contam como IA em determinados caminhos (ex.: bing.com/chat). */
  pathHosts?: Array<{ host: string; prefix: string }>;
  utm: string[];
  /** Pacotes Android (referrer android-app://pacote). */
  apps?: string[];
}

export const AI_ASSISTANTS: AiAssistant[] = [
  { name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'], utm: ['chatgpt.com', 'chatgpt', 'chat.openai.com', 'openai'], apps: ['com.openai.chatgpt'] },
  { name: 'Perplexity', hosts: ['perplexity.ai', 'perplexity.com'], utm: ['perplexity', 'perplexity.ai', 'perplexity.com'], apps: ['ai.perplexity.app.android'] },
  { name: 'Claude', hosts: ['claude.ai'], utm: ['claude', 'claude.ai'], apps: ['com.anthropic.claude'] },
  { name: 'Gemini', hosts: ['gemini.google.com', 'bard.google.com', 'notebooklm.google.com', 'aistudio.google.com'], utm: ['gemini', 'gemini.google.com', 'bard', 'notebooklm'], apps: ['com.google.android.apps.bard'] },
  {
    name: 'Copilot',
    hosts: ['copilot.microsoft.com', 'copilot.cloud.microsoft', 'm365.cloud.microsoft', 'edgeservices.bing.com'],
    pathHosts: [{ host: 'bing.com', prefix: '/chat' }],
    utm: ['copilot', 'copilot.com', 'copilot.microsoft.com', 'bing_chat'],
    apps: ['com.microsoft.copilot'],
  },
  { name: 'Grok', hosts: ['grok.com', 'grok.x.ai'], pathHosts: [{ host: 'x.com', prefix: '/i/grok' }], utm: ['grok', 'grok.com'], apps: ['ai.x.grok'] },
  { name: 'DeepSeek', hosts: ['chat.deepseek.com', 'deepseek.com'], utm: ['deepseek', 'chat.deepseek.com'], apps: ['com.deepseek.chat'] },
  { name: 'Meta AI', hosts: ['meta.ai'], utm: ['meta.ai', 'metaai'] },
  { name: 'Mistral', hosts: ['chat.mistral.ai'], utm: ['mistral', 'chat.mistral.ai', 'lechat'] },
  { name: 'Poe', hosts: ['poe.com'], utm: ['poe', 'poe.com'] },
  { name: 'You.com', hosts: ['you.com'], utm: ['you.com'] },
  { name: 'Phind', hosts: ['phind.com'], utm: ['phind', 'phind.com'] },
  { name: 'Kagi Assistant', hosts: [], pathHosts: [{ host: 'kagi.com', prefix: '/assistant' }], utm: ['kagi_assistant'] },
  { name: 'Qwen', hosts: ['chat.qwen.ai', 'qwen.ai'], utm: ['qwen', 'chat.qwen.ai'] },
  { name: 'Kimi', hosts: ['kimi.com', 'kimi.moonshot.cn'], utm: ['kimi', 'kimi.com'] },
  { name: 'Duck.ai', hosts: ['duck.ai'], utm: ['duck.ai'] },
  { name: 'Manus', hosts: ['manus.im'], utm: ['manus', 'manus.im'] },
];

const SEARCH_HOSTS = ['bing.com', 'duckduckgo.com', 'search.yahoo.com', 'yahoo.com', 'yandex.ru', 'yandex.com', 'ecosia.org', 'search.brave.com', 'baidu.com', 'kagi.com', 'startpage.com', 'qwant.com', 'ask.com', 'naver.com'];
const SEARCH_APPS = ['com.google.android.googlequicksearchbox', 'com.google.android.gm'];
const SOCIAL_HOSTS = [
  'facebook.com', 'fb.com', 'instagram.com', 't.co', 'twitter.com', 'x.com', 'linkedin.com', 'lnkd.in', 'youtube.com', 'youtu.be',
  'tiktok.com', 'reddit.com', 'pinterest.com', 'whatsapp.com', 'wa.me', 't.me', 'telegram.org', 'threads.net', 'threads.com',
  'bsky.app', 'discord.com', 'kwai.com',
];
const SOCIAL_APPS = ['com.instagram.android', 'com.facebook.katana', 'com.whatsapp', 'com.linkedin.android', 'com.twitter.android', 'com.zhiliaoapp.musically', 'org.telegram.messenger'];
const SOCIAL_UTM = ['facebook', 'fb', 'instagram', 'ig', 'twitter', 'x', 'linkedin', 'youtube', 'tiktok', 'reddit', 'pinterest', 'whatsapp', 'telegram', 'threads'];
const EMAIL_HOSTS = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'mail.yahoo.com'];
const PAID_MEDIUMS = ['cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paidsocial', 'paid_social', 'paid-social', 'ads', 'ad', 'display', 'cpm', 'banner', 'retargeting'];
const EMAIL_MEDIUMS = ['email', 'e-mail', 'e_mail', 'newsletter', 'mail'];
const SOCIAL_MEDIUMS = ['social', 'social-network', 'social-media', 'sm', 'organic_social'];
const SEARCH_MEDIUMS = ['organic', 'search'];

function clean(value?: string | null): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed.slice(0, 150) : null;
}

function matchesHost(host: string, candidates: string[]): boolean {
  return candidates.some(candidate => host === candidate || host.endsWith(`.${candidate}`));
}

function isGoogleSearchHost(host: string): boolean {
  // google.com, google.com.br, www.google.co.uk… (subdomínios de IA já foram tratados antes)
  return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
}

interface ParsedReferrer { host: string; path: string; app: string | null }

function parseReferrer(referrer?: string | null): ParsedReferrer | null {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (url.protocol === 'android-app:') {
      const app = url.hostname.toLowerCase();
      return app ? { host: app, path: '/', app } : null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host ? { host, path: url.pathname.toLowerCase(), app: null } : null;
  } catch {
    return null;
  }
}

function aiFromReferrer(ref: ParsedReferrer): string | null {
  for (const assistant of AI_ASSISTANTS) {
    if (ref.app) {
      if (assistant.apps?.includes(ref.app)) return assistant.name;
      continue;
    }
    if (matchesHost(ref.host, assistant.hosts)) return assistant.name;
    if (assistant.pathHosts?.some(entry => matchesHost(ref.host, [entry.host]) && ref.path.startsWith(entry.prefix))) return assistant.name;
  }
  return null;
}

function aiFromUtm(utmSource: string | null): string | null {
  if (!utmSource) return null;
  const normalized = utmSource.replace(/^www\./, '');
  return AI_ASSISTANTS.find(assistant => assistant.utm.includes(normalized))?.name ?? null;
}

export function classifySource(input: SourceInput): Attribution {
  const utmSource = clean(input.utmSource);
  const utmMedium = clean(input.utmMedium);
  const siteHosts = (input.siteHosts ?? []).map(host => host.toLowerCase().replace(/^www\./, ''));
  let ref = parseReferrer(input.referrer);
  if (ref && !ref.app && matchesHost(ref.host, siteHosts)) ref = null;
  const referrerHost = ref ? (ref.app ? `android-app://${ref.app}` : ref.host) : null;

  const aiSource = aiFromUtm(utmSource) ?? (ref ? aiFromReferrer(ref) : null);
  if (aiSource) return { channel: 'AI', source: aiSource, aiSource, referrerHost };

  const source = utmSource ?? referrerHost;
  const result = (channel: Channel): Attribution => ({ channel, source, aiSource: null, referrerHost });

  if (input.paidClickId || (utmMedium && PAID_MEDIUMS.includes(utmMedium))) return result('PAID');
  if ((utmMedium && EMAIL_MEDIUMS.includes(utmMedium)) || (ref && !ref.app && matchesHost(ref.host, EMAIL_HOSTS))) return result('EMAIL');
  if ((utmMedium && SOCIAL_MEDIUMS.includes(utmMedium)) || (utmSource && SOCIAL_UTM.includes(utmSource))) return result('SOCIAL');
  if (ref) {
    if (ref.app) {
      if (SOCIAL_APPS.includes(ref.app)) return result('SOCIAL');
      if (SEARCH_APPS.includes(ref.app)) return result('SEARCH');
      return result('REFERRAL');
    }
    if (matchesHost(ref.host, SOCIAL_HOSTS)) return result('SOCIAL');
    if (isGoogleSearchHost(ref.host) || matchesHost(ref.host, SEARCH_HOSTS)) return result('SEARCH');
  }
  if (utmMedium && SEARCH_MEDIUMS.includes(utmMedium)) return result('SEARCH');
  if (ref || utmSource) return result('REFERRAL');
  return { channel: 'DIRECT', source: null, aiSource: null, referrerHost: null };
}
