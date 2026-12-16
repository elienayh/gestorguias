export type PerfilUsuario = 'ADMIN_SRE' | 'TAXADOR' | 'DIRETOR' | 'SECRETARIO';

export type GuiaStatus =
  | 'EM_PREENCHIMENTO'
  | 'AGUARDANDO_ASSINATURA'
  | 'AGUARDANDO_TAXACAO'
  | 'APROVADA'
  | 'REPROVADA';

export interface SreRecord {
  id: string;
  nome: string;
  codigo: string | null;
  cidade: string | null;
  superintendente: string | null;
  ativo: boolean;
  created_at: string;
}

export interface EscolaRecord {
  id: string;
  codigo_inep: string;
  nome: string;
  municipio: string | null;
  sre_id: string | null;
  sre_nome?: string | null;
  ativo: boolean;
  created_at: string;
}

export interface AuthorizedUser {
  id: string;
  email: string;
  nome: string;
  perfil: PerfilUsuario;
  sre_id: string | null;
  escola_id: string | null;
  sre_nome?: string | null;
  escola_nome?: string | null;
  escola_codigo?: string | null;
  masp: string | null;
  cpf: string | null;
  cargo: string | null;
  avatar_url: string | null;
  ativo: boolean;
  created_at: string;
}

export interface ServidorQiItem {
  id: string;
  masp: string;
  adm: string;
  nome: string;
  cargo: string;
  cod_sit_ex: string;
  cod_sit_af: string;
  periodo_inicio: string;
  periodo_fim: string;
  aulas_mensais: number;
  dias: number;
  informacoes: string;
}

export interface SignatureStamp {
  nome: string;
  email: string;
  masp: string;
  signed_at?: string;
  homologado_em?: string;
  parecer?: string;
  hash: string;
}

export interface GuiaQiRecord {
  id: string;
  numero_lote: string;
  escola_id: string;
  sre_id: string | null;
  escola_nome?: string;
  escola_codigo?: string;
  escola_municipio?: string;
  sre_nome?: string;
  mes_referencia: string;
  status: GuiaStatus;
  servidores: ServidorQiItem[];
  observacoes: string | null;
  motivo_devolucao: string | null;
  signature_emissor: SignatureStamp | null;
  signature_diretor: SignatureStamp | null;
  homologacao_taxador: SignatureStamp | null;
  created_by_email: string;
  created_at: string;
  updated_at: string;
}

export interface GuiaFaltasRecord {
  id: string;
  escola_id: string;
  sre_id: string | null;
  escola_nome?: string;
  escola_codigo?: string;
  sre_nome?: string;
  mes_referencia: string;
  masp: string;
  nome_servidor: string;
  cargo: string;
  vinculo: 'Efetivo' | 'Contratado';
  motivo: string;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  dias: number;
  informacoes: string;
  status: GuiaStatus;
  motivo_devolucao: string | null;
  signature_emissor: SignatureStamp | null;
  signature_diretor: SignatureStamp | null;
  homologacao_taxador: SignatureStamp | null;
  created_by_email: string;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_email: string;
  actor_perfil: string;
  acao: string;
  entidade: string;
  entidade_id: string | null;
  detalhes: Record<string, unknown>;
  created_at: string;
}

export const PERFIL_LABEL: Record<PerfilUsuario, string> = {
  ADMIN_SRE: 'Administrador Geral',
  TAXADOR: 'Taxador SRE',
  DIRETOR: 'Diretor Escolar',
  SECRETARIO: 'Secretário / Emissor',
};

export const STATUS_LABEL: Record<GuiaStatus, string> = {
  EM_PREENCHIMENTO: 'Em Preenchimento',
  AGUARDANDO_ASSINATURA: 'Aguardando Assinatura do Diretor',
  AGUARDANDO_TAXACAO: 'Enviada para Taxação SRE',
  APROVADA: 'Homologada pela SRE',
  REPROVADA: 'Devolvida para Correção',
};
