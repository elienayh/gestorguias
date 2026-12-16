-- ==============================================================================
-- G-GUIA.IA — SCHEMA SUPABASE (POSTGRESQL)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- Autenticação: Exclusiva via Google OAuth (Supabase Auth) + Lista de E-mails Autorizados.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Superintendências Regionais de Ensino (SREs)
CREATE TABLE IF NOT EXISTS public.sres (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT UNIQUE NOT NULL,
  codigo TEXT,
  cidade TEXT,
  superintendente TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Unidades Escolares
CREATE TABLE IF NOT EXISTS public.escolas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_inep TEXT UNIQUE NOT NULL,
  nome TEXT NOT NULL,
  municipio TEXT,
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Usuários Autorizados (Controle de E-mails e Perfis gerenciado pelo Admin)
CREATE TABLE IF NOT EXISTS public.authorized_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  nome TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('ADMIN_SRE', 'TAXADOR', 'DIRETOR', 'SECRETARIO')),
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  escola_id UUID REFERENCES public.escolas(id) ON DELETE SET NULL,
  masp TEXT,
  cpf TEXT,
  cargo TEXT,
  avatar_url TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Guias de QI (Quadro Informativo)
CREATE TABLE IF NOT EXISTS public.guias_qi (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_lote TEXT NOT NULL,
  escola_id UUID REFERENCES public.escolas(id) ON DELETE CASCADE,
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  mes_referencia TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'EM_PREENCHIMENTO' CHECK (
    status IN ('EM_PREENCHIMENTO', 'AGUARDANDO_ASSINATURA', 'AGUARDANDO_TAXACAO', 'APROVADA', 'REPROVADA')
  ),
  servidores JSONB NOT NULL DEFAULT '[]'::jsonb,
  observacoes TEXT,
  motivo_devolucao TEXT,
  signature_emissor JSONB,
  signature_diretor JSONB,
  homologacao_taxador JSONB,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Guias de Faltas e Ocorrências
CREATE TABLE IF NOT EXISTS public.guias_faltas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  escola_id UUID REFERENCES public.escolas(id) ON DELETE CASCADE,
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  mes_referencia TEXT NOT NULL,
  masp TEXT NOT NULL,
  nome_servidor TEXT NOT NULL,
  cargo TEXT NOT NULL,
  vinculo TEXT NOT NULL DEFAULT 'Efetivo',
  motivo TEXT NOT NULL,
  periodo_inicio DATE,
  periodo_fim DATE,
  dias INTEGER NOT NULL DEFAULT 1,
  informacoes TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'EM_PREENCHIMENTO' CHECK (
    status IN ('EM_PREENCHIMENTO', 'AGUARDANDO_ASSINATURA', 'AGUARDANDO_TAXACAO', 'APROVADA', 'REPROVADA')
  ),
  motivo_devolucao TEXT,
  signature_emissor JSONB,
  signature_diretor JSONB,
  homologacao_taxador JSONB,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Configurações Globais e Prazos de Envio
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Logs de Auditoria
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email TEXT NOT NULL,
  actor_perfil TEXT NOT NULL,
  acao TEXT NOT NULL,
  entidade TEXT NOT NULL,
  entidade_id TEXT,
  detalhes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_authorized_users_email ON public.authorized_users(email);
CREATE INDEX IF NOT EXISTS idx_escolas_sre_id ON public.escolas(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_escola ON public.guias_qi(escola_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_sre ON public.guias_qi(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_status ON public.guias_qi(status);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_escola ON public.guias_faltas(escola_id);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_sre ON public.guias_faltas(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_status ON public.guias_faltas(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- Segurança: Habilitar RLS em todas as tabelas (acesso exclusivo via backend API com service_role)
ALTER TABLE public.sres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escolas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_qi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_faltas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Dados iniciais essenciais
INSERT INTO public.sres (nome, codigo, cidade, superintendente)
VALUES ('SRE Carangola', '06', 'Carangola', 'Superintendência Regional de Ensino de Carangola')
ON CONFLICT (nome) DO NOTHING;

INSERT INTO public.escolas (codigo_inep, nome, municipio, sre_id)
SELECT '5097012', 'E.E. Emília Esteves Marques', 'Carangola', id
FROM public.sres WHERE nome = 'SRE Carangola'
ON CONFLICT (codigo_inep) DO NOTHING;

INSERT INTO public.authorized_users (email, nome, perfil, ativo, created_by)
VALUES ('elienayhemerson@gmail.com', 'Administrador Principal', 'ADMIN_SRE', true, 'system')
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.system_settings (key, value, updated_by)
VALUES
  ('janela_qi_aberta', 'true', 'system'),
  ('janela_faltas_aberta', 'true', 'system'),
  ('data_limite_qi', '2026-12-31T23:59', 'system'),
  ('data_limite_faltas', '2026-12-31T23:59', 'system')
ON CONFLICT (key) DO NOTHING;
