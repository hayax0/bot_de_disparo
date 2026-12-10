import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/publicMarkdown';

/**
 * Páginas públicas indexáveis. Áreas autenticadas (/dashboard, /login, /register,
 * /recuperar-senha) ficam de fora — estão bloqueadas no robots.txt.
 *
 * `lastModified` é a data da última mudança de CONTEÚDO de cada página (não do
 * build). Buscadores só confiam no lastmod quando ele é estável e verdadeiro,
 * então atualize a data aqui ao mudar o texto, os planos ou o FAQ da página.
 *
 * As versões Markdown (/index.md etc.) não entram: duplicariam o conteúdo. Elas
 * são descobertas pelo /llms.txt e pelo <link rel="alternate"> de cada página.
 */
const PUBLIC_PAGES: Array<{
  path: string;
  lastModified: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;
  priority: number;
}> = [
  // Landing: planos (inclui o Gratuito), recursos e FAQ.
  { path: '/', lastModified: '2026-12-01', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/termos', lastModified: '2026-10-24', changeFrequency: 'yearly', priority: 0.3 },
  // Seção 6.1 (métricas de visita do site) adicionada em 2026-12-10.
  { path: '/privacidade', lastModified: '2026-12-10', changeFrequency: 'yearly', priority: 0.3 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map(({ path, lastModified, changeFrequency, priority }) => ({
    url: path === '/' ? SITE_URL : `${SITE_URL}${path}`,
    lastModified,
    changeFrequency,
    priority,
  }));
}
