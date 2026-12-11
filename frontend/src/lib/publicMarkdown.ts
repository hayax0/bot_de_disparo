/**
 * Versões Markdown das páginas públicas (/index.md, /termos.md, /privacidade.md)
 * e o índice /llms.txt, pensados para buscadores e assistentes de IA.
 *
 * Regras de marca: não citar fornecedores de IA/busca no conteúdo comercial —
 * o motor é sempre "Motor de IA Integrado". Planos e FAQ vêm das mesmas
 * constantes da landing para não divergirem.
 */
import { LANDING_PLANS } from "./constants";
import { FAQ_ITEMS } from "./landingFaq";
import { appHref } from "./appUrl";
import { CONTENT_PAGES, NICHES } from "./content/pages";

export const SITE_URL = "https://abordai.cmpx.tec.br";

export const PUBLIC_MARKDOWN_PAGES = [
  {
    htmlPath: "/",
    mdPath: "/index.md",
    title: "Página inicial",
    summary: "O que é o Abordai, como funciona, recursos, planos (incluindo o gratuito) e perguntas frequentes.",
  },
  {
    htmlPath: "/termos",
    mdPath: "/termos.md",
    title: "Termos de Uso",
    summary: "Condições de uso da plataforma, uso responsável do WhatsApp e regras de assinatura.",
  },
  {
    htmlPath: "/privacidade",
    mdPath: "/privacidade.md",
    title: "Política de Privacidade (LGPD)",
    summary: "Como tratamos dados de usuários e de leads, papéis de controlador/operador e direitos do titular.",
  },
] as const;

/** Resposta Markdown com canonical apontando para a versão HTML. */
export function markdownResponse(body: string, htmlPath: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Link: `<${SITE_URL}${htmlPath}>; rel="canonical"`,
      Vary: "Accept",
    },
  });
}

function currentYear(): number {
  return new Date().getFullYear();
}

