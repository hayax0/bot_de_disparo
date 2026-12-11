import { ApifyCredentialService, IntegrationError } from './ApifyCredentialService';
import { temWebsiteValido } from './ProposalEngine';
import { createHash, randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { ENV } from '../config/env';
import { CreditWalletService } from './CreditWalletService';
import { ContactPolicyService } from './ContactPolicyService';
import { companySearchQueue } from './queue';

export interface RawPlaceItem {
  placeId?: string | null;
  title?: string;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  category?: string | null;
  totalScore?: number | null;
  reviewsCount?: number | null;
  latitude?: number | null;
  longitude?: number | null;
}

const BRAZIL_STATE_CODES = new Set('ac al ap am ba ce df es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc sp se to'.split(' '));
const BRAZIL_STATE_NAMES: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapá: 'AP', amazonas: 'AM', bahia: 'BA', ceará: 'CE',
  'distrito federal': 'DF', 'espírito santo': 'ES', goiás: 'GO', maranhão: 'MA',
  'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', pará: 'PA',
  paraíba: 'PB', paraná: 'PR', pernambuco: 'PE', piauí: 'PI', 'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondônia: 'RO', roraima: 'RR',
  'santa catarina': 'SC', 'são paulo': 'SP', sergipe: 'SE', tocantins: 'TO'
};

function normalizeGeoText(value: string | null | undefined): string {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function stripStateSuffix(value: string): string {
  const normalized = normalizeGeoText(value).replace(/^state of /, '');
  return normalized.replace(/\s+(?:ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to|brasil|brazil)$/, '').trim();
}

function searchLocationParts(location: string): { city: string; neighborhood: string | null; state: string | null } {
  const parts = location.split(',').map(part => part.trim()).filter(Boolean);
  let state: string | null = null;
  if (parts.length && ['brasil', 'brazil'].includes(normalizeGeoText(parts.at(-1)))) {
    parts.pop();
  }

  const last = parts.at(-1) || '';
  if (/^[a-z]{2}$/i.test(last) && BRAZIL_STATE_CODES.has(last.toLowerCase())) {
    // Em "Cidade, UF", remova o UF antes de escolher a cidade.
    state = last.toUpperCase();
    parts.pop();
  } else {
    const stateSuffix = last.match(/(?:^|\s*[-/]\s*)([a-z]{2})$/i);
    if (stateSuffix && BRAZIL_STATE_CODES.has(stateSuffix[1].toLowerCase())) {
      state = stateSuffix[1].toUpperCase();
      const cityWithoutState = last.replace(/\s*[-/]\s*[a-z]{2}$/i, '').trim();
      if (cityWithoutState) parts[parts.length - 1] = cityWithoutState;
      else parts.pop();
    }
  }

  const city = parts.pop() || location.trim();
  return { city, neighborhood: parts.length ? parts.join(', ') : null, state };
}

function addressParts(address: string | null | undefined): string[] {
  return (address || '').split(',').map(part => part.trim()).filter(Boolean);
}

function stateCodeFromText(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = normalizeGeoText(value).replace(/^state of /, '');
  for (const [name, code] of Object.entries(BRAZIL_STATE_NAMES)) {
    if (normalized === normalizeGeoText(name)) return code;
  }
  const match = normalized.match(/(?:^|\s)([a-z]{2})$/i);
  const code = match?.[1]?.toLowerCase();
  return code && BRAZIL_STATE_CODES.has(code) ? code.toUpperCase() : null;
}

export function matchesRequestedLocation(place: Pick<RawPlaceItem, 'city' | 'state' | 'address' | 'neighborhood'>, location: string): { matches: boolean; reason?: 'LOCATION_MISMATCH' | 'LOCATION_UNVERIFIED'; city?: string } {
  const target = searchLocationParts(location);
  const candidates = [place.city, ...addressParts(place.address)].filter((value): value is string => Boolean(value));
  const cityMatch = candidates.find(value => stripStateSuffix(value) === normalizeGeoText(target.city));
  if (place.city && !cityMatch && stripStateSuffix(place.city) !== normalizeGeoText(target.city)) {
    return { matches: false, reason: 'LOCATION_MISMATCH' };
  }
  if (!cityMatch) {
    return { matches: false, reason: candidates.length ? 'LOCATION_MISMATCH' : 'LOCATION_UNVERIFIED' };
  }

  if (target.state) {
    const reportedState = place.state || candidates.map(stateCodeFromText).find(Boolean) || null;
    if (!reportedState) return { matches: false, reason: 'LOCATION_UNVERIFIED' };
    const stateCode = stateCodeFromText(reportedState) || reportedState.toUpperCase();
    if (stateCode !== target.state) return { matches: false, reason: 'LOCATION_MISMATCH' };
  }

  if (target.neighborhood) {
    const neighborhoodCandidates = [place.neighborhood, ...addressParts(place.address)].filter((value): value is string => Boolean(value));
    if (!neighborhoodCandidates.some(value => normalizeGeoText(value) === normalizeGeoText(target.neighborhood))) {
      return { matches: false, reason: 'LOCATION_MISMATCH' };
    }
  }

  return { matches: true, city: place.city?.trim() || target.city };
}

function readCoordinate(...values: unknown[]): number | null {
  for (const value of values) {
    const coordinate = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
    if (Number.isFinite(coordinate)) return coordinate;
  }
  return null;
}

function rawPlaceFromProvider(item: any, segment: string): RawPlaceItem {
  return {
    placeId: item.placeId || item.googlePlaceId || item.cid || null,
    title: item.title || item.name || '',
    phone: item.phoneUnformatted || item.phone || null,
    website: item.website || null,
    address: item.address || item.street || null,
    neighborhood: item.neighborhood || null,
    city: item.city || null,
    state: item.state || item.stateCode || (stateCodeFromText(item.region) ? item.region : null),
    category: item.categoryName || segment,
    totalScore: item.totalScore || item.rating || null,
    reviewsCount: item.reviewsCount || null,
    latitude: readCoordinate(item.location?.lat, item.location?.latitude, item.gpsCoordinates?.latitude, item.coordinates?.lat, item.latitude, item.lat),
    longitude: readCoordinate(item.location?.lng, item.location?.lon, item.location?.longitude, item.gpsCoordinates?.longitude, item.coordinates?.lng, item.longitude, item.lon, item.lng)
  };
}

function providerKey(place: RawPlaceItem): string {
  const identity = place.placeId?.trim()
    || [normalizeGeoText(place.title), normalizeGeoText(place.address), normalizeGeoText(place.phone), place.latitude ?? '', place.longitude ?? ''].join('|');
  return createHash('sha256').update(identity).digest('hex');
}

export type WebsiteFilter = 'ALL' | 'WITH_WEBSITE' | 'WITHOUT_WEBSITE';

/** Não inventa nono dígito: apenas celulares atuais com DDD e DDI opcional. */
export function normalizeSearchMobilePhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (phone.trim().startsWith('+') && !digits.startsWith('55')) return null;
  const normalized = digits.length === 11 ? `55${digits}` : digits;
  return isValidBrazilianMobilePhone(normalized) ? normalized : null;
}

