// Sentry precisa ser o PRIMEIRO import para instrumentar tudo corretamente
import { Sentry } from './lib/sentry';
import profileRoutes from './routes/profile';
import accountRoutes from './routes/account';
import templatesRoutes from './routes/templates';
import { AiFollowupService } from './services/AiFollowupService';
import express from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import crypto from 'crypto';
import { ENV } from './config/env';
import { prisma } from './lib/prisma';
import { connection as redisConnection } from './services/queue';

process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught Exception:', err);
  Sentry.captureException(err);
});
process.on('unhandledRejection', (reason: any) => {
  const msg = reason?.message || String(reason);
  if (
    msg.includes('detached Frame') ||
    msg.includes('Target closed') ||
    msg.includes('Session closed') ||
    msg.includes('Execution context was destroyed')
  ) {
    console.warn('[PUPPETEER TOLERANCE] Frame transitório/sessão fechada:', msg);
    return;
  }
  console.error('[FATAL] Unhandled Rejection:', reason);
  Sentry.captureException(reason);
});

import authRoutes from './routes/auth';
import whatsappRoutes from './routes/whatsapp';
import campaignsRoutes from './routes/campaigns';
import historyRoutes from './routes/history';
import webhooksRoutes from './routes/webhooks';
import cronRoutes from './routes/cron';
import contactsRoutes from './routes/contacts';
import adminRoutes from './routes/admin';
import searchRoutes from './routes/search';
import integrationRoutes from './routes/integrations';
import analyticsRoutes from './routes/analytics';
import { purgeOldAnalytics } from './services/analytics/AnalyticsIngest';
import { campaignWorker, recoverOrphanedLeads, backfillDispatchHistory } from './services/CampaignRunner';
import { recoverInboxReplies } from './services/WhatsappInboxWorker';
import { recoverScheduledCampaigns } from './services/CampaignScheduleService';
import { messageQueue, queueEvents, aiGenerationQueue, aiGenerationQueueEvents } from './services/queue';
import { WhatsappManager } from './services/WhatsappManager';
import { startCompanySearchWorker, companySearchWorker } from './workers/companySearchWorker';
import { startAiGenerationWorker, aiGenerationWorker } from './workers/aiGenerationWorker';
import { AiCopyService } from './services/AiCopyService';
import { autoMigrateDaviToProIfRenewed } from './services/SubscriptionManager';

const app = express();

// Trust proxy configurado para 1 (único Nginx confiável à frente da aplicação)
app.set('trust proxy', 1);

// Headers de segurança com Helmet
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// Injeção de requestId único por requisição
app.use((req, res, next) => {
  const requestId = req.headers['x-request-id'] ? String(req.headers['x-request-id']) : crypto.randomUUID();
  (req as any).id = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
});

// Configuração estrita de CORS baseada em ENV
const allowedOrigins = ENV.CORS_ORIGIN.split(',').map(o => o.trim());
app.use(cors({
  origin: (origin, callback) => {
    // Permite chamadas sem origin (como curl, postman, healthcheck interno) ou se estiver na lista
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      // Recusa silenciosamente (sem headers CORS) em vez de lançar erro 500 sem tratamento
      console.warn(`[CORS] Origem bloqueada: ${origin}`);
      callback(null, false);
    }
  },
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));

app.use('/uploads/avatars', express.static(path.resolve(process.cwd(), 'uploads', 'avatars'), {
  dotfiles: 'deny',
  index: false,
  maxAge: '7d',
  immutable: true,
}));

app.use('/api/auth', authRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/campaigns', campaignsRoutes);
app.use('/api/history', historyRoutes);
app.use('/api/webhooks', webhooksRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/integrations', integrationRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/account', accountRoutes);
app.use('/api/templates', templatesRoutes);
app.use('/api/analytics', analyticsRoutes);

// Health check — Liveness probe (processo está vivo e respondendo)
app.get('/api/health/live', (req, res) => {
  const mem = process.memoryUsage();
  res.status(200).json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    memory: {
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    }
  });
});

// Health check — Readiness probe (dependências essenciais disponíveis: PostgreSQL SELECT 1, Redis PING, Worker Heartbeat)
const handleReadinessCheck = async (req: express.Request, res: express.Response) => {
  const startTime = Date.now();
  let dbStatus = 'ok';
  let redisStatus = 'ok';
  let workerStatus = 'ok';

  // 1. PostgreSQL (SELECT 1 leve sem escrita)
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (err: any) {
    dbStatus = `error: ${err.message}`;
  }

  // 2. Redis PING e Heartbeat do Worker
  try {
    await redisConnection.ping();
    const lastHeartbeat = await redisConnection.get('worker:heartbeat');
    if (lastHeartbeat) {
      const ageMs = Date.now() - parseInt(lastHeartbeat, 10);
      if (ageMs > 60000) {
        workerStatus = `degraded: sem heartbeat há ${Math.round(ageMs / 1000)}s`;
      }
    } else {
      if (process.uptime() > 60) {
        workerStatus = 'degraded: nenhum heartbeat reportado';
      } else {
        workerStatus = 'initializing';
      }
    }
  } catch (err: any) {
    redisStatus = `error: ${err.message}`;
    workerStatus = 'unknown: redis indisponível';
  }

  const responseTimeMs = Date.now() - startTime;
  const mem = process.memoryUsage();
  const isHealthy = dbStatus === 'ok' && redisStatus === 'ok';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    responseTimeMs,
    memory: {
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    },
    services: {
      database: dbStatus,
      redis: redisStatus,
      worker: workerStatus,
    }
  });
};

