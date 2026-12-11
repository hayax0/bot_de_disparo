import { Router, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { messageQueue } from '../services/queue';
import { temWebsiteValido, gerarPreviaMensagem, validarTemplateMensagem } from '../services/ProposalEngine';
import { authenticate, requireActiveSubscription } from '../middlewares/auth';
import { requirePlanCapability } from '../middlewares/planAccess';
import { WhatsappManager } from '../services/WhatsappManager';
import { commercialInputSchema, commercialFilterSchema, commercialListSchema, commercialSalesSchema, listCommercialContacts, commercialLeadFilter, commercialForPhones, commercialPhone, emptyCommercial, readCommercial, updateCommercial, commercialMetrics, commercialSales, CommercialError } from '../services/CommercialContacts';
import { createSendReview, CampaignReviewError } from '../services/CampaignSendReview';
import { CampaignStartError, startCampaign } from '../services/CampaignStarter';
import { CampaignScheduleError, cancelScheduledCampaign, rescheduleCampaign, scheduleCampaign } from '../services/CampaignScheduleService';
import { validateBody, createCampaignSchema } from '../lib/validation';
import { LeadImportService } from '../services/LeadImportService';
import { isLegacyPlan, getUserCapabilities } from '../config/plans';
import { AiFollowupService } from '../services/AiFollowupService';
import { AiCopyService, AiToneStyle } from '../services/AiCopyService';
import { InsufficientCreditsError, WalletSuspendedError } from '../services/CreditWalletService';
import { z } from 'zod';

const requireUploadPermission = async (req: Request, res: Response, next: Function): Promise<any> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { role: true, planId: true, entitlementVersion: true, isPilotTrial: true, subscriptionStatus: true, subscriptionExpiresAt: true }
    });
    const caps = getUserCapabilities(user);
    if (!caps.canUpload) {
      return res.status(403).json({
        error: 'O seu plano utiliza a busca integrada de empresas diretamente na plataforma. Para adicionar leads, utilize a Busca de Empresas.',
        code: 'INTEGRATED_SEARCH_ONLY'
      });
    }
    next();
  } catch (error) {
    next(error);
  }
};

const router = Router();

// Configuração segura de upload de leads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(process.cwd(), 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.json';
    const safeExt = ext === '.csv' ? '.csv' : '.json';
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `leads-${uniqueSuffix}${safeExt}`);
  }
});

const upload = multer({ 
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // Limite de 5MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.json' || ext === '.csv') {
      cb(null, true);
    } else {
      cb(new Error('Formato de arquivo inválido. Apenas arquivos .json e .csv são aceitos.'));
    }
  }
});

router.use(authenticate);
// Assinatura ativa é exigida por rota (criar, importar, agendar, iniciar, IA); leitura e
// organização seguem liberadas a assinantes vencidos. O plano é validado aqui para todas.
router.use((req, res, next) => {
  const capability = req.path === '/commercial-metrics'
    ? 'canViewAdvancedReports'
    : ['/commercial-sales', '/commercial-contacts'].includes(req.path) || /^\/[^/]+\/leads\/[^/]+\/commercial$/.test(req.path)
      ? 'canUseCrm'
      : 'canCreateCampaign';
  return requirePlanCapability(capability)(req, res, next);
});

function computeCampaignStats(
  campaign: {
    id: string;
    status: string;
    delayMin: number;
    delayMax: number;
  },
  counts: Record<string, number>
) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const sent = (counts.SENT || 0) + (counts.DELIVERED || 0) + (counts.READ || 0) + (counts.REPLIED || 0);
  const remaining = (counts.PENDING || 0) + (counts.QUEUED || 0) + (counts.SENDING || 0);
  const terminalCompleted = sent + (counts.ERROR || 0) + (counts.IGNORED || 0) + (counts.OPTED_OUT || 0);
  const progress = total > 0 ? Math.round((terminalCompleted / total) * 100) : 0;

  const avgDelayS = (campaign.delayMin + campaign.delayMax) / 2;
  const avgBatchPauseS = (600 + 900) / 2;
  const estimatedSecondsRemaining = (campaign.status === 'RUNNING')
    ? Math.round(remaining * avgDelayS + Math.floor(remaining / 8) * avgBatchPauseS)
    : null;

  return {
    total,
    pending: counts.PENDING || 0,
    queued: counts.QUEUED || 0,
    sending: counts.SENDING || 0,
    sent: counts.SENT || 0,
    delivered: counts.DELIVERED || 0,
    read: counts.READ || 0,
    replied: counts.REPLIED || 0,
    error: counts.ERROR || 0,
    ignored: counts.IGNORED || 0,
    optedOut: counts.OPTED_OUT || 0,
    progress,
    estimatedSecondsRemaining,
  };
}

