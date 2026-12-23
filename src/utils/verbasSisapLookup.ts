import verbasData from '../data/verbas_sisap_ativas.json';

export interface VerbaSisapInfo {
  descricao: string;
  tipo: string;
}

const VERBAS_MAP = verbasData as Record<string, VerbaSisapInfo>;

/**
 * Normaliza o código da verba removendo espaços e zeros à esquerda
 * quando o valor for puramente numérico (mantendo '0' caso seja só zeros).
 */
export function normalizeCodigoVerba(codigo?: string | null): string {
  const trimmed = (codigo ?? '').trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+/, '') || '0';
  }
  return trimmed;
}

/**
 * Consulta uma verba ativa na tabela oficial SISAP 2026 pelo código.
 * Trata espaços e zeros à esquerda; retorna null caso não localizada.
 */
export function lookupVerbaSisap(codigo?: string | null): VerbaSisapInfo | null {
  const trimmed = (codigo ?? '').trim();
  if (!trimmed) return null;

  const normalized = normalizeCodigoVerba(trimmed);
  if (Object.prototype.hasOwnProperty.call(VERBAS_MAP, normalized)) {
    return VERBAS_MAP[normalized];
  }

  if (normalized !== trimmed && Object.prototype.hasOwnProperty.call(VERBAS_MAP, trimmed)) {
    return VERBAS_MAP[trimmed];
  }

  return null;
}

/**
 * Formata o código junto à descrição oficial da verba (quando encontrada).
 * Ex.: "381 - ADICIONAL POR EXIGENCIA CURRICULAR - AEC" ou apenas o código livre.
 */
export function formatVerbaComDescricao(codigo?: string | null): string {
  const trimmed = (codigo ?? '').trim();
  if (!trimmed) return '';
  const info = lookupVerbaSisap(trimmed);
  if (!info) return trimmed;
  return `${trimmed} - ${info.descricao}`;
}
