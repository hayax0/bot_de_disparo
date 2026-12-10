// Identificação leve de user-agent: crawlers de IA, bots genéricos e dispositivo/navegador.

export type CrawlerKind = 'TRAINING' | 'SEARCH' | 'USER';
export interface AiCrawler { bot: string; vendor: string; kind: CrawlerKind }

// TRAINING = coleta para treino; SEARCH = índice para respostas/citações;
// USER = busca disparada por uma pessoa conversando com a IA.
const AI_CRAWLERS: Array<AiCrawler & { token: string }> = [
  { token: 'gptbot', bot: 'GPTBot', vendor: 'OpenAI', kind: 'TRAINING' },
  { token: 'oai-searchbot', bot: 'OAI-SearchBot', vendor: 'OpenAI', kind: 'SEARCH' },
  { token: 'chatgpt-user', bot: 'ChatGPT-User', vendor: 'OpenAI', kind: 'USER' },
  { token: 'chatgpt agent', bot: 'ChatGPT Agent', vendor: 'OpenAI', kind: 'USER' },
  { token: 'claudebot', bot: 'ClaudeBot', vendor: 'Anthropic', kind: 'TRAINING' },
  { token: 'claude-searchbot', bot: 'Claude-SearchBot', vendor: 'Anthropic', kind: 'SEARCH' },
  { token: 'claude-user', bot: 'Claude-User', vendor: 'Anthropic', kind: 'USER' },
  { token: 'claude-web', bot: 'Claude-Web', vendor: 'Anthropic', kind: 'USER' },
  { token: 'anthropic-ai', bot: 'anthropic-ai', vendor: 'Anthropic', kind: 'TRAINING' },
  { token: 'perplexitybot', bot: 'PerplexityBot', vendor: 'Perplexity', kind: 'SEARCH' },
  { token: 'perplexity-user', bot: 'Perplexity-User', vendor: 'Perplexity', kind: 'USER' },
  { token: 'gemini-deep-research', bot: 'Gemini-Deep-Research', vendor: 'Google', kind: 'USER' },
  { token: 'google-cloudvertexbot', bot: 'Google-CloudVertexBot', vendor: 'Google', kind: 'USER' },
  { token: 'meta-externalagent', bot: 'Meta-ExternalAgent', vendor: 'Meta', kind: 'TRAINING' },
  { token: 'meta-externalfetcher', bot: 'Meta-ExternalFetcher', vendor: 'Meta', kind: 'USER' },
  { token: 'meta-webindexer', bot: 'Meta-WebIndexer', vendor: 'Meta', kind: 'SEARCH' },
  { token: 'mistralai-user', bot: 'MistralAI-User', vendor: 'Mistral', kind: 'USER' },
  { token: 'duckassistbot', bot: 'DuckAssistBot', vendor: 'DuckDuckGo', kind: 'USER' },
  { token: 'youbot', bot: 'YouBot', vendor: 'You.com', kind: 'SEARCH' },
  { token: 'amazonbot', bot: 'Amazonbot', vendor: 'Amazon', kind: 'SEARCH' },
  { token: 'applebot-extended', bot: 'Applebot-Extended', vendor: 'Apple', kind: 'TRAINING' },
  { token: 'bytespider', bot: 'Bytespider', vendor: 'ByteDance', kind: 'TRAINING' },
  { token: 'ccbot', bot: 'CCBot', vendor: 'Common Crawl', kind: 'TRAINING' },
  { token: 'cohere-ai', bot: 'cohere-ai', vendor: 'Cohere', kind: 'TRAINING' },
  { token: 'deepseekbot', bot: 'DeepSeekBot', vendor: 'DeepSeek', kind: 'TRAINING' },
  { token: 'diffbot', bot: 'Diffbot', vendor: 'Diffbot', kind: 'TRAINING' },
  { token: 'timpibot', bot: 'Timpibot', vendor: 'Timpi', kind: 'TRAINING' },
];

export function classifyAiCrawler(userAgent?: string | null): AiCrawler | null {
  const ua = userAgent?.toLowerCase();
  if (!ua) return null;
  const match = AI_CRAWLERS.find(entry => ua.includes(entry.token));
  return match ? { bot: match.bot, vendor: match.vendor, kind: match.kind } : null;
}

const GENERIC_BOT = /(?<!cu)bot\b|bot\/|crawl|spider|slurp|scrapy|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp\/|python-requests|curl\/|wget|go-http-client|node-fetch|axios\/|httpclient|okhttp|monitor|uptime|phantomjs|puppeteer|playwright/i;

/** Bots (de IA ou não) e clientes automatizados não entram nas métricas de humanos. */
export function isBotUserAgent(userAgent?: string | null): boolean {
  if (!userAgent || userAgent.length < 20) return true;
  return Boolean(classifyAiCrawler(userAgent)) || GENERIC_BOT.test(userAgent);
}

export interface DeviceInfo { deviceType: 'desktop' | 'mobile' | 'tablet'; browser: string; os: string }

export function parseDevice(userAgent?: string | null): DeviceInfo {
  const ua = userAgent ?? '';
  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = !isTablet && /Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua);
  const deviceType = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let browser = 'Outro';
  if (/Instagram/i.test(ua)) browser = 'Instagram (in-app)';
  else if (/FBAN|FBAV|FB_IAB/i.test(ua)) browser = 'Facebook (in-app)';
  else if (/LinkedInApp/i.test(ua)) browser = 'LinkedIn (in-app)';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Edg(e|A|iOS)?\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua) && /Version\//i.test(ua)) browser = 'Safari';

  let os = 'Outro';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return { deviceType, browser, os };
}
