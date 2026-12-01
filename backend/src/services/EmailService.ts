import { Resend } from 'resend';
import { ENV } from '../config/env';
import { getPlanById } from '../config/plans';

interface EmailSendResult {
  success: boolean;
  id?: string | undefined;
  error?: string | undefined;
}

let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  if (!ENV.RESEND_API_KEY) {
    console.warn('[EMAIL SERVICE WARN] RESEND_API_KEY não configurada. E-mails transacionais não serão despachados.');
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(ENV.RESEND_API_KEY);
  }
  return resendClient;
}

function formatDatePtBr(date: Date | string | null | undefined): string {
  if (!date) return 'Data não disponível';
  try {
    const d = new Date(date);
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/Sao_Paulo'
    });
  } catch {
    return String(date);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

export function renderPlanDetails(planId?: string | null): string {
  const plan = getPlanById(planId);
  if (!plan) return '';
  if (plan.isLegacy) return '<p><strong>Plano legado:</strong> suas condições anteriores permanecem preservadas. As novas franquias de planos não se aplicam à sua conta.</p>';
  if (plan.isUnlimited) return '<p><strong>Acesso administrativo vitalício:</strong> sem limites de créditos de IA.</p>';
  return `<div class="highlight-box">
    <p><strong>Plano contratado:</strong> ${escapeHtml(plan.name)}</p>
    <p><strong>Mensalidade do plano:</strong> R$ ${plan.priceFormatted}</p>
    <p><strong>Franquia mensal:</strong> ${plan.monthlyDispatches.toLocaleString('pt-BR')} disparos e ${plan.monthlyCredits} créditos de IA.</p>
    <p>Os créditos mensais de IA não acumulam e expiram ao fim do ciclo informado. Créditos extras comprados não expiram, mas exigem assinatura ativa para uso.</p>
    <p>Créditos são usados na geração de mensagens por IA. Recargas não aumentam a franquia de disparos. Buscas de empresas usam sua própria conta Apify, com custos cobrados pela Apify.</p>
  </div>`;
}

function getBaseEmailTemplate(contentHtml: string, previewText: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Abordai • Prospecção com IA</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      background-color: #08090D;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #e2e8f0;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      table-layout: fixed;
      background-color: #08090D;
      padding: 40px 10px;
    }
    .container {
      max-width: 580px;
      margin: 0 auto;
      background-color: #0E1017;
      border: 1px solid rgba(16, 185, 129, 0.22);
      border-radius: 18px;
      overflow: hidden;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.7), 0 0 30px rgba(16, 185, 129, 0.06);
    }
    .header {
      padding: 30px 24px;
      background: linear-gradient(180deg, rgba(16, 185, 129, 0.12) 0%, rgba(14, 16, 23, 0) 100%);
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      text-align: center;
    }
    .content {
      padding: 32px 28px;
      font-size: 15px;
      line-height: 1.65;
      color: #cbd5e1;
    }
    .content h2 {
      font-size: 21px;
      font-weight: 700;
      color: #ffffff;
      margin-top: 0;
      margin-bottom: 16px;
      letter-spacing: -0.3px;
    }
    .highlight-box {
      background-color: #0A0D14;
      border-left: 4px solid #10b981;
      border-top: 1px solid rgba(255, 255, 255, 0.05);
      border-right: 1px solid rgba(255, 255, 255, 0.05);
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      padding: 18px;
      border-radius: 10px;
      margin: 22px 0;
      font-size: 14px;
    }
    .feature-card {
      background-color: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 12px;
    }
    .feature-title {
      font-weight: 700;
      color: #f1f5f9;
      font-size: 14px;
      margin-bottom: 4px;
    }
    .feature-desc {
      font-size: 13px;
      color: #94a3b8;
      line-height: 1.5;
      margin: 0;
    }
    .btn-container {
      text-align: center;
      margin: 32px 0 20px 0;
    }
    .btn {
      display: inline-block;
      padding: 16px 36px;
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      color: #ffffff !important;
      text-decoration: none;
      font-weight: 700;
      font-size: 15px;
      border-radius: 12px;
      box-shadow: 0 6px 20px rgba(16, 185, 129, 0.38);
      letter-spacing: 0.3px;
    }
    .footer {
      padding: 24px 28px;
      background-color: #090B10;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
      text-align: center;
      font-size: 12px;
      color: #64748b;
      line-height: 1.6;
    }
    .footer a {
      color: #34d399;
      text-decoration: none;
    }
    .footer a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div style="display:none;font-size:1px;color:#333333;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;">
    ${previewText}
  </div>
  <table class="wrapper" role="presentation" border="0" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center">
        <table class="container" role="presentation" border="0" cellpadding="0" cellspacing="0">
          <tr>
            <td class="header">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style="margin: 0 auto;">
                <tr>
                  <td style="vertical-align: middle; padding-right: 14px;">
                    <img src="${ENV.PLATFORM_URL}/logo-abordai-v1.png" alt="Abordai" width="44" height="44" style="display: block; border-radius: 12px; border: 1px solid rgba(16, 185, 129, 0.35); box-shadow: 0 4px 12px rgba(16, 185, 129, 0.2); background-color: #08090D;" />
                  </td>
                  <td style="vertical-align: middle; text-align: left;">
                    <div style="font-size: 21px; font-weight: 800; color: #ffffff; line-height: 1.1; letter-spacing: -0.4px;">Abordai</div>
                    <div style="font-size: 10px; font-weight: 700; color: #34d399; letter-spacing: 1.6px; font-family: monospace; margin-top: 3px;">PROSPECÇÃO COM IA</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="content">
              ${contentHtml}
            </td>
          </tr>
          <tr>
            <td class="footer">
              <p style="margin: 0 0 6px 0;"><strong>Abordai</strong> • Prospecção com IA</p>
              <p style="margin: 0 0 8px 0; font-size: 11px; color: #475569;">Desenvolvido por CMPX Tecnologia. Todos os direitos reservados.</p>
              <p style="margin: 0;">Precisa de suporte? Fale com nossa equipe: <a href="mailto:${ENV.RESEND_REPLY_TO}">${ENV.RESEND_REPLY_TO}</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export class EmailService {
  static async sendRegistrationCode(email: string, code: string): Promise<EmailSendResult> {
    const client = getResendClient();
    if (!client) return { success: false };
    try {
      const htmlContent = `
        <h2>Seu Código de Confirmação 🔐</h2>
        <p>Olá!</p>
        <p>Use o código de segurança abaixo para confirmar seu e-mail e continuar seu cadastro no <strong>Abordai</strong>:</p>

        <div style="background-color: #0A0D14; border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 12px; padding: 24px 16px; margin: 24px 0; text-align: center;">
          <div style="font-size: 11px; font-weight: 600; color: #34d399; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px;">Código de Verificação</div>
          <div style="font-size: 32px; font-weight: 800; color: #ffffff; letter-spacing: 8px; font-family: monospace;">${code}</div>
          <div style="font-size: 12px; color: #94a3b8; margin-top: 10px;">Válido por 10 minutos • Não compartilhe este código</div>
        </div>

        <p style="font-size: 13px; color: #94a3b8;">Se você não solicitou este cadastro, por favor desconsidere este e-mail.</p>
      `;

      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        to: email,
        replyTo: ENV.RESEND_REPLY_TO,
        subject: 'Confirme seu e-mail — Abordai',
        text: `Seu código de confirmação é ${code}. Ele expira em 10 minutos. Não compartilhe este código. Se você não solicitou um cadastro, ignore esta mensagem.`,
        html: getBaseEmailTemplate(htmlContent, `Seu código de confirmação do Abordai é: ${code}`),
      });
      return { success: !response.error, id: response.data?.id };
    } catch {
      return { success: false };
    }
  }

  static async sendEmailChangeCode(params: { email: string; code: string; name?: string | null }): Promise<EmailSendResult> {
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };
    const greeting = params.name ? `Olá, <strong>${escapeHtml(params.name)}</strong>.` : 'Olá.';
    const htmlContent = `
      <h2>Confirme seu novo e-mail</h2>
      <p>${greeting} Você pediu para atualizar o e-mail da sua conta Abordai.</p>
      <p>Use este código no painel para confirmar o novo endereço:</p>
      <div style="background-color:#0A0D14;border:1px solid rgba(16,185,129,.3);border-radius:12px;padding:24px 16px;margin:24px 0;text-align:center;">
        <div style="font-size:11px;font-weight:600;color:#34d399;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:8px;">Código de confirmação</div>
        <div style="font-size:32px;font-weight:800;color:#ffffff;letter-spacing:8px;font-family:monospace;">${params.code}</div>
        <div style="font-size:12px;color:#94a3b8;margin-top:10px;">Válido por 10 minutos. Não compartilhe este código.</div>
      </div>
      <p>Seu endereço atual continua ativo até a confirmação.</p>
      <p style="font-size:13px;color:#94a3b8;">Se você não solicitou a alteração, ignore esta mensagem e mantenha sua conta como está.</p>
    `;
    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        to: params.email,
        replyTo: ENV.RESEND_REPLY_TO,
        subject: 'Confirme seu novo e-mail — Abordai',
        text: `Seu código para alterar o e-mail do Abordai é ${params.code}. Ele expira em 10 minutos. Seu endereço atual permanece ativo até a confirmação.`,
        html: getBaseEmailTemplate(htmlContent, 'Confirme o novo e-mail da sua conta Abordai.'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch {
      return { success: false, error: 'Falha ao enviar e-mail de confirmação.' };
    }
  }

  static async sendEmailChangedNotice(params: { oldEmail: string; newEmail: string; name?: string | null }): Promise<EmailSendResult> {
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };
    const greeting = params.name ? `Olá, <strong>${escapeHtml(params.name)}</strong>.` : 'Olá.';
    const newEmail = escapeHtml(params.newEmail);
    const htmlContent = `
      <h2>O e-mail da sua conta foi alterado</h2>
      <p>${greeting} O endereço de acesso ao Abordai foi atualizado para <strong>${newEmail}</strong>.</p>
      <p>Se você não fez essa alteração, entre em contato com o suporte imediatamente.</p>
    `;
    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        to: params.oldEmail,
        replyTo: ENV.RESEND_REPLY_TO,
        subject: 'E-mail da conta atualizado — Abordai',
        text: `O e-mail da sua conta Abordai foi atualizado para ${params.newEmail}. Se você não fez essa alteração, contate o suporte.`,
        html: getBaseEmailTemplate(htmlContent, 'Seu e-mail de acesso ao Abordai foi atualizado.'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch {
      return { success: false, error: 'Falha ao enviar aviso de alteração.' };
    }
  }

  /**
   * Envia o e-mail de Convite para Assinatura imediatamente após o cadastro na plataforma
   */
  static async sendRegistrationInvitationEmail(params: {
    email: string;
    name?: string | null;
    checkoutUrl?: string;
  }): Promise<EmailSendResult> {
    const { email, name, checkoutUrl } = params;
    const client = getResendClient();
    if (!client) {
      return { success: false, error: 'RESEND_API_KEY não configurada' };
    }

    const cleanName = name ? String(name).trim() : 'Parceiro';
    const targetCheckout = checkoutUrl || ENV.CAKTO_CHECKOUT_URL;

    const htmlContent = `
      <h2>Sua conta foi criada no Abordai! 🚀</h2>
      <p>Olá, <strong>${cleanName}</strong>!</p>
      <p>Parabéns pelo seu cadastro. Sua conta na plataforma <strong>Abordai</strong> está pronta para ser ativada.</p>
      
      <p>O <strong>Abordai</strong> foi desenvolvido para transformar o seu WhatsApp em uma máquina de prospecção e vendas automatizada, gerando novos leads e oportunidades todos os dias no piloto automático.</p>

      <div style="margin: 24px 0 20px 0;">
        <div class="feature-card">
          <div class="feature-title">⚡ Disparos em Massa Humanizados</div>
          <p class="feature-desc">Envie mensagens com inteligência anti-bloqueio, spintax dinâmico e intervalos seguros para proteger seu número.</p>
        </div>
        <div class="feature-card">
          <div class="feature-title">📱 Conexão Instantânea via QR Code</div>
          <p class="feature-desc">Conecte qualquer número de WhatsApp em menos de 10 segundos direto no painel web, sem complicações.</p>
        </div>
        <div class="feature-card">
          <div class="feature-title">🎯 Segmentação & Extração de Leads</div>
          <p class="feature-desc">Suba listas do Google Maps ou planilhas e personalize nome, nicho e endereço de cada contato automaticamente.</p>
        </div>
        <div class="feature-card">
          <div class="feature-title">📊 Relatórios em Tempo Real</div>
          <p class="feature-desc">Monitore envios, respostas e taxa de sucesso dos seus disparos através de um dashboard intuitivo.</p>
        </div>
      </div>

      <div class="highlight-box">
        <p style="margin: 0 0 8px 0; color: #ffffff; font-weight: 700;">🔓 Próximo passo para começar a prospectar:</p>
        <p style="margin: 0; color: #cbd5e1;">Para liberar todas as ferramentas e iniciar suas campanhas imediatamente, clique no botão abaixo e ative sua assinatura:</p>
      </div>

      <div class="btn-container">
        <a href="${targetCheckout}" class="btn" target="_blank">ATIVAR MEU ACESSO AGORA 🚀</a>
      </div>

      <p style="font-size: 13px; color: #94a3b8; text-align: center; margin-top: 14px;">
        ⚡ <strong>Liberação Automática:</strong> Assim que a assinatura for confirmada, seu acesso ao painel é liberado na hora!
      </p>
    `;

    const fullHtml = getBaseEmailTemplate(
      htmlContent,
      'Sua conta foi criada! Ative sua assinatura no Abordai para liberar seus disparos automáticos no WhatsApp.'
    );

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Conta criada no Abordai! Ative seu acesso para começar 🚀',
        html: fullHtml,
      });

      if (response.error) {
        console.warn(`[EMAIL RESEND ERROR] Falha ao enviar Convite de Cadastro para ${email}:`, response.error.message);
        return { success: false, error: response.error.message };
      }

      console.log(`[EMAIL RESEND SUCCESS] Convite de Cadastro enviado com sucesso para ${email} (ID: ${response.data?.id})`);
      return { success: true, id: response.data?.id };
    } catch (err: any) {
      console.error(`[EMAIL RESEND EXCEPTION] Erro ao enviar Convite de Cadastro para ${email}:`, err.message || err);
      return { success: false, error: err.message || String(err) };
    }
  }

  /**
   * Envia o e-mail de Boas-vindas / Confirmação de Acesso
   */
  static async sendWelcomeEmail(params: {
    email: string;
    name?: string | null;
    expiresAt?: Date | null;
    planId?: string | null;
  }): Promise<EmailSendResult> {
    const { email, name, expiresAt } = params;
    const client = getResendClient();
    if (!client) {
      return { success: false, error: 'RESEND_API_KEY não configurada' };
    }

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';
    const expiresFormatted = formatDatePtBr(expiresAt);
    const loginUrl = `${ENV.PLATFORM_URL}/login`;

    const htmlContent = `
      <h2>Bem-vindo ao Abordai! Seu acesso está liberado 🚀</h2>
      <p>Olá, <strong>${cleanName}</strong>!</p>
      <p>Seu pagamento foi confirmado com sucesso e seu acesso à plataforma <strong>Abordai</strong> já está 100% disponível.</p>
      
      ${renderPlanDetails(params.planId)}
      <div class="highlight-box">
        <p style="margin: 0 0 8px 0;"><strong>Status da Assinatura:</strong> Ativa</p>
        <p style="margin: 0;"><strong>Próxima Renovação / Validade:</strong> ${expiresFormatted}</p>
      </div>

      <p>Agora você já pode se conectar e começar a criar suas campanhas automatizadas de prospecção e disparo pelo WhatsApp.</p>

      <div class="btn-container">
        <a href="${loginUrl}" class="btn" target="_blank">ACESSAR O ABORDAI</a>
      </div>

      <p style="font-size: 13px; color: #94a3b8; margin-top: 24px; border-top: 1px solid #1e293b; padding-top: 16px;">
        💡 <strong>Primeiro acesso?</strong> Caso ainda não tenha cadastrado sua senha de login, basta clicar no botão acima, selecionar a aba <em>"Cadastre-se"</em> com este mesmo e-mail (<strong>${email}</strong>) e definir sua senha pessoal.
      </p>
    `;

    const fullHtml = getBaseEmailTemplate(
      htmlContent,
      'Seu pagamento foi confirmado com sucesso e seu acesso ao Abordai está liberado!'
    );

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Bem-vindo ao Abordai! Seu acesso está liberado 🚀',
        html: fullHtml,
      });

      if (response.error) {
        console.warn(`[EMAIL RESEND ERROR] Falha ao enviar Welcome Email para ${email}:`, response.error.message);
        return { success: false, error: response.error.message };
      }

      console.log(`[EMAIL RESEND SUCCESS] Welcome Email enviado com sucesso para ${email} (ID: ${response.data?.id})`);
      return { success: true, id: response.data?.id };
    } catch (err: any) {
      console.error(`[EMAIL RESEND EXCEPTION] Erro de conexão ao enviar Welcome Email para ${email}:`, err.message || err);
      return { success: false, error: err.message || String(err) };
    }
  }

  static async sendCreditPurchaseEmail(params: {
    email: string;
    name?: string | null;
    credits: number;
    priceCents: number;
    orderId: string;
    subscriptionActive: boolean;
    expiresAt?: Date | null;
    planId?: string | null;
  }): Promise<EmailSendResult> {
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };
    const price = (params.priceCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const subject = `Recarga confirmada: ${params.credits} créditos de IA`;
    const content = `<h2>${subject}</h2>
      <p>Olá, <strong>${escapeHtml(params.name || 'Cliente')}</strong>!</p>
      <div class="highlight-box">
        <p><strong>Créditos adicionados:</strong> ${params.credits}</p>
        <p><strong>Valor registrado da recarga:</strong> ${price}</p>
        <p><strong>Pedido:</strong> ${escapeHtml(params.orderId)}</p>
        <p><strong>Validade dos créditos extras:</strong> não expiram.</p>
      </div>
      <p>${params.subscriptionActive
        ? `Sua assinatura continua com validade até ${formatDatePtBr(params.expiresAt)}. A recarga não altera esse prazo.`
        : 'Seus créditos estão guardados. Esta compra não ativa uma assinatura; para usar a IA, é necessário ter um plano ativo.'}</p>
      <p>Os créditos extras servem para gerar ou refazer mensagens com IA. Não aumentam sua franquia de disparos e não pagam as buscas da sua conta Apify. Os créditos mensais válidos são usados primeiro.</p>
      <p>Se ainda não possui senha, conclua o cadastro usando o mesmo e-mail da compra e confirme o código recebido.</p>
      <div class="btn-container"><a href="${ENV.PLATFORM_URL}/login" class="btn">VER PLANO E CRÉDITOS</a></div>`;
    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL, replyTo: ENV.RESEND_REPLY_TO, to: [params.email],
        subject, html: getBaseEmailTemplate(content, subject),
      }, { idempotencyKey: `credit-purchase-${params.orderId}` });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  /**
   * Envia os avisos de proximidade de vencimento (5 dias ou 1 dia)
   */
  static async sendExpirationReminderEmail(params: {
    email: string;
    name?: string | null;
    expiresAt: Date;
    daysRemaining: 5 | 1;
    planId?: string | null;
    renewalCanceled?: boolean;
  }): Promise<EmailSendResult> {
    const { email, name, expiresAt, daysRemaining } = params;
    const client = getResendClient();
    if (!client) {
      return { success: false, error: 'RESEND_API_KEY não configurada' };
    }

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';
    const expiresFormatted = formatDatePtBr(expiresAt);
    const platformUrl = ENV.PLATFORM_URL;

    const isFiveDays = daysRemaining === 5;
    const subject = isFiveDays
      ? 'Sua assinatura do Abordai vence em 5 dias'
      : 'Sua assinatura do Abordai vence amanhã';

    const messageIntro = isFiveDays
      ? 'Passando para avisar que sua assinatura do <strong>Abordai</strong> está próxima da renovação (restam 5 dias).'
      : `Sua assinatura do <strong>Abordai</strong> vence amanhã, <strong>${expiresFormatted}</strong>.`;

    const paymentAdvice = params.renewalCanceled
      ? 'A renovação está cancelada. Seu acesso termina na data informada; os créditos extras permanecem registrados para quando houver uma assinatura ativa.'
      : isFiveDays
      ? 'Se sua assinatura possui renovação automática, verifique se seu meio de pagamento continua válido para que suas campanhas de prospecção continuem rodando sem interrupções.'
      : 'Para continuar utilizando a ferramenta sem interrupções, verifique se sua forma de pagamento está funcionando corretamente.';

    const htmlContent = `
      <h2>${subject}</h2>
      <p>Olá, <strong>${cleanName}</strong>!</p>
      <p>${messageIntro}</p>

      ${renderPlanDetails(params.planId)}
      <div class="highlight-box">
        <p style="margin: 0 0 6px 0;"><strong>Validade do acesso:</strong> ${expiresFormatted}</p>
        <p style="margin: 0;">${paymentAdvice}</p>
      </div>

      <p>Mantenha sua assinatura ativa para continuar prospectando no WhatsApp com inteligência e previsibilidade.</p>

      <div class="btn-container">
        <a href="${platformUrl}" class="btn" target="_blank">ACESSAR O ABORDAI</a>
      </div>

      <p style="margin-top: 24px;">Atenciosamente,<br><strong>Equipe Abordai</strong></p>
    `;

    const fullHtml = getBaseEmailTemplate(htmlContent, subject);

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject,
        html: fullHtml,
      });

      if (response.error) {
        console.warn(`[EMAIL RESEND ERROR] Falha no lembrete de ${daysRemaining} dias para ${email}:`, response.error.message);
        return { success: false, error: response.error.message };
      }

      console.log(`[EMAIL RESEND SUCCESS] Lembrete de ${daysRemaining} dias enviado para ${email} (ID: ${response.data?.id})`);
      return { success: true, id: response.data?.id };
    } catch (err: any) {
      console.error(`[EMAIL RESEND EXCEPTION] Erro ao enviar lembrete de ${daysRemaining} dias para ${email}:`, err.message || err);
      return { success: false, error: err.message || String(err) };
    }
  }

  static async sendPilotTrialEndingEmail(params: { email: string; name?: string | null; expiresAt: Date }): Promise<EmailSendResult> {
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };
    const name = params.name ? escapeHtml(String(params.name).trim()) : 'Cliente';
    const expiresFormatted = formatDatePtBr(params.expiresAt);
    const subject = 'Seu período de teste do Abordai termina em 3 dias';
    const content = `
      <h2>${subject}</h2>
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Seu acesso de teste ao Abordai termina em <strong>${expiresFormatted}</strong>. Você pode escolher o plano que combina com sua operação antes dessa data.</p>
      <div class="highlight-box"><p style="margin:0">A partir do vencimento, os recursos de teste serão encerrados. Seus dados de prospecção e CRM permanecem vinculados à conta.</p></div>
      <div class="btn-container"><a href="${ENV.PLATFORM_URL}/dashboard" class="btn" target="_blank">ESCOLHER UM PLANO</a></div>
      <p style="margin-top:24px">Atenciosamente,<br><strong>Equipe Abordai</strong></p>`;
    try {
      const response = await client.emails.send({ from: ENV.RESEND_FROM_EMAIL, replyTo: ENV.RESEND_REPLY_TO, to: [params.email], subject, html: getBaseEmailTemplate(content, subject) }, { idempotencyKey: `pilot-trial-ending-${params.email}-${params.expiresAt.toISOString().slice(0, 10)}` });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (error: any) {
      return { success: false, error: error.message || String(error) };
    }
  }

  /**
   * Envia confirmação de renovação aprovada
   */
  static async sendSubscriptionRenewedEmail(params: {
    email: string;
    name?: string | null;
    expiresAt: Date;
    planId?: string | null;
  }): Promise<EmailSendResult> {
    const { email, name, expiresAt } = params;
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';
    const expiresFormatted = formatDatePtBr(expiresAt);

    const htmlContent = `
      <h2>Sua assinatura foi renovada com sucesso! 🎉</h2>
      <p>Olá, <strong>${cleanName}</strong>!</p>
      <p>Confirmamos a renovação da sua assinatura do <strong>Abordai</strong>.</p>
      ${renderPlanDetails(params.planId)}
      <div class="highlight-box">
        <p style="margin: 0;"><strong>Nova Validade do Acesso:</strong> ${expiresFormatted}</p>
      </div>
      <div class="btn-container">
        <a href="${ENV.PLATFORM_URL}" class="btn" target="_blank">ACESSAR O PAINEL</a>
      </div>
    `;

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Assinatura do Abordai renovada com sucesso! 🎉',
        html: getBaseEmailTemplate(htmlContent, 'Sua assinatura foi renovada com sucesso!'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Envia notificação de cancelamento registrado (acesso preservado até o fim do período)
   */
  static async sendSubscriptionCanceledEmail(params: {
    email: string;
    name?: string | null;
    expiresAt: Date | null;
    planId?: string | null;
  }): Promise<EmailSendResult> {
    const { email, name, expiresAt } = params;
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';
    const expiresFormatted = formatDatePtBr(expiresAt);

    const htmlContent = `
      <h2>Cancelamento de Renovação Confirmado</h2>
      <p>Olá, <strong>${cleanName}</strong>,</p>
      <p>Confirmamos o cancelamento da renovação automática da sua assinatura do <strong>Abordai</strong>.</p>
      ${renderPlanDetails(params.planId)}
      <div class="highlight-box">
        <p style="margin: 0;">Você continuará com acesso total à plataforma até <strong>${expiresFormatted}</strong>. Nenhuma nova cobrança será realizada.</p>
      </div>
      <p>Caso queira reativar seu plano a qualquer momento, nossa equipe estará à disposição.</p>
    `;

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Confirmação de cancelamento da assinatura Abordai',
        html: getBaseEmailTemplate(htmlContent, 'Sua renovação foi cancelada. Acesso disponível até o fim do período.'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Envia notificação de falha no pagamento da renovação
   */
  static async sendPaymentFailedEmail(params: {
    email: string;
    name?: string | null;
    planId?: string | null;
  }): Promise<EmailSendResult> {
    const { email, name } = params;
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';

    const htmlContent = `
      <h2>Atenção: Falha no pagamento da sua assinatura Abordai</h2>
      <p>Olá, <strong>${cleanName}</strong>,</p>
      <p>Houve uma falha ao processar o pagamento da renovação da sua assinatura.</p>
      ${renderPlanDetails(params.planId)}
      <div class="highlight-box">
        <p style="margin: 0;">Para evitar a interrupção das suas campanhas, por favor verifique o limite do seu cartão ou atualize seus dados de pagamento.</p>
      </div>
      <div class="btn-container">
        <a href="${ENV.PLATFORM_URL}" class="btn" target="_blank">REGULARIZAR ACESSO</a>
      </div>
    `;

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Atenção: Falha no pagamento da sua assinatura Abordai',
        html: getBaseEmailTemplate(htmlContent, 'Identificamos uma falha no pagamento da sua assinatura.'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Envia link seguro de recuperação de senha com validade temporária de 15 minutos e uso único
   */
  static async sendPasswordResetEmail(params: {
    email: string;
    name?: string | null;
    resetUrl: string;
  }): Promise<EmailSendResult> {
    const { email, name, resetUrl } = params;
    const client = getResendClient();
    if (!client) return { success: false, error: 'RESEND_API_KEY não configurada' };

    const cleanName = name ? escapeHtml(String(name).trim()) : 'Cliente';

    const htmlContent = `
      <h2>Recuperação de Senha</h2>
      <p>Olá, <strong>${cleanName}</strong>,</p>
      <p>Recebemos uma solicitação para redefinir a senha de acesso à sua conta no <strong>Abordai</strong>.</p>
      <div class="highlight-box">
        <p style="margin: 0; color: #f59e0b;"><strong>Atenção:</strong> Este link é de uso único e expira em <strong>15 minutos</strong>.</p>
      </div>
      <p>Clique no botão abaixo para definir sua nova senha:</p>
      <div class="btn-container">
        <a href="${resetUrl}" class="btn" target="_blank">REDEFINIR MINHA SENHA</a>
      </div>
      <p style="font-size: 13px; color: #94a3b8; margin-top: 24px;">Se você não solicitou a alteração de senha, nenhuma ação é necessária. Sua senha atual permanecerá segura.</p>
    `;

    try {
      const response = await client.emails.send({
        from: ENV.RESEND_FROM_EMAIL,
        replyTo: ENV.RESEND_REPLY_TO,
        to: [email],
        subject: 'Recuperação de Senha • Abordai',
        html: getBaseEmailTemplate(htmlContent, 'Link seguro para redefinição da sua senha no Abordai.'),
      });
      return { success: !response.error, id: response.data?.id, error: response.error?.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}