export function buildHomeMarkdown(): string {
  const plans = LANDING_PLANS.map((plan) => {
    const price = plan.id === "FREE" ? "Grátis" : `${plan.currency} ${plan.price}${plan.period}`;
    const lines = [
      `### ${plan.name} — ${price}${plan.isPopular ? " (mais volume)" : ""}`,
      "",
      plan.description,
      "",
      `- **WhatsApp:** ${plan.monthlyDispatches}`,
    ];
    if (plan.id !== "FREE" && plan.id !== "START") {
      lines.push(`- **Créditos IA:** ${plan.monthlyCredits}`);
    }
    lines.push(...plan.features.slice(0, 6).map((feature) => `- ${feature}`));
    const cta = plan.id === "FREE" ? "Criar conta gratuita" : `Começar com ${plan.name}`;
    const note = plan.id === "FREE" ? plan.paymentNote : "Acesso após confirmação do pagamento";
    lines.push("", `[${cta}](${appHref(`/register?plan=${plan.id}`)}) — ${note}.`);
    return lines.join("\n");
  }).join("\n\n");

  const faq = FAQ_ITEMS.map((item) => `### ${item.question}\n\n${item.answer}`).join("\n\n");

  return `# Abordai — Prospecção e abordagens com IA

> O próximo contato. A próxima conversa. Tudo começa aqui.
> Encontre empresas, crie abordagens com IA e acompanhe suas campanhas pelo WhatsApp. Menos tarefas soltas. Mais espaço para vender.

- A partir de R$ 27,99/mês nos planos pagos — e com plano gratuito para experimentar.
- Sem fidelidade.
- [Criar conta gratuita](${appHref("/register?plan=FREE")}) · [Ver planos](${SITE_URL}/#planos) · [Entrar](${appHref("/login")})

Uma rotina, de ponta a ponta: **busca de empresas**, **mensagens com IA** e **campanhas no WhatsApp**.

## Por que o Abordai

- **Campanhas na nuvem:** depois de iniciar uma campanha, acompanhe o processamento pelo painel.
- **Mensagens com contexto:** use o perfil profissional e os dados disponíveis do lead para preparar abordagens com IA.
- **Ritmo configurável:** escolha os intervalos entre envios e acompanhe as etapas da campanha.
- **Histórico de contatos:** consulte contatos abordados e envios anteriores para organizar o acompanhamento.

## Como funciona

Uma operação completa, sem trocar de janela. Da primeira busca ao acompanhamento dos envios, cada etapa tem seu lugar.

1. **Encontre — empresas por segmento e região.** Escolha o público e a localização para encontrar empresas. Revise telefone, presença de site e outros dados antes de usar os contatos. A quantidade de contatos varia conforme os filtros e os dados disponíveis.
2. **Personalize — uma boa ideia, um motivo para conversar.** Transforme o contexto da empresa em uma abordagem que convida à conversa. A IA sugere; você dá o seu toque. Créditos para IA; edição manual sempre gratuita.
3. **Acompanhe — controle do ritmo, visibilidade do resultado.** Conecte o WhatsApp, configure os intervalos e acompanhe cada campanha. Se desconectar antes do envio, reconecte e continue. Cadência é organização: não garante proteção contra bloqueios.

## Recursos

Busca, IA e acompanhamento comercial em um só lugar.

- **Abordagens sob medida por nicho (Motor de IA Integrado):** a IA considera o nicho, os dados disponíveis da empresa e o contexto do seu perfil para sugerir uma abordagem curta. Você revisa e edita antes do envio. Consumo: 1 crédito por copy; edição 100% gratuita.
- **Busca de empresas por região:** encontre empresas por segmento e localização, filtre pela presença de site e revise os contatos antes de adicioná-los a uma campanha. Telefones fixos e contatos inválidos são descartados.
- **Intervalos configuráveis:** defina o intervalo entre envios conforme sua operação. Os intervalos ajudam a organizar o ritmo, mas não garantem proteção contra restrições do WhatsApp.
- **CRM para o próximo passo:** classifique conversas, registre notas e programe retornos para manter cada oportunidade em movimento.
- **Conexão do WhatsApp por QR Code:** faça a conexão pelo celular e acompanhe o status no painel. Campanhas iniciadas são processadas na nuvem, sem manter a página aberta.

## Planos

Escolha o ritmo da sua prospecção.

${plans}

Cada mensagem gerada ou refinada com a Inteligência Artificial consome 1 crédito. Edições manuais são gratuitas. A prospecção pode envolver custos variáveis além da assinatura; confira as condições dentro da plataforma antes de pesquisar. Recargas não aumentam o limite de disparos. Cancelamento sem fidelidade.

## Perguntas frequentes

${faq}

## Comece agora

Sua próxima campanha começa aqui. [Crie sua conta gratuita](${appHref("/register?plan=FREE")}) ou [escolha um plano](${SITE_URL}/planos.md).

## Saiba mais

- [Guia de prospecção pelo WhatsApp](${SITE_URL}/prospeccao-whatsapp.md)
- [Para quem é o Abordai](${SITE_URL}/para.md)
- [Planos e preços](${SITE_URL}/planos.md)

---

[Termos de Uso](${SITE_URL}/termos.md) · [Política de Privacidade](${SITE_URL}/privacidade.md) · Versão HTML: ${SITE_URL}/

© ${currentYear()} Abordai. Todos os direitos reservados.
`;
}

