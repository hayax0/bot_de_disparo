import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { getUserCapabilities, type UserCapabilities } from '../config/plans';
import { isSubscriptionActive } from '../services/SubscriptionManager';

export type PlanCapability = keyof Pick<UserCapabilities,
  | 'canUseSearch'
  | 'canUseAi'
  | 'canUseCrm'
  | 'canCreateCampaign'
  | 'canSendCampaign'
  | 'canConnectWhatsapp'
  | 'canScheduleCampaign'
  | 'canUseTemplates'
  | 'canViewAdvancedReports'
>;

const capabilityCopy: Record<PlanCapability, string> = {
  canUseSearch: 'A busca de empresas não está disponível no seu plano.',
  canUseAi: 'Os recursos de IA estão disponíveis nos planos Profissional e Premium.',
  canUseCrm: 'O CRM manual não está disponível no seu plano.',
  canCreateCampaign: 'A criação de campanhas está disponível a partir do plano Profissional.',
  canSendCampaign: 'Os disparos automáticos estão disponíveis a partir do plano Profissional.',
  canConnectWhatsapp: 'A conexão com WhatsApp está disponível a partir do plano Profissional.',
  canScheduleCampaign: 'O agendamento de campanhas está disponível a partir do plano Profissional.',
  canUseTemplates: 'Os modelos de mensagem estão disponíveis nos planos Profissional e Premium.',
  canViewAdvancedReports: 'Os relatórios avançados estão disponíveis no plano Premium.',
};

async function findPlanUser(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      planId: true,
      entitlementVersion: true,
      isPilotTrial: true,
      subscriptionStatus: true,
      subscriptionExpiresAt: true,
    },
  });
}

export function requirePlanCapability(capability: PlanCapability) {
  return async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ error: 'Não autenticado.' });
    try {
      const user = await findPlanUser(userId);
      if (!user) return res.status(401).json({ error: 'Usuário não encontrado.' });
      if (!getUserCapabilities(user)[capability]) {
        return res.status(403).json({
          error: capabilityCopy[capability],
          code: 'PLAN_FEATURE_RESTRICTED',
          feature: capability,
          checkoutUrl: ENV.CAKTO_CHECKOUT_URL,
        });
      }
      next();
    } catch (error) {
      console.error(`[PLAN ACCESS] Falha ao verificar ${capability}:`, error);
      return res.status(500).json({ error: 'Não foi possível validar os recursos do plano.' });
    }
  };
}

/** Permite o login gratuito apenas na prospecção; os demais endpoints seguem exigindo assinatura. */
export async function requireSearchSubscription(req: Request, res: Response, next: NextFunction): Promise<any> {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ error: 'Não autenticado.' });
  try {
    const user = await findPlanUser(userId);
    if (!user) return res.status(401).json({ error: 'Usuário não encontrado.' });
    const isFreeAccount = user.planId === 'FREE' && user.entitlementVersion === 'MATRIX' && user.subscriptionStatus === 'ACTIVE';
    if (isFreeAccount || isSubscriptionActive(user)) return next();
    return res.status(403).json({
      error: 'Sua assinatura está inativa ou expirada. Renove seu plano para continuar utilizando a plataforma.',
      code: 'SUBSCRIPTION_REQUIRED',
      checkoutUrl: ENV.CAKTO_CHECKOUT_URL,
    });
  } catch (error) {
    console.error('[PLAN ACCESS] Falha ao validar acesso à busca:', error);
    return res.status(500).json({ error: 'Não foi possível validar o acesso à busca.' });
  }
}
