import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, CheckCircle2, ChevronRight, Quote, Zap } from "lucide-react";
import { LANDING_PLANS } from "@/lib/constants";
import { appHref } from "@/lib/appUrl";
import { SITE_URL } from "@/lib/publicMarkdown";
import { CREDIT_PACKS, type ContentBlock, type ContentPage } from "@/lib/content/pages";

export const PUBLIC_NAV_LINKS = [
  { href: "/prospeccao-whatsapp", label: "Guia" },
  { href: "/para", label: "Para quem é" },
  { href: "/planos", label: "Planos" },
];

export function contentPageMetadata(page: ContentPage): Metadata {
  return {
    title: page.title,
    description: page.description,
    alternates: {
      canonical: page.path,
      types: { "text/markdown": page.mdPath },
    },
    openGraph: {
      title: page.title,
      description: page.description,
      url: `${SITE_URL}${page.path}`,
      siteName: "Abordai",
      locale: "pt_BR",
      type: "article",
      images: [{ url: "/logo-abordai-v1.png", width: 512, height: 512, alt: "Abordai Logo" }],
    },
  };
}

function structuredData(page: ContentPage) {
  const trail = [{ path: "/", label: "Início" }, ...(page.parents ?? []), { path: page.path, label: page.label }];
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      item: item.path === "/" ? SITE_URL : `${SITE_URL}${item.path}`,
    })),
  };
  const faq = page.faq?.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: page.faq.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      }
    : null;
  return faq ? [breadcrumb, faq] : [breadcrumb];
}

function PlansGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {LANDING_PLANS.map((plan) => (
        <div
          key={plan.id}
          className={`rounded-2xl p-5 flex flex-col justify-between gap-5 ${
            plan.isPopular ? "border-2 border-emerald-500/50 bg-[#0D121B]" : "border border-white/[0.08] bg-[#0A0D14]"
          }`}
        >
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-base font-bold text-white">{plan.name}</h3>
              {plan.isPopular && <span className="text-[11px] font-semibold text-emerald-400">Mais volume</span>}
            </div>
            <p className="text-white">
              <span className="text-sm text-[var(--studio-muted)]">{plan.currency} </span>
              <span className="text-3xl font-extrabold tracking-tight">{plan.price}</span>
              <span className="text-sm text-[var(--studio-muted)]">{plan.period}</span>
            </p>
            <p className="text-xs leading-relaxed">{plan.description}</p>
            <ul className="space-y-2">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2 text-xs"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-400" /><span>{feature}</span></li>
              ))}
            </ul>
          </div>
          <Link
            href={appHref(`/register?plan=${plan.id}`)}
            className={`w-full py-3 text-sm font-semibold rounded-xl flex items-center justify-center gap-2 ${
              plan.isPopular ? "dash-btn-primary" : "bg-white/[0.06] hover:bg-white/[0.12] text-white border border-white/10"
            }`}
          >
            <Zap size={14} />
            {plan.id === "FREE" ? "Criar conta gratuita" : `Começar com ${plan.name}`}
          </Link>
        </div>
      ))}
    </div>
  );
}

function Block({ block }: { block: ContentBlock }) {
  switch (block.type) {
    case "p":
      return <p>{block.text}</p>;
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag className={`space-y-2 pl-5 ${block.ordered ? "list-decimal" : "list-disc"} marker:text-emerald-400`}>
          {block.items.map((item) => <li key={item}>{item}</li>)}
        </ListTag>
      );
    }
    case "example":
      return (
        <figure className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-5 space-y-3">
          <figcaption className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <Quote size={14} />
            {block.title}
          </figcaption>
          <blockquote className="text-white leading-relaxed">{block.text}</blockquote>
          <p className="text-xs text-[var(--studio-muted)]">{block.note}</p>
        </figure>
      );
    case "plans":
      return <PlansGrid />;
    case "packages":
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          {CREDIT_PACKS.map((pack) => (
            <div key={pack.name} className="rounded-xl border border-white/[0.08] bg-[#0A0D14] p-4 space-y-1">
              <p className="text-white font-bold">{pack.credits} créditos</p>
              <p className="text-emerald-400 font-semibold">R$ {pack.price}</p>
              <p className="text-xs">{pack.note}</p>
            </div>
          ))}
        </div>
      );
    case "links":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {block.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group rounded-xl border border-white/[0.08] bg-[#0A0D14] p-4 hover:border-emerald-500/40 transition-colors"
            >
              <span className="flex items-center justify-between gap-2 text-white font-semibold">
                {item.label}
                <ArrowRight size={15} className="text-emerald-400 transition-transform group-hover:translate-x-0.5" />
              </span>
              <span className="mt-1 block text-xs leading-relaxed">{item.description}</span>
            </Link>
          ))}
        </div>
      );
  }
}

