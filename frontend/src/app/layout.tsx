import type { Metadata } from "next";
import { Inter } from "next/font/google";
import Script from "next/script";
import { OFFICIAL_PLAN } from "@/lib/constants";
import { SiteAnalytics } from "@/components/analytics/SiteAnalytics";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_ID || "G-KREW1ZNY8S";

export const metadata: Metadata = {
  metadataBase: new URL("https://abordai.cmpx.tec.br"),
  title: "Abordai — Prospecção e abordagens com IA",
  description:
    "Plataforma de automação e prospecção ativa via WhatsApp com controle de cadência humana, execução 100% em nuvem e histórico permanente por workspace.",
  keywords: [
    "prospecção whatsapp",
    "Abordai",
    "automação whatsapp",
    "vendas b2b",
    "cadência de disparo",
    "abordagens com inteligência artificial",
    "whatsapp marketing",
    "geração de leads whatsapp",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Abordai — Prospecção e abordagens com IA",
    description:
      "Automatize sua prospecção ativa no WhatsApp com cadência humana, delays inteligentes e execução 24/7 na nuvem.",
    url: "https://abordai.cmpx.tec.br",
    siteName: "Abordai",
    locale: "pt_BR",
    type: "website",
    images: [
      {
        url: "/logo-abordai-v1.png",
        width: 512,
        height: 512,
        alt: "Abordai Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Abordai — Prospecção e abordagens com IA",
    description:
      "Automatize sua prospecção ativa no WhatsApp com cadência humana, delays inteligentes e execução 24/7 na nuvem.",
    images: ["/logo-abordai-v1.png"],
  },
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
  },
  icons: {
    icon: [
      { url: "/icon.png?v=abordai-1", href: "/icon.png?v=abordai-1" },
      { url: "/favicon.ico?v=abordai-1", href: "/favicon.ico?v=abordai-1" },
      { url: "/logo-abordai-v1.png?v=abordai-1", href: "/logo-abordai-v1.png?v=abordai-1" },
    ],
    apple: "/icon.png?v=abordai-1",
    shortcut: "/icon.png?v=abordai-1",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Abordai",
    operatingSystem: "Web",
    applicationCategory: "BusinessApplication",
    url: "https://abordai.cmpx.tec.br",
    description:
      "Plataforma SaaS de prospecção e disparo de mensagens humanizado via WhatsApp com controle de cadência e motor de execução na nuvem.",
    offers: {
      "@type": "Offer",
      priceCurrency: "BRL",
      price: OFFICIAL_PLAN.price.replace(",", "."),
    },
  };

  return (
    <html lang="pt-BR" className={`dark ${inter.variable} antialiased`}>
      <head>
        <link rel="icon" href="/icon.png?v=abordai-1" type="image/png" />
        <link rel="icon" href="/favicon.ico?v=abordai-1" sizes="any" />
        <link rel="shortcut icon" href="/icon.png?v=abordai-1" />
        <link rel="apple-touch-icon" href="/icon.png?v=abordai-1" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="bg-[var(--studio-bg)] text-[var(--studio-ink)] font-sans selection:bg-emerald-500/30 selection:text-emerald-200 min-h-screen">
        {/* Google Analytics GA4 */}
        {GA_MEASUREMENT_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${GA_MEASUREMENT_ID}', {
                  page_path: window.location.pathname,
                });
              `}
            </Script>
          </>
        )}
        <SiteAnalytics />
        {children}
      </body>
    </html>
  );
}
