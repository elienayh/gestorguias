import dicionarioSeed from '../src/data/tabela_componentes_curriculares.json' with { type: 'json' };
import { getSupabaseAdmin, isSupabaseServerConfigured } from './supabase.ts';

const memoryCache: Map<string, string> = new Map(
  Object.entries(dicionarioSeed as Record<string, string>),
);

let syncedOnce = false;

export async function syncComponentesFromSupabase(): Promise<void> {
  if (!isSupabaseServerConfigured) return;
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('componentes_curriculares')
      .select('codigo_componente, descricao_extenso');
    if (error || !data) return;

    if (data.length === 0 && !syncedOnce) {
      syncedOnce = true;
      const seedRows = Array.from(memoryCache.entries()).map(([codigo_componente, descricao_extenso]) => ({
        codigo_componente,
        descricao_extenso,
      }));
      await supabase
        .from('componentes_curriculares')
        .upsert(seedRows, { onConflict: 'codigo_componente' });
    } else {
      for (const row of data) {
        if (row.codigo_componente && row.descricao_extenso) {
          memoryCache.set(String(row.codigo_componente).trim(), String(row.descricao_extenso).trim());
        }
      }
    }
    syncedOnce = true;
  } catch {
    // Fallback silencioso para cache em memória se tabela ainda não foi criada
  }
}

export function obterComponenteCurricularPorExtenso(codigo: string | number): string {
  if (!codigo) return '';
  const codigoLimpo = String(codigo).trim();
  if (!codigoLimpo) return '';

  if (memoryCache.has(codigoLimpo)) {
    return memoryCache.get(codigoLimpo)!;
  }

  const apenasNumeros = codigoLimpo.replace(/\D/g, '');
  if (apenasNumeros) {
    for (const [k, v] of memoryCache.entries()) {
      if (k.endsWith(`-${apenasNumeros}`) || k.endsWith(apenasNumeros)) {
        return v;
      }
    }
  }

  return codigoLimpo;
}

export const obterMateriaPorExtenso = obterComponenteCurricularPorExtenso;

export function listarComponentesCurriculares(): {
  codigo_componente: string;
  descricao_extenso: string;
}[] {
  return Array.from(memoryCache.entries())
    .map(([codigo_componente, descricao_extenso]) => ({
      codigo_componente,
      descricao_extenso,
    }))
    .sort((a, b) => a.codigo_componente.localeCompare(b.codigo_componente));
}

export async function atualizarComponentesCurriculares(
  entries: [string, string][],
  nomeArquivo = 'componentes_curriculares.xlsx',
  updatedBy = 'admin',
): Promise<{ inseridos: number; total: number }> {
  let inseridos = 0;
  const rows: { codigo_componente: string; descricao_extenso: string; updated_at: string }[] = [];
  const nowIso = new Date().toISOString();

  for (const [codRaw, descRaw] of entries) {
    const cod = String(codRaw || '').trim();
    const desc = String(descRaw || '').trim();
    if (!cod || !desc) continue;
    memoryCache.set(cod, desc);
    rows.push({ codigo_componente: cod, descricao_extenso: desc, updated_at: nowIso });
    inseridos += 1;
  }

  if (isSupabaseServerConfigured && rows.length > 0) {
    try {
      const supabase = getSupabaseAdmin();
      await supabase
        .from('componentes_curriculares')
        .upsert(rows, { onConflict: 'codigo_componente' });
      await supabase.from('matrizes_upload_metadata').upsert(
        {
          tipo: 'componentes',
          ultimo_upload_arquivo: nomeArquivo,
          total_registros: memoryCache.size,
          updated_by: updatedBy,
          updated_at: nowIso,
        },
        { onConflict: 'tipo' },
      );
    } catch {
      // Cache em memória permanece atualizado
    }
  }

  return { inseridos, total: memoryCache.size };
}
