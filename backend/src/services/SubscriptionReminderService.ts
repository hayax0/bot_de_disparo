import { prisma } from '../lib/prisma';
import { isUserAdmin } from './SubscriptionManager';
import { EmailService } from './EmailService';

export interface ReminderProcessResult {
  totalChecked: number;
  reminders5DaysSent: number;
  reminders1DaySent: number;
  pilotTrialRemindersSent: number;
  expiredUpdated: number;
  errors: string[];
}

export class SubscriptionReminderService {
  /**
   * Processa verificações de vencimento e envia avisos de 5 dias e 1 dia de forma estritamente idempotente.
   * Não depende de login do usuário; roda via Cron.
   */
  static async processReminders(now: Date = new Date()): Promise<ReminderProcessResult> {
    const result: ReminderProcessResult = {
      totalChecked: 0,
      reminders5DaysSent: 0,
      reminders1DaySent: 0,
      pilotTrialRemindersSent: 0,
      expiredUpdated: 0,
      errors: []
    };

    console.log(`[SUBSCRIPTION CRON] Iniciando verificação de avisos de vencimento em ${now.toISOString()}`);

    try {
      // 1. Busca todos os assinantes comuns com data de expiração registrada
      const users = await prisma.user.findMany({
        where: {
          role: 'USER',
          subscriptionExpiresAt: { not: null },
          subscriptionStatus: { in: ['ACTIVE', 'CANCELED'] }
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          planId: true,
          isPilotTrial: true,
          subscriptionStatus: true,
          subscriptionExpiresAt: true,
        }
      });

      result.totalChecked = users.length;

      for (const user of users) {
        // Blindagem: VIPs e Admins nunca recebem e-mails de vencimento e nunca são bloqueados
        if (isUserAdmin(user.email) || user.role === 'ADMIN' || user.subscriptionStatus === 'LIFETIME') {
          continue;
        }

        const expiresAt = new Date(user.subscriptionExpiresAt!);
        const diffMs = expiresAt.getTime() - now.getTime();
        const diffDays = diffMs / (1000 * 60 * 60 * 24);

        // Identificador de ciclo baseado na data de expiração (formato YYYY-MM-DD)
        const cycle = expiresAt.toISOString().split('T')[0];

        // Caso A: Assinatura já expirou
        if (diffMs <= 0) {
          if (user.subscriptionStatus === 'ACTIVE') {
            await prisma.user.update({
              where: { id: user.id },
              data: { subscriptionStatus: 'PAST_DUE' }
            }).catch((err) => {
              result.errors.push(`Erro ao expirar usuário ${user.email}: ${err.message}`);
            });
            result.expiredUpdated++;
            console.log(`[SUBSCRIPTION CRON] Assinatura do usuário ${user.email} expirou e foi marcada como PAST_DUE.`);
          }
          continue;
        }

        // O aviso do teste é separado dos lembretes comerciais de assinatura e enviado uma única vez por validade.
        if (user.isPilotTrial) {
          if (diffDays >= 2.0 && diffDays <= 3.9) {
            try {
              const existingNotification = await prisma.subscriptionNotification.findUnique({
                where: { userId_type_cycle: { userId: user.id, type: 'PILOT_TRIAL_EXPIRATION_3_DAYS', cycle } }
              });
              if (!existingNotification || existingNotification.status === 'FAILED') {
                const emailResult = await EmailService.sendPilotTrialEndingEmail({ email: user.email, name: user.name, expiresAt });
                await prisma.subscriptionNotification.upsert({
                  where: { userId_type_cycle: { userId: user.id, type: 'PILOT_TRIAL_EXPIRATION_3_DAYS', cycle } },
                  update: { resendEmailId: emailResult.id || null, status: emailResult.success ? 'SENT' : 'FAILED', errorMessage: emailResult.error || null, sentAt: new Date() },
                  create: { userId: user.id, type: 'PILOT_TRIAL_EXPIRATION_3_DAYS', cycle, recipientEmail: user.email, resendEmailId: emailResult.id || null, status: emailResult.success ? 'SENT' : 'FAILED', errorMessage: emailResult.error || null, sentAt: new Date() }
                });
                if (emailResult.success) result.pilotTrialRemindersSent++;
                else result.errors.push(`Falha no aviso de teste para ${user.email}: ${emailResult.error}`);
              }
            } catch (err: any) {
              result.errors.push(`Erro ao processar aviso de teste para ${user.email}: ${err.message}`);
            }
          }
          continue;
        }

        // Caso B: Aviso de 5 dias (janela entre 4.0 e 5.9 dias restantes)
        if (diffDays >= 4.0 && diffDays <= 5.9) {
          try {
            const existingNotification = await prisma.subscriptionNotification.findUnique({
              where: {
                userId_type_cycle: {
                  userId: user.id,
                  type: 'EXPIRATION_5_DAYS',
                  cycle
                }
              }
            });

            // Se já foi enviado com sucesso neste ciclo, pula (idempotência rigorosa)
            if (!existingNotification || existingNotification.status === 'FAILED') {
              const emailResult = await EmailService.sendExpirationReminderEmail({
                email: user.email,
                name: user.name,
                expiresAt,
                planId: user.planId,
                renewalCanceled: user.subscriptionStatus === 'CANCELED',
                daysRemaining: 5
              });

              await prisma.subscriptionNotification.upsert({
                where: {
                  userId_type_cycle: {
                    userId: user.id,
                    type: 'EXPIRATION_5_DAYS',
                    cycle
                  }
                },
                update: {
                  resendEmailId: emailResult.id || null,
                  status: emailResult.success ? 'SENT' : 'FAILED',
                  errorMessage: emailResult.error || null,
                  sentAt: new Date()
                },
                create: {
                  userId: user.id,
                  type: 'EXPIRATION_5_DAYS',
                  cycle,
                  recipientEmail: user.email,
                  resendEmailId: emailResult.id || null,
                  status: emailResult.success ? 'SENT' : 'FAILED',
                  errorMessage: emailResult.error || null,
                  sentAt: new Date()
                }
              });

              if (emailResult.success) {
                result.reminders5DaysSent++;
              } else {
                result.errors.push(`Falha no envio de 5 dias para ${user.email}: ${emailResult.error}`);
              }
            }
          } catch (err: any) {
            result.errors.push(`Erro ao processar lembrete de 5 dias para ${user.email}: ${err.message}`);
          }
        }

        // Caso C: Aviso de 1 dia (janela entre 0.0 e 1.9 dias restantes)
        if (diffDays >= 0.0 && diffDays <= 1.9) {
          try {
            const existingNotification = await prisma.subscriptionNotification.findUnique({
              where: {
                userId_type_cycle: {
                  userId: user.id,
                  type: 'EXPIRATION_1_DAY',
                  cycle
                }
              }
            });

            if (!existingNotification || existingNotification.status === 'FAILED') {
              const emailResult = await EmailService.sendExpirationReminderEmail({
                email: user.email,
                name: user.name,
                expiresAt,
                planId: user.planId,
                renewalCanceled: user.subscriptionStatus === 'CANCELED',
                daysRemaining: 1
              });

              await prisma.subscriptionNotification.upsert({
                where: {
                  userId_type_cycle: {
                    userId: user.id,
                    type: 'EXPIRATION_1_DAY',
                    cycle
                  }
                },
                update: {
                  resendEmailId: emailResult.id || null,
                  status: emailResult.success ? 'SENT' : 'FAILED',
                  errorMessage: emailResult.error || null,
                  sentAt: new Date()
                },
                create: {
                  userId: user.id,
                  type: 'EXPIRATION_1_DAY',
                  cycle,
                  recipientEmail: user.email,
                  resendEmailId: emailResult.id || null,
                  status: emailResult.success ? 'SENT' : 'FAILED',
                  errorMessage: emailResult.error || null,
                  sentAt: new Date()
                }
              });

              if (emailResult.success) {
                result.reminders1DaySent++;
              } else {
                result.errors.push(`Falha no envio de 1 dia para ${user.email}: ${emailResult.error}`);
              }
            }
          } catch (err: any) {
            result.errors.push(`Erro ao processar lembrete de 1 dia para ${user.email}: ${err.message}`);
          }
        }
      }

      console.log(
        `[SUBSCRIPTION CRON] Finalizado: ${result.totalChecked} checados, ` +
        `${result.reminders5DaysSent} avisos de 5 dias, ${result.reminders1DaySent} avisos de 1 dia, ` +
        `${result.expiredUpdated} expirados, ${result.pilotTrialRemindersSent} avisos de teste.`
      );

      return result;
    } catch (err: any) {
      console.error('[SUBSCRIPTION CRON FATAL] Erro geral ao processar avisos:', err);
      result.errors.push(err.message || String(err));
      return result;
    }
  }
}
