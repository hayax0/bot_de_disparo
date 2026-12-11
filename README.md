# Abordai

**Prospecção comercial no WhatsApp, do primeiro contato à venda.**

[![CI](https://github.com/hayax0/bot_de_disparo/actions/workflows/ci.yml/badge.svg)](https://github.com/hayax0/bot_de_disparo/actions/workflows/ci.yml)
![Node 20](https://img.shields.io/badge/node-20-339933?logo=node.js&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)

O Abordai é uma plataforma SaaS que encontra empresas por nicho e cidade, escreve abordagens personalizadas com IA, dispara campanhas pelo WhatsApp em ritmo humano e acompanha cada contato até a venda.

🌐 **[abordai.cmpx.tec.br](https://abordai.cmpx.tec.br)** · 💳 [Planos](https://abordai.cmpx.tec.br/planos) · 📖 [Guia de prospecção](https://abordai.cmpx.tec.br/prospeccao-whatsapp)

---

## Sumário

- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Stack](#stack)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Rodando localmente](#rodando-localmente)
- [Testes e verificações](#testes-e-verificações)
- [Como contribuir](#como-contribuir)
- [Deploy](#deploy)
- [Documentação](#documentação)

## Funcionalidades

| | Recurso | O que faz |
| :-: | :-- | :-- |
| 🔎 | **Busca de empresas** | Encontra estabelecimentos por nicho e cidade, com mapa atualizado ao vivo durante a busca. |
| ✍️ | **Abordagens com IA** | Gera uma mensagem para cada contato a partir do perfil profissional do usuário. Roda em segundo plano, com progresso visível. |
| ✅ | **Revisão antes do envio** | O usuário confere contatos e textos finais e confirma o disparo de forma explícita. |
| 📤 | **Disparos com ritmo humano** | Fila assíncrona com intervalos aleatórios, pausas entre lotes, Spintax (`{Olá\|Oi}`) e variáveis (`{nome}`, `{bairro}`…). |
| 🛡️ | **Histórico anti-reenvio** | Um número que já recebeu mensagem no workspace não é abordado de novo por engano. |
| 💬 | **Caixa de entrada** | Respostas do WhatsApp chegam no painel, com mídia e foto de perfil. |
| 📈 | **CRM e vendas** | Quadro por etapas, oportunidades, retornos sugeridos por IA, modelos de mensagem e gráfico de faturamento. |
| 💳 | **Planos e créditos** | Plano gratuito, assinaturas mensais e recargas de créditos de IA, com ativação automática por webhook. |
| 📊 | **Analytics próprio** | Origem das visitas (inclusive vindas de IAs como ChatGPT, Perplexity e Claude), tempo médio, funil de cadastro e um analista de IA no painel admin. Sem cookies e sem IP bruto. |
| 🤖 | **Pronto para buscadores e IAs** | `robots.txt` liberando crawlers de IA, `llms.txt`, versões `.md` das páginas públicas e páginas de conteúdo por nicho. |

## Arquitetura

```mermaid
flowchart LR
    U([Usuário]) --> FE[Frontend<br/>Next.js]
    FE -- "/api (proxy)" --> API[Backend<br/>Express + TypeScript]
    API --> DB[(PostgreSQL<br/>Prisma)]
    API --> Q[[Redis + BullMQ]]
    Q --> W1[Worker de envios]
    Q --> W2[Worker de busca]
    Q --> W3[Worker de IA]
    W1 --> WA[WhatsApp<br/>Baileys]
    WA -. respostas .-> API
    PAY[Gateway de pagamento] -- webhook --> API
```

Regras que sustentam a plataforma:

- **Nenhum envio acontece dentro de uma requisição HTTP.** Toda mensagem passa pela fila `message-queue`.
- **Os jobs são idempotentes**: o `jobId` é sempre `${campaignId}_${leadId}`, então o mesmo lead nunca é enfileirado duas vezes.
- **Falhas transitórias não condenam o lead**: só a última tentativa marca `ERROR`.
- **A sessão do WhatsApp se recupera sozinha**, com reconexão e backoff no `WhatsappManager`. Leads presos na fila são recuperados quando o servidor sobe.

As regras completas, que não podem regredir, estão no [AGENTS.md](AGENTS.md).

## Stack

| Camada | Tecnologias |
| :-- | :-- |
| **Frontend** | Next.js 16, React 19, Tailwind CSS, Zustand |
| **Backend** | Node.js 20, Express 5, TypeScript, Zod |
| **Dados** | PostgreSQL + Prisma |
| **Filas** | Redis + BullMQ (conexões separadas para Queue, QueueEvents e Worker) |
| **WhatsApp** | Baileys (`@whiskeysockets/baileys`), por WebSocket, sem navegador |
| **Observabilidade** | Sentry no backend e no frontend |
| **Infra** | Docker Compose numa VPS, atrás de Nginx |

## Estrutura do repositório

```text
.
├── backend/                      # API, workers e integrações
│   ├── prisma/                   # schema e migrações
│   └── src/
│       ├── routes/               # rotas /api/*
│       ├── services/             # regras de negócio (campanhas, WhatsApp, créditos, IA…)
│       ├── workers/              # workers de busca e de IA
│       ├── middlewares/          # auth, plano, rate limit
│       └── config/               # env e catálogo de planos
├── frontend/                     # painel e site público (Next.js)
│   └── src/
│       ├── app/                  # páginas e rotas (inclui robots.txt, llms.txt e .md)
│       ├── components/           # UI do painel e da landing
│       ├── lib/                  # cliente da API e utilitários
│       └── store/                # estado global (Zustand)
├── docs/                         # documentação de produto
├── infra/nginx/                  # configuração do proxy
├── scripts/                      # backup, restauração e monitoramento
└── docker-compose.production.yml
```

## Rodando localmente

**Pré-requisitos:** Node.js 20 e Docker com Docker Compose.

1. **Instale as dependências**

   ```bash
   npm install
   cd backend && npm install
   cd ../frontend && npm install
   ```

2. **Configure o ambiente**

   ```bash
   cp backend/.env.example backend/.env
   ```

   Ajuste ao menos `DATABASE_URL`, `JWT_SECRET`, `REDIS_HOST` e `CORS_ORIGIN`. As integrações (e-mail, IA, pagamentos) são opcionais em desenvolvimento.

3. **Suba o PostgreSQL e o Redis e aplique as migrações**

   ```bash
   docker compose -f backend/docker-compose.yml up -d db redis
   cd backend && npx prisma migrate dev
   ```

4. **Inicie a API e o painel**, em dois terminais:

   ```bash
   cd backend && npm run dev
   ```

   ```bash
   cd frontend && INTERNAL_API_URL=http://localhost:3001 npm run dev
   ```

| Endereço | O que é |
| :-- | :-- |
| http://localhost:3000 | Site público |
| http://app.localhost:3000 | Painel (login, cadastro e dashboard) |
| http://localhost:3001/api/health | Saúde da API, do banco e do Redis |

> [!TIP]
> O frontend repassa `/api` para o backend. Fora do Docker, aponte `INTERNAL_API_URL` para a API local. Para abrir o painel em outro endereço, defina `NEXT_PUBLIC_APP_URL`.

## Testes e verificações

Rode antes de todo PR. O [CI](.github/workflows/ci.yml) executa as mesmas verificações.

```bash
cd backend && npx tsc --noEmit && npm test
```

```bash
cd frontend && npx tsc --noEmit && npm run lint
```

## Como contribuir

1. Abra uma **Issue** descrevendo o problema ou o objetivo, com critério de aceite.
2. Crie uma branch a partir de `main`: `feat/…`, `fix/…` ou `chore/…`.
3. Use **Conventional Commits** (`feat:`, `fix:`, `docs:`…). O commitlint valida a mensagem.
4. Abra um PR com `Closes #N`. Nunca envie direto para a `main`.

O fluxo completo e as regras de arquitetura estão no [AGENTS.md](AGENTS.md).

## Deploy

A produção roda numa VPS com Docker Compose, e o deploy só acontece depois do merge na `main`:

```bash
git pull
docker compose -f docker-compose.production.yml up -d --build
```

Primeira instalação, variáveis, persistência e integrações externas estão no [DEPLOY.md](DEPLOY.md).

## Documentação

| Documento | Assunto |
| :-- | :-- |
| [PLATAFORMA.md](PLATAFORMA.md) | Visão geral do produto e regras de negócio |
| [AGENTS.md](AGENTS.md) | Fluxo de trabalho e regras de arquitetura |
| [DEPLOY.md](DEPLOY.md) | Deploy de produção |
| [docs/planos-e-recargas.md](docs/planos-e-recargas.md) | Planos e recargas de créditos |
| [docs/jornada-e-revisao-campanhas.md](docs/jornada-e-revisao-campanhas.md) | Jornada da campanha e revisão antes do envio |
| [docs/progresso-geracao-ia.md](docs/progresso-geracao-ia.md) | Progresso da geração por IA |
| [docs/perfil-profissional.md](docs/perfil-profissional.md) | Perfil profissional usado nas abordagens |
| [docs/acompanhamento-comercial.md](docs/acompanhamento-comercial.md) | Acompanhamento comercial e resultados |
| [docs/retornos-oportunidades-modelos.md](docs/retornos-oportunidades-modelos.md) | Oportunidades, retornos e modelos de mensagem |
| [docs/marca-abordai.md](docs/marca-abordai.md) | Identidade da marca |

---

<sub>Feito no Brasil 🇧🇷 · © Abordai</sub>
