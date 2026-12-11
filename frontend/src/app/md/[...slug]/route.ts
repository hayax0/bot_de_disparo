import { CONTENT_PAGES } from "@/lib/content/pages";
import { contentPageMarkdown } from "@/lib/content/markdown";
import { markdownResponse } from "@/lib/publicMarkdown";

// Servida pelas rewrites de next.config.ts: /planos.md -> /md/planos, /para/x.md -> /md/para/x.
export const dynamicParams = false;

export function generateStaticParams() {
  return CONTENT_PAGES.map((page) => ({ slug: page.path.slice(1).split("/") }));
}

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await ctx.params;
  const page = CONTENT_PAGES.find((item) => item.path === `/${slug.join("/")}`);
  if (!page) return new Response("Not found", { status: 404 });
  return markdownResponse(contentPageMarkdown(page), page.path);
}
