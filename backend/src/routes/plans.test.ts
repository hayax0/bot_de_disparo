import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import integrationsRouter from './integrations';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { mockMethod } from '../test-support/mockMethod';
import { QuotaService } from '../services/QuotaService';
import { getUserCapabilities, isFreePlanAccount } from '../config/plans';

async function setup(t: any, overrides = {}) {
  const user = {
    id: 'catalog-user',
    email: 'catalog@example.com',
    role: 'USER',
    planId: 'PRO',
    authVersion: 0,
    emailVerifiedAt: new Date(),
    workspaces: [{ id: 'ws-catalog' }],
    monthlyDispatchQuota: 0,
    dispatchesUsedInCycle: 125,
    ...overrides,
  };
  mockMethod(t, prisma.user, 'findUnique', async (args?: any) => {
    if (args?.select) {
      const filtered: any = {};
      for (const k of Object.keys(args.select)) {
        if (args.select[k]) filtered[k] = (user as any)[k];
      }
      return filtered;
    }
    return user;
  });
  mockMethod(t, prisma.user, 'findUniqueOrThrow', async (args?: any) => {
    if (args?.select) {
      const filtered: any = {};
      for (const k of Object.keys(args.select)) {
        if (args.select[k]) filtered[k] = (user as any)[k];
      }
      return filtered;
    }
    return user;
  });
  const app = express();
  app.use(express.json()); app.use('/integrations', integrationsRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/integrations`;
  const headers = { Authorization: `Bearer ${jwt.sign({ userId: user.id, authVersion: 0 }, ENV.JWT_SECRET)}`, 'Content-Type': 'application/json' };
  return { base, headers };
}

test('catálogo autenticado: planos e pacotes aprovados com links de checkout oficiais', async t => {
  const { base, headers } = await setup(t);
  assert.equal((await fetch(`${base}/plans`)).status, 401);
  const response = await fetch(`${base}/plans`, { headers });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.purchaseEnabled, true);
  assert.deepEqual(data.plans.map((p: any) => [p.id, p.name, p.priceCents, p.monthlyDispatches, p.monthlyCredits, p.maxWhatsappConnections]), [
    ['START', 'Essencial', 2799, 0, 0, 0], ['PRO', 'Profissional', 5599, 3000, 150, 1], ['SCALE', 'Premium', 9599, 6000, 300, 1],
  ]);
  assert.equal(data.plans.some((plan: any) => plan.id === 'FREE'), false);
  assert.deepEqual(data.packages.map((p: any) => [p.credits, p.priceCents]), [[100, 999], [300, 2499], [700, 4999]]);
  assert.equal(data.currentPlan.id, 'PRO');
  assert.equal(data.dispatch.remaining, 2875);
  assert.ok(data.plans[0].checkoutUrl.includes('pay.cakto.com.br'));
  assert.ok(data.packages[0].checkoutUrl.includes('pay.cakto.com.br'));
});

test('checkout gera URLs oficiais validadas no servidor', async t => {
  const { base, headers } = await setup(t);
  const planRes = await fetch(`${base}/checkout`, { method: 'POST', headers, body: JSON.stringify({ planId: 'START' }) });
  assert.equal(planRes.status, 200);
  const planData = await planRes.json();
  assert.equal(planData.checkoutUrl, 'https://pay.cakto.com.br/3ejxmar_1165260');

  const pkgRes = await fetch(`${base}/checkout`, { method: 'POST', headers, body: JSON.stringify({ packageId: 'PACKAGE_MEDIUM' }) });
  assert.equal(pkgRes.status, 200);
  const pkgData = await pkgRes.json();
  assert.equal(pkgData.checkoutUrl, 'https://pay.cakto.com.br/dqywaqn_1165367');

  const invalidRes = await fetch(`${base}/checkout`, { method: 'POST', headers, body: JSON.stringify({ planId: 'INEXISTENTE' }) });
  assert.equal(invalidRes.status, 400);
});

test('Essential Matrix bloqueia acesso à carteira e compra de créditos de IA', async t => {
  const { base, headers } = await setup(t, { planId: 'START', entitlementVersion: 'MATRIX', subscriptionStatus: 'ACTIVE' });
  const walletResponse = await fetch(`${base}/ai-wallet`, { headers });
  assert.equal(walletResponse.status, 403);

  const packageResponse = await fetch(`${base}/checkout`, { method: 'POST', headers, body: JSON.stringify({ packageId: 'PACKAGE_MEDIUM' }) });
  assert.equal(packageResponse.status, 403);
});

test('catálogo identifica corretamente Essential Matrix sem cota de disparos', async t => {
  const { base, headers } = await setup(t, { planId: 'START', entitlementVersion: 'MATRIX', subscriptionStatus: 'ACTIVE' });
  const data = await (await fetch(`${base}/plans`, { headers })).json();
  assert.equal(data.dispatch.allowed, false);
  assert.match(data.dispatch.reason, /não permite disparos automáticos/);
});

test('catálogo preserva benefício vitalício por papel ADMIN', async t => {
  const { base, headers } = await setup(t, { role: 'ADMIN' });
  const data = await (await fetch(`${base}/plans`, { headers })).json();
  assert.equal(data.currentPlan.id, 'ADMIN_LIFETIME');
  assert.equal(data.isUnlimited, true);
  assert.equal(data.dispatch.isUnlimited, true);
});

test('catálogo preserva legado e cotas específicas de ciclos existentes', async t => {
  const { base, headers } = await setup(t, { planId: 'LEGACY_DAVI' });
  const data = await (await fetch(`${base}/plans`, { headers })).json();
  assert.equal(data.isLegacy, true);
  assert.equal(data.currentPlan.id, 'LEGACY_DAVI');
  assert.equal(data.dispatch.isUnlimited, true);
  assert.equal((await QuotaService.canDispatch({ id: 'u', email: 'legacy@example.com', role: 'USER', planId: 'PRO', entitlementVersion: 'LEGACY', monthlyDispatchQuota: 5000, dispatchesUsedInCycle: 4000 })).remaining, 1000);
});

test('novas franquias bloqueiam no limite de cada plano', async () => {
  for (const [planId, limit] of [['PRO', 3000], ['SCALE', 6000]] as const) {
    assert.equal((await QuotaService.canDispatch({ id: 'u', email: 'matrix@example.com', role: 'USER', planId, entitlementVersion: 'MATRIX', dispatchesUsedInCycle: limit - 1 })).remaining, 1);
    assert.equal((await QuotaService.canDispatch({ id: 'u', email: 'matrix@example.com', role: 'USER', planId, entitlementVersion: 'MATRIX', dispatchesUsedInCycle: limit })).allowed, false);
  }
  const essential = await QuotaService.canDispatch({ id: 'essential-user', email: 'essential@example.com', role: 'USER', planId: 'START', entitlementVersion: 'MATRIX' });
  assert.equal(essential.allowed, false);
  assert.match(essential.reason || '', /não permite disparos automáticos/);
});

test('matriz nova bloqueia automação no Essencial e preserva todos os recursos do teste ativo', () => {
  const essential = getUserCapabilities({ role: 'USER', planId: 'START', entitlementVersion: 'MATRIX' });
  assert.equal(essential.canUseSearch, true);
  assert.equal(essential.canUseCrm, true);
  assert.equal(essential.canCreateCampaign, false);
  assert.equal(essential.canSendCampaign, false);
  assert.equal(essential.canConnectWhatsapp, false);
  assert.equal(essential.canViewAdvancedReports, false);

  const professional = getUserCapabilities({ role: 'USER', planId: 'PRO', entitlementVersion: 'MATRIX' });
  assert.equal(professional.canCreateCampaign, true);
  assert.equal(professional.canViewAdvancedReports, false);
  const premium = getUserCapabilities({ role: 'USER', planId: 'SCALE', entitlementVersion: 'MATRIX' });
  assert.equal(premium.canViewAdvancedReports, true);

  const trial = getUserCapabilities({ role: 'USER', planId: 'START', entitlementVersion: 'MATRIX', isPilotTrial: true, subscriptionStatus: 'ACTIVE', subscriptionExpiresAt: new Date(Date.now() + 86400000) });
  assert.equal(trial.isPilotTrial, true);
  assert.equal(trial.canCreateCampaign, true);
  assert.equal(trial.canSendCampaign, true);
  assert.equal(trial.canConnectWhatsapp, true);
  assert.equal(trial.canViewAdvancedReports, true);
});

test('LEGACY sem planId (vitalício/cortesia) preserva recursos anteriores à matriz; gratuito segue bloqueado', () => {
  const lifetime = getUserCapabilities({ role: 'USER', planId: null, subscriptionStatus: 'LIFETIME' });
  for (const capability of ['canUseCrm', 'canCreateCampaign', 'canSendCampaign', 'canConnectWhatsapp', 'canScheduleCampaign', 'canUseTemplates', 'canViewAdvancedReports'] as const) {
    assert.equal(lifetime[capability], true, capability);
  }
  assert.equal(lifetime.canUseSearch, false, 'busca e IA nunca foram liberadas sem plano');
  assert.equal(lifetime.canUseAi, false);

  for (const entitlementVersion of ['MATRIX', 'LEGACY']) {
    const free = getUserCapabilities({ role: 'USER', planId: 'FREE', entitlementVersion, subscriptionStatus: 'ACTIVE' });
    assert.equal(free.canUseSearch, entitlementVersion === 'MATRIX');
    for (const capability of ['canUseAi', 'canUseCrm', 'canCreateCampaign', 'canSendCampaign', 'canConnectWhatsapp', 'canScheduleCampaign', 'canUseTemplates', 'canViewAdvancedReports'] as const) {
      assert.equal(free[capability], false, `${entitlementVersion}:${capability}`);
    }
  }
});

test('isFreePlanAccount reconhece só a conta gratuita da matriz marcada como ACTIVE', () => {
  assert.equal(isFreePlanAccount({ planId: 'FREE', entitlementVersion: 'MATRIX', subscriptionStatus: 'ACTIVE' }), true);
  assert.equal(isFreePlanAccount({ planId: 'FREE', entitlementVersion: 'MATRIX', subscriptionStatus: 'PAST_DUE' }), false);
  assert.equal(isFreePlanAccount({ planId: 'START', entitlementVersion: 'MATRIX', subscriptionStatus: 'ACTIVE' }), false);
  assert.equal(isFreePlanAccount({ planId: 'FREE', entitlementVersion: 'LEGACY', subscriptionStatus: 'ACTIVE' }), false);
});

test('rota /plans reconhece exceção do Davi: disparos ilimitados e créditos de IA normais do PRO', async t => {
  const { base, headers } = await setup(t, {
    id: 'davi-user',
    email: 'davianicetofirme@hotmail.com',
    role: 'USER',
    planId: 'PRO',
    monthlyDispatchQuota: 0,
    dispatchesUsedInCycle: 3000,
  });
  const response = await fetch(`${base}/plans`, { headers });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.currentPlan.id, 'PRO');
  assert.equal(data.isUnlimited, false); // Preserva distinção: não é admin vitalício
  assert.equal(data.isLegacy, false);
  assert.equal(data.dispatch.allowed, true);
  assert.equal(data.dispatch.isUnlimited, true);
  assert.equal(data.dispatch.quota, 0);
  assert.equal(data.dispatch.used, 3000);
});

test('rota /plans bloqueia usuário PRO comum que atingiu a franquia de 3000 disparos', async t => {
  const { base, headers } = await setup(t, {
    id: 'common-user',
    email: 'comum@example.com',
    role: 'USER',
    planId: 'PRO',
    monthlyDispatchQuota: 0,
    dispatchesUsedInCycle: 3000,
  });
  const response = await fetch(`${base}/plans`, { headers });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.currentPlan.id, 'PRO');
  assert.equal(data.isUnlimited, false);
  assert.equal(data.isLegacy, false);
  assert.equal(data.dispatch.allowed, false);
  assert.equal(Boolean(data.dispatch.isUnlimited), false);
  assert.equal(data.dispatch.remaining, 0);
  assert.equal(data.dispatch.quota, 3000);
  assert.equal(data.dispatch.used, 3000);
  assert.ok(data.dispatch.reason.includes('Franquia mensal de disparos'));
});