// Listar todas as campanhas do workspace com métricas e horários em lote
router.get('/', async (req: Request, res: Response): Promise<any> => {
  const workspaceId = (req as any).user.workspaceId;
  try {
    const campaigns = await prisma.campaign.findMany({
      where: { workspaceId },
      include: {
        _count: {
          select: { leads: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    if (campaigns.length === 0) {
      return res.json([]);
    }

    // Consulta em lote de métricas para todas as campanhas do workspace
    const grouped = await prisma.lead.groupBy({
      by: ['campaignId', 'status'],
      where: { campaignId: { in: campaigns.map(c => c.id) } },
      _count: { status: true }
    });

    const countsMap: Record<string, Record<string, number>> = {};
    for (const c of campaigns) {
      countsMap[c.id] = {
        PENDING: 0, QUEUED: 0, SENDING: 0, SENT: 0, DELIVERED: 0,
        READ: 0, REPLIED: 0, ERROR: 0, IGNORED: 0, OPTED_OUT: 0
      };
    }
    for (const g of grouped) {
      if (countsMap[g.campaignId]) {
        countsMap[g.campaignId][g.status] = g._count.status;
      }
    }

    const campaignsWithStats = campaigns.map(c => ({
      ...c,
      stats: computeCampaignStats(c, countsMap[c.id])
    }));

    res.json(campaignsWithStats);
  } catch (error) {
    console.error('Erro ao listar campanhas:', error);
    res.status(500).json({ error: 'Falha ao buscar campanhas.' });
  }
});

// Organização comercial é manual e independente do estado de envio/assinatura.
router.get('/commercial-sales', async (req, res): Promise<any> => {
  const query = commercialSalesSchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: 'Confira o período e a forma de agrupamento das vendas.' });
  try { res.json(await commercialSales(prisma, req.user!.workspaceId, query.data)); }
  catch (error) {
    if (error instanceof CommercialError) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: 'Não foi possível carregar o gráfico de vendas.' });
  }
});
router.get('/commercial-contacts', async (req, res): Promise<any> => {
  const query = commercialListSchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: 'Confira os filtros, a data e a paginação dos contatos.' });
  try { res.json(await listCommercialContacts(prisma, req.user!.workspaceId, query.data)); }
  catch { res.status(500).json({ error: 'Não foi possível carregar seus contatos e lembretes.' }); }
});
router.get('/commercial-metrics', async (req, res) => {
  try { res.json(await commercialMetrics(prisma, req.user!.workspaceId)); }
  catch { res.status(500).json({ error: 'Não foi possível carregar os resultados comerciais.' }); }
});
router.get('/:id/leads/:leadId/commercial', async (req, res): Promise<any> => {
  try { res.json(await readCommercial(prisma, req.user!.workspaceId, req.params.id as string, req.params.leadId as string)); }
  catch (error) { if (error instanceof CommercialError) return res.status(error.status).json({ error: error.message }); res.status(500).json({ error: 'Não foi possível carregar o acompanhamento.' }); }
});
router.put('/:id/leads/:leadId/commercial', async (req, res): Promise<any> => {
  const input = commercialInputSchema.safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: 'Confira a classificação, a reunião, os dados da venda, a data de retorno válida (AAAA-MM-DD) e as anotações (máximo 4.000 caracteres).' });
  try { res.json({ commercial: await updateCommercial(prisma, req.user!.workspaceId, req.params.id as string, req.params.leadId as string, input.data) }); }
  catch (error) { if (error instanceof CommercialError) return res.status(error.status).json({ error: error.message }); res.status(500).json({ error: 'Não foi possível salvar o acompanhamento.' }); }
});

// Obter a última copy utilizada no workspace para preencher novas campanhas
router.get('/last-copy', async (req: Request, res: Response): Promise<any> => {
  const workspaceId = (req as any).user.workspaceId;
  try {
    const ws = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { lastMessageComSite: true, lastMessageSemSite: true }
    });
    res.json({
      messageComSite: ws?.lastMessageComSite || null,
      messageSemSite: ws?.lastMessageSemSite || null
    });
  } catch (error) {
    console.error('Erro ao buscar última copy do workspace:', error);
    res.status(500).json({ error: 'Falha ao buscar última copy.' });
  }
});

