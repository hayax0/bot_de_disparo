/** Versão Markdown das páginas de conteúdo (mesma fonte do HTML). */
import { LANDING_PLANS } from "../constants";
import { appHref } from "../appUrl";
import { SITE_URL } from "../publicMarkdown";
import { CREDIT_PACKS, type ContentBlock, type ContentPage } from "./pages";

function abs(path: string): string {
  return path.startsWith("http") ? path : `${SITE_URL}${path === "/" ? "" : path}`;
}

function plansMarkdown(): string {
  return LANDING_PLANS.map((plan) => {
    const price = plan.id === "FREE" ? "Grátis" : `${plan.currency} ${plan.price}${plan.period}`;
    // As features já trazem disparos e créditos de cada plano.
    const lines = [`### ${plan.name} — ${price}`, "", plan.description, ""];
    lines.push(...plan.features.map((feature) => `- ${feature}`));
    const cta = plan.id === "FREE" ? "Criar conta gratuita" : `Começar com ${plan.name}`;
    lines.push("", `[${cta}](${appHref(`/register?plan=${plan.id}`)})`);
    return lines.join("\n");
  }).join("\n\n");
}

function blockMarkdown(block: ContentBlock): string {
  switch (block.type) {
    case "p":
      return block.text;
    case "list":
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${item}`).join("\n");
    case "example":
      return `**${block.title}**\n\n> ${block.text}\n\n_${block.note}_`;
    case "plans":
      return plansMarkdown();
    case "packages":
      return CREDIT_PACKS.map((pack) => `- **${pack.credits} créditos** — R$ ${pack.price} (${pack.note})`).join("\n");
    case "links":
      return block.items.map((item) => `- [${item.label}](${abs(item.href)}): ${item.description}`).join("\n");
  }
}

export function contentPageMarkdown(page: ContentPage): string {
  const sections = page.sections
    .map((section) => `## ${section.heading}\n\n${section.blocks.map(blockMarkdown).join("\n\n")}`)
    .join("\n\n");
  const faq = page.faq?.length
    ? `\n\n## Perguntas frequentes\n\n${page.faq.map((item) => `### ${item.question}\n\n${item.answer}`).join("\n\n")}`
    : "";
  const ctaHref = appHref(`/register?plan=${page.cta.plan}`);

  return `# ${page.h1}

> ${page.lead}

${sections}${faq}

## ${page.cta.title}

${page.cta.text}

[Criar conta gratuita](${ctaHref}) · [Ver planos](${SITE_URL}/planos) · [Página inicial](${SITE_URL}/)

---

Versão HTML: ${abs(page.path)} · Mais páginas: ${SITE_URL}/llms.txt

© ${new Date().getFullYear()} Abordai. Todos os direitos reservados.
`;
}
