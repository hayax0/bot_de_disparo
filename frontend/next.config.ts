import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  async rewrites() {
    // Dentro do Docker, o backend é alcançável pelo nome do serviço (http://backend:3001).
    // Localmente (dev fora de container), cai para localhost:3001.
    const internalApiUrl = process.env.INTERNAL_API_URL || 'http://backend:3001';
    // Assistentes de IA que pedem Markdown (Accept: text/markdown) recebem a versão .md das páginas públicas.
    const acceptsMarkdown = [{ type: 'header' as const, key: 'accept', value: '(.*)text/markdown(.*)' }];
    // Páginas de conteúdo (src/lib/content/pages.ts): o Markdown é servido por /md/[...slug].
    const contentPaths = ['/planos', '/prospeccao-whatsapp', '/para'];
    const markdownRewrites = [
      { source: '/', destination: '/index.md', has: acceptsMarkdown },
      { source: '/termos', destination: '/termos.md', has: acceptsMarkdown },
      { source: '/privacidade', destination: '/privacidade.md', has: acceptsMarkdown },
      ...contentPaths.flatMap((path) => [
        { source: `${path}.md`, destination: `/md${path}` },
        { source: path, destination: `/md${path}`, has: acceptsMarkdown },
      ]),
      { source: '/para/:nicho([a-z0-9-]+).md', destination: '/md/para/:nicho' },
      { source: '/para/:nicho([a-z0-9-]+)', destination: '/md/para/:nicho', has: acceptsMarkdown },
    ];
    return {
      // beforeFiles: precisa rodar antes de as páginas HTML casarem com a rota.
      beforeFiles: markdownRewrites,
      afterFiles: [
        {
          source: '/api/:path*',
          destination: `${internalApiUrl}/api/:path*`,
        },
        {
          source: '/uploads/avatars/:path*',
          destination: `${internalApiUrl}/uploads/avatars/:path*`,
        },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;