// Criar nova campanha
router.post('/', requireActiveSubscription, validateBody(createCampaignSchema), async (req: Request, res: Response): Promise<any> => {
  const {
    name,
    messageComSite,
    messageSemSite,
    delayMin,
    delayMax,
  } = req.body;
  const workspaceId = req.user!.workspaceId;

  const comSite = typeof messageComSite === 'string' ? messageComSite.trim() : '';
  const semSite = typeof messageSemSite === 'string' ? messageSemSite.trim() : '';

  try {
    const campaign = await prisma.campaign.create({
      data: {
        name: name.trim(),
        messageComSite: comSite || null,
        messageSemSite: semSite || null,
        delayMin,
        delayMax,
        workspaceId
      }
    });

    // Salva a última abordagem efetivamente utilizada no Workspace (sem sobrescrever valores válidos com vazio)
    const updateCopy: any = {};
    if (comSite) updateCopy.lastMessageComSite = comSite;
    if (semSite) updateCopy.lastMessageSemSite = semSite;
    if (Object.keys(updateCopy).length > 0) {
      await prisma.workspace.update({
        where: { id: workspaceId },
        data: updateCopy
      }).catch(err => console.warn('[WORKSPACE COPY] Falha ao persistir última copy no workspace:', err));
    }

    res.status(201).json(campaign);
  } catch (error) {
    console.error('Erro ao criar campanha:', error);
    res.status(500).json({ error: 'Erro ao criar campanha.' });
  }
});

// Prévia da importação de leads com diagnóstico completo e categorias mutuamente exclusivas
router.post('/preview-import', requireActiveSubscription, requireUploadPermission, (req: Request, res: Response, next: Function) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'O arquivo excede o limite máximo permitido de 5MB.' });
      }
      return res.status(400).json({ error: `Erro no upload: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, async (req: Request, res: Response): Promise<any> => {
  const workspaceId = req.user!.workspaceId;
  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo de leads foi enviado para prévia.' });
  }

  const filePath = req.file.path;
  const originalName = req.file.originalname;

  try {
    const rawContent = fs.readFileSync(filePath, 'utf8');
    const rawLeads = LeadImportService.parseFileContent(rawContent, originalName);

    if (rawLeads.length === 0) {
      return res.status(400).json({ error: 'O arquivo enviado está vazio ou não contém nenhum registro legível.' });
    }

    if (rawLeads.length > LeadImportService.MAX_LEADS_LIMIT) {
      return res.status(400).json({
        error: `O arquivo contém mais de ${LeadImportService.MAX_LEADS_LIMIT} registros. O limite máximo permitido por importação é de ${LeadImportService.MAX_LEADS_LIMIT} leads.`
      });
    }

    const diagnostic = await LeadImportService.classifyLeads({
      rawLeads,
      workspaceId
    });

    res.json({
      totalRows: diagnostic.totalRows,
      validCount: diagnostic.validCount,
      duplicateCount: diagnostic.duplicateCount,
      invalidCount: diagnostic.invalidCount,
      recontactBlockedCount: diagnostic.recontactBlockedCount,
      alreadyContactedCount: diagnostic.alreadyContactedCount,
      sampleLeads: diagnostic.sampleLeads.map(lead => ({ ...lead, hasWebsite: temWebsiteValido(lead.website) })),
      issues: diagnostic.issues
    });
  } catch (error: any) {
    console.error('Erro ao gerar prévia de importação:', error);
    res.status(500).json({ error: error.message || 'Falha ao processar prévia do arquivo.' });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.error('Erro ao remover arquivo temporário de prévia:', err);
      }
    }
  }
});

// Prévia da mensagem renderizada com dados do workspace e amostra de lead
router.post('/preview-message', async (req: Request, res: Response): Promise<any> => {
  const workspaceId = req.user!.workspaceId;
  const { messageComSite, messageSemSite, sampleLead } = req.body || {};

  try {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { user: true }
    });

    const senderInfo = {
      meuNome: workspace?.user?.name || workspace?.name || 'Equipe de Atendimento',
      minhaEmpresa: workspace?.name || 'Minha Empresa'
    };

    const preview = gerarPreviaMensagem({
      messageComSite,
      messageSemSite,
      senderInfo,
      sampleLead
    });

    res.json(preview);
  } catch (error: any) {
    console.error('Erro ao gerar prévia de mensagem:', error);
    res.status(500).json({ error: error.message || 'Falha ao gerar prévia da mensagem.' });
  }
});

// Importar leads de arquivo JSON ou CSV com limpeza e alta compatibilidade usando LeadImportService
router.post('/:id/leads/import', requireActiveSubscription, requireUploadPermission, (req: Request, res: Response, next: Function) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'O arquivo excede o limite máximo permitido de 5MB.' });
      }
      return res.status(400).json({ error: `Erro no upload: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = req.user!.workspaceId;

  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo de leads foi enviado.' });
  }

  const filePath = req.file.path;
  const originalName = req.file.originalname;

  try {
    const rawContent = fs.readFileSync(filePath, 'utf8');

    const result = await LeadImportService.importToCampaign({
      campaignId: id,
      workspaceId,
      fileContent: rawContent,
      originalName
    });

    res.json({
      imported: result.imported,
      skipped: result.skipped,
      total: result.total,
      duplicateCount: result.duplicateCount,
      invalidCount: result.invalidCount,
      recontactBlockedCount: result.recontactBlockedCount,
      alreadySentCount: result.alreadySentCount,
      diagnostic: {
        totalRows: result.diagnostic.totalRows,
        validCount: result.diagnostic.validCount,
        duplicateCount: result.diagnostic.duplicateCount,
        invalidCount: result.diagnostic.invalidCount,
        recontactBlockedCount: result.diagnostic.recontactBlockedCount,
        alreadyContactedCount: result.diagnostic.alreadyContactedCount,
        sampleLeads: result.diagnostic.sampleLeads.map(lead => ({ ...lead, hasWebsite: temWebsiteValido(lead.website) })),
        issues: result.diagnostic.issues
      }
    });
  } catch (error: any) {
    console.error('Erro ao processar importação de leads:', error);
    const msg = error.message || 'Falha ao processar arquivo de leads.';
    if (
      msg.includes('Nenhum lead') ||
      msg.includes('vazio') ||
      msg.includes('inválido') ||
      msg.includes('limite')
    ) {
      return res.status(400).json({ error: msg });
    }
    if (msg.includes('Campanha não encontrada')) {
      return res.status(404).json({ error: msg });
    }
    res.status(500).json({ error: msg });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.error('Erro ao remover arquivo temporário:', err);
      }
    }
  }
});

