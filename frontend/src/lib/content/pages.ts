/**
 * Conteúdo das páginas públicas de aquisição (guia, planos e páginas por nicho).
 * Uma única fonte para o HTML (ContentPageView) e para a versão Markdown (.md).
 *
 * Regras de conteúdo:
 * - Só afirmar o que a plataforma faz hoje (ver PLATAFORMA.md e LANDING_PLANS).
 * - Sem depoimentos, números de resultado ou garantias inventadas.
 * - Não citar fornecedores (modelo de IA, provedor de busca): o motor é o
 *   "Motor de IA Integrado".
 * - Nunca prometer proteção contra bloqueios do WhatsApp.
 */
import type { FaqItem } from "../landingFaq";

export type ContentBlock =
  | { type: "p"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "example"; title: string; text: string; note: string }
  | { type: "plans" }
  | { type: "packages" }
  | { type: "links"; items: { href: string; label: string; description: string }[] };

export interface ContentSection {
  heading: string;
  blocks: ContentBlock[];
}

export interface ContentPage {
  /** Caminho HTML, ex.: /planos ou /para/agencias-de-marketing */
  path: string;
  /** Caminho da versão Markdown, ex.: /planos.md */
  mdPath: string;
  /** <title> */
  title: string;
  /** meta description (até ~160 caracteres) */
  description: string;
  eyebrow: string;
  h1: string;
  lead: string;
  sections: ContentSection[];
  faq?: FaqItem[];
  cta: { title: string; text: string; plan: "FREE" | "PRO" };
  /** Data da última mudança de conteúdo (sitemap). */
  lastModified: string;
  /** Trilha para breadcrumbs, sem incluir a página atual. */
  parents?: { path: string; label: string }[];
  /** Rótulo curto (breadcrumb, links). */
  label: string;
}

export const CREDIT_PACKS = [
  { name: "Pequeno", credits: 100, price: "9,99", note: "Para testes e campanhas pontuais" },
  { name: "Médio", credits: 300, price: "24,99", note: "Melhor equilíbrio entre volume e preço" },
  { name: "Grande", credits: 700, price: "49,99", note: "Menor custo por abordagem" },
] as const;

const CONTENT_DATE = "2026-12-10";

const PARA_PARENT = [{ path: "/para", label: "Para quem é" }];

// ---------------------------------------------------------------------------
// Páginas por nicho
// ---------------------------------------------------------------------------

export interface NicheContent {
  slug: string;
  label: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  challenge: string;
  howItHelps: string[];
  whoToFind: string[];
  example: { title: string; text: string };
  planTip: string;
  faq: FaqItem[];
}

