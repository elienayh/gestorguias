-- ==============================================================================
-- G-GUIA.IA — SCHEMA SUPABASE (POSTGRESQL) COMPLETO E RETROCOMPATÍVEL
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
  origem_tipo TEXT DEFAULT 'MANUAL',
  raw_text TEXT,
  is_unified BOOLEAN NOT NULL DEFAULT false,
  unified_from_ids JSONB DEFAULT '[]'::jsonb,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.guias_qi ADD COLUMN IF NOT EXISTS origem_tipo TEXT DEFAULT 'MANUAL';
ALTER TABLE public.guias_qi ADD COLUMN IF NOT EXISTS raw_text TEXT;
ALTER TABLE public.guias_qi ADD COLUMN IF NOT EXISTS is_unified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.guias_qi ADD COLUMN IF NOT EXISTS unified_from_ids JSONB DEFAULT '[]'::jsonb;

-- 5. Guias de Ocorrências (Fluxo paralelo ao QI + Requerimentos)
CREATE TABLE IF NOT EXISTS public.guias_ocorrencia (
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
  origem_tipo TEXT DEFAULT 'MANUAL',
  raw_text TEXT,
  is_unified BOOLEAN NOT NULL DEFAULT false,
  unified_from_ids JSONB DEFAULT '[]'::jsonb,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Requerimentos vinculados às Guias de Ocorrência
CREATE TABLE IF NOT EXISTS public.requerimentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guia_ocorrencia_id UUID REFERENCES public.guias_ocorrencia(id) ON DELETE CASCADE,
  escola_id UUID REFERENCES public.escolas(id) ON DELETE CASCADE,
  masp TEXT NOT NULL,
  nome_servidor TEXT NOT NULL,
  tipo_ocorrencia TEXT NOT NULL,
  periodo TEXT,
  origem_tipo TEXT NOT NULL DEFAULT 'MANUAL',
  dados JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Guias de Faltas e Ocorrências de Frequência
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

-- 8. Configurações Globais e Prazos de Envio
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Logs de Auditoria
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

-- 10. Central de Matrizes Curriculares e Previdenciárias
CREATE TABLE IF NOT EXISTS public.componentes_curriculares (
  codigo_componente TEXT PRIMARY KEY,
  descricao_extenso TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.matrizes_upload_metadata (
  tipo TEXT PRIMARY KEY,
  ultimo_upload_arquivo TEXT,
  total_registros INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.calculadora_faixas_inss (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faixa_ordem INTEGER NOT NULL,
  valor_min NUMERIC NOT NULL,
  valor_max NUMERIC NOT NULL,
  aliquota NUMERIC NOT NULL,
  parcela_deduzir NUMERIC NOT NULL,
  vigencia_ano INTEGER NOT NULL DEFAULT 2026
);

CREATE TABLE IF NOT EXISTS public.calculadora_faixas_rpps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faixa_ordem INTEGER NOT NULL,
  valor_min NUMERIC NOT NULL,
  valor_max NUMERIC NOT NULL,
  aliquota NUMERIC NOT NULL,
  parcela_deduzir NUMERIC NOT NULL,
  vigencia_ano INTEGER NOT NULL DEFAULT 2026
);

-- 11. Central de Suporte / Chamados e Notificações Urgentes
CREATE TABLE IF NOT EXISTS public.suporte_chamados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  protocolo TEXT UNIQUE NOT NULL,
  autor_email TEXT NOT NULL,
  autor_nome TEXT NOT NULL,
  autor_perfil TEXT NOT NULL,
  escola_id UUID REFERENCES public.escolas(id) ON DELETE SET NULL,
  escola_nome TEXT,
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  assunto TEXT NOT NULL,
  categoria TEXT NOT NULL DEFAULT 'DUVIDA_TAXACAO',
  prioridade TEXT NOT NULL DEFAULT 'NORMAL',
  mensagem TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO', 'EM_ATENDIMENTO', 'RESOLVIDO', 'FECHADO')),
  resposta TEXT,
  respondido_por TEXT,
  respondido_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notificacoes_urgentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  destinatario_email TEXT,
  sre_id UUID REFERENCES public.sres(id) ON DELETE SET NULL,
  titulo TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'ALERTA',
  referencia_id TEXT,
  lida BOOLEAN NOT NULL DEFAULT false,
  dispensada BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS idx_authorized_users_email ON public.authorized_users(email);
CREATE INDEX IF NOT EXISTS idx_escolas_sre_id ON public.escolas(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_escola ON public.guias_qi(escola_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_sre ON public.guias_qi(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_qi_status ON public.guias_qi(status);
CREATE INDEX IF NOT EXISTS idx_guias_ocorrencia_escola ON public.guias_ocorrencia(escola_id);
CREATE INDEX IF NOT EXISTS idx_guias_ocorrencia_sre ON public.guias_ocorrencia(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_ocorrencia_status ON public.guias_ocorrencia(status);
CREATE INDEX IF NOT EXISTS idx_requerimentos_guia ON public.requerimentos(guia_ocorrencia_id);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_escola ON public.guias_faltas(escola_id);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_sre ON public.guias_faltas(sre_id);
CREATE INDEX IF NOT EXISTS idx_guias_faltas_status ON public.guias_faltas(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suporte_chamados_status ON public.suporte_chamados(status);

-- Segurança: Habilitar RLS em todas as tabelas (acesso exclusivo via backend API com service_role)
ALTER TABLE public.sres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escolas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_qi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_ocorrencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requerimentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_faltas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.componentes_curriculares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matrizes_upload_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calculadora_faixas_inss ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calculadora_faixas_rpps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suporte_chamados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificacoes_urgentes ENABLE ROW LEVEL SECURITY;

-- Dados iniciais essenciais
INSERT INTO public.sres (nome, codigo, cidade, superintendente)
VALUES ('SRE Carangola', '06', 'Carangola', 'Superintendência Regional de Ensino de Carangola')
ON CONFLICT (nome) DO NOTHING;

INSERT INTO public.escolas (codigo_inep, nome, municipio, sre_id)
SELECT '5097012', 'E.E. Emília Esteves Marques', 'Carangola', id
FROM public.sres WHERE nome = 'SRE Carangola'
ON CONFLICT (codigo_inep) DO NOTHING;

INSERT INTO public.authorized_users (email, nome, perfil, ativo, created_by)
VALUES ('elienayhemerson@gmail.com', 'Elienay Hemerson', 'ADMIN_SRE', true, 'system')
ON CONFLICT (email) DO UPDATE SET
  perfil = 'ADMIN_SRE',
  ativo = true;

INSERT INTO public.system_settings (key, value, updated_by)
VALUES
  ('janela_qi_aberta', 'true', 'system'),
  ('janela_ocorrencia_aberta', 'true', 'system'),
  ('janela_faltas_aberta', 'true', 'system'),
  ('data_limite_qi', '2026-12-31T23:59', 'system'),
  ('data_limite_ocorrencia', '2026-12-31T23:59', 'system'),
  ('data_limite_faltas', '2026-12-31T23:59', 'system')
ON CONFLICT (key) DO NOTHING;

-- Faixas padrão INSS 2026 (se tabela vazia)
INSERT INTO public.calculadora_faixas_inss (faixa_ordem, valor_min, valor_max, aliquota, parcela_deduzir, vigencia_ano)
SELECT * FROM (VALUES
  (1, 0, 1518.00, 7.5, 0, 2026),
  (2, 1518.01, 2793.88, 9.0, 22.77, 2026),
  (3, 2793.89, 4190.83, 12.0, 106.59, 2026),
  (4, 4190.84, 8157.41, 14.0, 190.40, 2026)
) AS v(faixa_ordem, valor_min, valor_max, aliquota, parcela_deduzir, vigencia_ano)
WHERE NOT EXISTS (SELECT 1 FROM public.calculadora_faixas_inss LIMIT 1);

-- Faixas padrão RPPS-MG 2026 (se tabela vazia)
INSERT INTO public.calculadora_faixas_rpps (faixa_ordem, valor_min, valor_max, aliquota, parcela_deduzir, vigencia_ano)
SELECT * FROM (VALUES
  (1, 0, 1500.00, 11.0, 0, 2026),
  (2, 1500.01, 3000.00, 12.0, 15.00, 2026),
  (3, 3000.01, 6000.00, 13.0, 45.00, 2026),
  (4, 6000.01, 999999.99, 14.5, 135.00, 2026)
) AS v(faixa_ordem, valor_min, valor_max, aliquota, parcela_deduzir, vigencia_ano)
WHERE NOT EXISTS (SELECT 1 FROM public.calculadora_faixas_rpps LIMIT 1);