export function buildTermosMarkdown(): string {
  return `# Termos de Uso e Condições de Serviço — Abordai

Última atualização: Março de ${currentYear()} • Versão 1.0

> **Aviso fundamental sobre o WhatsApp e bloqueios**
>
> O WhatsApp® é uma marca registrada da Meta Platforms, Inc. Esta plataforma é uma ferramenta independente de automação e produtividade operacional e **não possui nenhum vínculo societário, patrocínio ou afiliação oficial com a Meta**.
>
> **Não prometemos nem garantimos imunidade contra restrições ou banimentos.** A decisão sobre a suspensão ou bloqueio de qualquer conta ou chip de WhatsApp cabe exclusiva e soberanamente à Meta Platforms, Inc. O usuário é o único e integral responsável pela aquisição, maturação, configuração e uso ético de seus números.

## 1. Objeto do Serviço

A plataforma disponibiliza um sistema SaaS (Software as a Service) para gestão operacional de prospecção, organização de listas de contatos (leads), parametrização de intervalos de tempo (delays), personalização contextual de mensagens com recurso de spintax e automação técnica de disparos.

O serviço fornecido consiste estritamente nas ferramentas tecnológicas disponibilizadas no software. A plataforma não comercializa números de telefone, não fornece chips e não garante resultados comerciais ou respostas de destinatários.

## 2. Uso Responsável do WhatsApp e Isenção de Responsabilidade

Ao utilizar a plataforma, o Usuário declara estar ciente e concordar expressamente com os seguintes preceitos:

- **Autonomia da Meta:** A Meta Platforms, Inc. possui termos próprios e mecanismos automatizados de monitoramento de comportamento. A plataforma não interfere nem possui controle sobre essas avaliações.
- **Ausência de Garantia "Anti-Ban":** Embora a plataforma ofereça recursos técnicos recomendados (como variações de spintax, pausas aleatórias por lote e cadência humanizada), esses mecanismos são instrumentos de mitigação de risco e **não constituem garantia absoluta ou imunidade contra banimento**.
- **Gestão dos Números:** O Usuário é o único responsável pela compra de seus chips, pelo processo de aquecimento ("maturação") dos aparelhos e pelas decisões operacionais de volume e velocidade de envio.
- **Isenção de Indenização:** Eventual bloqueio, restrição de uso ou banimento de número aplicado pela Meta **não gera direito a reembolso, compensação financeira ou indenização** pela plataforma.

## 3. Responsabilidade sobre Conteúdo e Legitimidade de Contatos

O Usuário é integral e exclusivamente responsável por todas as mensagens elaboradas, importadas e enviadas por meio de sua conta, bem como pela legitimidade jurídica da base de leads utilizada:

- **Práticas Terminantemente Proibidas:** É vedado o uso da plataforma para disseminar mensagens fraudulentas, golpes financeiros, pirâmides, esquemas de enriquecimento rápido, pornografia, assédio, ódio, discriminação, venda de produtos ilegais ou qualquer modalidade de spam abusivo e massivo sem consentimento ou pertinência de contato.
- **Legitimidade dos Dados:** O Usuário declara possuir autorização, base legal ou legítimo interesse compatível com a Lei Geral de Proteção de Dados (LGPD) para contatar os destinatários incluídos em suas campanhas.
- **Direito de Rescisão:** A plataforma reserva-se o direito de suspender ou encerrar imediatamente o acesso de qualquer conta flagrada violando estas diretrizes, sem prejuízo da comunicação às autoridades competentes.

## 4. Planos, Assinaturas e Acesso ao Sistema

O acesso às funcionalidades produtivas da plataforma (criação de campanhas, conexão de instâncias de WhatsApp, importação de leads e processamento de disparos) é condicionado à manutenção de uma assinatura ativa e regular.

- **Validação pelo Servidor:** A validação da assinatura é executada diretamente pelo servidor e pelo motor de filas em cada operação e antes do envio de cada mensagem.
- **Expiração ou Inadimplência:** Caso a assinatura expire ou fique inadimplente, novas ações e campanhas em andamento serão automaticamente pausadas pelo sistema para preservar a integridade da conta e dos dados, permanecendo o histórico disponível para consulta conforme a modalidade contratada.
- **Cancelamento:** O cancelamento da assinatura pode ser solicitado a qualquer momento pelo canal oficial de pagamento, garantindo acesso às funcionalidades até o encerramento do período já faturado.

## 5. Limitação de Responsabilidade

Nos limites autorizados pela legislação brasileira, a plataforma não responderá por lucros cessantes, perdas de oportunidade negocial, instabilidade temporária de servidores de terceiros ou indisponibilidades do serviço do WhatsApp decorrentes de atualizações promovidas pela Meta.

## 6. Foro e Legislação Aplicável

Estes Termos de Uso são regidos pelas leis vigentes na República Federativa do Brasil, em especial pelo Marco Civil da Internet (Lei nº 12.965/2014) e pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018).

## 7. Canal de Atendimento e Suporte

Para esclarecimentos, dúvidas operacionais ou reporte de condutas irregulares, entre em contato com nossa equipe através do e-mail oficial: suporte@cmpx.tec.br

---

[Página inicial](${SITE_URL}/index.md) · [Política de Privacidade](${SITE_URL}/privacidade.md) · Versão HTML: ${SITE_URL}/termos

© ${currentYear()} Abordai. Todos os direitos reservados.
`;
}

