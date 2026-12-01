import type { CompanySearchResult } from '@prisma/client';
import { temWebsiteValido } from '../services/ProposalEngine';
import { Router, Request, Response } from 'express';
import { authenticate } from '../middlewares/auth';
import { requireSearchSubscription, requirePlanCapability } from '../middlewares/planAccess';
import { visibleCompanySearchResults, WebsiteFilter, CompanySearchService, SearchQuotaError, matchesRequestedLocation } from '../services/CompanySearchService';
import { IntegrationError } from '../services/ApifyCredentialService';
import { prisma } from '../lib/prisma';
import { z } from 'zod';

import { getUserCapabilities } from '../config/plans';
import { commercialInputSchema, commercialPhone, emptyCommercial, lockCommercialContact, presentCommercial } from '../services/CommercialContacts';

const router = Router();

function verifiedMapResults(results: CompanySearchResult[], location: string) {
  return results.filter(result => {
    if (result.latitude == null || result.longitude == null) return false;
    if (result.latitude < -34 || result.latitude > 6 || result.longitude < -75 || result.longitude > -28) return false;
    return matchesRequestedLocation({
      city: result.city,
      address: result.address,
      neighborhood: result.neighborhood,
      state: result.state
    }, location).matches;
  }).map(result => ({
    id: result.id,
    name: result.name,
    phone: result.phone,
    website: result.website,
    hasWebsite: temWebsiteValido(result.website),
    address: result.address,
    neighborhood: result.neighborhood,
    city: result.city,
    category: result.category,
    rating: result.rating,
    reviewsCount: result.reviewsCount,
    latitude: result.latitude!,
    longitude: result.longitude!
  }));
}

router.use(authenticate);
router.use(requireSearchSubscription);

const searchSchema = z.object({
  segment: z.string().min(2, 'O segmento/nicho deve ter ao menos 2 caracteres.'),
  location: z.string().min(2, 'A localização/cidade deve ter ao menos 2 caracteres.'),
  requestedCount: z.coerce.number().int().min(5, 'Mínimo de 5 empresas por busca.').max(200, 'Máximo de 200 empresas por busca.').default(20),
  websiteFilter: z.enum(['ALL', 'WITH_WEBSITE', 'WITHOUT_WEBSITE']).default('ALL'),
  targetCampaignId: z.string().uuid().optional(),
  idempotencyKey: z.string().optional(),
});

/**
 * Inicia uma busca de empresas (com reserva atômica e agendamento durável no BullMQ).
 */
router.post('/', async (req: Request, res: Response): Promise<any> => {
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, planId: true, entitlementVersion: true, isPilotTrial: true, subscriptionStatus: true, subscriptionExpiresAt: true }
  });
  const caps = getUserCapabilities(user);
  if (!caps.canUseSearch) {
    return res.status(403).json({
      error: 'O seu plano atual não possui acesso à busca integrada de empresas.',
      code: 'SEARCH_NOT_ALLOWED'
    });
  }

  const parsed = searchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
  }

  const { segment, location, requestedCount, targetCampaignId, websiteFilter } = parsed.data;
  if (targetCampaignId && !caps.canCreateCampaign) {
    return res.status(403).json({ error: 'Seu plano não permite campanhas. Os resultados desta busca continuam disponíveis no mapa e no histórico.', code: 'PLAN_FEATURE_RESTRICTED' });
  }
  const idempotencyKey = (req.headers['idempotency-key'] as string) || (req.body.idempotencyKey as string) || undefined;

  try {
    const searchResult = await CompanySearchService.initiateSearch({
      userId,
      workspaceId,
      segment,
      location,
      requestedCount,
      websiteFilter,
      targetCampaignId,
      idempotencyKey,
      ...(caps.planId === 'FREE' && caps.entitlementVersion === 'MATRIX' && !caps.isPilotTrial ? { freeSearchLimit: 2 } : {})
    });

    const results: CompanySearchResult[] = 'results' in searchResult && Array.isArray(searchResult.results) ? searchResult.results : [];
    res.status(202).json({ ...searchResult,
      results: visibleCompanySearchResults(results, (searchResult.websiteFilter || 'ALL') as WebsiteFilter)
        .map(result => ({ ...result, hasWebsite: temWebsiteValido(result.website) })),
      mapResults: verifiedMapResults(results, searchResult.location || '')
    });
  } catch (error: any) {
    if (error instanceof SearchQuotaError) return res.status(402).json({ error: error.message, code: 'FREE_SEARCH_LIMIT_REACHED', used: error.used, limit: error.limit });
    if (error instanceof IntegrationError) return res.status(error.status).json({ error: error.message });
    if (error.name === 'InsufficientCreditsError') {
      return res.status(402).json({
        error: error.message,
        code: 'INSUFFICIENT_CREDITS'
      });
    }

    console.error('Erro na rota /api/search:', error);
    res.status(500).json({ error: error.message || 'Falha ao processar busca de empresas.' });
  }
});