export function matchesWebsiteFilter(website: string | null | undefined, filter: WebsiteFilter): boolean {
  const hasWebsite = temWebsiteValido(sanitizeCompanyWebsite(website));
  return filter === 'ALL' || (filter === 'WITH_WEBSITE' ? hasWebsite : !hasWebsite);
}

/** Projeção pública: descartes de site ficam na auditoria, nunca na lista entregue. */
export function visibleCompanySearchResults<T extends { phone: string | null; website?: string | null; discardReason?: string | null }>(results: T[], filter: WebsiteFilter = 'ALL'): T[] {
  return results.filter(result => !['WEBSITE_FILTER', 'LOCATION_MISMATCH', 'LOCATION_UNVERIFIED', 'PROCESSING'].includes(result.discardReason || '')
    && result.phone && normalizeSearchMobilePhone(result.phone)
    && matchesWebsiteFilter(result.website, filter));
}

/**
 * Validador estrito de número celular brasileiro.
 * Exige DDI 55 + DDD brasileiro válido + nono dígito 9 + 8 dígitos do assinante.
 * Números fixos (8 dígitos ou iniciando com 2, 3, 4 ou 5) retornam false.
 */
export function isValidBrazilianMobilePhone(phone: string): boolean {
  if (!phone) return false;
  const digits = phone.replace(/\D/g, '');
  return /^55(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])9[0-9]{8}$/.test(digits);
}

/**
 * Sanitiza URL de website de empresa.
 * Remove URLs do Google Maps (para não classificar empresas sem site como "com site").
 */
export function sanitizeCompanyWebsite(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('google.com/maps') ||
    lower.includes('maps.google.') ||
    lower.includes('goo.gl/maps') ||
    lower.includes('google.com.br/maps') ||
    lower.includes('maps.app.goo.gl')
  ) {
    return null;
  }

  if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
    return `https://${trimmed}`;
  }

  return trimmed;
}

// Provedor injetável exclusivamente para testes automatizados unitários
let testPlacesProvider: ((segment: string, location: string, count: number) => Promise<RawPlaceItem[]>) | null = null;

export function setTestPlacesProvider(fn: ((segment: string, location: string, count: number) => Promise<RawPlaceItem[]>) | null) {
  testPlacesProvider = fn;
}

export class SearchQuotaError extends Error {
  constructor(public used: number, public limit: number) {
    super(`Você já utilizou as ${limit} buscas gratuitas desta conta.`);
    this.name = 'SearchQuotaError';
  }
}

export class CompanySearchService {
  /** Todas as buscas novas usam a conta pessoal. Nenhuma reserva de créditos de IA. */
  static async initiateSearch(params: {
    userId: string; workspaceId: string; segment: string; location: string;
    requestedCount: number; websiteFilter?: WebsiteFilter; targetCampaignId?: string | undefined; idempotencyKey?: string | undefined; freeSearchLimit?: number;
  }) {
    const { userId, workspaceId, targetCampaignId } = params;
    const segment = params.segment.trim();
    const location = params.location.trim();
    const count = params.requestedCount;
    const websiteFilter = params.websiteFilter ?? 'ALL';
    if (!['ALL', 'WITH_WEBSITE', 'WITHOUT_WEBSITE'].includes(websiteFilter)) throw new IntegrationError('Filtro de site inválido.');
    if (segment.length < 2 || location.length < 2 || !Number.isInteger(count) || count < 5 || count > 200) {
      throw new IntegrationError('Informe segmento, localização e quantidade entre 5 e 200.');
    }
    const key = params.idempotencyKey || `search_${randomUUID()}`;
    const search = await prisma.$transaction(async tx => {
      // Mesma trava usada ao trocar/remover chave: impede troca de conta durante uma execução.
      await ApifyCredentialService.lock(tx, userId);
      if (!await tx.workspace.findFirst({ where: { id: workspaceId, userId } })) throw new IntegrationError('Workspace não autorizado.', 403);
      if (targetCampaignId && !await tx.campaign.findFirst({ where: { id: targetCampaignId, workspaceId } })) throw new IntegrationError('Campanha não autorizada.', 403);
      const existing = await tx.companySearch.findUnique({ where: { idempotencyKey: key }, include: { results: true } });
      if (existing) {
        if (existing.userId !== userId || existing.workspaceId !== workspaceId || existing.segment !== segment || existing.location !== location || existing.requestedCount !== count || (existing.websiteFilter ?? 'ALL') !== websiteFilter || (existing.targetCampaignId || null) !== (targetCampaignId || null)) {
          throw new IntegrationError('Chave de idempotência já utilizada com outros parâmetros.', 409);
        }
        return existing;
      }
      if (params.freeSearchLimit !== undefined) {
        // A cota limita buscas iniciadas, não apenas as concluídas; cancelar não devolve uma busca já aberta.
        const used = await tx.companySearch.count({ where: { userId } });
        if (used >= params.freeSearchLimit) throw new SearchQuotaError(used, params.freeSearchLimit);
      }
      const credential = await tx.apifyCredential.findUnique({ where: { userId }, select: { userId: true } });
      if (!credential) throw new IntegrationError('Conecte sua conta Apify antes de buscar empresas.');
      return tx.companySearch.create({ data: {
        userId, workspaceId, segment, location, query: `${segment} em ${location}`,
        requestedCount: count, websiteFilter, targetCampaignId: targetCampaignId || null,
        idempotencyKey: key, billingMode: 'PERSONAL_APIFY', creditsReserved: 0, creditsConsumed: 0,
      } });
    });
    if (search.status !== 'PENDING') return search;
    // Busca anterior ao modelo pessoal não é reiniciada com outra conta/provedor.
    if (search.billingMode !== 'PERSONAL_APIFY') return search;
    // BullMQ mantém jobId estável. Se Redis falhar, repetir a requisição recupera o PENDING.
    await companySearchQueue.add('execute-company-search', { searchId: search.id }, {
      jobId: `search_${search.id}`, attempts: 2,
      backoff: { type: 'exponential', delay: 10000 }, removeOnComplete: true, removeOnFail: false,
    });
    return search;
  }