export function buildPrivacidadeMarkdown(): string {
  return `# Política de Privacidade e Proteção de Dados — Abordai

Conformidade com a Lei nº 13.709/2018 (LGPD). Última atualização: Março de ${currentYear()} • Versão 1.0

## Resumo

- **Papéis claros:** você é o **Controlador** dos seus leads. Nós atuamos como **Operadores** das automações técnicas.
- **Segurança ativa:** senhas criptografadas com bcrypt, conexões TLS/HTTPS e isolamento estrito entre workspaces.
- **Seus direitos:** acesso, correção, portabilidade e exclusão de dados garantidos conforme o Art. 18 da LGPD.

## 1. Dados Pessoais Coletados e Tratados

Tratamos exclusivamente as categorias de dados estritamente necessárias para a prestação dos serviços contratados:

- **Dados Cadastrais do Usuário:** Nome, endereço de e-mail e credenciais de acesso protegidas por algoritmo irreversível de hash (\`bcrypt\`).
- **Perfil Profissional Opcional:** Nome de apresentação, vínculo e nome da empresa, serviços, público-alvo e objetivo comercial, usados como contexto das gerações de IA solicitadas pelo usuário. O perfil pode ser editado em Meu negócio.
- **Dados de Faturamento e Assinatura:** Identificador de cliente no gateway oficial de pagamentos, status da assinatura (ACTIVE, PAST_DUE, CANCELED), ciclo de faturamento e datas de renovação/expiração. Os dados de cartão de crédito não são armazenados em nossos servidores, sendo processados diretamente pelo gateway certificado PCI-DSS.
- **Dados de Leads Inseridos pelo Usuário:** Números de telefone, nomes de empresas, websites e bairros que o Usuário faz upload para realização de suas campanhas.
- **Registros Técnicos e de Segurança:** Endereço IP de acesso, data e hora de login, registros de requisições às APIs para prevenção de fraudes e cumprimento do Marco Civil da Internet (Lei nº 12.965/2014).

\\* A plataforma não coleta nem trata dados pessoais sensíveis (como dados de saúde, convicções religiosas ou dados biométricos).

## 2. Distinção dos Papéis sob a LGPD: Controlador vs. Operador

Em conformidade com as diretrizes da Autoridade Nacional de Proteção de Dados (ANPD) e a Lei Geral de Proteção de Dados (Lei nº 13.709/2018):

- **O Usuário como CONTROLADOR dos Leads:** O Usuário é o único responsável pela origem, obtenção legal, base legal aplicável (como legítimo interesse ou consentimento prévio) e decisão de envio de mensagens para os números cadastrados em sua conta.
- **A Plataforma como OPERADORA Técnica:** A plataforma atua estritamente como agente técnico terceirizado, processando a fila de mensagens e efetuando os disparos em segundo plano conforme as configurações parametrizadas pelo Usuário, sem utilizar os leads para finalidades comerciais próprias.

## 3. Finalidades do Tratamento

Os dados coletados são tratados para as seguintes finalidades legítimas:

- Criar, autenticar e gerenciar o workspace do usuário;
- Validar a regularidade da assinatura antes do processamento de campanhas;
- Executar tecnicamente a fila de disparos de mensagens solicitada pelo cliente;
- Enviar comunicações transacionais essenciais (como avisos de vencimento de plano e recuperação de acesso);
- Garantir a segurança dos sistemas, prevenir abusos, ataques DDoS e tentativas de invasão;
- Atender a requisições judiciais ou determinações de autoridades competentes.

## 4. Compartilhamento de Dados com Terceiros

Não comercializamos, alugamos nem repassamos dados de usuários ou de leads para terceiros. O compartilhamento ocorre exclusivamente com prestadores de infraestrutura essenciais para a operação da plataforma:

- **Processamento de Pagamentos:** Gateway de pagamentos homologado e certificado PCI-DSS (para liquidação de assinaturas e gestão de cobrança);
- **Disparo de E-mails Transacionais:** Resend (exclusivamente para confirmações e notificações de conta);
- **Geração de Mensagens com IA:** O Motor de IA Integrado da plataforma recebe o contexto profissional informado, a orientação da campanha e os dados de referência do lead para gerar as abordagens solicitadas. Não inclua informações sensíveis nesses campos.
- **Servidores em Nuvem:** Servidores dedicados protegidos por firewall, com banco de dados PostgreSQL isolado.

## 5. Direitos do Titular dos Dados (Art. 18 da LGPD)

Você, como titular de seus dados cadastrais, possui os seguintes direitos garantidos por lei:

- Confirmação da existência de tratamento e acesso aos dados;
- Correção de dados incompletos, inexatos ou desatualizados;
- Anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade;
- Revogação do consentimento, quando esta for a base legal aplicada;
- Eliminação dos dados pessoais tratados mediante consentimento, respeitados os prazos legais de guarda.

\\* Caso você seja um lead (destinatário de mensagem) e deseje exercer seus direitos em relação a uma campanha específica, solicitamos que entre em contato diretamente com a empresa que originou o contato (Controladora), ou nos envie o número para inclusão na lista de bloqueio de envios.

## 6. Retenção e Descarte de Informações

Os dados dos usuários são mantidos enquanto o cadastro estiver ativo na plataforma. Após o encerramento da conta, os dados poderão ser conservados pelo período determinado por lei (como registros de conexão por 6 meses conforme o Art. 15 do Marco Civil da Internet) ou para defesa em processos administrativos e judiciais.

## 6.1. Métricas de Visita do Site

Para entender como as pessoas chegam até nós (por exemplo, por buscadores, redes sociais ou assistentes de IA), o site público mede visitas com uma ferramenta própria, sem cookies e sem enviar dados a terceiros. Registramos a página visitada, o site ou campanha de origem (domínio e parâmetros UTM), o tempo de leitura, o tipo de dispositivo, o navegador e o idioma.

- Não guardamos seu endereço IP: ele é combinado ao navegador num código anônimo que muda a cada 24 horas e não permite identificar você nem ligar visitas de dias diferentes;
- No seu navegador ficam apenas um identificador de sessão (apagado ao fechar a aba) e a origem do seu primeiro acesso, por até 30 dias, para sabermos se o cadastro veio de uma busca, rede social ou IA;
- Se o seu navegador enviar o sinal Do Not Track ou Global Privacy Control, nada é registrado; a área logada da plataforma não é medida;
- Os dados brutos são apagados automaticamente após 13 meses e servem apenas a relatórios agregados, com base no legítimo interesse (Art. 7º, IX, da LGPD).

## 7. Canal de Privacidade e Encarregado de Dados (DPO)

Para solicitações sobre a LGPD, dúvidas sobre esta política ou requisições de titulares, nosso canal oficial de comunicação é: suporte@cmpx.tec.br

Prazo de resposta conforme as diretrizes regulamentares da ANPD.

---

[Página inicial](${SITE_URL}/index.md) · [Termos de Uso](${SITE_URL}/termos.md) · Versão HTML: ${SITE_URL}/privacidade

© ${currentYear()} Abordai. Todos os direitos reservados.
`;
}

