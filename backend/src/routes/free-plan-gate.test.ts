import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import type { AddressInfo } from 'node:net';
import campaignsRouter from './campaigns';
import templatesRouter from './templates';
import whatsappRouter from './whatsapp';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { mockMethod } from '../test-support/mockMethod';
import { requireActiveSubscription } from '../middlewares/auth';

const freeUser = {
  id: 'free-user', email: 'free@test.local', role: 'USER', authVersion: 0, emailVerifiedAt: new Date(),
  planId: 'FREE', entitlementVersion: 'MATRIX', isPilotTrial: false, subscriptionStatus: 'ACTIVE', subscriptionExpiresAt: null,
  workspaces: [{ id: 'workspace' }],
};

async function serve(t: any) {
  const updates: unknown[] = [];
  mockMethod(t, prisma.user, 'findUnique', async () => freeUser);
  mockMethod(t, prisma.user, 'update', async (args: unknown) => { updates.push(args); return freeUser; });
  const app = express();
  app.use(express.json());
  app.use('/campaigns', campaignsRouter);
  app.use('/templates', templatesRouter);
  app.use('/whatsapp', whatsappRouter);
  app.post('/paid-only', (req, _res, next) => { req.user = { userId: freeUser.id } as any; next(); }, requireActiveSubscription, (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const token = jwt.sign({ userId: freeUser.id, authVersion: 0 }, ENV.JWT_SECRET, { algorithm: 'HS256' });
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, headers: { Authorization: `Bearer ${token}` }, updates };
}

test('Conta gratuita: módulos de assinante bloqueados pelo plano sem rebaixar a conta para PAST_DUE', async t => {
  const { base, headers, updates } = await serve(t);
  const cases: Array<[string, string, string]> = [
    ['GET', '/campaigns', 'canCreateCampaign'],
    ['POST', '/campaigns', 'canCreateCampaign'],
    ['GET', '/campaigns/commercial-contacts', 'canUseCrm'],
    ['GET', '/campaigns/commercial-metrics', 'canViewAdvancedReports'],
    ['GET', '/templates', 'canUseTemplates'],
    ['GET', '/whatsapp/status', 'canConnectWhatsapp'],
    ['POST', '/whatsapp/connect', 'canConnectWhatsapp'],
    ['GET', '/whatsapp/inbox/conversations', 'canConnectWhatsapp'],
  ];
  for (const [method, path, feature] of cases) {
    const response = await fetch(base + path, { method, headers: { ...headers, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}) });
    assert.equal(response.status, 403, `${method} ${path}`);
    const body = await response.json();
    assert.equal(body.code, 'PLAN_FEATURE_RESTRICTED', `${method} ${path}`);
    assert.equal(body.feature, feature, `${method} ${path}`);
  }

  const paid = await fetch(`${base}/paid-only`, { method: 'POST', headers });
  assert.equal(paid.status, 403, 'conta gratuita não é assinatura paga');
  assert.equal((await paid.json()).code, 'SUBSCRIPTION_REQUIRED');
  assert.deepEqual(updates, [], 'ACTIVE da conta gratuita libera as buscas grátis e não pode virar PAST_DUE');
});