app.get('/api/health/ready', handleReadinessCheck);
app.get('/api/health', handleReadinessCheck);

// Error handler do Sentry (depois das rotas, antes de qualquer handler customizado)
Sentry.setupExpressErrorHandler(app);

// Handler global de erros sanitizado
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  const requestId = (req as any).id || crypto.randomUUID();
  const status = typeof err.status === 'number'
    ? err.status
    : (typeof err.statusCode === 'number' ? err.statusCode : 500);

  // Preserva erros esperados da aplicação (400, 401, 403, 404, 409, 422, 429)
  if (status >= 400 && status < 500) {
    return res.status(status).json({
      error: err.message || 'Requisição inválida.',
      ...(err.code ? { code: err.code } : {}),
      requestId
    });
  }

  // Erros não esperados (500): log completo no servidor e Sentry, resposta sanitizada ao cliente
  console.error(`[INTERNAL SERVER ERROR] [${requestId}]`, err);
  Sentry.captureException(err, { extra: { requestId, path: req.path, method: req.method } });

  return res.status(500).json({
    error: 'Ocorreu um erro interno. Tente novamente mais tarde.',
    requestId
  });
});

const server = app.listen(ENV.PORT, async () => {
  console.log(`🚀 SaaS Bot Server running on port ${ENV.PORT} [${ENV.NODE_ENV}]`);
  // Restaura sessões ativas do WhatsApp em background
  WhatsappManager.restoreConnectedSessions();
  // Watchdog: restaura sessões que ficaram órfãs (Chromium crashado, etc.)
  WhatsappManager.startWatchdog(60000);
  // Recupera leads QUEUED sem job na fila (após reinício do servidor/Redis)
  await recoverOrphanedLeads();
  // A tabela Campaign é a fonte de verdade; reconstitui o job de início agendado.
  await recoverScheduledCampaigns(prisma, messageQueue);
  await recoverInboxReplies().catch(() => console.error('[WHATSAPP INBOX] Falha ao recuperar respostas pendentes.'));
  campaignWorker.run().catch(err => {
    console.error('[WORKER] Consumo da fila interrompido:', err);
    Sentry.captureException(err);
  });
  // Inicializa worker de busca durável de empresas via BullMQ
  startCompanySearchWorker();
  // Inicializa worker de geração durável de mensagens por IA via BullMQ
  startAiGenerationWorker();
  // Recupera operações de IA que ficaram pendentes/interrompidas sem job ativo
  await AiCopyService.recoverOrphanedAiOperations();
  await AiFollowupService.recoverInterrupted();
  // Consolida e sincroniza histórico permanente com leads SENT antigos
  backfillDispatchHistory();
  // Migração e ativação automática do Davi para o Plano PRO se renovado
  await autoMigrateDaviToProIfRenewed();
});

// Limpa reservas de sugestões interrompidas sem iniciar nova chamada ao provedor.
let recoveringFollowups = false;
const followupRecoveryTimer = setInterval(async () => {
  if (recoveringFollowups) return;
  recoveringFollowups = true;
  try { await AiFollowupService.recoverInterrupted(); }
  catch (error) { Sentry.captureException(error); }
  finally { recoveringFollowups = false; }
}, 60_000);
followupRecoveryTimer.unref();

let recoveringScheduledCampaigns = false;
const scheduledCampaignRecoveryTimer = setInterval(async () => {
  if (recoveringScheduledCampaigns) return;
  recoveringScheduledCampaigns = true;
  try { await recoverScheduledCampaigns(prisma, messageQueue); }
  catch (error) { Sentry.captureException(error); }
  finally { recoveringScheduledCampaigns = false; }
}, 30_000);
scheduledCampaignRecoveryTimer.unref();

// Retenção do analytics do site: apaga dados brutos com mais de 13 meses, uma vez por dia.
const purgeAnalytics = () => purgeOldAnalytics(prisma).catch(error => Sentry.captureException(error));
const analyticsPurgeTimer = setInterval(purgeAnalytics, 24 * 3600 * 1000);
analyticsPurgeTimer.unref();
setTimeout(purgeAnalytics, 60_000).unref();

// ── Graceful shutdown ─────────────────────────────────────────────
// Fecha tudo na ordem correta para não corromper a sessão do WhatsApp
// (lock do Chromium) nem deixar jobs do BullMQ em estado inconsistente.
let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(followupRecoveryTimer);
  clearInterval(scheduledCampaignRecoveryTimer);
  clearInterval(analyticsPurgeTimer);
  console.log(`[SHUTDOWN] Recebido ${signal}. Encerrando com segurança...`);

  const forceExit = setTimeout(() => {
    console.error('[SHUTDOWN] Timeout de 20s atingido, forçando saída.');
    process.exit(1);
  }, 20000);
  forceExit.unref();

  try {
    server.close();
    await campaignWorker.close();
    if (companySearchWorker) await companySearchWorker.close();
    if (aiGenerationWorker) await aiGenerationWorker.close();
    await messageQueue.close();
    await queueEvents.close();
    await aiGenerationQueue.close();
    await aiGenerationQueueEvents.close();
    await WhatsappManager.destroyAll();
    await redisConnection.quit();
    await prisma.$disconnect();
    console.log('[SHUTDOWN] Encerrado com sucesso.');
    process.exit(0);
  } catch (err) {
    console.error('[SHUTDOWN] Erro durante encerramento:', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
