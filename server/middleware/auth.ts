import type { NextFunction, Request, Response } from 'express';
import {
  getConfiguredAdminEmails,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from '../supabase.ts';

export type PerfilUsuario = 'ADMIN_SRE' | 'TAXADOR' | 'DIRETOR' | 'SECRETARIO';

export interface AuthorizedUserRecord {
  id: string;
  email: string;
  nome: string;
  perfil: PerfilUsuario;
  sre_id: string | null;
  escola_id: string | null;
  masp: string | null;
  cpf: string | null;
  cargo: string | null;
  avatar_url: string | null;
  ativo: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthorizedUserRecord;
  googleIdentity?: {
    id: string;
    email: string;
    name: string;
    avatar_url: string | null;
  };
}

export function formatSupabaseErrorMessage(error: {
  code?: string;
  message?: string;
  hint?: string;
}): string {
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();

  if (code === 'PGRST205' || code === '42P01' || msg.includes('could not find the table')) {
    return `Tabela não encontrada no Supabase (${code}). Execute o script supabase/schema.sql no SQL Editor do seu Supabase.`;
  }

  if (code === '42703' || code === 'PGRST204') {
    return `Estrutura da tabela desatualizada no Supabase (${code}: ${error.message}). Execute novamente o script supabase/schema.sql no SQL Editor.`;
  }

  if (msg.includes('invalid api key') || msg.includes('jwt') || code === 'PGRST301') {
    return 'Chave SUPABASE_SERVICE_ROLE_KEY inválida ou incompatível com o projeto Supabase.';
  }

  if (code === '42501' || msg.includes('row-level security')) {
    return 'Permissão bloqueada por RLS no Supabase. Verifique se SUPABASE_SERVICE_ROLE_KEY usa a chave service_role (e não a anon public).';
  }

  return `Erro no Supabase (${code || 'DB'}): ${error.message || 'verifique o schema e as chaves.'}`;
}

export async function recordAuditLog(params: {
  actor_email: string;
  actor_perfil: string;
  acao: string;
  entidade: string;
  entidade_id?: string | null;
  detalhes?: Record<string, unknown>;
}) {
  try {
    if (!isSupabaseServerConfigured) return;
    const supabase = getSupabaseAdmin();
    await supabase.from('audit_logs').insert({
      actor_email: params.actor_email,
      actor_perfil: params.actor_perfil,
      acao: params.acao,
      entidade: params.entidade,
      entidade_id: params.entidade_id ?? null,
      detalhes: params.detalhes ?? {},
    });
  } catch (err) {
    console.error('[AUDIT_LOG_ERROR]', err);
  }
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isSupabaseServerConfigured) {
    res.status(503).json({
      error: 'SUPABASE_NOT_CONFIGURED',
      message: 'Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Sessão não autenticada. Faça login com sua conta Google.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Token de autenticação ausente.',
    });
    return;
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: userData, error: authError } = await supabase.auth.getUser(token);

    if (authError || !userData?.user?.email) {
      res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'Sessão Google inválida ou expirada. Entre novamente.',
      });
      return;
    }

    const googleEmail = userData.user.email.trim().toLowerCase();
    const googleName =
      (userData.user.user_metadata?.full_name as string) ||
      (userData.user.user_metadata?.name as string) ||
      googleEmail.split('@')[0];
    const googleAvatar =
      (userData.user.user_metadata?.avatar_url as string) ||
      (userData.user.user_metadata?.picture as string) ||
      null;

    req.googleIdentity = {
      id: userData.user.id,
      email: googleEmail,
      name: googleName,
      avatar_url: googleAvatar,
    };

    const configuredAdmins = getConfiguredAdminEmails();
    const isDesignatedSuperAdmin = configuredAdmins.includes(googleEmail);

    const { data: existingUser, error: lookupError } = await supabase
      .from('authorized_users')
      .select('*')
      .eq('email', googleEmail)
      .maybeSingle();

    if (lookupError) {
      console.error('[AUTH_LOOKUP_ERROR]', lookupError);
      res.status(500).json({
        error: 'DB_ERROR',
        message: formatSupabaseErrorMessage(lookupError),
      });
      return;
    }

    let authorized = existingUser as AuthorizedUserRecord | null;

    // Se for um Super Admin designado (ex: elienayhemerson@gmail.com) ou tabela vazia,
    // garante cadastro e perfil ADMIN_SRE ativo automaticamente.
    if (!authorized) {
      let shouldBootstrapAdmin = isDesignatedSuperAdmin;

      if (!shouldBootstrapAdmin) {
        const { count } = await supabase
          .from('authorized_users')
          .select('*', { count: 'exact', head: true });
        if (count === 0) {
          shouldBootstrapAdmin = true;
        }
      }

      if (shouldBootstrapAdmin) {
        const { data: inserted, error: insertErr } = await supabase
          .from('authorized_users')
          .upsert(
            {
              email: googleEmail,
              nome: googleName,
              perfil: 'ADMIN_SRE',
              avatar_url: googleAvatar,
              ativo: true,
              created_by: 'bootstrap',
            },
            { onConflict: 'email' },
          )
          .select('*')
          .single();

        if (insertErr) {
          console.error('[AUTH_BOOTSTRAP_ERROR]', insertErr);
          res.status(500).json({
            error: 'DB_BOOTSTRAP_ERROR',
            message: formatSupabaseErrorMessage(insertErr),
          });
          return;
        }

        authorized = inserted as AuthorizedUserRecord;
      }
    } else if (isDesignatedSuperAdmin && (authorized.perfil !== 'ADMIN_SRE' || !authorized.ativo)) {
      const { data: promoted, error: promoteErr } = await supabase
        .from('authorized_users')
        .update({
          perfil: 'ADMIN_SRE',
          ativo: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', authorized.id)
        .select('*')
        .single();

      if (!promoteErr && promoted) {
        authorized = promoted as AuthorizedUserRecord;
      }
    }

    if (!authorized) {
      res.status(403).json({
        error: 'EMAIL_NOT_AUTHORIZED',
        email: googleEmail,
        message: `O e-mail ${googleEmail} não está cadastrado no portal. Solicite ao administrador o cadastro do seu acesso.`,
      });
      return;
    }

    if (!authorized.ativo) {
      res.status(403).json({
        error: 'USER_INACTIVE',
        email: googleEmail,
        message: `O acesso para ${googleEmail} está desativado. Contate o administrador.`,
      });
      return;
    }

    if ((!authorized.avatar_url && googleAvatar) || (!authorized.nome && googleName)) {
      await supabase
        .from('authorized_users')
        .update({
          avatar_url: authorized.avatar_url || googleAvatar,
          nome: authorized.nome || googleName,
          updated_at: new Date().toISOString(),
        })
        .eq('id', authorized.id);
      authorized.avatar_url = authorized.avatar_url || googleAvatar;
      authorized.nome = authorized.nome || googleName;
    }

    req.authUser = authorized;
    next();
  } catch (err) {
    console.error('[AUTH_MIDDLEWARE_ERROR]', err);
    res.status(500).json({
      error: 'AUTH_INTERNAL_ERROR',
      message: 'Falha ao verificar autenticação Google.',
    });
  }
}

export function requireRole(allowedRoles: PerfilUsuario[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Usuário não autenticado.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.perfil)) {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Seu perfil não possui permissão para executar esta operação.',
      });
      return;
    }
    next();
  };
}