export const NICHES: NicheContent[] = [
  {
    slug: "agencias-de-marketing",
    label: "Agências de marketing",
    title: "Prospecção pelo WhatsApp para agências de marketing | Abordai",
    description:
      "Encontre negócios locais por segmento e região, crie abordagens com IA e organize campanhas e retornos no WhatsApp. Feito para agências de marketing.",
    h1: "Prospecção pelo WhatsApp para agências de marketing",
    lead:
      "Encontre negócios da sua região que ainda não aproveitam bem o digital, prepare abordagens com contexto e acompanhe cada conversa até virar proposta.",
    challenge:
      "Agência vive de carteira. Mas montar listas na mão, escrever mensagem por mensagem e lembrar de cada retorno toma o tempo que deveria ir para atender clientes. O resultado costuma ser prospecção em ondas: muito esforço em uma semana, nada na seguinte.",
    howItHelps: [
      "Busque empresas por segmento e localização, como restaurantes, clínicas ou lojas de um bairro ou cidade.",
      "Filtre pela presença de site para encontrar negócios com pouca presença digital.",
      "Cadastre o perfil da sua agência (serviços, público e objetivo) e deixe o Motor de IA Integrado sugerir uma abordagem curta para cada empresa. Você revisa e edita antes do envio.",
      "Organize campanhas com intervalos configuráveis e acompanhe o andamento pelo painel, sem precisar deixar o computador ligado.",
      "Use o CRM para classificar conversas, registrar notas e programar retornos.",
    ],
    whoToFind: [
      "Restaurantes, bares e cafeterias",
      "Clínicas, consultórios e estúdios",
      "Lojas de bairro e comércio local",
      "Academias e escolas livres",
      "Imobiliárias e prestadores de serviço da região",
    ],
    example: {
      title: "Exemplo de abordagem para um restaurante sem site",
      text:
        "Oi, tudo bem? Vi que o [nome do restaurante] tem ótimas avaliações aqui na região, mas não encontrei um site com cardápio e reservas. Trabalho com marketing para restaurantes e tenho uma ideia simples para transformar essas buscas em pedidos. Posso te mandar em 2 minutos?",
    },
    planTip:
      "Para rodar campanhas e usar a IA, o plano Profissional inclui 3.000 disparos e 150 créditos de IA por mês. Quer só testar a busca antes? Comece pelo plano Gratuito.",
    faq: [
      {
        question: "Consigo encontrar empresas sem site?",
        answer:
          "Sim. Na busca você escolhe o segmento, a localização, a quantidade e se quer empresas com ou sem site. Revise os contatos antes de usá-los em uma campanha.",
      },
      {
        question: "A IA escreve no tom da minha agência?",
        answer:
          "A IA usa o perfil que você cadastra (serviços, público e objetivo) e os dados disponíveis da empresa para sugerir uma abordagem curta. Você sempre pode editar o texto, e a edição manual não consome créditos.",
      },
    ],
  },
  {
    slug: "criacao-de-sites",
    label: "Criação de sites",
    title: "Clientes para quem cria sites: prospecção pelo WhatsApp | Abordai",
    description:
      "Encontre empresas sem site por segmento e região, prepare abordagens personalizadas com IA e acompanhe as conversas no WhatsApp. Para quem vende sites.",
    h1: "Encontre empresas sem site e comece a conversa certa",
    lead:
      "Para desenvolvedores, freelancers e estúdios que vendem sites e landing pages: encontre quem ainda não tem presença online e chegue com um motivo claro para conversar.",
    challenge:
      "Quem vende sites sabe que o cliente ideal é justamente quem ainda não tem um. O difícil é achar essas empresas em volume, sem passar horas pesquisando, e escrever uma mensagem que não pareça spam.",
    howItHelps: [
      "Filtre a busca por empresas sem site, no segmento e na cidade que você atende.",
      "Revise telefone e dados de cada empresa antes de adicioná-la a uma campanha; telefones fixos e contatos inválidos são descartados.",
      "Deixe a IA sugerir uma abordagem que cite o negócio e o benefício de ter um site, e ajuste o texto do seu jeito.",
      "Configure o ritmo dos envios e acompanhe as respostas pelo painel.",
      "Registre no CRM quem pediu orçamento e programe o retorno.",
    ],
    whoToFind: [
      "Prestadores de serviço locais (eletricistas, encanadores, oficinas)",
      "Salões de beleza, barbearias e estúdios",
      "Restaurantes e delivery",
      "Clínicas e profissionais de saúde",
      "Comércio de bairro",
    ],
    example: {
      title: "Exemplo de abordagem para uma oficina sem site",
      text:
        "Olá! Procurei oficinas aqui em [bairro] e a [nome da oficina] apareceu bem avaliada, mas sem um site para o cliente ver serviços e pedir orçamento. Eu crio sites simples e rápidos para oficinas. Posso te mostrar um modelo?",
    },
    planTip:
      "O plano Gratuito tem 2 buscas para você ver quantas empresas sem site existem na sua região. Para campanhas e IA, escolha o Profissional ou o Premium.",
    faq: [
      {
        question: "O filtro de site é confiável?",
        answer:
          "O filtro usa os dados disponíveis de cada empresa. Por isso a plataforma mostra os dados para você revisar antes de usar os contatos.",
      },
      {
        question: "Posso importar minha própria lista?",
        answer:
          "Sim. A partir do plano Profissional você pode importar listas próprias em CSV ou JSON e usar nas campanhas.",
      },
    ],
  },
  {
    slug: "contabilidade",
    label: "Escritórios de contabilidade",
    title: "Prospecção pelo WhatsApp para escritórios de contabilidade | Abordai",
    description:
      "Encontre empresas da sua região por segmento, prepare abordagens com IA e organize retornos no CRM. Prospecção ativa para contadores pelo WhatsApp.",
    h1: "Prospecção ativa para escritórios de contabilidade",
    lead:
      "Encontre pequenas empresas da sua cidade, apresente o escritório com uma mensagem objetiva e acompanhe cada contato até a reunião.",
    challenge:
      "Indicação é ótima, mas não dá para prever. Escritórios que querem crescer precisam de uma rotina de prospecção, e ela costuma travar entre a lista de empresas, o texto certo e o acompanhamento.",
    howItHelps: [
      "Busque empresas por segmento e região, como comércio, serviços e pequenos negócios.",
      "Cadastre o perfil do escritório (serviços, público-alvo e objetivo) para dar contexto às abordagens sugeridas pela IA.",
      "Monte campanhas com intervalos entre envios e acompanhe tudo pelo painel.",
      "Use o CRM para registrar quem respondeu, anotar o contexto e marcar a data do retorno.",
      "Consulte o histórico de contatos para não abordar a mesma empresa duas vezes.",
    ],
    whoToFind: [
      "Pequenos comércios e lojas",
      "Prestadores de serviço e MEIs em crescimento",
      "Clínicas e consultórios",
      "Restaurantes e food service",
      "Empresas recém-abertas na região",
    ],
    example: {
      title: "Exemplo de abordagem para uma loja de bairro",
      text:
        "Oi, tudo bem? Sou do [nome do escritório], aqui em [cidade]. Ajudamos lojas como a [nome da loja] a organizar impostos e folha sem dor de cabeça. Se fizer sentido, posso te mandar um diagnóstico rápido e gratuito?",
    },
    planTip:
      "Se você só quer organizar a prospecção manual com busca e CRM, o Essencial resolve. Para campanhas pelo WhatsApp e IA, o Profissional é o indicado.",
    faq: [
      {
        question: "Preciso deixar o computador ligado durante as campanhas?",
        answer:
          "Não. Depois de conectar o WhatsApp e iniciar a campanha, os envios são processados na nuvem e você acompanha pelo painel.",
      },
      {
        question: "Como fica a LGPD?",
        answer:
          "Você é o controlador dos dados dos contatos e precisa ter base legal, como legítimo interesse, para abordá-los. Respeite quem pedir para não receber mensagens. Veja a Política de Privacidade.",
      },
    ],
  },
  {
    slug: "servicos-b2b",
    label: "Serviços B2B",
    title: "Prospecção B2B pelo WhatsApp: encontre e aborde empresas | Abordai",
    description:
      "Para consultorias e empresas que vendem para empresas: busque por segmento e região, personalize abordagens com IA e acompanhe as oportunidades no CRM.",
    h1: "Prospecção B2B pelo WhatsApp, do primeiro contato ao retorno",
    lead:
      "Para consultorias, representantes e empresas que vendem para outras empresas: transforme uma lista de alvos em conversas organizadas.",
    challenge:
      "Na venda B2B, cada conversa vale muito, e por isso não pode se perder. O problema é que a prospecção fica espalhada entre planilhas, anotações e o próprio WhatsApp, e o retorno combinado acaba esquecido.",
    howItHelps: [
      "Encontre empresas pelo segmento que você atende e pela região de atuação.",
      "Prepare abordagens com contexto: a IA considera o nicho, os dados da empresa e o seu perfil profissional.",
      "Importe listas próprias em CSV ou JSON quando já tiver uma base qualificada (plano Profissional ou superior).",
      "Controle o ritmo dos envios e acompanhe as etapas de cada campanha.",
      "Classifique conversas, registre notas e programe retornos no CRM para manter cada oportunidade em movimento.",
    ],
    whoToFind: [
      "Indústrias e distribuidores de um polo regional",
      "Redes de lojas e franquias locais",
      "Clínicas, escolas e empresas de serviço",
      "Construtoras e empresas de engenharia",
      "Qualquer segmento que você consiga descrever e localizar",
    ],
    example: {
      title: "Exemplo de abordagem para uma distribuidora",
      text:
        "Olá! Aqui é [seu nome], da [sua empresa]. Trabalhamos com [solução] para distribuidoras da região de [cidade] e reduzimos retrabalho na logística de entrega. Faz sentido conversarmos 15 minutos esta semana?",
    },
    planTip:
      "O Profissional atende a maioria das operações (3.000 disparos e 150 créditos por mês). Para alto volume, o Premium dobra a franquia e tem buscas ilimitadas.",
    faq: [
      {
        question: "Quantas mensagens posso enviar?",
        answer:
          "O Profissional inclui 3.000 disparos por mês e o Premium, 6.000. O ritmo é você que define, com intervalos configuráveis entre envios.",
      },
      {
        question: "Consigo acompanhar quem respondeu?",
        answer:
          "Sim. O CRM mostra as conversas por etapa, com notas e lembretes de retorno, e o histórico de contatos evita abordar a mesma empresa de novo por engano.",
      },
    ],
  },
];

