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

export interface HistoricoAfastamento {
  id: string;
  cod_sit_af: string;
  inicio: string;
  fim: string;
  observacao?: string;
}

export interface LinhaAtribuicaoItem {
  grupo?: string;
  natureza?: string;
  componente?: string;
  componente_extenso?: string;
  aulas_semanais?: number;
  aulas_mensais?: number;
  turno?: string;
}

export interface CodigosVerbaCredito {
  contratoPrincipal?: string;
  aec?: string;
  segundaAdmissao?: string;
  inss?: string;
  ipsemg?: string;
  debitoSegundaAdmissao?: string;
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
  grupo_codigo?: string;
  natureza_codigo?: string;
  linhas_atribuicao?: LinhaAtribuicaoItem[];
  historico_afastamentos?: HistoricoAfastamento[];
  origemTipo?: 'PDF' | 'MANUAL';
  motivo_codigo?: number | null;
  is_dispensa?: boolean;
  taxacao?: string;
  componente_curricular?: string;
  codigos_verba?: CodigosVerbaCredito;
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
  origem_tipo?: string | null;
  raw_text?: string | null;
  is_unified?: boolean | null;
  unified_from_ids?: string[] | null;
}

export type GuiaOcorrenciaRecord = GuiaQiRecord;

export interface RequerimentoRecord {
  id: string;
  guia_ocorrencia_id: string;
  escola_id: string | null;
  masp: string;
  nome_servidor: string;
  tipo_ocorrencia: string;
  periodo: string | null;
  origem_tipo: string;
  dados: Record<string, unknown>;
  created_by_email: string | null;
  created_at: string;
}

export interface GuiaFaltasRecord {
  id: string;
  escola_id: string;
  sre_id: string | null;
  escola_nome?: string;
  escola_codigo?: string;
  escola_municipio?: string;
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

export interface FaixaPrevidenciaria {
  id?: string;
  faixa_ordem: number;
  valor_min: number;
  valor_max: number;
  aliquota: number;
  parcela_deduzir: number;
  vigencia_ano?: number;
}

export interface CargoValorReferencia {
  vencimentoIntegral: number;
  valorDiaAula: number;
}

export interface TaxasGlobaisConfig {
  anoVigencia: number;
  salarioMinimo: number;
  aliquotaIpsemg: number;
  tetoInss: number;
  cargos: Record<string, CargoValorReferencia>;
  atualizadoPor?: string | null;
  atualizadoEm?: string | null;
}

export interface ComponenteCurricularItem {
  codigo: string;
  descricao: string;
}

export interface MatrizUploadStatusItem {
  ultimoUpload: string | null;
  nomeArquivo: string | null;
  totalRegistros: number;
  atualizadoPor?: string | null;
}

export interface MatrizStatusMap {
  componentes: MatrizUploadStatusItem;
  inss: MatrizUploadStatusItem;
  rpps: MatrizUploadStatusItem;
}

export interface SreMetricsResponse {
  totais: {
    geral: number;
    qi: number;
    ocorrencia: number;
    faltas: number;
  };
  byStatus: {
    EM_PREENCHIMENTO: number;
    AGUARDANDO_ASSINATURA: number;
    AGUARDANDO_TAXACAO: number;
    APROVADA: number;
    REPROVADA: number;
  };
  porEscola: {
    escola_id: string;
    escola_nome: string;
    municipio: string;
    pendentes: number;
    aprovadas: number;
    devolvidas: number;
    total: number;
  }[];
}

export interface RetentionStatusResponse {
  cutoffDate: string;
  retentionDays: number;
  expiredCounts: {
    qi: number;
    ocorrencia: number;
    faltas: number;
  };
}

export interface SuporteChamado {
  id: string;
  protocolo: string;
  autor_email: string;
  autor_nome: string;
  autor_perfil: string;
  escola_id: string | null;
  escola_nome: string | null;
  sre_id: string | null;
  assunto: string;
  categoria: string;
  prioridade: 'BAIXA' | 'NORMAL' | 'ALTA' | 'URGENTE';
  mensagem: string;
  status: 'ABERTO' | 'EM_ATENDIMENTO' | 'RESOLVIDO' | 'FECHADO';
  resposta: string | null;
  respondido_por: string | null;
  respondido_em: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificacaoUrgente {
  id: string;
  sre_id: string | null;
  titulo: string;
  mensagem: string;
  tipo: string;
  referencia_id: string | null;
  lida: boolean;
  dispensada: boolean;
  created_at: string;
}

export interface PublicConferenciaData {
  id: string;
  tipo: string;
  numero_lote: string;
  mes_referencia: string;
  status: GuiaStatus;
  escola_nome: string;
  escola_codigo: string;
  escola_municipio: string;
  sre_nome: string;
  total_servidores: number;
  signature_emissor: {
    nome: string;
    signed_at: string;
    hash: string;
  } | null;
  signature_diretor: {
    nome: string;
    signed_at: string;
    hash: string;
  } | null;
  homologacao_taxador: {
    nome: string;
    signed_at: string;
    hash: string;
    parecer?: string;
  } | null;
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