router.get('/quota', async (req: Request, res: Response) => {
  const userId = req.user!.userId;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, planId: true, entitlementVersion: true, isPilotTrial: true, subscriptionStatus: true, subscriptionExpiresAt: true } });
    const capabilities = getUserCapabilities(user);
    if (capabilities.planId !== 'FREE' || capabilities.entitlementVersion !== 'MATRIX' || capabilities.isPilotTrial) return res.json({ limited: false, used: 0, limit: null, remaining: null });
    const used = await prisma.companySearch.count({ where: { userId } });
    return res.json({ limited: true, used, limit: 2, remaining: Math.max(0, 2 - used) });
  } catch {
    return res.status(500).json({ error: 'Não foi possível consultar o limite de buscas.' });
  }
});

/**
 * Lista as buscas realizadas no workspace.
 */
router.get('/', async (req: Request, res: Response): Promise<any> => {
  const workspaceId = req.user!.workspaceId;

  try {
    const searches = await prisma.companySearch.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        query: true,
        segment: true,
        location: true,
        requestedCount: true,
        websiteFilter: true,
        foundCount: true,
        usableCount: true,
        discardedCount: true,
        creditsConsumed: true,
        status: true,
        createdAt: true,
        _count: {
          select: { results: true }
        }
      }
    });

    res.json(searches);
  } catch (error: any) {
    console.error('Erro ao listar buscas:', error);
    res.status(500).json({ error: 'Erro ao carregar histórico de buscas.' });
  }
});

/**
 * Consulta estimativa de créditos para uma quantidade de empresas.
 */
router.get('/estimate', (req: Request, res: Response) => {
  res.json({ estimatedCredits: 0, costPerCredit: 0, hasEnoughBalance: true,
    billingMode: 'PERSONAL_APIFY', message: 'Busca cobrada diretamente na sua conta Apify. Não utiliza créditos de IA.' });
});

/**
 * Obtém detalhes e resultados de uma busca específica.
 */
router.get('/:id', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = req.user!.workspaceId;

  try {
    const search = await prisma.companySearch.findFirst({
      where: { id, workspaceId },
      include: {
        results: {
          orderBy: [{ isUsable: 'desc' }, { rating: 'desc' }]
        }
      }
    });

    if (!search) {
      return res.status(404).json({ error: 'Busca não encontrada.' });
    }

    res.json({ ...search,
      results: visibleCompanySearchResults(search.results, (search.websiteFilter || 'ALL') as WebsiteFilter)
        .map(result => ({ ...result, hasWebsite: temWebsiteValido(result.website) })),
      mapResults: verifiedMapResults(search.results, search.location || '')
    });
  } catch (error: any) {
    console.error('Erro ao buscar detalhes:', error);
    res.status(500).json({ error: 'Erro ao carregar detalhes da busca.' });
  }
});