// Listar leads detalhados da campanha com paginação server-side, busca e KPIs consolidados
router.get('/:id/leads', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  try {
    const campaign = await prisma.campaign.findFirst({ where: { id, workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 25));
    const status = req.query.status as string | undefined;
    const search = req.query.search as string | undefined;

    const filters = commercialFilterSchema.safeParse({ stage: req.query.commercialStage, meeting: req.query.meeting });
    if (!filters.success) return res.status(400).json({ error: 'Filtro comercial inválido.' });
    const commercialIds = await commercialLeadFilter(prisma, workspaceId, id, filters.data.stage, filters.data.meeting);
    const whereClause: any = { campaignId: id, ...(commercialIds ? { id: { in: commercialIds } } : {}) };
    if (status && status !== 'ALL') {
      whereClause.status = status;
    }
    if (search && search.trim() !== '') {
      const term = search.trim();
      whereClause.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term } }
      ];
    }

    // Executa consultas concorrentes: contagem filtrada, página de leads e KPIs globais agrupados
    const [totalFiltered, leads, kpiGrouped] = await Promise.all([
      prisma.lead.count({ where: whereClause }),
      prisma.lead.findMany({
        where: whereClause,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.lead.groupBy({
        by: ['status'],
        where: { campaignId: id },
        _count: { status: true }
      })
    ]);

    // Otimização: Consulta ao DispatchHistory APENAS para os telefones da página atual (Zero N+1)
    const pagePhones = Array.from(new Set(leads.map(l => WhatsappManager.normalizeBrPhone(l.phone))));
    const historyRecords = pagePhones.length > 0
      ? await prisma.dispatchHistory.findMany({
          where: {
            workspaceId,
            phone: { in: pagePhones }
          },
          select: {
            phone: true,
            lastSentAt: true,
            sendCount: true,
            lastCampaignName: true
          }
        })
      : [];

    const historyMap = new Map<string, typeof historyRecords[0]>();
    for (const h of historyRecords) {
      historyMap.set(h.phone, h);
    }

    const commercialMap = await commercialForPhones(prisma, workspaceId, leads.map(lead => lead.phone));
    const leadsWithHistory = leads.map(lead => {
      const normalized = WhatsappManager.normalizeBrPhone(lead.phone);
      const hist = historyMap.get(normalized);
      return {
        ...lead,
        hasWebsite: temWebsiteValido(lead.website),
        commercial: commercialMap.get(commercialPhone(lead.phone) || '') || emptyCommercial(),
        historyInfo: hist ? {
          alreadySent: true,
          lastSentAt: hist.lastSentAt,
          sendCount: hist.sendCount,
          lastCampaignName: hist.lastCampaignName
        } : {
          alreadySent: false,
          lastSentAt: null,
          sendCount: 0,
          lastCampaignName: null
        }
      };
    });

    // Consolidação de KPIs com QUEUED explícito
    const countsMap: Record<string, number> = {};
    let totalAll = 0;
    for (const g of kpiGrouped) {
      countsMap[g.status] = g._count.status;
      totalAll += g._count.status;
    }

    const counts = {
      total: totalAll,
      pending: countsMap['PENDING'] || 0,
      queued: countsMap['QUEUED'] || 0,
      sending: countsMap['SENDING'] || 0,
      sent: countsMap['SENT'] || 0,
      delivered: countsMap['DELIVERED'] || 0,
      read: countsMap['READ'] || 0,
      replied: countsMap['REPLIED'] || 0,
      error: countsMap['ERROR'] || 0,
      ignored: countsMap['IGNORED'] || 0,
      optedOut: countsMap['OPTED_OUT'] || 0
    };

    res.json({
      campaign,
      leads: leadsWithHistory,
      pagination: {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.ceil(totalFiltered / limit) || 1
      },
      counts
    });
  } catch (error) {
    console.error('Erro ao buscar leads da campanha:', error);
    res.status(500).json({ error: 'Erro ao buscar leads da campanha.' });
  }
});

