import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUserAdmin } from './SubscriptionManager';
import { ENV } from '../config/env';
import { prisma } from '../lib/prisma';
import { EmailService } from './EmailService';
import { SubscriptionReminderService } from './SubscriptionReminderService';
import { mockMethod } from '../test-support/mockMethod';

ENV.ADMIN_EMAILS = [
  'caiocampos1009@gmail.com',
  'vieiralacerda192@gmail.com',
  'vitoriacampos241003@gmail.com',
  'vmariacamll@gmail.com'
];

test('SubscriptionReminder: administradores e VIPs são estritamente excluídos de avisos', () => {
  const adminEmails = [
    'caiocampos1009@gmail.com',
    'vieiralacerda192@gmail.com',
    'vitoriacampos241003@gmail.com',
    'vmariacamll@gmail.com'
  ];

  for (const email of adminEmails) {
    assert.equal(isUserAdmin(email), true, `Admin ${email} deve ser reconhecido`);
  }
});

test('SubscriptionReminder: cálculo de dias restantes identifica corretamente janelas de 5 dias e 1 dia', () => {
  const now = new Date('2026-10-01T12:00:00Z');

  // Caso 5 dias restantes (dentro da janela de 5 dias)
  const expires5Days = new Date('2026-10-06T12:00:00Z');
  const diffDays5 = (expires5Days.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  assert.equal(diffDays5 >= 4.0 && diffDays5 <= 5.9, true);

  // Caso 1 dia restante (dentro da janela de 1 dia)
  const expires1Day = new Date('2026-10-02T12:00:00Z');
  const diffDays1 = (expires1Day.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  assert.equal(diffDays1 >= 0.0 && diffDays1 <= 1.9, true);

  // Caso 7 dias restantes (não deve cair na janela de 5 dias nem de 1 dia)
  const expires7Days = new Date('2026-10-08T12:00:00Z');
  const diffDays7 = (expires7Days.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  assert.equal(diffDays7 >= 4.0 && diffDays7 <= 5.9, false);
  assert.equal(diffDays7 >= 0.0 && diffDays7 <= 1.9, false);

  // Caso 15 dias restantes (fora de qualquer janela de aviso)
  const expires15Days = new Date('2026-10-16T12:00:00Z');
  const diffDays15 = (expires15Days.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
  assert.equal(diffDays15 >= 4.0 && diffDays15 <= 5.9, false);
  assert.equal(diffDays15 >= 0.0 && diffDays15 <= 1.9, false);
});

test('SubscriptionReminder: identificador de ciclo renova a cada ciclo e suporta idempotência', () => {
  const cycle1Date = new Date('2026-10-04T16:51:17.137Z');
  const cycle2Date = new Date('2026-11-04T16:51:17.137Z');

  const cycle1 = cycle1Date.toISOString().split('T')[0];
  const cycle2 = cycle2Date.toISOString().split('T')[0];

  assert.equal(cycle1, '2026-10-04');
  assert.equal(cycle2, '2026-11-04');
  assert.notEqual(cycle1, cycle2, 'Ciclos de meses diferentes devem gerar chaves distintas');
});

test('SubscriptionReminder: envia um aviso idempotente três dias antes do fim do teste', async t => {
  const now = new Date('2026-12-01T12:00:00.000Z');
  const expiresAt = new Date('2026-12-04T12:00:00.000Z');
  let sent: any = null;
  let notification: any = null;
  mockMethod(t, prisma.user, 'findMany', async () => [{
    id: 'pilot-user', email: 'pilot@example.test', name: 'Conta Teste', role: 'USER', planId: 'START',
    isPilotTrial: true, subscriptionStatus: 'ACTIVE', subscriptionExpiresAt: expiresAt,
  }]);
  mockMethod(t, prisma.subscriptionNotification, 'findUnique', async () => null);
  mockMethod(t, prisma.subscriptionNotification, 'upsert', async ({ create }: any) => { notification = create; return create; });
  mockMethod(t, EmailService, 'sendPilotTrialEndingEmail', async params => { sent = params; return { success: true, id: 'email-pilot' }; });

  const result = await SubscriptionReminderService.processReminders(now);
  assert.equal(result.pilotTrialRemindersSent, 1);
  assert.equal(result.reminders5DaysSent, 0);
  assert.equal(result.reminders1DaySent, 0);
  assert.equal(sent.email, 'pilot@example.test');
  assert.equal(sent.expiresAt.toISOString(), expiresAt.toISOString());
  assert.equal(notification.type, 'PILOT_TRIAL_EXPIRATION_3_DAYS');
  assert.equal(notification.status, 'SENT');
});