function nicheToPage(niche: NicheContent): ContentPage {
  return {
    path: `/para/${niche.slug}`,
    mdPath: `/para/${niche.slug}.md`,
    title: niche.title,
    description: niche.description,
    eyebrow: `Para ${niche.label.toLowerCase()}`,
    h1: niche.h1,
    lead: niche.lead,
    label: niche.label,
    parents: PARA_PARENT,
    lastModified: CONTENT_DATE,
    sections: [
      { heading: "O desafio", blocks: [{ type: "p", text: niche.challenge }] },
      { heading: "Como o Abordai ajuda", blocks: [{ type: "list", items: niche.howItHelps }] },
      {
        heading: "Quem você pode encontrar",
        blocks: [
          { type: "p", text: "Alguns segmentos para começar a busca:" },
          { type: "list", items: niche.whoToFind },
        ],
      },
      {
        heading: "Uma abordagem que convida à conversa",
        blocks: [
          {
            type: "example",
            title: niche.example.title,
            text: niche.example.text,
            note: "Exemplo ilustrativo. Na plataforma, a IA sugere o texto a partir do seu perfil e dos dados de cada empresa, e você revisa antes de enviar.",
          },
        ],
      },
      {
        heading: "Qual plano escolher",
        blocks: [
          { type: "p", text: niche.planTip },
          {
            type: "links",
            items: [{ href: "/planos", label: "Comparar planos", description: "Preços, limites e recargas de créditos." }],
          },
        ],
      },
    ],
    faq: niche.faq,
    cta: {
      title: "Comece pela busca gratuita",
      text: "Crie sua conta grátis, faça até 2 buscas e veja quantas empresas do seu público existem na sua região.",
      plan: "FREE",
    },
  };
}