export function ContentPageView({ page }: { page: ContentPage }) {
  const currentYear = new Date().getFullYear();
  const trail = [{ path: "/", label: "Início" }, ...(page.parents ?? [])];

  return (
    <div className="min-h-screen bg-[var(--studio-bg)] text-[var(--studio-ink)] selection:bg-emerald-600/30 selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(page)) }}
      />
      <header className="border-b border-white/[0.08] bg-[var(--studio-bg)]/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 group shrink-0">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-white/10 group-hover:border-emerald-500/50 transition-colors">
              <Image src="/logo-abordai-v1.png" alt="Logo Abordai" width={32} height={32} className="w-full h-full object-cover" />
            </div>
            <span className="font-bold text-white text-sm tracking-tight">Abordai</span>
          </Link>
          <nav aria-label="Páginas" className="hidden sm:flex items-center gap-5 text-xs font-semibold text-[var(--studio-muted)]">
            {PUBLIC_NAV_LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="hover:text-white transition-colors">
                {link.label}
              </Link>
            ))}
          </nav>
          <Link
            href={appHref(`/register?plan=${page.cta.plan}`)}
            className="dash-btn-primary shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            Criar conta grátis
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 lg:py-14">
        <nav aria-label="Trilha" className="mb-6 flex flex-wrap items-center gap-1 text-xs text-[var(--studio-muted)]">
          {trail.map((item) => (
            <span key={item.path} className="flex items-center gap-1">
              <Link href={item.path} className="hover:text-white transition-colors">{item.label}</Link>
              <ChevronRight size={12} />
            </span>
          ))}
          <span className="text-white/80">{page.label}</span>
        </nav>

        <div className="space-y-4 mb-10 pb-8 border-b border-white/[0.08]">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full badge-purple text-xs font-semibold">
            {page.eyebrow}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">{page.h1}</h1>
          <p className="text-base leading-relaxed text-[var(--studio-muted)]">{page.lead}</p>
        </div>

        <div className="space-y-10 text-sm leading-relaxed text-[var(--studio-muted)]">
          {page.sections.map((section) => (
            <section key={section.heading} className="space-y-4">
              <h2 className="text-lg font-bold text-white">{section.heading}</h2>
              {section.blocks.map((block, index) => <Block key={index} block={block} />)}
            </section>
          ))}

          {page.faq?.length ? (
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-white">Perguntas frequentes</h2>
              <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/[0.08]">
                {page.faq.map((item) => (
                  <details key={item.question} className="group p-4">
                    <summary className="cursor-pointer list-none font-semibold text-white flex items-center justify-between gap-3">
                      {item.question}
                      <ChevronRight size={16} className="shrink-0 text-[var(--studio-muted)] transition-transform group-open:rotate-90" />
                    </summary>
                    <p className="mt-3">{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <section className="mt-12 rounded-3xl border border-emerald-500/30 bg-emerald-500/[0.07] p-6 sm:p-8 space-y-4">
          <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">{page.cta.title}</h2>
          <p className="text-sm text-[var(--studio-muted)]">{page.cta.text}</p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Link
              href={appHref(`/register?plan=${page.cta.plan}`)}
              className="dash-btn-primary rounded-xl px-5 py-3 text-sm font-semibold flex items-center justify-center gap-2"
            >
              Criar conta gratuita <ArrowRight size={15} />
            </Link>
            <Link
              href="/planos"
              className="rounded-xl px-5 py-3 text-sm font-semibold text-white border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center"
            >
              Ver planos
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--studio-muted)]">
          <p>© {currentYear} Abordai. Todos os direitos reservados.</p>
          <nav aria-label="Links do rodapé" className="flex flex-wrap justify-center gap-4">
            <Link href="/" className="hover:text-white transition-colors">Início</Link>
            {PUBLIC_NAV_LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="hover:text-white transition-colors">{link.label}</Link>
            ))}
            <Link href="/termos" className="hover:text-white transition-colors">Termos</Link>
            <Link href="/privacidade" className="hover:text-white transition-colors">Privacidade</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
