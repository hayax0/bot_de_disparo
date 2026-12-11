import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { ENV } from '../config/env';
import { isUserAdmin, isSubscriptionActive } from '../services/SubscriptionManager';
import { EmailService } from '../services/EmailService';
import { consumeRegistrationCode, RegistrationError, requestRegistrationCode, validateRegistrationCode } from '../services/RegistrationVerification';
import { authenticate } from '../middlewares/auth';
import {
  loginLimiter,
  registerLimiter,
  confirmCodeLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter
} from '../middlewares/rateLimiter';
import {
  validateBody,
  loginSchema,
  registerSchema,
  confirmCodeSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateWorkspaceSchema
} from '../lib/validation';
import { PasswordResetService, PasswordResetError } from '../services/PasswordResetService';
import { getUserCapabilities, getPlanById, isFreePlanAccount } from '../config/plans';
import { verifyRegistrationTurnstile } from '../middlewares/registrationTurnstile';

const router = Router();

router.get('/register/config', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ turnstileSiteKey: ENV.TURNSTILE_SITE_KEY || null });
});

// 1. Solicitação de código de confirmação de cadastro
router.post(
  '/register/code',
  confirmCodeLimiter,
  validateBody(confirmCodeSchema),
  verifyRegistrationTurnstile,
  async (req: Request, res: Response): Promise<any> => {
    const { email } = req.body;
    try {
      await requestRegistrationCode(email);
      return res.json({ message: 'Código enviado. Confira sua caixa de entrada e spam.' });
    } catch (error) {
      if (error instanceof RegistrationError) return res.status(error.status).json({ error: error.message });
      return res.status(500).json({ error: 'Não foi possível solicitar o código.' });
    }
  }
);

