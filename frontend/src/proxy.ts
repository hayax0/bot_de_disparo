import { NextFetchEvent, NextRequest, NextResponse } from 'next/server';
import { APP_URL } from './lib/appUrl';

const APP_HOST = new URL(APP_URL).hostname;
const APP_PATHS = ['/dashboard', '/login', '/register', '/recuperar-senha'];
const INTERNAL_API_URL = (process.env.INTERNAL_API_URL || 'http://backend:3001').replace(/\/$/, '');

// Pré-filtro barato; a classificação completa (bot, empresa, tipo) acontece no backend.
const AI_CRAWLER_HINT = /gptbot|oai-searchbot|chatgpt|claude|anthropic|perplexity|gemini-deep-research|google-cloudvertexbot|meta-external|meta-webindexer|mistralai|duckassistbot|youbot|amazonbot|applebot-extended|bytespider|ccbot|cohere-ai|deepseekbot|diffbot|timpibot/i;

/** Registra visitas de crawlers de IA (fire-and-forget, não atrasa a resposta). */
function recordAiCrawlerHit(request: NextRequest, event: NextFetchEvent) {
  const userAgent = request.headers.get('user-agent') || '';
  if (!AI_CRAWLER_HINT.test(userAgent)) return;
  event.waitUntil(
    fetch(`${INTERNAL_API_URL}/api/analytics/crawler`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userAgent: userAgent.slice(0, 512), path: request.nextUrl.pathname.slice(0, 300) }),
      signal: AbortSignal.timeout(2000),
    }).catch(() => undefined),
  );
}

export function proxy(request: NextRequest, event: NextFetchEvent) {
  recordAiCrawlerHit(request, event);

  const host = request.headers.get('host')?.split(':')[0]?.toLowerCase();
  const pathname = request.nextUrl.pathname;
  const isAppHost = host === APP_HOST;

  const isAppPath = APP_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`));
  if (isAppPath && !isAppHost) {
    const destination = new URL(`${pathname}${request.nextUrl.search}`, APP_URL);
    return NextResponse.redirect(destination);
  }

  return NextResponse.next();
}

export const config = {
  // Páginas e arquivos de texto (robots.txt, llms.txt, .md); fora: API, assets do Next e imagens/fontes.
  matcher: ['/((?!api/|_next/static|_next/image|uploads/|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|map|woff2?|ttf|mp4|webm)$).*)'],
};