// ---------------------------------------------------------------------------
// Páginas principais
// ---------------------------------------------------------------------------

const GUIDE_PAGE: ContentPage = {
  path: "/prospeccao-whatsapp",
  mdPath: "/prospeccao-whatsapp.md",
  label: "Guia de prospecção pelo WhatsApp",
  title: "Prospecção pelo WhatsApp: guia prático para encontrar clientes | Abordai",
  description:
    "Como fazer prospecção ativa pelo WhatsApp com responsabilidade: encontrar empresas, personalizar a abordagem, definir o ritmo e acompanhar os retornos.",
  eyebrow: "Guia",
  h1: "Prospecção pelo WhatsApp: como encontrar clientes e começar boas conversas",
  lead:
    "Um guia prático para transformar o WhatsApp em um canal de vendas organizado, do público certo ao próximo passo com cada contato.",
  lastModified: CONTENT_DATE,
  sections: [
    {
      heading: "O que é prospecção ativa pelo WhatsApp",
      blocks: [
        {
          type: "p",
          text: "Prospecção ativa é quando você vai até o cliente em vez de esperar que ele chegue. No WhatsApp, isso significa abrir uma conversa com empresas que fazem sentido para o seu negócio, com uma mensagem curta, relevante e fácil de responder.",
        },
        {
          type: "p",
          text: "Feita com critério, ela é previsível: você escolhe quem abordar, quantas conversas iniciar por dia e como acompanhar cada resposta. Feita sem critério, vira spam, e ninguém ganha com isso.",
        },
      ],
    },
    {
      heading: "Passo a passo",
      blocks: [
        {
          type: "list",
          ordered: true,
          items: [
            "Defina o público e a região: quais segmentos você atende melhor e onde estão.",
            "Encontre as empresas e revise os contatos: confira telefone, presença de site e outros dados antes de usar a lista.",
            "Prepare uma abordagem personalizada: cite o negócio, mostre um motivo concreto para conversar e termine com uma pergunta simples.",
            "Defina o ritmo: espace os envios e comece com volumes menores.",
            "Acompanhe as respostas: registre quem respondeu, o que foi combinado e quando retornar.",
          ],
        },
      ],
    },
    {
      heading: "Boas práticas que fazem diferença",
      blocks: [
        {
          type: "list",
          items: [
            "Relevância acima de volume: uma mensagem que cita o negócio da pessoa vale mais que cem genéricas.",
            "Identifique-se: diga quem você é e por que está entrando em contato.",
            "Respeite quem não quer receber mensagens e não insista.",
            "Tenha base legal para o contato, como o legítimo interesse previsto na LGPD, e trate os dados com cuidado.",
            "Espace os envios. Intervalos ajudam a organizar o ritmo, mas nenhuma ferramenta garante proteção contra bloqueios do WhatsApp.",
            "Tenha um próximo passo claro: proposta, diagnóstico, reunião ou demonstração.",
          ],
        },
      ],
    },
    {
      heading: "Erros comuns",
      blocks: [
        {
          type: "list",
          items: [
            "Usar listas sem revisar: números fixos, inválidos ou fora do seu público desperdiçam esforço.",
            "Mensagens longas demais ou com cara de propaganda.",
            "Disparar tudo de uma vez, sem acompanhar as respostas.",
            "Esquecer o retorno combinado: a oportunidade esfria.",
            "Abordar a mesma empresa duas vezes por falta de histórico.",
          ],
        },
      ],
    },
    {
      heading: "Como o Abordai organiza tudo isso",
      blocks: [
        {
          type: "list",
          items: [
            "Busca de empresas por segmento e região, com filtro por presença de site.",
            "Abordagens sugeridas pelo Motor de IA Integrado a partir do seu perfil profissional e dos dados de cada empresa (1 crédito por mensagem; edição manual gratuita).",
            "Campanhas processadas na nuvem, com intervalos configuráveis e acompanhamento pelo painel.",
            "Conexão do seu WhatsApp por QR Code; se desconectar antes do envio, é só reconectar e continuar.",
            "CRM com etapas, notas e lembretes de retorno, e histórico de contatos.",
          ],
        },
        {
          type: "links",
          items: [
            { href: "/para", label: "Veja exemplos por segmento", description: "Agências, criação de sites, contabilidade e serviços B2B." },
            { href: "/planos", label: "Compare os planos", description: "Do Gratuito ao Premium, sem fidelidade." },
          ],
        },
      ],
    },
  ],
  faq: [
    {
      question: "Prospecção pelo WhatsApp é permitida?",
      answer:
        "Abordar empresas com uma mensagem relevante e com base legal é uma prática comercial comum. Você precisa seguir as regras do WhatsApp, respeitar a LGPD e as preferências de quem recebe. Spam abusivo é proibido nos nossos Termos de Uso.",
    },
    {
      question: "Quantas mensagens enviar por dia?",
      answer:
        "Não existe número mágico. Comece com volumes menores, espace os envios e acompanhe as respostas. No Abordai, o Profissional tem 3.000 disparos por mês (cerca de 100 por dia) e o Premium, 6.000.",
    },
    {
      question: "Preciso escrever cada mensagem do zero?",
      answer:
        "Não. A IA sugere uma abordagem curta para cada empresa com base no seu perfil e nos dados disponíveis. Você revisa, edita se quiser e só então envia.",
    },
    {
      question: "Os intervalos entre envios evitam bloqueios?",
      answer:
        "Eles ajudam a controlar o ritmo, mas não garantem proteção contra bloqueios. A decisão sobre restrições é sempre do WhatsApp.",
    },
  ],
  cta: {
    title: "Coloque o passo a passo em prática",
    text: "Crie sua conta grátis e faça até 2 buscas de empresas. Sem cartão.",
    plan: "FREE",
  },
};