// 2. Cadastro / Ativação de conta
router.post(
  '/register',
  registerLimiter,
  validateBody(registerSchema),
  verifyRegistrationTurnstile,
  async (req: Request, res: Response): Promise<any> => {
    const { email, password, name, verificationCode, planId } = req.body;
    const cleanEmail = email;
    const selectedPlan = planId ? getPlanById(planId) : getPlanById('FREE');
    if (!selectedPlan) return res.status(400).json({ error: 'Selecione um plano válido para criar sua conta.' });
    const targetPlanId = selectedPlan && !selectedPlan.isLegacy && !selectedPlan.isUnlimited ? selectedPlan.id : null;
    const targetCheckoutUrl = selectedPlan?.isFree ? null : selectedPlan?.checkoutUrl || ENV.CAKTO_CHECKOUT_URL;

    try {
      // Exigência universal: todo cadastro exige o código de 6 dígitos enviado ao e-mail
      const claim = await validateRegistrationCode(cleanEmail, verificationCode);
      const hashedPassword = await bcrypt.hash(password, 10);
      const isAdmin = isUserAdmin(cleanEmail);

      const result = await prisma.$transaction(async tx => {
        // Bloqueio compartilhado por e-mail contra concorrência com o webhook da Cakto
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`account:${cleanEmail}`}))`;

        const existingUser = await tx.user.findUnique({
          where: { email: cleanEmail },
          include: { workspaces: true }
        });

        if (existingUser) {
          // Caso a conta tenha sido pré-criada pelo webhook ($WEBHOOK_TEMP$) ou seja uma conta legada não verificada:
          if (existingUser.password.startsWith('$WEBHOOK_TEMP$') || !existingUser.emailVerifiedAt) {
            await consumeRegistrationCode(tx, cleanEmail, claim);
            const changed = await tx.user.updateMany({
              where: { id: existingUser.id, password: existingUser.password },
              data: {
                password: hashedPassword,
                name: name ? String(name).trim() : existingUser.name,
                termsAcceptedAt: new Date(),
                termsVersion: '1.0',
                authVersion: { increment: 1 },
                emailVerifiedAt: new Date(),
                ...(isAdmin ? { role: 'ADMIN', subscriptionStatus: 'LIFETIME' } : (targetPlanId && !existingUser.planId ? { planId: targetPlanId, entitlementVersion: 'MATRIX', ...(selectedPlan?.isFree ? { subscriptionStatus: 'ACTIVE' } : {}) } : {})),
              },
            });
            if (changed.count !== 1) throw new RegistrationError('Esta conta já foi ativada. Faça login.', 409);
            const updated = await tx.user.findUniqueOrThrow({
              where: { id: existingUser.id },
              include: { workspaces: true }
            });
            return { user: updated, isNew: false };
          }

          // Se a conta já possui e-mail verificado e senha definitiva:
          throw new RegistrationError('Já existe uma conta com este e-mail.', 400);
        }

        // Novo usuário
        await consumeRegistrationCode(tx, cleanEmail, claim);
        const newUser = await tx.user.create({
          data: {
            email: cleanEmail,
            password: hashedPassword,
            name: name ? String(name).trim() : null,
            role: isAdmin ? 'ADMIN' : 'USER',
            planId: isAdmin ? 'ADMIN_LIFETIME' : targetPlanId,
            entitlementVersion: 'MATRIX',
            isPilotTrial: false,
            subscriptionStatus: isAdmin ? 'LIFETIME' : selectedPlan?.isFree ? 'ACTIVE' : 'INACTIVE',
            termsAcceptedAt: new Date(),
            termsVersion: '1.0',
            authVersion: 0,
            emailVerifiedAt: new Date(),
            workspaces: {
              create: {
                name: `${name ? String(name).trim() : 'Minha Empresa'}`,
              }
            }
          },
          include: {
            workspaces: true
          }
        });
        return { user: newUser, isNew: true };
      });

      const user = result.user;
      const workspaceId = user.workspaces[0]?.id;
      const token = jwt.sign(
        { userId: user.id, authVersion: user.authVersion, workspaceId, role: user.role },
        ENV.JWT_SECRET,
        { expiresIn: '7d', algorithm: 'HS256' }
      );

      // Dispara o e-mail de convite de assinatura para novos cadastros (usuários comuns INACTIVE)
      if (result.isNew && !isAdmin && user.subscriptionStatus === 'INACTIVE') {
        EmailService.sendRegistrationInvitationEmail({
          email: user.email,
          name: user.name,
          checkoutUrl: targetCheckoutUrl || ENV.CAKTO_CHECKOUT_URL
        }).then(async (emailResult) => {
          await prisma.subscriptionNotification.create({
            data: {
              userId: user.id,
              type: 'REGISTRATION_INVITE',
              cycle: 'REGISTRATION',
              recipientEmail: user.email,
              resendEmailId: emailResult.id || null,
              status: emailResult.success ? 'SENT' : 'FAILED',
              errorMessage: emailResult.error || null,
            }
          }).catch((err) => console.warn('[SUBSCRIPTION NOTIFICATION REGISTER WARN]:', err.message));
        }).catch((err) => {
          console.error(`[AUTH REGISTER EMAIL ERROR] Falha ao enviar convite para ${user.email}:`, err.message || err);
        });
      }

      return res.status(result.isNew ? 201 : 200).json({
        token,
        checkoutUrl: targetCheckoutUrl,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
        avatarUrl: user.avatarUrl,
          role: user.role,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt,
          planId: user.planId,
          entitlementVersion: user.entitlementVersion,
          isPilotTrial: user.isPilotTrial,
          emailVerifiedAt: user.emailVerifiedAt,
          workspaceId,
          capabilities: getUserCapabilities(user)
        }
      });
    } catch (error) {
      if (error instanceof RegistrationError) return res.status(error.status).json({ error: error.message, code: error.code });
      console.error('Register error:', error);
      return res.status(500).json({ error: 'Erro interno ao criar conta.' });
    }
  }
);

// 3. Login
router.post(
  '/login',
  loginLimiter,
  validateBody(loginSchema),
  async (req: Request, res: Response): Promise<any> => {
    const { email, password } = req.body;
    const cleanEmail = email;

    try {
      let user = await prisma.user.findUnique({
        where: { email: cleanEmail },
        include: { workspaces: true }
      });

      if (!user) {
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
      }

      if (user.password.startsWith('$WEBHOOK_TEMP$')) {
        return res.status(401).json({
          error: 'Sua assinatura foi confirmada! Acesse a aba "Cadastre-se" com este mesmo e-mail para definir sua senha de acesso.'
        });
      }

      if (!await bcrypt.compare(password, user.password)) {
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
      }

      if (!user.emailVerifiedAt) {
        return res.status(403).json({
          error: 'E-mail não verificado. Acesse a aba "Cadastre-se" com este e-mail para concluir a regularização da sua conta.',
          code: 'EMAIL_VERIFICATION_REQUIRED'
        });
      }

      const workspaceId = user.workspaces[0]?.id;

      const token = jwt.sign(
        { userId: user.id, authVersion: user.authVersion, workspaceId, role: user.role },
        ENV.JWT_SECRET,
        { expiresIn: '7d', algorithm: 'HS256' }
      );

      return res.json({ 
        token, 
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          avatarUrl: user.avatarUrl,
          role: user.role,
          subscriptionStatus: user.subscriptionStatus,
          subscriptionExpiresAt: user.subscriptionExpiresAt,
          planId: user.planId,
          entitlementVersion: user.entitlementVersion,
          isPilotTrial: user.isPilotTrial,
          emailVerifiedAt: user.emailVerifiedAt,
          workspaceId,
          capabilities: getUserCapabilities(user)
        } 
      });
    } catch (error) {
      console.error('Login error:', error);
      return res.status(500).json({ error: 'Erro interno ao realizar login.' });
    }
  }
);

// 4. Solicitação de recuperação de senha (link de uso único)
router.post(
  '/forgot-password',
  forgotPasswordLimiter,
  validateBody(forgotPasswordSchema),
  async (req: Request, res: Response): Promise<any> => {
    const { email } = req.body;
    const result = await PasswordResetService.requestReset(email);
    return res.status(200).json(result);
  }
);

// 5. Redefinição de senha com token de uso único e invalidação de sessões anteriores
router.post(
  '/reset-password',
  resetPasswordLimiter,
  validateBody(resetPasswordSchema),
  async (req: Request, res: Response): Promise<any> => {
    const { token, newPassword } = req.body;
    try {
      const result = await PasswordResetService.resetPassword(token, newPassword);
      return res.status(200).json(result);
    } catch (error: any) {
      if (error instanceof PasswordResetError) {
        return res.status(error.status).json({ error: error.message, code: error.code });
      }
      return res.status(500).json({ error: 'Erro ao redefinir senha. Tente novamente mais tarde.' });
    }
  }
);

// 6. Dados do usuário autenticado (/me)
router.get('/me', authenticate, async (req: Request, res: Response): Promise<any> => {
  try {
    const userId = req.user!.userId;
    let user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
        planId: true,
        entitlementVersion: true,
        isPilotTrial: true,
        subscriptionStatus: true,
        subscriptionExpiresAt: true,
        createdAt: true,
        workspaces: {
          select: {
            id: true,
            name: true,
            whatsapp: {
              select: {
                status: true
              }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    const capabilities = getUserCapabilities(user);
    res.json({
      user: {
        ...user,
        capabilities
      }
    });
  } catch (error) {
    console.error('Auth /me error:', error);
    res.status(500).json({ error: 'Erro ao buscar dados do usuário.' });
  }
});

// 7. Endpoint seguro para o botão "Verificar Pagamento" consultar o backend
router.post('/verify-payment', authenticate, async (req: Request, res: Response): Promise<any> => {
  try {
    const userId = req.user!.userId;

    let user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        planId: true,
        entitlementVersion: true,
        isPilotTrial: true,
        subscriptionStatus: true,
        subscriptionExpiresAt: true,
      }
    });

    if (!user) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    const active = isSubscriptionActive(user);

    // Se no banco ainda consta ACTIVE mas a data já passou, sincroniza para PAST_DUE
    if (!active && user.subscriptionStatus === 'ACTIVE' && !isFreePlanAccount(user)) {
      await prisma.user.update({
        where: { id: user.id },
        data: { subscriptionStatus: 'PAST_DUE' }
      }).catch(() => {});
      user.subscriptionStatus = 'PAST_DUE';
    }

    return res.json({
      active,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        planId: user.planId,
        entitlementVersion: user.entitlementVersion,
        isPilotTrial: user.isPilotTrial,
        subscriptionStatus: user.subscriptionStatus,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
        capabilities: getUserCapabilities(user),
      },
      message: active
        ? 'Assinatura ativa e confirmada!'
        : 'Pagamento ainda não confirmado ou assinatura pendente.'
    });
  } catch (error) {
    console.error('Erro em /auth/verify-payment:', error);
    res.status(500).json({ error: 'Erro ao verificar pagamento no servidor.' });
  }
});

// 8. Obter dados da empresa/workspace ({minhaEmpresa})
router.get(
  '/workspace',
  authenticate,
  async (req: Request, res: Response): Promise<any> => {
    try {
      const workspaceId = req.user!.workspaceId;
      const workspace = await prisma.workspace.findFirst({
        where: { id: workspaceId, userId: req.user!.userId },
        select: { id: true, name: true, createdAt: true, updatedAt: true }
      });

      if (!workspace) {
        return res.status(404).json({ error: 'Workspace não encontrado para este usuário.' });
      }

      return res.json({ workspace });
    } catch (error) {
      console.error('Erro ao obter workspace:', error);
      return res.status(500).json({ error: 'Erro ao buscar dados da empresa.' });
    }
  }
);

// 9. Atualizar dados da empresa/workspace ({minhaEmpresa})
router.patch(
  '/workspace',
  authenticate,
  validateBody(updateWorkspaceSchema),
  async (req: Request, res: Response): Promise<any> => {
    try {
      const workspaceId = req.user!.workspaceId;
      const { name } = req.body;

      // Garantir que o workspace pertence ao usuário logado
      const workspace = await prisma.workspace.findFirst({
        where: { id: workspaceId, userId: req.user!.userId }
      });

      if (!workspace) {
        return res.status(404).json({ error: 'Workspace não encontrado para este usuário.' });
      }

      const updated = await prisma.workspace.update({
        where: { id: workspaceId },
        data: { name: name.trim() },
        select: { id: true, name: true, updatedAt: true }
      });

      return res.json({
        workspace: updated,
        message: 'Nome da empresa atualizado com sucesso. Novas mensagens usarão este nome na variável {minhaEmpresa}.'
      });
    } catch (error) {
      console.error('Erro ao atualizar workspace:', error);
      return res.status(500).json({ error: 'Erro ao atualizar dados da empresa.' });
    }
  }
);

export default router;