// Métricas reais da campanha (derivadas do banco + estimativa de conclusão)
router.get('/:id/stats', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  try {
    const campaign = await prisma.campaign.findFirst({ where: { id, workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });

    const grouped = await prisma.lead.groupBy({
      by: ['status'],
      where: { campaignId: id },
      _count: { status: true }
    });

    const counts: Record<string, number> = {
      PENDING: 0,
      QUEUED: 0,
      SENDING: 0,
      SENT: 0,
      DELIVERED: 0,
      READ: 0,
      REPLIED: 0,
      ERROR: 0,
      IGNORED: 0,
      OPTED_OUT: 0,
    };
    for (const g of grouped) counts[g.status] = g._count.status;

    const stats = computeCampaignStats(campaign, counts);
    res.json(stats);
  } catch (error) {
    console.error('Erro ao buscar estatísticas da campanha:', error);
    res.status(500).json({ error: 'Erro ao buscar estatísticas.' });
  }
});

// Saúde da fila para a campanha: estado dos jobs no Redis x leads no banco
router.get('/:id/queue-health', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  try {
    const campaign = await prisma.campaign.findFirst({ where: { id, workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });

    // Contagem global da fila
    const globalCounts = await messageQueue.getJobCounts('waiting', 'delayed', 'active', 'failed');

    // Contagem específica desta campanha nos jobs pendentes
    const pendingJobs = await messageQueue.getJobs(['waiting', 'delayed', 'active']);
    const campaignJobs = pendingJobs.filter((j: any) => j.data?.campaignId === id);

    // Leads QUEUED no banco que NÃO têm job correspondente na fila = órfãos
    const queuedLeads = await prisma.lead.count({
      where: { campaignId: id, status: 'QUEUED' }
    });
    const orphaned = Math.max(0, queuedLeads - campaignJobs.length);

    res.json({
      campaignId: id,
      queue: {
        campaignPendingJobs: campaignJobs.length,
        orphanedLeads: orphaned
      },
      globalQueue: {
        waiting: globalCounts.waiting || 0,
        delayed: globalCounts.delayed || 0,
        active: globalCounts.active || 0,
        failed: globalCounts.failed || 0
      }
    });
  } catch (error) {
    console.error('Erro ao buscar saúde da fila:', error);
    res.status(500).json({ error: 'Erro ao buscar saúde da fila.' });
  }
});