const PLANS_PAGE: ContentPage = {
  path: "/planos",
  mdPath: "/planos.md",
  label: "Planos e preços",
  title: "Planos e preços do Abordai: comece grátis | Prospecção pelo WhatsApp",
  description:
    "Compare os planos do Abordai: Gratuito, Essencial (R$ 27,99), Profissional (R$ 55,99) e Premium (R$ 95,99). Disparos, créditos de IA e recargas, sem fidelidade.",
  eyebrow: "Planos",
  h1: "Planos e preços",
  lead:
    "Comece grátis para conhecer a busca de empresas e escolha um plano pago quando quiser rodar campanhas e usar a IA. Sem fidelidade.",
  lastModified: CONTENT_DATE,
  sections: [
    { heading: "Compare os planos", blocks: [{ type: "plans" }] },
    {
      heading: "Como funcionam os créditos de IA",
      blocks: [
        {
          type: "list",
          items: [
            "Cada mensagem gerada ou refinada com a IA consome 1 crédito.",
            "Escrever e editar manualmente é sempre gratuito.",
            "Os créditos do plano renovam a cada ciclo pago e não acumulam.",
            "Créditos comprados em recarga não expiram e são usados depois dos créditos do plano, com a assinatura ativa.",
            "Recargas não aumentam o limite de disparos do plano.",
          ],
        },
      ],
    },
    {
      heading: "Recargas de créditos de IA",
      blocks: [
        { type: "p", text: "Acabaram os créditos do mês? Compre um pacote avulso pelo painel:" },
        { type: "packages" },
      ],
    },
    {
      heading: "Pagamento e cancelamento",
      blocks: [
        {
          type: "list",
          items: [
            "Pagamento por PIX ou cartão.",
            "O acesso aos recursos pagos é liberado após a confirmação do pagamento.",
            "Assinatura mensal, sem fidelidade: cancele quando quiser.",
            "A prospecção pode envolver custos variáveis além da assinatura, informados antes de cada consulta.",
          ],
        },
      ],
    },
  ],
  faq: [
    {
      question: "Qual plano devo escolher?",
      answer:
        "Para conhecer a busca, comece pelo Gratuito. Para organizar a prospecção manual com busca e CRM, o Essencial. Para campanhas pelo WhatsApp com IA, o Profissional. Para alto volume, o Premium.",
    },
    {
      question: "O plano Gratuito pede cartão?",
      answer: "Não. O plano Gratuito não tem cobrança da plataforma nem pede cartão.",
    },
    {
      question: "Posso trocar de plano depois?",
      answer:
        "Sim. Você pode assinar um plano maior quando precisar de mais disparos ou créditos de IA.",
    },
  ],
  cta: {
    title: "Pronto para começar?",
    text: "Crie sua conta grátis agora ou vá direto para o plano Profissional.",
    plan: "FREE",
  },
};