router.get('/:id/results/:resultId/commercial', requirePlanCapability('canUseCrm'), async (req: Request, res: Response): Promise<any> => {
  try {
    const result = await prisma.companySearchResult.findFirst({
      where: { id: req.params.resultId as string, searchId: req.params.id as string, workspaceId: req.user!.workspaceId },
      select: { id: true, name: true, phone: true }
    });
    if (!result) return res.status(404).json({ error: 'Empresa não encontrada nesta busca.' });
    const phone = result.phone ? commercialPhone(result.phone) : null;
    if (!phone) return res.status(422).json({ error: 'Esta empresa não tem um telefone válido para acompanhar no CRM.' });
    const contact = await prisma.commercialContact.findUnique({ where: { workspaceId_phone: { workspaceId: req.user!.workspaceId, phone } } });
    return res.json({ result, commercial: contact ? presentCommercial(contact) : emptyCommercial() });
  } catch {
    return res.status(500).json({ error: 'Não foi possível carregar o acompanhamento da empresa.' });
  }
});

router.put('/:id/results/:resultId/commercial', requirePlanCapability('canUseCrm'), async (req: Request, res: Response): Promise<any> => {
  const parsed = commercialInputSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Confira a etapa, o valor e a data da venda, o retorno e as anotações.' });
  try {
    const commercial = await prisma.$transaction(async tx => {
      const result = await tx.companySearchResult.findFirst({
        where: { id: req.params.resultId as string, searchId: req.params.id as string, workspaceId: req.user!.workspaceId },
        select: { id: true, name: true, phone: true }
      });
      if (!result) throw Object.assign(new Error('Empresa não encontrada nesta busca.'), { status: 404 });
      const phone = result.phone ? commercialPhone(result.phone) : null;
      if (!phone) throw Object.assign(new Error('Esta empresa não tem um telefone válido para acompanhar no CRM.'), { status: 422 });
      await lockCommercialContact(tx, req.user!.workspaceId, phone);
      const key = { workspaceId_phone: { workspaceId: req.user!.workspaceId, phone } };
      const current = await tx.commercialContact.findUnique({ where: key });
      if ((current?.version || 0) !== parsed.data.version) throw Object.assign(new Error('Este contato foi atualizado em outra janela. Recarregue os dados e tente novamente.'), { status: 409 });
      const data = {
        title: result.name,
        sourceSearchResultId: result.id,
        stage: parsed.data.stage,
        notes: parsed.data.notes,
        meetingBooked: parsed.data.meetingBooked,
        ...(parsed.data.nextContactAt !== undefined ? { nextContactAt: parsed.data.nextContactAt ? new Date(`${parsed.data.nextContactAt}T00:00:00.000Z`) : null } : {}),
        ...(parsed.data.saleAmount !== undefined ? { saleAmount: parsed.data.saleAmount || null } : {}),
        ...(parsed.data.saleDate !== undefined ? { saleDate: parsed.data.saleDate ? new Date(`${parsed.data.saleDate}T00:00:00.000Z`) : null } : {}),
      };
      const saved = current
        ? await tx.commercialContact.update({ where: key, data: { ...data, version: { increment: 1 } } })
        : await tx.commercialContact.create({ data: { ...data, workspaceId: req.user!.workspaceId, phone } });
      return presentCommercial(saved);
    });
    return res.json({ commercial });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: 'Não foi possível salvar o acompanhamento da empresa.' });
  }
});

/**
 * Adiciona empresas selecionadas de uma busca a uma campanha existente.
 */
router.post('/:id/add-to-campaign', requirePlanCapability('canCreateCampaign'), async (req: Request, res: Response): Promise<any> => {
  const searchId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = req.user!.workspaceId;
  const { campaignId, companyResultIds } = req.body;

  if (!campaignId || !Array.isArray(companyResultIds) || companyResultIds.length === 0) {
    return res.status(400).json({ error: 'Selecione uma campanha e ao menos uma empresa.' });
  }

  try {
    const result = await CompanySearchService.addSelectedToCampaign({
      searchId,
      companyResultIds,
      campaignId,
      workspaceId
    });

    res.json({
      message: `${result.addedCount} empresas adicionadas com sucesso à campanha!`,
      addedCount: result.addedCount,
      duplicateCount: result.duplicateCount
    });
  } catch (error: any) {
    console.error('Erro ao adicionar leads à campanha:', error);
    res.status(500).json({ error: error.message || 'Falha ao vincular leads à campanha.' });
  }
});

export default router;
