/**
 * Perguntas frequentes da landing. Compartilhadas entre o acordeão (client)
 * e a versão Markdown da página inicial (/index.md).
 */
export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  { question: "Como encontro empresas na plataforma?", answer: "Escolha um segmento, uma localização, a quantidade e se quer empresas com ou sem site. Antes da primeira consulta, o painel orienta a configuração da busca. Podem existir custos variáveis de prospecção, informados antes da consulta." },
  { question: "Onde uso os créditos de IA?", answer: "Cada mensagem gerada ou refinada com IA usa 1 crédito. Escrever e editar manualmente não consome créditos. A franquia renova a cada ciclo pago e não acumula; créditos comprados à parte não expiram e podem ser usados com a assinatura ativa." },
  { question: "Preciso deixar o computador ligado?", answer: "Não. Depois de conectar seu WhatsApp e iniciar a campanha, os envios rodam na nuvem. Você acompanha o andamento pelo painel." },
  { question: "Os intervalos evitam bloqueios no WhatsApp?", answer: "Os intervalos permitem controlar o ritmo dos envios, mas não garantem proteção contra bloqueios. Use a plataforma respeitando as regras do WhatsApp e as preferências dos destinatários." },
  { question: "Como assino ou cancelo?", answer: "Escolha um plano, crie sua conta e conclua o pagamento pela Cakto. O acesso é liberado após a confirmação do pagamento. A assinatura é mensal e pode ser cancelada sem fidelidade." },
];
