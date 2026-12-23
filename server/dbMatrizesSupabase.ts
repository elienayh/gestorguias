import { getSupabaseAdmin, isSupabaseServerConfigured } from './supabase.ts';

export interface FaixaPrevidenciaria {
  id?: string;
  faixa_ordem: number;
  valor_min: number;
  valor_max: number;
  aliquota: number;
  parcela_deduzir: number;
  vigencia_ano: number;
}

export interface MatrizStatus {
  tipo: string;
  ultimo_upload_arquivo: string | null;
  total_registros: number;
  updated_at: string | null;
}

export const DEFAULT_FAIXAS_INSS: FaixaPrevidenciaria[] = [
  { faixa_ordem: 1, valor_min: 0, valor_max: 1518.0, aliquota: 7.5, parcela_deduzir: 0, vigencia_ano: 2026 },
  { faixa_ordem: 2, valor_min: 1518.01, valor_max: 2793.88, aliquota: 9.0, parcela_deduzir: 22.77, vigencia_ano: 2026 },
  { faixa_ordem: 3, valor_min: 2793.89, valor_max: 4190.83, aliquota: 12.0, parcela_deduzir: 106.59, vigencia_ano: 2026 },
  { faixa_ordem: 4, valor_min: 4190.84, valor_max: 8157.41, aliquota: 14.0, parcela_deduzir: 190.4, vigencia_ano: 2026 },
];

export const DEFAULT_FAIXAS_RPPS: FaixaPrevidenciaria[] = [
  { faixa_ordem: 1, valor_min: 0, valor_max: 1500.0, aliquota: 11.0, parcela_deduzir: 0, vigencia_ano: 2026 },
  { faixa_ordem: 2, valor_min: 1500.01, valor_max: 3000.0, aliquota: 12.0, parcela_deduzir: 15.0, vigencia_ano: 2026 },
  { faixa_ordem: 3, valor_min: 3000.01, valor_max: 6000.0, aliquota: 13.0, parcela_deduzir: 45.0, vigencia_ano: 2026 },
  { faixa_ordem: 4, valor_min: 6000.01, valor_max: 999999.99, aliquota: 14.5, parcela_deduzir: 135.0, vigencia_ano: 2026 },
];

let cacheInss: FaixaPrevidenciaria[] = [...DEFAULT_FAIXAS_INSS];
let cacheRpps: FaixaPrevidenciaria[] = [...DEFAULT_FAIXAS_RPPS];

export async function listarFaixasINSS(): Promise<FaixaPrevidenciaria[]> {
  if (!isSupabaseServerConfigured) return cacheInss;
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('calculadora_faixas_inss')
      .select('*')
      .order('faixa_ordem', { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      cacheInss = data.map((r) => ({
        id: r.id,
        faixa_ordem: Number(r.faixa_ordem),
        valor_min: Number(r.valor_min),
        valor_max: Number(r.valor_max),
        aliquota: Number(r.aliquota),
        parcela_deduzir: Number(r.parcela_deduzir),
        vigencia_ano: Number(r.vigencia_ano || 2026),
      }));
    }
  } catch {
    // Fallback para cache
  }
  return cacheInss;
}

export async function listarFaixasRPPS(): Promise<FaixaPrevidenciaria[]> {
  if (!isSupabaseServerConfigured) return cacheRpps;
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('calculadora_faixas_rpps')
      .select('*')
      .order('faixa_ordem', { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      cacheRpps = data.map((r) => ({
        id: r.id,
        faixa_ordem: Number(r.faixa_ordem),
        valor_min: Number(r.valor_min),
        valor_max: Number(r.valor_max),
        aliquota: Number(r.aliquota),
        parcela_deduzir: Number(r.parcela_deduzir),
        vigencia_ano: Number(r.vigencia_ano || 2026),
      }));
    }
  } catch {
    // Fallback para cache
  }
  return cacheRpps;
}