  /** Compatibilidade contábil para testes de buscas históricas. Não expor em rotas novas. */
  /**
   * Inicia uma busca de empresas com validação prévia de campanha,
   * reserva atômica de créditos e agendamento durável.
   */
  static async initiateLegacySearch(params: {
    userId: string;
    workspaceId: string;
    segment: string;
    location: string;
    requestedCount: number;
    targetCampaignId?: string | undefined;
    idempotencyKey?: string | undefined;
  }) {
    const { userId, workspaceId, segment, location, requestedCount, targetCampaignId, idempotencyKey } = params;

    const cleanSegment = (segment || '').trim();
    const cleanLocation = (location || '').trim();

    if (cleanSegment.length < 2) {
      throw new Error('O segmento ou nicho da busca deve ter ao menos 2 caracteres.');
    }
    if (cleanLocation.length < 2) {
      throw new Error('A localização (cidade/bairro) deve ter ao menos 2 caracteres.');
    }

    const count = Math.min(200, Math.max(5, Math.floor(requestedCount || 20)));

    // 1. Validação de isolamento: se houver campanha alvo, valida ownership ANTES de qualquer cobrança
    if (targetCampaignId) {
      const campaign = await prisma.campaign.findFirst({
        where: { id: targetCampaignId, workspaceId }
      });
      if (!campaign) {
        throw new Error('A campanha de destino informada não existe ou não pertence a este workspace.');
      }
    }

    // 2. Idempotência estrita: se a chave já existe, valida payload completo e recupera fila se necessário
    const finalIdempotencyKey = idempotencyKey || `search_${workspaceId}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    if (idempotencyKey) {
      const existingSearch = await prisma.companySearch.findUnique({
        where: { idempotencyKey: finalIdempotencyKey },
        include: { results: true }
      });

      if (existingSearch) {
        const isSameTargetCampaign = (existingSearch.targetCampaignId || null) === (targetCampaignId || null);
        if (
          existingSearch.workspaceId !== workspaceId ||
          existingSearch.segment !== cleanSegment ||
          existingSearch.location !== cleanLocation ||
          existingSearch.requestedCount !== count ||
          !isSameTargetCampaign
        ) {
          throw new Error('Chave de idempotência já utilizada com parâmetros de busca diferentes.');
        }

        // Se a busca já terminou (COMPLETED, FAILED, CANCELED), não recupera reserva nem re-enfileira
        if (existingSearch.status !== 'PENDING') {
          return existingSearch;
        }

        // Recuperação atômica limitada ao estado PENDING com lock consultivo e chave determinística (Item 2)
        let recoveredReservationId: string | null = null;
        let recoveredReservationAmount: number | null = null;
        let claimedForProcessing = false;
        let searchToProcess: any = existingSearch;

        await prisma.$transaction(async (tx) => {
          // Serializa recuperações simultâneas da mesma busca através de advisory lock
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`search_recovery:${existingSearch.id}`}))`;

          const freshSearch = await tx.companySearch.findUnique({
            where: { id: existingSearch.id }
          });

          if (!freshSearch || freshSearch.status !== 'PENDING') {
            searchToProcess = freshSearch || existingSearch;
            return;
          }

          let currentRes = freshSearch.reservationId
            ? await tx.creditReservation.findUnique({ where: { id: freshSearch.reservationId } })
            : null;

          // Se a reserva vinculada não existir ou estiver RELEASED, aloca com geração determinística e persistida
          if (!currentRes || currentRes.status === 'RELEASED') {
            console.log(`[COMPANY SEARCH RECOVERY] Recuperando reserva para busca pendente ${freshSearch.id}...`);

            // Garantir geração persistida e determinística por tentativa de recuperação sob o bloqueio da busca
            const previousRecoveries = await tx.creditReservation.findMany({
              where: {
                OR: [
                  { sourceId: freshSearch.id },
                  { idempotencyKey: { startsWith: `recovery_search_${freshSearch.id}` } }
                ]
              }
            });
            const generation = previousRecoveries.length + 1;
            const deterministicKey = `recovery_search_${freshSearch.id}_gen_${generation}`;

            const recovered = await CreditWalletService.reserveCredits({
              userId,
              amount: count,
              idempotencyKey: deterministicKey,
              sourceType: 'COMPANY_SEARCH',
              sourceId: freshSearch.id,
              description: `Recuperação de reserva (geração ${generation}) para busca de empresas: ${cleanSegment} em ${cleanLocation}`
            }, tx);

            recoveredReservationId = recovered.reservationId;
            recoveredReservationAmount = recovered.reservedAmount;
            recoveredReservationId = recovered.reservationId;
          }

          // O lock sozinho não evita que a próxima chamada também processe a busca
          // depois que a transação termina. Marcar PROCESSING dentro da transação
          // garante um único dono da recuperação e evita gravar os mesmos resultados duas vezes.
          searchToProcess = await tx.companySearch.update({
            where: { id: freshSearch.id },
            data: {
              status: 'PROCESSING',
              ...(recoveredReservationId ? {
                reservationId: recoveredReservationId,
                creditsReserved: recoveredReservationAmount ?? freshSearch.creditsReserved
              } : {})
            },
            include: { results: true }
          });
          claimedForProcessing = true;
        }, { timeout: 15000 });

        if (['COMPLETED', 'FAILED', 'CANCELED'].includes(searchToProcess.status)) {
          return searchToProcess;
        }

        // Enfileiramento coerente com proteção contra falha de fila
        const isTest = process.env.NODE_ENV === 'test';
        if (!isTest) {
          try {
            const existingJob = typeof companySearchQueue.getJob === 'function'
              ? await companySearchQueue.getJob(`search_${searchToProcess.id}`)
              : null;
            if (!existingJob) {
              console.log(`[COMPANY SEARCH RE-ENQUEUE] Re-enfileirando busca órfã ${searchToProcess.id}...`);
              await companySearchQueue.add(
                'execute-company-search',
                { searchId: searchToProcess.id },
                {
                  jobId: `search_${searchToProcess.id}`,
                  attempts: 2,
                  backoff: { type: 'exponential', delay: 10000 },
                  removeOnComplete: true,
                  removeOnFail: false
                }
              );
            }
          } catch (qErr: any) {
            console.warn('[COMPANY SEARCH RE-ENQUEUE WARNING]', qErr?.message);
            // Se falhou ao enfileirar, cancela a reserva recuperada para não abandonar saldo
            if (recoveredReservationId) {
              await CreditWalletService.releaseReservation({
                reservationId: recoveredReservationId,
                reason: 'Falha ao re-enfileirar busca durante recuperação'
              }).catch(() => {});
            }
            if (claimedForProcessing) {
              await prisma.companySearch.update({
                where: { id: searchToProcess.id },
                data: { status: 'PENDING' }
              }).catch(() => {});
            }
            throw qErr;
          }
        } else {
          // Em testes automatizados, só quem marcou PROCESSING executa o job.
          // Chamadas concorrentes aguardam a mesma busca terminar em vez de duplicar gravações.
          if (claimedForProcessing) {
            await this.processSearchJob(searchToProcess.id, { isLastAttempt: true });
          } else {
            for (let attempt = 0; attempt < 400; attempt += 1) {
              const latest = await prisma.companySearch.findUnique({
                where: { id: searchToProcess.id },
                include: { results: true }
              });
              if (!latest || !['PENDING', 'PROCESSING'].includes(latest.status)) return latest;
              await new Promise(resolve => setTimeout(resolve, 25));
            }
          }
          return await prisma.companySearch.findUnique({
            where: { id: searchToProcess.id },
            include: { results: true }
          });
        }

        return searchToProcess;
      }
    }

    // 3. Reserva atômica dos créditos correspondentes
    let reservation: any;
    try {
      reservation = await CreditWalletService.reserveCredits({
        userId,
        amount: count,
        idempotencyKey: finalIdempotencyKey,
        sourceType: 'COMPANY_SEARCH',
        description: `Busca de empresas: ${cleanSegment} em ${cleanLocation} (até ${count} contatos)`
      });
    } catch (err) {
      throw err;
    }

    // 4. Persistência do registro de busca e enfileiramento com tratamento contra conflito concorrente (Item 3)
    try {
      const searchRecord = await prisma.companySearch.create({
        data: {
          workspaceId,
          userId,
          idempotencyKey: finalIdempotencyKey,
          targetCampaignId: targetCampaignId || null,
          reservationId: reservation.reservationId,
          query: `${cleanSegment} em ${cleanLocation}`,
          segment: cleanSegment,
          location: cleanLocation,
          requestedCount: count,
          creditsReserved: reservation.reservedAmount,
          status: 'PENDING'
        }
      });

      const isTest = process.env.NODE_ENV === 'test';
      if (!isTest) {
        await companySearchQueue.add(
          'execute-company-search',
          { searchId: searchRecord.id },
          {
            jobId: `search_${searchRecord.id}`,
            attempts: 2,
            backoff: { type: 'exponential', delay: 10000 },
            removeOnComplete: true,
            removeOnFail: false
          }
        );
      } else {
        // Em testes automatizados, processa imediatamente de forma síncrona
        await this.processSearchJob(searchRecord.id, { isLastAttempt: true });
        return await prisma.companySearch.findUnique({
          where: { id: searchRecord.id },
          include: { results: true }
        });
      }

      return searchRecord;
    } catch (createErr: any) {
      // Se duas requisições concorrentes tentarem criar com a mesma chave:
      // A perdedora recebe P2002. Libera a reserva desta tentativa e valida payload completo da vencedora!
      if (createErr instanceof Prisma.PrismaClientKnownRequestError && createErr.code === 'P2002') {
        const winnerSearch = await prisma.companySearch.findUnique({
          where: { idempotencyKey: finalIdempotencyKey },
          include: { results: true }
        });

        // Só libera a reserva se for uma reserva distinta desta requisição perdedora
        // Se for a mesma reserva compartilhada via idempotência com a vencedora, NÃO libera!
        if (winnerSearch && reservation?.reservationId && reservation.reservationId !== winnerSearch.reservationId) {
          await CreditWalletService.releaseReservation({
            reservationId: reservation.reservationId,
            reason: 'Corrida concorrente: chave já registrada pela busca vencedora'
          }).catch(() => {});
        }

        if (winnerSearch) {
          const isSameTargetCampaign = (winnerSearch.targetCampaignId || null) === (targetCampaignId || null);
          if (
            winnerSearch.workspaceId !== workspaceId ||
            winnerSearch.segment !== cleanSegment ||
            winnerSearch.location !== cleanLocation ||
            winnerSearch.requestedCount !== count ||
            !isSameTargetCampaign
          ) {
            throw new Error('Chave de idempotência já utilizada com parâmetros de busca diferentes.');
          }

          return winnerSearch;
        }
      }

      // Se falhou por outro erro real, cancela a reserva criada nesta tentativa para não reter saldo
      if (reservation?.reservationId) {
        await CreditWalletService.releaseReservation({
          reservationId: reservation.reservationId,
          reason: 'Falha no registro ou enfileiramento da busca de empresas'
        }).catch(() => {});
      }
      throw createErr;
    }
  }

  /**
   * Processador de execução da busca (executado pelo Worker da fila ou pelo teste síncrono).
   * Garante consistência transacional: resultados só são persistidos junto com a liquidação contábil NA MESMA TRANSAÇÃO.
   * Tolerante a retries do BullMQ: reconcilia o apifyRunId e só libera reserva na tentativa final.
   */
  static async processSearchJob(searchId: string, options?: { isLastAttempt?: boolean }) {
    const searchRecord = await prisma.companySearch.findUnique({
      where: { id: searchId }
    });

    if (!searchRecord) {
      throw new Error(`Busca não encontrada para processamento: ${searchId}`);
    }

    if (searchRecord.status === 'COMPLETED' || searchRecord.status === 'CANCELED') {
      return searchRecord;
    }

    // Marca como em processamento
    await prisma.companySearch.update({
      where: { id: searchId },
      data: { status: 'PROCESSING' }
    });

    const { segment, location, requestedCount, workspaceId, targetCampaignId, userId, reservationId, apifyRunId } = searchRecord;
    let rawPlaces: RawPlaceItem[] = [];

    try {
      // 1. Extração no provedor oficial Apify com recuperação e persistência de runId
      rawPlaces = await this.fetchPlacesFromProvider({
        searchId,
        segment: segment || '',
        location: location || '',
        requestedCount,
        existingRunId: apifyRunId,
        onPartialResults: places => this.persistLiveSearchResults(searchId, workspaceId, location || '', places)
      });

      // 2. Classificação rigorosa, sanitização e deduplicação no workspace (inclui resultados já entregues)
      const classifiedResults = await this.classifyAndDeduplicate(rawPlaces, workspaceId, location || '', targetCampaignId || undefined, (searchRecord.websiteFilter || 'ALL') as WebsiteFilter);

      const usableCount = classifiedResults.filter(r => r.isUsable).length;
      const discardedCount = classifiedResults.length - usableCount;

      // O consumo de créditos nunca pode exceder o valor reservado
      const creditsToConsume = Math.min(usableCount, searchRecord.creditsReserved);

      // 3. Transação atômica ÚNICA: garante entrega exclusiva no workspace, salva resultados, vincula leads, liquida carteira e conclui
      await prisma.$transaction(async (tx) => {
        const createdResults: any[] = [];
        // Troca os registros provisórios do mapa pelos resultados finais em uma única transação.
        await tx.companySearchResult.deleteMany({ where: { searchId: searchRecord.id } });

        for (const item of classifiedResults) {
          let isUsable = item.isUsable;
          let discardReason = item.discardReason;

          if (isUsable && item.phone) {
            // Garantia atômica da primeira entrega por workspace/telefone contra buscas concorrentes (Item 5)
            try {
              if (typeof tx.$queryRaw === 'function') {
                const insertedRows: any[] = await tx.$queryRaw`
                  INSERT INTO "DeliveredWorkspaceContact" ("id", "workspaceId", "phone", "searchId", "createdAt")
                  VALUES (gen_random_uuid(), ${workspaceId}, ${item.phone}, ${searchRecord.id}, NOW())
                  ON CONFLICT ("workspaceId", "phone") DO NOTHING
                  RETURNING "id"
                `;
                if (!insertedRows || insertedRows.length === 0) {
                  isUsable = false;
                  discardReason = 'ALREADY_DELIVERED';
                }
              } else if (tx.deliveredWorkspaceContact && typeof tx.deliveredWorkspaceContact.create === 'function') {
                await tx.deliveredWorkspaceContact.create({
                  data: {
                    workspaceId,
                    phone: item.phone,
                    searchId: searchRecord.id
                  }
                });
              }
            } catch (uniqueErr: any) {
              // Conflito de unicidade em mock ou fallback
              isUsable = false;
              discardReason = 'ALREADY_DELIVERED';
            }
          }

          const created = await tx.companySearchResult.create({
            data: {
              searchId: searchRecord.id,
              workspaceId,
              name: item.name,
              phone: item.phone,
              website: item.website || null,
              address: item.address || null,
              neighborhood: item.neighborhood || null,
              city: item.city || null,
              state: item.state || null,
              category: item.category || segment,
              rating: item.rating || null,
              reviewsCount: item.reviewsCount || null,
              latitude: item.latitude ?? null,
              longitude: item.longitude ?? null,
              providerKey: item.providerKey || null,
              isUsable,
              discardReason: discardReason || null
            }
          });

          createdResults.push(created);
        }

        const usableItems = createdResults.filter(i => i.isUsable && i.phone);
        const usableCount = usableItems.length;
        const discardedCount = createdResults.length - usableCount;

        // Se houver campanha alvo, injeta diretamente apenas os contatos confirmados como primeira entrega
        if (targetCampaignId) {
          for (const item of usableItems) {
            const lead = await tx.lead.upsert({
              where: {
                campaignId_phone: {
                  campaignId: targetCampaignId,
                  phone: item.phone!
                }
              },
              create: {
                campaignId: targetCampaignId,
                title: item.name,
                phone: item.phone!,
                website: item.website || null,
                neighborhood: item.neighborhood || null,
                status: 'PENDING'
              },
              update: {}
            });

            if (lead) {
              await tx.companySearchResult.update({
                where: { id: item.id },
                data: { importedLeadId: lead.id }
              });
            }
          }
        }

        // 4. Consumo de créditos calculado estritamente sobre os contatos efetivamente novos
        const creditsToConsume = Math.min(usableCount, searchRecord.creditsReserved);

        // 5. Liquidação da reserva de créditos NA MESMA TRANSAÇÃO (tx)
        if (reservationId) {
          await CreditWalletService.settleReservation({
            reservationId,
            actualConsumedAmount: creditsToConsume,
            description: `Busca finalizada: ${usableCount} empresas aproveitáveis (${creditsToConsume} créditos debitados)`
          }, tx);
        }

        // 6. Atualização final do registro de busca
        await tx.companySearch.update({
          where: { id: searchRecord.id },
          data: {
            status: 'COMPLETED',
            foundCount: rawPlaces.length,
            usableCount,
            discardedCount,
            creditsConsumed: creditsToConsume
          }
        });
      }, { timeout: 30000 });

      return await prisma.companySearch.findUnique({
        where: { id: searchRecord.id },
        include: { results: true }
      });
    } catch (error: any) {
      console.error('[COMPANY SEARCH EXECUTION ERROR]', error);

      const isLastAttempt = options?.isLastAttempt ?? true;

      // Apenas na última tentativa do BullMQ libera a reserva e marca como FAILED
      if (isLastAttempt) {
        if (reservationId) {
          await CreditWalletService.releaseReservation({
            reservationId,
            reason: `Falha na extração de empresas: ${error?.message || 'Erro no provedor'}`
          }).catch(err => console.error('[RELEASE RESERVATION ERROR]', err));
        }

        await prisma.companySearch.update({
          where: { id: searchRecord.id },
          data: {
            status: 'FAILED',
            errorMessage: error?.message || 'Falha ao processar busca de empresas.'
          }
        }).catch(() => {});
      } else {
        console.warn(`[COMPANY SEARCH RETRY] Falha transitória na tentativa do job. Mantendo reserva PENDING e apifyRunId salvo para o próximo retry do BullMQ.`);
      }

      throw error;
    }
  }

  /** Grava pontos provisórios somente quando cidade, coordenadas e país passam pela validação. */
  private static async persistLiveSearchResults(searchId: string, workspaceId: string, location: string, places: RawPlaceItem[]) {
    for (const place of places) {
      const geo = matchesRequestedLocation(place, location);
      const latitude = place.latitude;
      const longitude = place.longitude;
      if (!geo.matches || latitude == null || longitude == null) continue;
      // O ator já consulta o Brasil; esta segunda barreira impede pontos de coordenadas fora do país.
      if (latitude < -34 || latitude > 6 || longitude < -75 || longitude > -28) continue;

      const key = providerKey(place);
      const data = {
        workspaceId,
        name: (place.title || '').trim() || 'Empresa sem nome',
        phone: place.phone || null,
        website: sanitizeCompanyWebsite(place.website),
        address: place.address || null,
        neighborhood: place.neighborhood || null,
        city: geo.city || place.city || null,
        state: place.state || null,
        category: place.category || null,
        rating: place.totalScore ?? null,
        reviewsCount: place.reviewsCount ?? null,
        latitude,
        longitude,
        providerKey: key,
        isUsable: false,
        discardReason: 'PROCESSING'
      };
      await prisma.companySearchResult.upsert({
        where: { searchId_providerKey: { searchId, providerKey: key } },
        create: { searchId, ...data },
        update: data
      });
    }
  }

  /**
   * Adiciona empresas selecionadas de uma busca a uma campanha existente.
   * Revalida elegibilidade, opt-out, histórico de disparos e deduplicação no workspace.
   */
  static async addSelectedToCampaign(params: {
    searchId: string;
    companyResultIds: string[];
    campaignId: string;
    workspaceId: string;
  }) {
    const { searchId, companyResultIds, campaignId, workspaceId } = params;

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, workspaceId }
    });
    if (!campaign) {
      throw new Error('Campanha de destino não encontrada ou não pertence ao seu workspace.');
    }

    const items = await prisma.companySearchResult.findMany({
      where: {
        id: { in: companyResultIds },
        searchId,
        workspaceId,
        isUsable: true
      }
    });

    let addedCount = 0;
    let duplicateCount = 0;

    for (const item of items) {
      if (!item.phone || !isValidBrazilianMobilePhone(item.phone)) continue;

      // Revalida blacklist LGPD
      const isBlacklisted = await ContactPolicyService.isBlacklisted(item.phone, workspaceId);
      if (isBlacklisted) continue;

      // Revalida histórico de disparos do workspace (Item 9)
      const alreadyDispatched = await prisma.dispatchHistory.findUnique({
        where: {
          workspaceId_phone: {
            workspaceId,
            phone: item.phone
          }
        }
      });
      if (alreadyDispatched) continue;

      try {
        const lead = await prisma.lead.create({
          data: {
            campaignId,
            title: item.name,
            phone: item.phone,
            website: item.website || null,
            neighborhood: item.neighborhood || null,
            status: 'PENDING'
          }
        });

        await prisma.companySearchResult.update({
          where: { id: item.id },
          data: { importedLeadId: lead.id }
        }).catch(() => {});

        addedCount++;
      } catch (err: any) {
        if (err.code === 'P2002') {
          duplicateCount++;
        } else {
          console.warn('[ADD LEAD WARNING]', err.message);
        }
      }
    }

    return {
      addedCount,
      duplicateCount,
      totalRequested: companyResultIds.length
    };
  }

  /**
   * Classifica e valida contatos com rigor:
   * 1. Exige celular brasileiro válido (DDD + 9 dígitos com nono dígito 9 e inicial [6-9]).
   * 2. Remove URLs do Google Maps como website.
   * 3. Deduplica contra o lote da busca.
   * 4. Deduplica contra a Blacklist (LGPD).
   * 5. Deduplica contra o histórico completo de envios do workspace (DispatchHistory).
   * 6. Deduplica contra leads existentes em qualquer campanha do workspace.
   * 7. Deduplica contra resultados já entregues em buscas concluídas deste workspace (Item 9).
   */
  private static async classifyAndDeduplicate(
    rawPlaces: RawPlaceItem[],
    workspaceId: string,
    location: string,
    targetCampaignId?: string,
    websiteFilter: WebsiteFilter = 'ALL'
  ) {
    const seenPhonesInBatch = new Set<string>();
    const classified: Array<{
      name: string;
      phone: string | null;
      website?: string | null;
      address?: string | null;
      neighborhood?: string | null;
      city?: string | null;
      state?: string | null;
      category?: string | null;
      rating?: number | null;
      reviewsCount?: number | null;
      latitude?: number | null;
      longitude?: number | null;
      providerKey?: string;
      isUsable: boolean;
      discardReason?: string | null;
    }> = [];

    for (const place of rawPlaces) {
      const name = (place.title || '').trim() || 'Empresa sem nome';
      const rawPhone = (place.phone || '').trim();
      const sanitizedWebsite = sanitizeCompanyWebsite(place.website);
      const localMatch = matchesRequestedLocation(place, location);
      const coordinatesOutsideBrazil = place.latitude != null && place.longitude != null
        && (place.latitude < -34 || place.latitude > 6 || place.longitude < -75 || place.longitude > -28);

      if (!localMatch.matches || coordinatesOutsideBrazil) {
        classified.push({
          name,
          phone: rawPhone || null,
          website: sanitizedWebsite,
          address: place.address || null,
          neighborhood: place.neighborhood || null,
          city: place.city || null,
          state: place.state || null,
          category: place.category || null,
          rating: place.totalScore || null,
          reviewsCount: place.reviewsCount || null,
          latitude: place.latitude ?? null,
          longitude: place.longitude ?? null,
          providerKey: providerKey(place),
          isUsable: false,
          discardReason: coordinatesOutsideBrazil ? 'LOCATION_MISMATCH' : localMatch.reason ?? 'LOCATION_UNVERIFIED'
        });
        continue;
      }

      const verifiedCity = localMatch.city || place.city || null;
      const geoFields = {
        address: place.address || null,
        neighborhood: place.neighborhood || null,
        city: verifiedCity,
        state: place.state || null,
        category: place.category || null,
        rating: place.totalScore || null,
        reviewsCount: place.reviewsCount || null,
        latitude: place.latitude ?? null,
        longitude: place.longitude ?? null,
        providerKey: providerKey(place)
      };
      const pushClassified = (result: Omit<(typeof classified)[number], keyof typeof geoFields>) => {
        classified.push({ ...geoFields, ...result });
      };

      if (!rawPhone) {
        pushClassified({
          name,
          phone: null,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'NO_PHONE'
        });
        continue;
      }

      const normalizedPhone = normalizeSearchMobilePhone(rawPhone);

      // Validação estrita de celular: descarta fixos e números mal formatados
      if (!normalizedPhone) {
        pushClassified({
          name,
          phone: rawPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'INVALID_PHONE'
        });
        continue;
      }

      if (!matchesWebsiteFilter(sanitizedWebsite, websiteFilter)) {
        pushClassified({ name, phone: normalizedPhone, website: sanitizedWebsite,
          isUsable: false, discardReason: 'WEBSITE_FILTER' });
        continue;
      }

      // 1. Deduplicação no lote atual
      if (seenPhonesInBatch.has(normalizedPhone)) {
        pushClassified({
          name,
          phone: normalizedPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'DUPLICATE'
        });
        continue;
      }
      seenPhonesInBatch.add(normalizedPhone);

      // 2. Consulta à Blacklist (Opt-out e bloqueios LGPD)
      const isBlacklisted = await ContactPolicyService.isBlacklisted(normalizedPhone, workspaceId);
      if (isBlacklisted) {
        pushClassified({
          name,
          phone: normalizedPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'BLACKLISTED'
        });
        continue;
      }

      // 3. Deduplicação contra contatos já enviados no histórico permanente do workspace
      const alreadyInHistory = await prisma.dispatchHistory.findUnique({
        where: {
          workspaceId_phone: {
            workspaceId,
            phone: normalizedPhone
          }
        }
      });
      if (alreadyInHistory) {
        pushClassified({
          name,
          phone: normalizedPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'ALREADY_IN_WORKSPACE'
        });
        continue;
      }

      // 4. Deduplicação contra leads existentes em qualquer campanha do workspace
      const alreadyInWorkspace = await prisma.lead.findFirst({
        where: {
          campaign: { workspaceId },
          phone: normalizedPhone
        }
      });
      if (alreadyInWorkspace) {
        pushClassified({
          name,
          phone: normalizedPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'ALREADY_IN_WORKSPACE'
        });
        continue;
      }

      // 5. Deduplicação contra resultados já entregues em buscas concluídas do workspace (Item 9)
      const alreadyDelivered = await prisma.companySearchResult.findFirst({
        where: {
          workspaceId,
          phone: normalizedPhone,
          isUsable: true,
          search: {
            status: 'COMPLETED'
          }
        }
      });
      if (alreadyDelivered) {
        pushClassified({
          name,
          phone: normalizedPhone,
          website: sanitizedWebsite,
          isUsable: false,
          discardReason: 'ALREADY_DELIVERED'
        });
        continue;
      }

      // 6. Empresa qualificada e aproveitável!
      pushClassified({
        name,
        phone: normalizedPhone,
        website: sanitizedWebsite,
        isUsable: true,
        discardReason: null
      });
    }

    return classified;
  }

  /**
   * Inspeciona o input de uma execução na Apify para verificar vínculo inequívoco com a busca.
   * Não reutiliza uma execução apenas por proximidade temporal ou status; exige identidade exata da operação (searchId).
   */
  public static async isApifyRunBoundToSearch(params: {
    runId: string;
    defaultKeyValueStoreId?: string | null;
    searchId: string;
    apifyToken: string;
  }): Promise<boolean> {
  const { runId, defaultKeyValueStoreId, searchId, apifyToken } = params;
  try {
    let input: any = null;
    const inputRes = await fetch(`https://api.apify.com/v2/actor-runs/${runId}/input`, {
      headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(10000)
    });
    if (inputRes.ok) {
      input = await inputRes.json();
    } else if (defaultKeyValueStoreId) {
      const kvRes = await fetch(`https://api.apify.com/v2/key-value-stores/${defaultKeyValueStoreId}/records/INPUT`, {
        headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(10000)
      });
      if (kvRes.ok) {
        input = await kvRes.json();
      }
    }

    if (!input || typeof input !== 'object') return false;

    // Vínculo inequívoco obrigatório: searchId gravado em customData no POST original
    return input.customData?.searchId === searchId;
  } catch {
    return false;
  }
}

  /**
   * Consulta a API oficial da Apify com persistência do runId, timeouts explícitos de 45s
   * e capacidade de reconectar ao run existente em caso de retry do BullMQ.
   * NUNCA substitui falhas por contatos inventados ou fictícios.
   */
  private static async fetchPlacesFromProvider(params: {
    searchId: string;
    segment: string;
    location: string;
    requestedCount: number;
    existingRunId?: string | null;
    onPartialResults?: (places: RawPlaceItem[]) => Promise<void>;
  }): Promise<RawPlaceItem[]> {
    const { searchId, segment, location, requestedCount, existingRunId, onPartialResults } = params;

    // Se houver um provider mock configurado para testes unitários isolados
    if (process.env.NODE_ENV === 'test' && testPlacesProvider) {
      return await testPlacesProvider(segment, location, requestedCount);
    }

    const search = await prisma.companySearch.findUnique({ where: { id: searchId } });
    const apifyToken = search?.billingMode === 'PERSONAL_APIFY'
      ? await ApifyCredentialService.token(search.userId)
      : ENV.APIFY_API_TOKEN; // Exclusivamente execuções históricas anteriores à migração.

    if (!apifyToken || apifyToken.trim() === '') {
      throw new Error('Integração com Apify não configurada no servidor (APIFY_API_TOKEN ausente).');
    }

    let runId = existingRunId;
    let defaultDatasetId: string | null = null;

    // 1. Se já existe runId gravado (retry do BullMQ), reconecta ao run existente em vez de disparar outro pago
    if (runId) {
      console.log(`[APIFY RECONNECT] Reconectando ao run existente ${runId} para a busca ${searchId}...`);
      try {
        const runRes = await fetch(`https://api.apify.com/v2/actor-runs/${runId}`, {
          headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(45000)
        });
        if (runRes.ok) {
          const runJson: any = await runRes.json();
          defaultDatasetId = runJson.data?.defaultDatasetId || null;
        }
      } catch (err: any) {
        console.warn(`[APIFY RECONNECT WARNING] Falha ao checar run existente ${runId}:`, err?.message);
      }
    }

    // 2. Se não existe runId, reconcilia antes de disparar nova execução paga (Item 1)
    if (!runId) {
      const searchString = `${segment} em ${location}, Brasil`;

      // Checa se já existe um run recente na Apify vinculado inequivocamente a esta busca específica (searchId)
      try {
        const recentRes = await fetch(
          `https://api.apify.com/v2/acts/compass~crawler-google-places/runs?limit=10&desc=1`,
          { headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(15000) }
        );
        if (recentRes.ok) {
          const recentJson: any = await recentRes.json();
          const items = recentJson.data?.items || [];
          const threeMinutesAgo = Date.now() - 180000;
          for (const item of items) {
            const startedAtTime = new Date(item.startedAt).getTime();
            if (startedAtTime > threeMinutesAgo && ['RUNNING', 'READY', 'SUCCEEDED'].includes(item.status)) {
              const isBound = await this.isApifyRunBoundToSearch({
                runId: item.id,
                defaultKeyValueStoreId: item.defaultKeyValueStoreId,
                searchId,
                apifyToken
              });
              if (isBound) {
                console.log(`[APIFY RECONCILIATION] Reconciliado com execução vinculada à busca ${searchId}: ${item.id}`);
                runId = item.id;
                defaultDatasetId = item.defaultDatasetId || null;
                break;
              }
            }
          }
        }
      } catch (recErr: any) {
        console.warn('[APIFY RECONCILIATION CHECK WARNING]', recErr?.message);
      }

      // Se não havia execução recente vinculada a esta busca, inicia nova chamada externa
      if (!runId) {
        console.log(`[APIFY SEARCH] Iniciando consulta para "${segment}" em "${location}" (máx ${requestedCount})...`);

        let startRes: Response;
        try {
          startRes = await fetch(
            `https://api.apify.com/v2/acts/compass~crawler-google-places/runs`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apifyToken}` },
              body: JSON.stringify({
                searchStringsArray: [searchString],
                maxCrawledPlacesPerSearch: requestedCount,
                language: 'pt-BR',
                countryCode: 'br',
                skipClosedPlaces: true,
                // O provedor trata redes sociais como website. Para 'sem site próprio',
                // traga todos e aplique nosso classificador, sem excluir empresas que só têm Instagram.
                website: search?.websiteFilter === 'WITH_WEBSITE' ? 'withWebsite' : 'allPlaces',
                customData: {
                  searchId,
                  segment,
                  location,
                  requestedCount,
                  websiteFilter: search?.websiteFilter || 'ALL'
                }
              }),
              signal: AbortSignal.timeout(45000)
            }
          );
        } catch (postErr: any) {
          // Em caso de timeout ou erro de rede no POST (estado incerto), verifica se o run desta busca foi criado
          console.warn('[APIFY POST WARNING] Timeout/erro na criação externa. Verificando estado incerto...', postErr?.message);
          try {
            const checkRes = await fetch(
              `https://api.apify.com/v2/acts/compass~crawler-google-places/runs?limit=5&desc=1`,
              { headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(15000) }
            );
            if (checkRes.ok) {
              const checkJson: any = await checkRes.json();
              const recentRuns = checkJson.data?.items || [];
              for (const candidate of recentRuns) {
                if (Date.now() - new Date(candidate.startedAt).getTime() < 60000) {
                  const isBound = await this.isApifyRunBoundToSearch({
                    runId: candidate.id,
                    defaultKeyValueStoreId: candidate.defaultKeyValueStoreId,
                    searchId,
                    apifyToken
                  });
                  if (isBound) {
                    console.log(`[APIFY POST RECOVERY] Recuperada execução criada para busca ${searchId}: ${candidate.id}`);
                    runId = candidate.id;
                    defaultDatasetId = candidate.defaultDatasetId || null;
                    break;
                  }
                }
              }
            }
          } catch (_) {}

          if (!runId) throw postErr;
        }

        if (!runId && startRes!) {
          if (!startRes.ok) {
            const errText = await startRes.text().catch(() => '');
            throw new Error(`Falha na API da Apify ao iniciar run (HTTP ${startRes.status}). Verifique saldo e permissões na sua conta Apify.`);
          }

          const startJson: any = await startRes.json();
          runId = startJson.data?.id;
          defaultDatasetId = startJson.data?.defaultDatasetId;
        }

        if (!runId) {
          throw new Error('Identificador da execução externa não foi retornado pela Apify.');
        }
      }

      // Persistência estrita obrigatória: NÃO engole erro com catch (Item 4)
      await prisma.companySearch.update({
        where: { id: searchId },
        data: {
          apifyRunId: runId,
          apifyActorId: 'compass~crawler-google-places'
        }
      });
    }

    // 3. Aguarda a conclusão da execução com polling seguro e timeout explícito
    const startTime = Date.now();
    const maxWaitMs = 120000; // Máximo 2 minutos
    let status = 'RUNNING';
    let lastDatasetReadAt = 0;

    while (Date.now() - startTime < maxWaitMs) {
      const pollRes = await fetch(`https://api.apify.com/v2/actor-runs/${runId}`, {
        headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(45000)
      });

      if (!pollRes.ok) {
        const errText = await pollRes.text().catch(() => '');
        throw new Error(`Falha ao verificar status do run na Apify (HTTP ${pollRes.status}). Verifique saldo e permissões na sua conta Apify.`);
      }

      const pollJson: any = await pollRes.json();
      status = pollJson.data?.status || 'UNKNOWN';
      defaultDatasetId = pollJson.data?.defaultDatasetId || defaultDatasetId;

      if (status === 'SUCCEEDED') {
        break;
      }

      if (['FAILED', 'ABORTED', 'TIMED-OUT'].includes(status)) {
        throw new Error(`Execução externa na Apify terminou sem sucesso (status: ${status}).`);
      }

      // A Apify publica itens no dataset antes de concluir o run. Lê em intervalos para alimentar o mapa.
      if (defaultDatasetId && onPartialResults && Date.now() - lastDatasetReadAt >= 7000) {
        lastDatasetReadAt = Date.now();
        try {
          const progressRes = await fetch(`https://api.apify.com/v2/datasets/${defaultDatasetId}/items?clean=true`, {
            headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(15000)
          });
          if (progressRes.ok) {
            const progressItems: any = await progressRes.json();
            if (Array.isArray(progressItems)) {
              const places = progressItems.map(item => rawPlaceFromProvider(item, segment));
              await onPartialResults(places);
            }
          }
        } catch (progressError: any) {
          console.warn('[APIFY LIVE MAP] Não foi possível atualizar os pontos parciais:', progressError?.message);
        }
      }

      await new Promise(resolve => setTimeout(resolve, 3000));
    }

    if (status !== 'SUCCEEDED') {
      throw new Error(`Tempo limite excedido aguardando conclusão da extração na Apify (status: ${status}).`);
    }

    if (!defaultDatasetId) {
      throw new Error('Dataset ID não encontrado na execução da Apify.');
    }

    // 4. Obtém os dados extraídos do dataset
    const datasetRes = await fetch(
      `https://api.apify.com/v2/datasets/${defaultDatasetId}/items?clean=true`,
      { headers: { Authorization: `Bearer ${apifyToken}` }, signal: AbortSignal.timeout(45000) }
    );

    if (!datasetRes.ok) {
      const errText = await datasetRes.text().catch(() => '');
      throw new Error(`Falha ao obter itens do dataset Apify (HTTP ${datasetRes.status}). Verifique saldo e permissões na sua conta Apify.`);
    }

    const items: any = await datasetRes.json();

    if (!Array.isArray(items)) {
      throw new Error('Resposta inválida do provedor Apify: esperado um array de resultados.');
    }

    // Uma resposta vazia é legítima: zero empresas encontradas, zero consumo
    if (items.length === 0) {
      return [];
    }

    const places = items.map(item => rawPlaceFromProvider(item, segment));
    const uniquePlaces = [...new Map(places.map(place => [providerKey(place), place])).values()];
    if (onPartialResults) await onPartialResults(uniquePlaces);
    return uniquePlaces;
  }
}