export function buildLlmsTxt(): string {
  const pages = PUBLIC_MARKDOWN_PAGES.map(
    (page) => `- [${page.title}](${SITE_URL}${page.mdPath}): ${page.summary}`,
  ).join("\n");
  const link = (path: string) => {
    const page = CONTENT_PAGES.find((item) => item.path === path);
    return page ? `- [${page.label}](${SITE_URL}${page.mdPath}): ${page.description}` : "";
  };
  const niches = NICHES.map((niche) => link(`/para/${niche.slug}`)).join("\n");

  return `# Abordai

> Abordai é uma plataforma brasileira de prospecção pelo WhatsApp: encontre empresas por segmento e região, crie abordagens personalizadas com o Motor de IA Integrado, organize campanhas com intervalos configuráveis e acompanhe as oportunidades em um CRM. Tem plano gratuito para experimentar e planos pagos a partir de R$ 27,99/mês, sem fidelidade.

Todo o conteúdo do site e do produto é em português do Brasil. Cada página pública tem uma versão Markdown (mesmo endereço com \`.md\`).

## Páginas

${pages}
${link("/planos")}

## Guias

${link("/prospeccao-whatsapp")}

## Por segmento

${link("/para")}
${niches}

## Comece

- [Criar conta gratuita](${appHref("/register?plan=FREE")}): plano Gratuito com 2 buscas de empresas, sem cartão.
- [Planos e preços](${SITE_URL}/planos.md): Gratuito, Essencial, Profissional e Premium, mais recargas de créditos de IA.

## Optional

- [Mapa do site](${SITE_URL}/sitemap.xml)
`;
}