export async function atualizarFaixasINSS(
  faixas: Omit<FaixaPrevidenciaria, 'id'>[],
  nomeArquivo = 'faixas_inss.xlsx',
  updatedBy = 'admin',
): Promise<{ inseridos: number }> {
  const clean = faixas.map((f, idx) => ({
    faixa_ordem: Number(f.faixa_ordem || idx + 1),
    valor_min: Number(f.valor_min || 0),
    valor_max: Number(f.valor_max || 0),
    aliquota: Number(f.aliquota || 0),
    parcela_deduzir: Number(f.parcela_deduzir || 0),
    vigencia_ano: Number(f.vigencia_ano || 2026),
  }));
  cacheInss = clean;

  if (isSupabaseServerConfigured && clean.length > 0) {
    try {
      const supabase = getSupabaseAdmin();
      await supabase.from('calculadora_faixas_inss').delete().gte('faixa_ordem', 0);
      await supabase.from('calculadora_faixas_inss').insert(clean);
      await supabase.from('matrizes_upload_metadata').upsert(
        {
          tipo: 'inss',
          ultimo_upload_arquivo: nomeArquivo,
          total_registros: clean.length,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tipo' },
      );
    } catch {
      // Cache atualizado mesmo sem tabela
    }
  }

  return { inseridos: clean.length };
}

export async function atualizarFaixasRPPS(
  faixas: Omit<FaixaPrevidenciaria, 'id'>[],
  nomeArquivo = 'faixas_rpps.xlsx',
  updatedBy = 'admin',
): Promise<{ inseridos: number }> {
  const clean = faixas.map((f, idx) => ({
    faixa_ordem: Number(f.faixa_ordem || idx + 1),
    valor_min: Number(f.valor_min || 0),
    valor_max: Number(f.valor_max || 0),
    aliquota: Number(f.aliquota || 0),
    parcela_deduzir: Number(f.parcela_deduzir || 0),
    vigencia_ano: Number(f.vigencia_ano || 2026),
  }));
  cacheRpps = clean;

  if (isSupabaseServerConfigured && clean.length > 0) {
    try {
      const supabase = getSupabaseAdmin();
      await supabase.from('calculadora_faixas_rpps').delete().gte('faixa_ordem', 0);
      await supabase.from('calculadora_faixas_rpps').insert(clean);
      await supabase.from('matrizes_upload_metadata').upsert(
        {
          tipo: 'rpps',
          ultimo_upload_arquivo: nomeArquivo,
          total_registros: clean.length,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tipo' },
      );
    } catch {
      // Cache atualizado mesmo sem tabela
    }
  }

  return { inseridos: clean.length };
}

export async function obterStatusMatrizes(totalComponentes: number): Promise<Record<string, MatrizStatus>> {
  const statusMap: Record<string, MatrizStatus> = {
    componentes: {
      tipo: 'componentes',
      ultimo_upload_arquivo: 'tabela_componentes_curriculares.json (base padrão)',
      total_registros: totalComponentes,
      updated_at: null,
    },
    inss: {
      tipo: 'inss',
      ultimo_upload_arquivo: 'Tabela Padrão INSS 2026',
      total_registros: cacheInss.length,
      updated_at: null,
    },
    rpps: {
      tipo: 'rpps',
      ultimo_upload_arquivo: 'Tabela Padrão RPPS-MG 2026',
      total_registros: cacheRpps.length,
      updated_at: null,
    },
  };

  if (isSupabaseServerConfigured) {
    try {
      const supabase = getSupabaseAdmin();
      const { data } = await supabase.from('matrizes_upload_metadata').select('*');
      for (const row of data || []) {
        if (row.tipo && statusMap[row.tipo]) {
          statusMap[row.tipo] = {
            tipo: row.tipo,
            ultimo_upload_arquivo: row.ultimo_upload_arquivo,
            total_registros: Number(row.total_registros || statusMap[row.tipo].total_registros),
            updated_at: row.updated_at,
          };
        }
      }
    } catch {
      // Ignora caso tabela ainda não exista
    }
  }

  return statusMap;
}

export async function calcularDescontoPrevidenciario(
  salarioBruto: number,
  regime: 'INSS' | 'RPPS',
) {
  const faixas = regime === 'INSS' ? await listarFaixasINSS() : await listarFaixasRPPS();
  if (!faixas.length || salarioBruto <= 0) {
    return {
      salarioBruto,
      regime,
      desconto: 0,
      aliquotaNominal: 0,
      aliquotaEfetiva: 0,
      parcelaDeduzir: 0,
      faixaOrdem: 1,
    };
  }

  const teto = faixas[faixas.length - 1].valor_max;
  const baseCalculo = Math.min(salarioBruto, teto);
  const faixa =
    faixas.find((f) => baseCalculo >= f.valor_min && baseCalculo <= f.valor_max) ||
    faixas[faixas.length - 1];

  const desconto = Math.max(0, baseCalculo * (faixa.aliquota / 100) - faixa.parcela_deduzir);
  const aliquotaEfetiva = salarioBruto > 0 ? (desconto / salarioBruto) * 100 : 0;

  return {
    salarioBruto,
    regime,
    desconto: Number(desconto.toFixed(2)),
    aliquotaNominal: faixa.aliquota,
    aliquotaEfetiva: Number(aliquotaEfetiva.toFixed(2)),
    parcelaDeduzir: faixa.parcela_deduzir,
    faixaOrdem: faixa.faixa_ordem,
  };
}