const reviewConfirmationSchema = z.object({
  token: z.string().min(20).max(2000),
  leadIds: z.array(z.string().min(1).max(100)).min(1).max(500),
}).strict();
const scheduleCampaignSchema = reviewConfirmationSchema.extend({
  scheduledAt: z.string().datetime(),
  scheduleTimezone: z.string().min(1).max(80),
  retryFailed: z.boolean().optional().default(false),
}).strict();
const updateCampaignScheduleSchema = z.object({
  scheduledAt: z.string().datetime(),
  scheduleTimezone: z.string().min(1).max(80),
}).strict();
router.post('/:id/send-review', requireActiveSubscription, async (req, res): Promise<any> => {
  if (req.body?.retryFailed !== undefined && typeof req.body.retryFailed !== 'boolean') return res.status(400).json({ error: 'Modo de revisão inválido.' });
  try { res.json(await createSendReview(prisma, req.params.id as string, req.user!.workspaceId, req.body?.retryFailed === true)); }
  catch (error) {
    if (error instanceof CampaignReviewError) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: 'Não foi possível preparar a revisão. Tente novamente.' });
  }
});

router.post('/:id/schedule', requireActiveSubscription, async (req, res): Promise<any> => {
  const body = scheduleCampaignSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Revise os contatos e informe uma data e hora válidas para o agendamento.' });
  try {
    const result = await scheduleCampaign(
      prisma, messageQueue, req.params.id as string, req.user!.workspaceId,
      new Date(body.data.scheduledAt), body.data.scheduleTimezone,
      { token: body.data.token, leadIds: body.data.leadIds },
      body.data.retryFailed,
    );
    return res.status(202).json(result);
  } catch (error) {
    if (error instanceof CampaignScheduleError || error instanceof CampaignReviewError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao agendar campanha:', error);
    return res.status(500).json({ error: 'Não foi possível agendar a campanha. Atualize a revisão e tente novamente.' });
  }
});

router.put('/:id/schedule', requireActiveSubscription, async (req, res): Promise<any> => {
  const body = updateCampaignScheduleSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Informe uma data e hora futuras válidas para o agendamento.' });
  try {
    const result = await rescheduleCampaign(
      prisma, messageQueue, req.params.id as string, req.user!.workspaceId,
      new Date(body.data.scheduledAt), body.data.scheduleTimezone,
    );
    return res.json(result);
  } catch (error) {
    if (error instanceof CampaignScheduleError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao alterar agendamento:', error);
    return res.status(500).json({ error: 'Não foi possível alterar o horário da campanha.' });
  }
});

router.delete('/:id/schedule', async (req, res): Promise<any> => {
  try {
    return res.json(await cancelScheduledCampaign(prisma, messageQueue, req.params.id as string, req.user!.workspaceId));
  } catch (error) {
    if (error instanceof CampaignScheduleError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao cancelar agendamento:', error);
    return res.status(500).json({ error: 'Não foi possível cancelar o agendamento.' });
  }
});

router.post(['/:id/start', '/:id/retry-failed'], requireActiveSubscription, async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  const review = reviewConfirmationSchema.safeParse(req.body);
  if (!review.success) return res.status(400).json({ error: 'Revise os destinatários e confirme as mensagens antes de iniciar.' });
  try {
    res.json(await startCampaign(prisma, messageQueue, id, workspaceId, req.path.endsWith('/retry-failed'), review.data));
  } catch (error) {
    if (error instanceof CampaignStartError || error instanceof CampaignReviewError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao iniciar campanha:', error);
    res.status(500).json({ error: 'Erro ao iniciar campanha.' });
  }
});

// Pausar campanha: remove TODOS os jobs pendentes da fila e devolve leads a PENDING
router.post('/:id/pause', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  try {
    const campaign = await prisma.campaign.findFirst({ where: { id, workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });

    if (campaign.status === 'SCHEDULED') {
      return res.json(await cancelScheduledCampaign(prisma, messageQueue, id, workspaceId));
    }

    const paused = await prisma.campaign.updateMany({ where: { id, status: { notIn: ['STARTING', 'PAUSING'] } }, data: { status: 'PAUSING' } });
    if (!paused.count) return res.status(409).json({ error: 'Aguarde a preparação da campanha antes de pausar.' });

    // Drena os jobs delayed/waiting desta campanha (pause real, instantâneo)
    let removedJobs = 0;
    try {
      const jobs = await messageQueue.getJobs(['delayed', 'waiting']);
      for (const job of jobs) {
        if (job.data?.campaignId === id) {
          await job.remove();
          removedJobs++;
        }
      }
    } catch (queueErr) {
      console.error('[PAUSE] Erro ao drenar jobs da fila:', queueErr);
    }

    // Leads QUEUED voltam a PENDING para serem retomados no próximo start
    const reverted = await prisma.lead.updateMany({
      where: { campaignId: id, status: 'QUEUED' },
      data: { status: 'PENDING' }
    });

    await prisma.campaign.updateMany({ where: { id, status: 'PAUSING' }, data: { status: 'PAUSED' } });
    console.log(`[PAUSE] Campanha ${id}: ${removedJobs} jobs removidos da fila, ${reverted.count} leads voltaram a PENDING.`);
    res.json({ message: 'Campanha pausada.', removedJobs, leadsReverted: reverted.count });
  } catch (error) {
    if (error instanceof CampaignScheduleError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao pausar campanha:', error);
    res.status(500).json({ error: 'Erro ao pausar campanha.' });
  }
});

// Excluir campanha
router.delete('/:id', async (req: Request, res: Response): Promise<any> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const workspaceId = (req as any).user.workspaceId;

  try {
    const campaign = await prisma.campaign.findFirst({ where: { id, workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });
    if (campaign.status === 'STARTING') return res.status(409).json({ error: 'Aguarde a preparação da campanha antes de excluir.' });

    // Remove jobs pendentes desta campanha antes de excluir (evita jobs órfãos)
    try {
      const jobs = await messageQueue.getJobs(['delayed', 'waiting']);
      for (const job of jobs) {
        if (job.data?.campaignId === id) await job.remove();
      }
    } catch (queueErr) {
      console.error('[DELETE] Erro ao drenar jobs da fila:', queueErr);
    }

    await prisma.campaign.delete({ where: { id } });
    res.json({ success: true, message: 'Campanha excluída com sucesso.' });
  } catch (error) {
    console.error('Erro ao excluir campanha:', error);
    res.status(500).json({ error: 'Erro ao excluir campanha.' });
  }
});

router.get('/:id/ai-estimate', async (req, res): Promise<any> => {
  try {
    const campaignId = req.params.id as string;
    const campaign = await prisma.campaign.findFirst({ where: { id: campaignId, workspaceId: req.user!.workspaceId } });
    if (!campaign) return res.status(404).json({ error: 'Campanha não encontrada.' });
    const eligibleCount = await prisma.lead.count({ where: { campaignId, status: 'PENDING', sendStartedAt: null } });
    res.json({ eligibleCount, batchCount: Math.min(eligibleCount, 200), maxCredits: Math.min(eligibleCount, 200), unitCost: 1 });
  } catch { res.status(500).json({ error: 'Não foi possível estimar o custo da geração.' }); }
});

// Geração em lote com IA para os leads da campanha
const aiBatchSchema = z.object({
  offerDescription: z.string().min(5, 'Informe o que você oferece (mínimo 5 caracteres)').max(1000, 'Descrição da oferta muito longa (máximo 1000 caracteres)'),
  toneStyle: z.enum(['CONSULTATIVE', 'FRIENDLY', 'DIRECT', 'SPECIAL_OFFER', 'URGENT_OFFER', 'CURIOSITY', 'VALUE']).optional(),
  leadIds: z.array(z.string()).max(200, 'Máximo de 200 leads por lote').optional(),
  maxCredits: z.number().int().min(0).max(200).optional(),
  idempotencyKey: z.string().max(128).optional(),
});

router.post('/:id/ai-generate', requireActiveSubscription, async (req: Request, res: Response): Promise<any> => {
  const campaignId = req.params.id as string;
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  const parsed = aiBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
  }

  const { offerDescription, toneStyle, leadIds, idempotencyKey, maxCredits } = parsed.data;

  try {
    const result = await AiCopyService.initiateBatchGeneration({
      userId,
      workspaceId,
      campaignId,
      offerDescription,
      toneStyle: toneStyle as AiToneStyle,
      leadIds,
      maxCredits,
      idempotencyKey,
    });
    res.status(202).json({ success: true, ...result });
  } catch (error: any) {
    if (error.statusCode === 409) {
      return res.status(409).json({ error: error.message, code: error.code === 'AI_ESTIMATE_CHANGED' ? error.code : 'IDEMPOTENCY_CONFLICT' });
    }
    if (error.code === 'AI_NOT_ALLOWED') {
      return res.status(403).json({ error: error.message, code: error.code });
    }
    if (error instanceof InsufficientCreditsError) {
      return res.status(402).json({ error: error.message, code: 'INSUFFICIENT_CREDITS' });
    }
    if (error instanceof WalletSuspendedError) {
      return res.status(403).json({ error: error.message, code: 'WALLET_SUSPENDED' });
    }
    console.error('[AI GENERATE ROUTE ERROR]', error);
    res.status(400).json({ error: error.message || 'Erro ao gerar abordagens com IA.' });
  }
});

// Consulta se há operação de IA em andamento na campanha
router.get('/:id/ai-operations/active', async (req: Request, res: Response): Promise<any> => {
  const campaignId = req.params.id as string;
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  try {
    const activeOp = await AiCopyService.getActiveCampaignOperation({ userId, workspaceId, campaignId });
    res.json({ activeOperation: activeOp || null });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Erro ao buscar operação ativa de IA.' });
  }
});

// Consulta status e progresso de uma operação específica de IA
router.get('/:id/ai-operations/:operationId', async (req: Request, res: Response): Promise<any> => {
  const campaignId = req.params.id as string;
  const operationId = req.params.operationId as string;
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  try {
    const op = await AiCopyService.getOperationStatus({ userId, workspaceId, campaignId, operationId });
    res.json(op);
  } catch (error: any) {
    res.status(404).json({ error: error.message || 'Operação de IA não encontrada.' });
  }
});

// Regeneração de mensagem para lead individual
const singleLeadAiSchema = z.object({
  purpose: z.literal('FOLLOW_UP').optional(),
  offerDescription: z.string().min(5, 'Informe a proposta com no mínimo 5 caracteres').max(1000, 'Proposta muito longa (máximo 1000 caracteres)').optional(),
  toneStyle: z.enum(['CONSULTATIVE', 'FRIENDLY', 'DIRECT', 'SPECIAL_OFFER', 'URGENT_OFFER', 'CURIOSITY', 'VALUE']).optional(),
  idempotencyKey: z.string().max(128).optional(),
});

router.post('/:id/leads/:leadId/ai-regenerate', requireActiveSubscription, async (req: Request, res: Response): Promise<any> => {
  const campaignId = req.params.id as string;
  const leadId = req.params.leadId as string;
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  const parsed = singleLeadAiSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
  }

  const { offerDescription, toneStyle, idempotencyKey, purpose } = parsed.data;

  try {
    const result = purpose === 'FOLLOW_UP'
      ? await AiFollowupService.suggest({ userId, workspaceId, campaignId, leadId, instruction: offerDescription || '', idempotencyKey: idempotencyKey || '' })
      : await AiCopyService.regenerateSingleLead({
      userId,
      workspaceId,
      campaignId,
      leadId,
      offerDescription,
      toneStyle: toneStyle as AiToneStyle,
      idempotencyKey,
    });
    res.json({ success: true, ...result });
  } catch (error: any) {
    if (purpose === 'FOLLOW_UP' && [400, 403, 404, 422, 503].includes(error.statusCode)) return res.status(error.statusCode).json({ error: error.message });
    if (error.statusCode === 409) {
      return res.status(409).json({ error: error.message, code: error.code === 'AI_ESTIMATE_CHANGED' ? error.code : 'IDEMPOTENCY_CONFLICT' });
    }
    if (error.code === 'AI_NOT_ALLOWED') {
      return res.status(403).json({ error: error.message, code: error.code });
    }
    if (error instanceof InsufficientCreditsError) {
      return res.status(402).json({ error: error.message, code: 'INSUFFICIENT_CREDITS' });
    }
    if (error instanceof WalletSuspendedError) {
      return res.status(403).json({ error: error.message, code: 'WALLET_SUSPENDED' });
    }
    console.error('[AI REGENERATE ROUTE ERROR]', error);
    res.status(400).json({ error: error.message || 'Erro ao regenerar abordagem com IA.' });
  }
});

// Edição manual de mensagem do lead
const updateLeadMessageSchema = z.object({
  messageContent: z.string().min(1, 'Conteúdo da mensagem não pode ser vazio.').max(2000, 'Conteúdo excede limite de 2000 caracteres.'),
});

router.put('/:id/leads/:leadId/message', async (req: Request, res: Response): Promise<any> => {
  const campaignId = req.params.id as string;
  const leadId = req.params.leadId as string;
  const userId = req.user!.userId;
  const workspaceId = req.user!.workspaceId;

  const parsed = updateLeadMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Conteúdo da mensagem inválido.' });
  }

  const { messageContent } = parsed.data;

  try {
    const lead = await AiCopyService.updateLeadMessage({
      userId,
      workspaceId,
      campaignId,
      leadId,
      messageContent,
    });
    res.json({ success: true, leadId: lead?.id, messageContent: lead?.messageContent });
  } catch (error: any) {
    console.error('[UPDATE LEAD MESSAGE ERROR]', error);
    res.status(400).json({ error: error.message || 'Erro ao atualizar mensagem do lead.' });
  }
});

export default router;
