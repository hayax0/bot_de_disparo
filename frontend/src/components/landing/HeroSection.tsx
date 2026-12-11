import Link from "next/link";
import { ArrowDown, ArrowUpRight, Check } from "lucide-react";
import { appHref } from "@/lib/appUrl";
import { CampaignPreview } from "./CampaignPreview";

export function HeroSection() {
  return (
    <section className="studio-hero">
      <div className="studio-container studio-hero-grid">
        <div className="studio-hero-copy">
          <p data-hero-reveal className="studio-eyebrow"><span className="preview-dot" /> CHEGA DE PROSPECTAR NO COPIA E COLA</p>
          <h1 data-hero-reveal>Prospecção automatizada com <em>IA no WhatsApp.</em></h1>
          <p data-hero-reveal className="studio-hero-description">Pare de catar telefone um por um e mandar a mesma mensagem seca que só toma vácuo. O Abordai acha empresas da sua região, escreve abordagens com IA sob medida para cada negócio e organiza seus envios no WhatsApp.</p>
          <div data-hero-reveal className="studio-hero-actions">
            <Link href={appHref("/register?plan=FREE")} data-analytics-cta="hero_free_cta" className="studio-cta">Começar prospecção gratuita <span><ArrowUpRight size={19} /></span></Link>
            <a href="#como-funciona" className="studio-text-link">Ver como funciona <ArrowDown size={15} /></a>
          </div>
          <div data-hero-reveal className="studio-hero-proof"><span><Check size={14} /> 2 buscas gratuitas sem cartão</span><span><Check size={14} /> Sem fidelidade</span></div>
        </div>
        <CampaignPreview />
      </div>
      <div className="studio-container studio-capabilities gsap-reveal"><span>UMA ROTINA, DE PONTA A PONTA</span><div>Busca de empresas <span>↗</span></div><div>Mensagens com IA <span>↗</span></div><div>Campanhas no WhatsApp <span>↗</span></div></div>
    </section>
  );
}