const NICHE_HUB_PAGE: ContentPage = {
  path: "/para",
  mdPath: "/para.md",
  label: "Para quem é",
  title: "Para quem é o Abordai: prospecção pelo WhatsApp por segmento",
  description:
    "Veja como agências, quem cria sites, escritórios de contabilidade e empresas B2B usam o Abordai para encontrar clientes e organizar conversas no WhatsApp.",
  eyebrow: "Para quem é",
  h1: "Para quem é o Abordai",
  lead:
    "Para quem vende para empresas e quer uma rotina de prospecção organizada: encontrar o público certo, abrir boas conversas e não perder nenhum retorno.",
  lastModified: CONTENT_DATE,
  sections: [
    {
      heading: "Escolha o seu segmento",
      blocks: [
        {
          type: "links",
          items: NICHES.map((niche) => ({
            href: `/para/${niche.slug}`,
            label: niche.label,
            description: niche.lead,
          })),
        },
      ],
    },
    {
      heading: "Não encontrou o seu?",
      blocks: [
        {
          type: "p",
          text: "A busca funciona para qualquer segmento que você consiga descrever e localizar. Se você vende para empresas da sua região, o Abordai ajuda a encontrar, abordar e acompanhar.",
        },
        {
          type: "links",
          items: [
            { href: "/prospeccao-whatsapp", label: "Leia o guia de prospecção pelo WhatsApp", description: "Passo a passo, boas práticas e erros comuns." },
          ],
        },
      ],
    },
  ],
  cta: {
    title: "Teste com o seu público",
    text: "Crie sua conta grátis e faça até 2 buscas de empresas. Sem cartão.",
    plan: "FREE",
  },
};

export const CONTENT_PAGES: ContentPage[] = [
  PLANS_PAGE,
  GUIDE_PAGE,
  NICHE_HUB_PAGE,
  ...NICHES.map(nicheToPage),
];

export function getContentPage(path: string): ContentPage {
  const page = CONTENT_PAGES.find((item) => item.path === path);
  if (!page) throw new Error(`Página de conteúdo não encontrada: ${path}`);
  return page;
}
