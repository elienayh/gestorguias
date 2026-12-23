import express from 'express';
import crypto from 'crypto';
import {
  formatSupabaseErrorMessage,
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthRequest,
  type PerfilUsuario,
} from './middleware/auth.ts';
import { getSupabaseAdmin, isSupabaseServerConfigured } from './supabase.ts';
import { registerExtendedRoutes } from './routesExtended.ts';

const VALID_PERFIS: PerfilUsuario[] = ['ADMIN_SRE', 'TAXADOR', 'DIRETOR', 'SECRETARIO'];

function createSignatureHash(payload: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // ============================================================================
  // HEALTH & CONFIG STATUS (PÚBLICO - SEM SEGREDOS)
  // ============================================================================
  app.get('/api/health', async (_req, res) => {
    let dbReady = false;
    let dbIssue: string | null = null;
    let extendedSchemaReady = false;
    if (isSupabaseServerConfigured) {
      try {
        const supabase = getSupabaseAdmin();
        const { data: existingAdmin, error: selectErr } = await supabase
          .from('authorized_users')
          .select('id, email, perfil, ativo')
          .eq('email', 'elienayhemerson@gmail.com')
          .maybeSingle();

        if (selectErr) {
          dbIssue = formatSupabaseErrorMessage(selectErr);
        } else if (!existingAdmin || existingAdmin.perfil !== 'ADMIN_SRE' || !existingAdmin.ativo) {
          const { error: upsertErr } = await supabase.from('authorized_users').upsert(
            {
              email: 'elienayhemerson@gmail.com',
              nome: 'Elienay Hemerson',
              perfil: 'ADMIN_SRE',
              ativo: true,
              created_by: 'system',
            },
            { onConflict: 'email' },
          );
          if (upsertErr) {
            dbIssue = formatSupabaseErrorMessage(upsertErr);
          } else {
            dbReady = true;
          }
        } else {
          dbReady = true;
        }

        if (dbReady) {
          const [rOc, rSup, rInss] = await Promise.all([
            supabase.from('guias_ocorrencia').select('id').limit(1),
            supabase.from('suporte_chamados').select('id').limit(1),
            supabase.from('calculadora_faixas_inss').select('id').limit(1),
          ]);
          extendedSchemaReady = !rOc.error && !rSup.error && !rInss.error;
        }
      } catch (err: unknown) {
        dbIssue = err instanceof Error ? err.message : 'Erro ao conectar no Supabase.';
      }
    }
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseServerConfigured,
      dbReady,
      dbIssue,
      extendedSchemaReady,
      authProvider: 'google-supabase',
    });
  });

  // ============================================================================
  // AUTH & PROFILE
  // ============================================================================
  const authRateMap = new Map<string, { count: number; resetAt: number }>();
  const checkRateLimit = (key: string, maxRequests: number, windowMs = 60_000): boolean => {
    const now = Date.now();
    if (authRateMap.size > 1000) {
      for (const [k, v] of authRateMap.entries()) {
        if (v.resetAt <= now) authRateMap.delete(k);
      }
    }
    const entry = authRateMap.get(key);
    if (!entry || entry.resetAt <= now) {
      authRateMap.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= maxRequests) return false;
    entry.count += 1;
    return true;
  };

  async function findAuthUserByEmail(
    email: string,
  ): Promise<{ id: string; email?: string; hasPassword: boolean } | null> {
    const supabase = getSupabaseAdmin();
    let page = 1;
    const perPage = 200;
    while (page <= 10) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
      if (error) {
        throw error;
      }
      const users = (data?.users ?? []) as Array<{
        id: string;
        email?: string;
        identities?: Array<{ provider?: string }>;
        app_metadata?: { provider?: string; providers?: string[] };
      }>;
      if (users.length === 0) return null;
      const match = users.find((u) => (u.email || '').trim().toLowerCase() === email);
      if (match) {
        const identities = Array.isArray(match.identities) ? match.identities : [];
        const metaProviders = Array.isArray(match.app_metadata?.providers)
          ? match.app_metadata.providers
          : match.app_metadata?.provider
          ? [match.app_metadata.provider]
          : [];
        const providers = [
          ...identities.map((i) => i.provider).filter((p): p is string => Boolean(p)),
          ...metaProviders,
        ];
        const hasEmailProvider = providers.includes('email');
        const hasOnlyOAuth = providers.length > 0 && !hasEmailProvider;
        return {
          id: match.id,
          email: match.email,
          hasPassword: hasEmailProvider || !hasOnlyOAuth,
        };
      }
      if (users.length < perPage) return null;
      page += 1;
    }
    return null;
  }

  app.post('/api/auth/check-email', async (req, res) => {
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
        .split(',')[0]
        .trim();
      if (!checkRateLimit(`check:${ip}`, 25)) {
        res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Muitas tentativas. Aguarde um minuto e tente novamente.',
        });
        return;
      }

      if (!isSupabaseServerConfigured) {
        res.status(503).json({
          error: 'SUPABASE_NOT_CONFIGURED',
          message: 'Supabase não configurado no servidor.',
        });
        return;
      }

      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const email = rawEmail.trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'INVALID_EMAIL', message: 'Informe um e-mail válido.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: authorized, error } = await supabase
        .from('authorized_users')
        .select('id, ativo')
        .eq('email', email)
        .maybeSingle();

      if (error) {
        console.error('[CHECK_EMAIL_ERROR]', error);
        res.status(500).json({ error: 'DB_ERROR', message: formatSupabaseErrorMessage(error) });
        return;
      }

      if (!authorized) {
        res.json({
          status: 'NOT_FOUND',
          message:
            'E-mail não encontrado na lista de acessos autorizados. Solicite o pré-cadastro ao administrador.',
        });
        return;
      }

      if (!authorized.ativo) {
        res.json({
          status: 'INACTIVE',
          message: 'O acesso para este e-mail está desativado. Contate o administrador.',
        });
        return;
      }

      const existingAuth = await findAuthUserByEmail(email);
      if (existingAuth) {
        if (existingAuth.hasPassword) {
          res.json({ status: 'LOGIN' });
          return;
        }
        res.json({
          status: 'GOOGLE_ONLY',
          message: 'Este e-mail já está vinculado ao login com Google. Clique em "Entrar com Google".',
        });
        return;
      }

      res.json({ status: 'ONBOARDING' });
    } catch (err) {
      console.error('[CHECK_EMAIL_EXCEPTION]', err);
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Erro ao verificar e-mail.' });
    }
  });

  app.post('/api/auth/complete-onboarding', async (req, res) => {
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
      if (!checkRateLimit(`onboard:${ip}`, 10)) {
        res.status(429).json({
          error: 'RATE_LIMITED',
          message: 'Muitas tentativas. Aguarde um minuto e tente novamente.',
        });
        return;
      }

      if (!isSupabaseServerConfigured) {
        res.status(503).json({
          error: 'SUPABASE_NOT_CONFIGURED',
          message: 'Supabase não configurado no servidor.',
        });
        return;
      }

      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const nome = typeof req.body?.nome === 'string' ? req.body.nome.trim() : '';
      const masp = typeof req.body?.masp === 'string' ? req.body.masp.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      if (nome.length < 3 || nome.length > 160) {
        res.status(400).json({ error: 'Informe seu nome completo (mínimo 3 caracteres).' });
        return;
      }
      if (masp.length < 3 || masp.length > 40) {
        res.status(400).json({ error: 'Informe seu MASP ou número de registro válido.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'A senha deve ter no mínimo 8 caracteres.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'As senhas digitadas não conferem.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: authorized, error: lookupErr } = await supabase
        .from('authorized_users')
        .select('id, email, perfil, ativo')
        .eq('email', email)
        .maybeSingle();

      if (lookupErr) {
        res.status(500).json({ error: formatSupabaseErrorMessage(lookupErr) });
        return;
      }

      if (!authorized) {
        res.status(403).json({
          error:
            'Este e-mail não está pré-cadastrado no sistema. Solicite liberação ao administrador.',
        });
        return;
      }

      if (!authorized.ativo) {
        res.status(403).json({
          error: 'O acesso para este e-mail está desativado. Contate o administrador.',
        });
        return;
      }

      if (!checkRateLimit(`onboard-email:${email}`, 5)) {
        res.status(429).json({
          error: 'Muitas tentativas para este e-mail. Aguarde um minuto e tente novamente.',
        });
        return;
      }

      const existingAuth = await findAuthUserByEmail(email);
      if (existingAuth) {
        res.status(409).json({
          error:
            'Este e-mail já possui uma conta ativa. Utilize sua senha ou o botão Entrar com Google.',
        });
        return;
      }

      const { error: createAuthErr } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: nome, masp },
      });

      if (createAuthErr) {
        const msg = (createAuthErr.message || '').toLowerCase();
        if (msg.includes('already') || msg.includes('exists') || msg.includes('registered')) {
          res.status(409).json({
            error:
              'Este e-mail já possui uma conta ativa. Utilize sua senha ou o botão Entrar com Google.',
          });
          return;
        }
        console.error('[ONBOARD_CREATE_AUTH_ERROR]', createAuthErr);
        res.status(500).json({ error: 'Erro ao ativar acesso no provedor de autenticação.' });
        return;
      }

      await supabase
        .from('authorized_users')
        .update({
          nome,
          masp,
          updated_at: new Date().toISOString(),
        })
        .eq('id', authorized.id);

      await recordAuditLog({
        actor_email: email,
        actor_perfil: authorized.perfil,
        acao: 'PRIMEIRO_ACESSO_EMAIL',
        entidade: 'authorized_users',
        entidade_id: authorized.id,
        detalhes: { masp },
      });

      res.json({ created: true, email });
    } catch (err) {
      console.error('[COMPLETE_ONBOARDING_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao concluir o cadastro.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();

      let sre = null;
      let escola = null;

      if (user.sre_id) {
        const { data } = await supabase.from('sres').select('*').eq('id', user.sre_id).maybeSingle();
        sre = data;
      }
      if (user.escola_id) {
        const { data } = await supabase
          .from('escolas')
          .select('*')
          .eq('id', user.escola_id)
          .maybeSingle();
        escola = data;
        if (!sre && escola?.sre_id) {
          const { data: escolaSre } = await supabase
            .from('sres')
            .select('*')
            .eq('id', escola.sre_id)
            .maybeSingle();
          sre = escolaSre;
        }
      }

      res.json({ user, sre, escola });
    } catch (err) {
      console.error('[AUTH_ME_ERROR]', err);
      res.status(500).json({ error: 'Erro ao carregar perfil do usuário.' });
    }
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { nome, masp, cpf, cargo } = req.body || {};

      if (!nome || typeof nome !== 'string' || !nome.trim()) {
        res.status(400).json({ error: 'Nome é obrigatório.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('authorized_users')
        .update({
          nome: nome.trim(),
          masp: typeof masp === 'string' ? masp.trim() || null : user.masp,
          cpf: typeof cpf === 'string' ? cpf.trim() || null : user.cpf,
          cargo: typeof cargo === 'string' ? cargo.trim() || null : user.cargo,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)
        .select('*')
        .single();

      if (error) {
        console.error('[UPDATE_PROFILE_ERROR]', error);
        res.status(500).json({ error: 'Erro ao atualizar perfil.' });
        return;
      }

      await recordAuditLog({
        actor_email: user.email,
        actor_perfil: user.perfil,
        acao: 'ATUALIZAR_PERFIL',
        entidade: 'authorized_users',
        entidade_id: user.id,
      });

      res.json({ user: data });
    } catch (err) {
      console.error('[PATCH_PROFILE_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao atualizar perfil.' });
    }
  });

  // ============================================================================
  // ADMIN: GESTÃO DE E-MAILS AUTORIZADOS E PERFIS
  // ============================================================================
  app.get('/api/admin/users', requireAuth, requireRole(['ADMIN_SRE']), async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const [{ data: users, error }, { data: sres }, { data: escolas }] = await Promise.all([
        supabase.from('authorized_users').select('*').order('created_at', { ascending: false }),
        supabase.from('sres').select('id, nome'),
        supabase.from('escolas').select('id, nome, codigo_inep, sre_id'),
      ]);

      if (error) {
        res.status(500).json({ error: 'Erro ao listar usuários autorizados.' });
        return;
      }

      const sreMap = new Map((sres || []).map((s) => [s.id, s]));
      const escolaMap = new Map((escolas || []).map((e) => [e.id, e]));

      const enriched = (users || []).map((u) => ({
        ...u,
        sre_nome: u.sre_id ? sreMap.get(u.sre_id)?.nome || null : null,
        escola_nome: u.escola_id ? escolaMap.get(u.escola_id)?.nome || null : null,
        escola_codigo: u.escola_id ? escolaMap.get(u.escola_id)?.codigo_inep || null : null,
      }));

      res.json({ users: enriched });
    } catch (err) {
      console.error('[ADMIN_LIST_USERS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao carregar usuários.' });
    }
  });

  app.post('/api/admin/users', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const { email, nome, perfil, sre_id, escola_id, masp, cpf, cargo } = req.body || {};

      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }

      if (!VALID_PERFIS.includes(perfil)) {
        res.status(400).json({ error: 'Perfil inválido.' });
        return;
      }

      const cleanNome = typeof nome === 'string' && nome.trim() ? nome.trim() : cleanEmail.split('@')[0];

      const supabase = getSupabaseAdmin();
      const { data: existing } = await supabase
        .from('authorized_users')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (existing) {
        res.status(409).json({ error: `O e-mail ${cleanEmail} já está cadastrado.` });
        return;
      }

      const { data: created, error } = await supabase
        .from('authorized_users')
        .insert({
          email: cleanEmail,
          nome: cleanNome,
          perfil,
          sre_id: sre_id || null,
          escola_id: escola_id || null,
          masp: typeof masp === 'string' ? masp.trim() || null : null,
          cpf: typeof cpf === 'string' ? cpf.trim() || null : null,
          cargo: typeof cargo === 'string' ? cargo.trim() || null : null,
          ativo: true,
          created_by: actor.email,
        })
        .select('*')
        .single();

      if (error) {
        console.error('[ADMIN_CREATE_USER_ERROR]', error);
        res.status(500).json({ error: 'Erro ao cadastrar e-mail autorizado.' });
        return;
      }

      await recordAuditLog({
        actor_email: actor.email,
        actor_perfil: actor.perfil,
        acao: 'CADASTRAR_USUARIO',
        entidade: 'authorized_users',
        entidade_id: created.id,
        detalhes: { email: cleanEmail, perfil },
      });

      res.status(201).json({ user: created });
    } catch (err) {
      console.error('[ADMIN_CREATE_USER_EXCEPTION]', err);
      res.status(500).json({ error: 'Erro interno ao cadastrar usuário.' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const { id } = req.params;
      const { nome, perfil, sre_id, escola_id, masp, cpf, cargo, ativo } = req.body || {};

      if (perfil !== undefined && !VALID_PERFIS.includes(perfil)) {
        res.status(400).json({ error: 'Perfil inválido.' });
        return;
      }

      if (id === actor.id && (ativo === false || (perfil && perfil !== 'ADMIN_SRE'))) {
        res.status(400).json({
          error: 'Você não pode remover ou desativar o próprio acesso de Administrador.',
        });
        return;
      }

      const supabase = getSupabaseAdmin();
      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (typeof nome === 'string' && nome.trim()) updates.nome = nome.trim();
      if (perfil !== undefined) updates.perfil = perfil;
      if (sre_id !== undefined) updates.sre_id = sre_id || null;
      if (escola_id !== undefined) updates.escola_id = escola_id || null;
      if (masp !== undefined) updates.masp = typeof masp === 'string' ? masp.trim() || null : null;
      if (cpf !== undefined) updates.cpf = typeof cpf === 'string' ? cpf.trim() || null : null;
      if (cargo !== undefined) updates.cargo = typeof cargo === 'string' ? cargo.trim() || null : null;
      if (typeof ativo === 'boolean') updates.ativo = ativo;

      const { data: updated, error } = await supabase
        .from('authorized_users')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error || !updated) {
        res.status(404).json({ error: 'Usuário não encontrado ou erro ao atualizar.' });
        return;
      }

      await recordAuditLog({
        actor_email: actor.email,
        actor_perfil: actor.perfil,
        acao: 'ATUALIZAR_USUARIO',
        entidade: 'authorized_users',
        entidade_id: id,
        detalhes: updates,
      });

      res.json({ user: updated });
    } catch (err) {
      console.error('[ADMIN_PATCH_USER_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao atualizar usuário.' });
    }
  });

  app.delete('/api/admin/users/:id', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const { id } = req.params;

      if (id === actor.id) {
        res.status(400).json({ error: 'Você não pode excluir seu próprio usuário.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('authorized_users').delete().eq('id', id);

      if (error) {
        res.status(500).json({ error: 'Erro ao excluir usuário.' });
        return;
      }

      await recordAuditLog({
        actor_email: actor.email,
        actor_perfil: actor.perfil,
        acao: 'EXCLUIR_USUARIO',
        entidade: 'authorized_users',
        entidade_id: id,
      });

      res.json({ deleted: true });
    } catch (err) {
      console.error('[ADMIN_DELETE_USER_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao excluir usuário.' });
    }
  });

  // ============================================================================
  // SRES E ESCOLAS
  // ============================================================================
  app.get('/api/sres', requireAuth, async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase.from('sres').select('*').order('nome');
      if (error) {
        res.status(500).json({ error: 'Erro ao listar SREs.' });
        return;
      }
      res.json({ sres: data || [] });
    } catch (err) {
      console.error('[LIST_SRES_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao listar SREs.' });
    }
  });

  app.post('/api/sres', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const { nome, codigo, cidade, superintendente } = req.body || {};
      if (!nome || typeof nome !== 'string' || !nome.trim()) {
        res.status(400).json({ error: 'Nome da SRE é obrigatório.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('sres')
        .insert({
          nome: nome.trim(),
          codigo: typeof codigo === 'string' ? codigo.trim() || null : null,
          cidade: typeof cidade === 'string' ? cidade.trim() || null : null,
          superintendente:
            typeof superintendente === 'string' ? superintendente.trim() || null : null,
          ativo: true,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: 'Não foi possível cadastrar a SRE (verifique duplicidade).' });
        return;
      }

      await recordAuditLog({
        actor_email: req.authUser!.email,
        actor_perfil: req.authUser!.perfil,
        acao: 'CRIAR_SRE',
        entidade: 'sres',
        entidade_id: data.id,
        detalhes: { nome: data.nome },
      });

      res.status(201).json({ sre: data });
    } catch (err) {
      console.error('[CREATE_SRE_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao cadastrar SRE.' });
    }
  });

  app.delete('/api/sres/:id', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('sres').delete().eq('id', req.params.id);
      if (error) {
        res.status(500).json({ error: 'Erro ao excluir SRE.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('[DELETE_SRE_ERROR]', err);
      res.status(500).json({ error: 'Erro ao excluir SRE.' });
    }
  });

  app.get('/api/escolas', requireAuth, async (req: AuthRequest, res) => {
    try {
      const supabase = getSupabaseAdmin();
      let query = supabase.from('escolas').select('*').order('nome');
      if (req.authUser!.perfil === 'TAXADOR' && req.authUser!.sre_id) {
        query = query.eq('sre_id', req.authUser!.sre_id);
      } else if (
        (req.authUser!.perfil === 'DIRETOR' || req.authUser!.perfil === 'SECRETARIO') &&
        req.authUser!.escola_id
      ) {
        query = query.eq('id', req.authUser!.escola_id);
      }

      const [{ data: escolas, error }, { data: sres }] = await Promise.all([
        query,
        supabase.from('sres').select('id, nome'),
      ]);

      if (error) {
        res.status(500).json({ error: 'Erro ao listar escolas.' });
        return;
      }

      const sreMap = new Map((sres || []).map((s) => [s.id, s.nome]));
      const enriched = (escolas || []).map((e) => ({
        ...e,
        sre_nome: e.sre_id ? sreMap.get(e.sre_id) || null : null,
      }));

      res.json({ escolas: enriched });
    } catch (err) {
      console.error('[LIST_ESCOLAS_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao listar escolas.' });
    }
  });

  app.post('/api/escolas', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const { codigo_inep, nome, municipio, sre_id } = req.body || {};
      if (!codigo_inep || !nome) {
        res.status(400).json({ error: 'Código INEP/Escola e Nome são obrigatórios.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('escolas')
        .insert({
          codigo_inep: String(codigo_inep).trim(),
          nome: String(nome).trim(),
          municipio: typeof municipio === 'string' ? municipio.trim() || null : null,
          sre_id: sre_id || null,
          ativo: true,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: 'Não foi possível cadastrar a escola (verifique o código).' });
        return;
      }

      await recordAuditLog({
        actor_email: req.authUser!.email,
        actor_perfil: req.authUser!.perfil,
        acao: 'CRIAR_ESCOLA',
        entidade: 'escolas',
        entidade_id: data.id,
        detalhes: { codigo_inep: data.codigo_inep, nome: data.nome },
      });

      res.status(201).json({ escola: data });
    } catch (err) {
      console.error('[CREATE_ESCOLA_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao cadastrar escola.' });
    }
  });

  app.delete('/api/escolas/:id', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('escolas').delete().eq('id', req.params.id);
      if (error) {
        res.status(500).json({ error: 'Erro ao excluir escola.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('[DELETE_ESCOLA_ERROR]', err);
      res.status(500).json({ error: 'Erro ao excluir escola.' });
    }
  });

  // ============================================================================
  // CONFIGURAÇÕES DE PRAZOS & AUDITORIA
  // ============================================================================
  app.get('/api/settings', requireAuth, async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase.from('system_settings').select('*');
      if (error) {
        res.status(500).json({ error: 'Erro ao carregar configurações.' });
        return;
      }
      const settings: Record<string, string> = {};
      for (const row of data || []) {
        settings[row.key] = row.value;
      }
      res.json({ settings });
    } catch (err) {
      console.error('[GET_SETTINGS_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao carregar configurações.' });
    }
  });

  app.put('/api/settings', requireAuth, requireRole(['ADMIN_SRE']), async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const allowedKeys = [
        'janela_qi_aberta',
        'janela_faltas_aberta',
        'janela_ocorrencia_aberta',
        'data_limite_qi',
        'data_limite_faltas',
        'data_limite_ocorrencia',
      ];
      const payload = req.body || {};
      const rows = allowedKeys
        .filter((key) => payload[key] !== undefined)
        .map((key) => ({
          key,
          value: String(payload[key]),
          updated_by: actor.email,
          updated_at: new Date().toISOString(),
        }));

      if (rows.length === 0) {
        res.status(400).json({ error: 'Nenhuma configuração válida enviada.' });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { error } = await supabase
        .from('system_settings')
        .upsert(rows, { onConflict: 'key' });

      if (error) {
        res.status(500).json({ error: 'Erro ao salvar configurações.' });
        return;
      }

      await recordAuditLog({
        actor_email: actor.email,
        actor_perfil: actor.perfil,
        acao: 'ATUALIZAR_PRAZOS',
        entidade: 'system_settings',
        detalhes: payload,
      });

      res.json({ updated: true });
    } catch (err) {
      console.error('[PUT_SETTINGS_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao salvar configurações.' });
    }
  });

  app.get('/api/audit-logs', requireAuth, requireRole(['ADMIN_SRE']), async (_req, res) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        res.status(500).json({ error: 'Erro ao carregar logs de auditoria.' });
        return;
      }
      res.json({ logs: data || [] });
    } catch (err) {
      console.error('[AUDIT_LOGS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao carregar logs.' });
    }
  });

  // ============================================================================
  // GUIAS DE QI (QUADRO INFORMATIVO)
  // ============================================================================
  app.get('/api/guias-qi', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();

      let query = supabase.from('guias_qi').select('*').order('created_at', { ascending: false });

      if (user.perfil === 'DIRETOR' || user.perfil === 'SECRETARIO') {
        if (!user.escola_id) {
          res.json({ guias: [] });
          return;
        }
        query = query.eq('escola_id', user.escola_id);
      } else if (user.perfil === 'TAXADOR' && user.sre_id) {
        query = query.eq('sre_id', user.sre_id);
      }

      const [{ data: guias, error }, { data: escolas }, { data: sres }] = await Promise.all([
        query,
        supabase.from('escolas').select('id, nome, codigo_inep, municipio'),
        supabase.from('sres').select('id, nome'),
      ]);

      if (error) {
        res.status(500).json({ error: 'Erro ao listar Guias de QI.' });
        return;
      }

      const escolaMap = new Map((escolas || []).map((e) => [e.id, e]));
      const sreMap = new Map((sres || []).map((s) => [s.id, s]));

      const enriched = (guias || []).map((g) => {
        const esc = g.escola_id ? escolaMap.get(g.escola_id) : null;
        const sre = g.sre_id ? sreMap.get(g.sre_id) : null;
        return {
          ...g,
          escola_nome: esc?.nome || 'Unidade Escolar não vinculada',
          escola_codigo: esc?.codigo_inep || '—',
          escola_municipio: esc?.municipio || '—',
          sre_nome: sre?.nome || '—',
        };
      });

      res.json({ guias: enriched });
    } catch (err) {
      console.error('[LIST_GUIAS_QI_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao listar Guias de QI.' });
    }
  });

  app.post(
    '/api/guias-qi',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { numero_lote, mes_referencia, servidores, observacoes, escola_id } = req.body || {};

        const targetEscolaId =
          user.perfil === 'ADMIN_SRE' ? escola_id || user.escola_id : user.escola_id;

        if (!targetEscolaId) {
          res.status(400).json({
            error: 'Sua conta precisa estar vinculada a uma Unidade Escolar para emitir guias.',
          });
          return;
        }

        if (!mes_referencia || !Array.isArray(servidores) || servidores.length === 0) {
          res.status(400).json({
            error: 'Informe o mês de referência e ao menos um servidor na Guia de QI.',
          });
          return;
        }

        const supabase = getSupabaseAdmin();

        // Check temporal window for school users
        if (user.perfil !== 'ADMIN_SRE') {
          const { data: setting } = await supabase
            .from('system_settings')
            .select('value')
            .eq('key', 'janela_qi_aberta')
            .maybeSingle();
          if (setting && setting.value === 'false') {
            res.status(403).json({
              error: 'A janela de lançamento de Guias de QI está fechada pela administração.',
            });
            return;
          }
        }

        const { data: escola } = await supabase
          .from('escolas')
          .select('id, sre_id')
          .eq('id', targetEscolaId)
          .maybeSingle();

        const loteCode =
          typeof numero_lote === 'string' && numero_lote.trim()
            ? numero_lote.trim()
            : `QI-${mes_referencia.replace(/[^0-9]/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

        const { data: created, error } = await supabase
          .from('guias_qi')
          .insert({
            numero_lote: loteCode,
            escola_id: targetEscolaId,
            sre_id: escola?.sre_id || user.sre_id || null,
            mes_referencia: String(mes_referencia).trim(),
            status: 'EM_PREENCHIMENTO',
            servidores,
            observacoes: typeof observacoes === 'string' ? observacoes.trim() || null : null,
            created_by_email: user.email,
          })
          .select('*')
          .single();

        if (error) {
          console.error('[CREATE_GUIA_QI_ERROR]', error);
          res.status(500).json({ error: 'Erro ao salvar Guia de QI.' });
          return;
        }

        await recordAuditLog({
          actor_email: user.email,
          actor_perfil: user.perfil,
          acao: 'CRIAR_GUIA_QI',
          entidade: 'guias_qi',
          entidade_id: created.id,
          detalhes: { numero_lote: created.numero_lote, total_servidores: servidores.length },
        });

        res.status(201).json({ guia: created });
      } catch (err) {
        console.error('[CREATE_GUIA_QI_EXCEPTION]', err);
        res.status(500).json({ error: 'Erro interno ao criar Guia de QI.' });
      }
    },
  );

  app.put(
    '/api/guias-qi/:id',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const { id } = req.params;
        const { numero_lote, mes_referencia, servidores, observacoes } = req.body || {};

        const supabase = getSupabaseAdmin();
        const { data: existing } = await supabase
          .from('guias_qi')
          .select('*')
          .eq('id', id)
          .maybeSingle();

        if (!existing) {
          res.status(404).json({ error: 'Guia de QI não encontrada.' });
          return;
        }

        if (user.perfil !== 'ADMIN_SRE' && existing.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Acesso negado para editar esta guia.' });
          return;
        }

        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(existing.status)) {
          res.status(400).json({
            error: 'Somente guias em preenchimento ou devolvidas podem ser editadas.',
          });
          return;
        }

        const { data: updated, error } = await supabase
          .from('guias_qi')
          .update({
            numero_lote: numero_lote || existing.numero_lote,
            mes_referencia: mes_referencia || existing.mes_referencia,
            servidores: Array.isArray(servidores) ? servidores : existing.servidores,
            observacoes:
              observacoes !== undefined ? String(observacoes).trim() || null : existing.observacoes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)
          .select('*')
          .single();

        if (error) {
          res.status(500).json({ error: 'Erro ao atualizar Guia de QI.' });
          return;
        }

        res.json({ guia: updated });
      } catch (err) {
        console.error('[UPDATE_GUIA_QI_ERROR]', err);
        res.status(500).json({ error: 'Erro interno ao atualizar Guia de QI.' });
      }
    },
  );

  app.post('/api/guias-qi/:id/tramitar', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const { acao, motivo_devolucao, parecer } = req.body || {};

      const supabase = getSupabaseAdmin();
      const { data: guia } = await supabase.from('guias_qi').select('*').eq('id', id).maybeSingle();

      if (!guia) {
        res.status(404).json({ error: 'Guia de QI não encontrada.' });
        return;
      }

      const nowIso = new Date().toISOString();
      let updates: Record<string, unknown> = { updated_at: nowIso };

      if (acao === 'ENVIAR_DIRETOR') {
        if (!['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão para enviar ao Diretor.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Guia pertence a outra escola.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status)) {
          res.status(400).json({ error: 'Status inválido para envio ao Diretor.' });
          return;
        }
        updates.status = 'AGUARDANDO_ASSINATURA';
        updates.motivo_devolucao = null;
        updates.signature_emissor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({
            tipo: 'EMISSOR_QI',
            guia_id: id,
            email: user.email,
            signed_at: nowIso,
          }),
        };
      } else if (acao === 'ASSINAR_DIRETOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Diretor pode assinar e enviar à SRE.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Guia pertence a outra escola.' });
          return;
        }
        if (!['AGUARDANDO_ASSINATURA', 'EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status)) {
          res.status(400).json({ error: 'Guia não está disponível para assinatura da direção.' });
          return;
        }
        updates.status = 'AGUARDANDO_TAXACAO';
        updates.motivo_devolucao = null;
        updates.signature_diretor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({
            tipo: 'DIRETOR_QI',
            guia_id: id,
            email: user.email,
            signed_at: nowIso,
          }),
        };
      } else if (acao === 'DEVOLVER_EMISSOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão para devolver ao emissor.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o motivo da devolução.' });
          return;
        }
        updates.status = 'EM_PREENCHIMENTO';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else if (acao === 'APROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Taxador SRE ou Admin pode homologar.' });
          return;
        }
        if (user.perfil === 'TAXADOR' && user.sre_id && guia.sre_id !== user.sre_id) {
          res.status(403).json({ error: 'Guia pertence a outra SRE.' });
          return;
        }
        if (guia.status !== 'AGUARDANDO_TAXACAO') {
          res.status(400).json({ error: 'Somente guias aguardando taxação podem ser homologadas.' });
          return;
        }
        updates.status = 'APROVADA';
        updates.motivo_devolucao = null;
        updates.homologacao_taxador = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          homologado_em: nowIso,
          parecer: typeof parecer === 'string' ? parecer.trim() || 'Homologada pela SRE' : 'Homologada pela SRE',
          hash: createSignatureHash({
            tipo: 'TAXADOR_QI',
            guia_id: id,
            email: user.email,
            homologado_em: nowIso,
          }),
        };
      } else if (acao === 'REPROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão para devolver guia.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o parecer/motivo da devolução.' });
          return;
        }
        updates.status = 'REPROVADA';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else {
        res.status(400).json({ error: 'Ação de tramitação inválida.' });
        return;
      }

      const { data: updated, error } = await supabase
        .from('guias_qi')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(500).json({ error: 'Erro ao tramitar Guia de QI.' });
        return;
      }

      await recordAuditLog({
        actor_email: user.email,
        actor_perfil: user.perfil,
        acao: `QI_${acao}`,
        entidade: 'guias_qi',
        entidade_id: id,
        detalhes: { novo_status: updates.status },
      });

      res.json({ guia: updated });
    } catch (err) {
      console.error('[TRAMITAR_QI_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao tramitar Guia de QI.' });
    }
  });

  app.delete('/api/guias-qi/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const supabase = getSupabaseAdmin();

      const { data: guia } = await supabase.from('guias_qi').select('*').eq('id', id).maybeSingle();
      if (!guia) {
        res.status(404).json({ error: 'Guia não encontrada.' });
        return;
      }

      if (user.perfil !== 'ADMIN_SRE') {
        if (guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para excluir esta guia.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status)) {
          res.status(400).json({ error: 'Não é possível excluir uma guia já tramitada.' });
          return;
        }
      }

      const { error } = await supabase.from('guias_qi').delete().eq('id', id);
      if (error) {
        res.status(500).json({ error: 'Erro ao excluir Guia de QI.' });
        return;
      }

      res.json({ deleted: true });
    } catch (err) {
      console.error('[DELETE_QI_ERROR]', err);
      res.status(500).json({ error: 'Erro ao excluir Guia de QI.' });
    }
  });

  // ============================================================================
  // GUIAS DE FALTAS E OCORRÊNCIAS
  // ============================================================================
  app.get('/api/guias-faltas', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseAdmin();

      let query = supabase
        .from('guias_faltas')
        .select('*')
        .order('created_at', { ascending: false });

      if (user.perfil === 'DIRETOR' || user.perfil === 'SECRETARIO') {
        if (!user.escola_id) {
          res.json({ guias: [] });
          return;
        }
        query = query.eq('escola_id', user.escola_id);
      } else if (user.perfil === 'TAXADOR' && user.sre_id) {
        query = query.eq('sre_id', user.sre_id);
      }

      const [{ data: guias, error }, { data: escolas }, { data: sres }] = await Promise.all([
        query,
        supabase.from('escolas').select('id, nome, codigo_inep, municipio'),
        supabase.from('sres').select('id, nome'),
      ]);

      if (error) {
        res.status(500).json({ error: 'Erro ao listar Guias de Faltas.' });
        return;
      }

      const escolaMap = new Map((escolas || []).map((e) => [e.id, e]));
      const sreMap = new Map((sres || []).map((s) => [s.id, s]));

      const enriched = (guias || []).map((g) => {
        const esc = g.escola_id ? escolaMap.get(g.escola_id) : null;
        const sre = g.sre_id ? sreMap.get(g.sre_id) : null;
        return {
          ...g,
          escola_nome: esc?.nome || 'Unidade Escolar não vinculada',
          escola_codigo: esc?.codigo_inep || '—',
          sre_nome: sre?.nome || '—',
        };
      });

      res.json({ guias: enriched });
    } catch (err) {
      console.error('[LIST_GUIAS_FALTAS_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao listar Guias de Faltas.' });
    }
  });

  app.post(
    '/api/guias-faltas',
    requireAuth,
    requireRole(['SECRETARIO', 'DIRETOR', 'ADMIN_SRE']),
    async (req: AuthRequest, res) => {
      try {
        const user = req.authUser!;
        const {
          escola_id,
          mes_referencia,
          masp,
          nome_servidor,
          cargo,
          vinculo,
          motivo,
          periodo_inicio,
          periodo_fim,
          dias,
          informacoes,
        } = req.body || {};

        const targetEscolaId =
          user.perfil === 'ADMIN_SRE' ? escola_id || user.escola_id : user.escola_id;

        if (!targetEscolaId) {
          res.status(400).json({
            error: 'Sua conta precisa estar vinculada a uma Unidade Escolar para registrar faltas.',
          });
          return;
        }

        if (!masp || !nome_servidor || !cargo || !motivo || !informacoes || !mes_referencia) {
          res.status(400).json({ error: 'Preencha todos os campos obrigatórios da ocorrência.' });
          return;
        }

        const supabase = getSupabaseAdmin();

        if (user.perfil !== 'ADMIN_SRE') {
          const { data: setting } = await supabase
            .from('system_settings')
            .select('value')
            .eq('key', 'janela_faltas_aberta')
            .maybeSingle();
          if (setting && setting.value === 'false') {
            res.status(403).json({
              error: 'A janela de lançamento de Faltas/Ocorrências está fechada pela administração.',
            });
            return;
          }
        }

        const { data: escola } = await supabase
          .from('escolas')
          .select('id, sre_id')
          .eq('id', targetEscolaId)
          .maybeSingle();

        const { data: created, error } = await supabase
          .from('guias_faltas')
          .insert({
            escola_id: targetEscolaId,
            sre_id: escola?.sre_id || user.sre_id || null,
            mes_referencia: String(mes_referencia).trim(),
            masp: String(masp).trim(),
            nome_servidor: String(nome_servidor).trim(),
            cargo: String(cargo).trim(),
            vinculo: vinculo === 'Contratado' ? 'Contratado' : 'Efetivo',
            motivo: String(motivo).trim(),
            periodo_inicio: periodo_inicio || null,
            periodo_fim: periodo_fim || null,
            dias: Math.max(1, Number(dias) || 1),
            informacoes: String(informacoes).trim(),
            status: 'EM_PREENCHIMENTO',
            created_by_email: user.email,
          })
          .select('*')
          .single();

        if (error) {
          console.error('[CREATE_GUIA_FALTAS_ERROR]', error);
          res.status(500).json({ error: 'Erro ao salvar Guia de Faltas.' });
          return;
        }

        await recordAuditLog({
          actor_email: user.email,
          actor_perfil: user.perfil,
          acao: 'CRIAR_GUIA_FALTAS',
          entidade: 'guias_faltas',
          entidade_id: created.id,
          detalhes: { masp: created.masp, nome_servidor: created.nome_servidor },
        });

        res.status(201).json({ guia: created });
      } catch (err) {
        console.error('[CREATE_GUIA_FALTAS_EXCEPTION]', err);
        res.status(500).json({ error: 'Erro interno ao criar Guia de Faltas.' });
      }
    },
  );

  app.post('/api/guias-faltas/:id/tramitar', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const { acao, motivo_devolucao, parecer } = req.body || {};

      const supabase = getSupabaseAdmin();
      const { data: guia } = await supabase
        .from('guias_faltas')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!guia) {
        res.status(404).json({ error: 'Registro de falta não encontrado.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const updates: Record<string, unknown> = { updated_at: nowIso };

      if (acao === 'ENVIAR_DIRETOR') {
        if (!['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Registro pertence a outra escola.' });
          return;
        }
        updates.status = 'AGUARDANDO_ASSINATURA';
        updates.motivo_devolucao = null;
        updates.signature_emissor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({ tipo: 'EMISSOR_FALTAS', id, email: user.email, nowIso }),
        };
      } else if (acao === 'ASSINAR_DIRETOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Diretor pode assinar e encaminhar à SRE.' });
          return;
        }
        if (user.perfil !== 'ADMIN_SRE' && guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Registro pertence a outra escola.' });
          return;
        }
        updates.status = 'AGUARDANDO_TAXACAO';
        updates.motivo_devolucao = null;
        updates.signature_diretor = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          signed_at: nowIso,
          hash: createSignatureHash({ tipo: 'DIRETOR_FALTAS', id, email: user.email, nowIso }),
        };
      } else if (acao === 'DEVOLVER_EMISSOR') {
        if (!['DIRETOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o motivo da devolução.' });
          return;
        }
        updates.status = 'EM_PREENCHIMENTO';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else if (acao === 'APROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Somente Taxador SRE ou Admin pode homologar.' });
          return;
        }
        updates.status = 'APROVADA';
        updates.motivo_devolucao = null;
        updates.homologacao_taxador = {
          nome: user.nome,
          email: user.email,
          masp: user.masp || 'Não informado',
          homologado_em: nowIso,
          parecer: typeof parecer === 'string' ? parecer.trim() || 'Homologada pela SRE' : 'Homologada pela SRE',
          hash: createSignatureHash({ tipo: 'TAXADOR_FALTAS', id, email: user.email, nowIso }),
        };
      } else if (acao === 'REPROVAR_TAXADOR') {
        if (!['TAXADOR', 'ADMIN_SRE'].includes(user.perfil)) {
          res.status(403).json({ error: 'Sem permissão.' });
          return;
        }
        if (!motivo_devolucao || !String(motivo_devolucao).trim()) {
          res.status(400).json({ error: 'Informe o motivo da devolução.' });
          return;
        }
        updates.status = 'REPROVADA';
        updates.motivo_devolucao = String(motivo_devolucao).trim();
      } else {
        res.status(400).json({ error: 'Ação inválida.' });
        return;
      }

      const { data: updated, error } = await supabase
        .from('guias_faltas')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        res.status(500).json({ error: 'Erro ao tramitar ocorrência.' });
        return;
      }

      await recordAuditLog({
        actor_email: user.email,
        actor_perfil: user.perfil,
        acao: `FALTAS_${acao}`,
        entidade: 'guias_faltas',
        entidade_id: id,
        detalhes: { novo_status: updates.status },
      });

      res.json({ guia: updated });
    } catch (err) {
      console.error('[TRAMITAR_FALTAS_ERROR]', err);
      res.status(500).json({ error: 'Erro interno ao tramitar ocorrência.' });
    }
  });

  app.delete('/api/guias-faltas/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { id } = req.params;
      const supabase = getSupabaseAdmin();

      const { data: guia } = await supabase
        .from('guias_faltas')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!guia) {
        res.status(404).json({ error: 'Registro não encontrado.' });
        return;
      }

      if (user.perfil !== 'ADMIN_SRE') {
        if (guia.escola_id !== user.escola_id) {
          res.status(403).json({ error: 'Sem permissão para excluir.' });
          return;
        }
        if (!['EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status)) {
          res.status(400).json({ error: 'Não é possível excluir registro já tramitado.' });
          return;
        }
      }

      const { error } = await supabase.from('guias_faltas').delete().eq('id', id);
      if (error) {
        res.status(500).json({ error: 'Erro ao excluir registro.' });
        return;
      }

      res.json({ deleted: true });
    } catch (err) {
      console.error('[DELETE_FALTAS_ERROR]', err);
      res.status(500).json({ error: 'Erro ao excluir registro.' });
    }
  });

  registerExtendedRoutes(app);

  // Fallback JSON 404 para rotas /api não encontradas
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `Rota ${req.originalUrl} não encontrada.` });
  });

  return app;
}
