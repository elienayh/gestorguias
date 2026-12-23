import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import type { HistoricoAfastamento, ServidorQiItem } from '../types';

function formatDateMask(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function normalizeDisplayDate(value?: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  return trimmed;
}

/**
 * Validação compatível com o sistema original:
 * - Se o servidor possui cod_sit_af preenchido (diferente de "0"), o campo Informações é obrigatório.
 * - Cada sub-afastamento exige código AF, data de início e motivo/observação.
 */
export function validateServidoresAfastamentos(servidores: ServidorQiItem[]): string | null {
  for (let i = 0; i < servidores.length; i++) {
    const s = servidores[i];
    const codAf = (s.cod_sit_af || '').trim();
    const label = s.nome?.trim() || 'Novo Servidor';

    if (codAf && codAf !== '0' && (!s.informacoes || !s.informacoes.trim())) {
      return `Erro no Registro #${i + 1} (${label}): Preencha a descrição, período ou justificativa no campo "Informações Adicionais / Campo 05" para o afastamento (Cód. AF ${codAf}).`;
    }

    const historico = Array.isArray(s.historico_afastamentos) ? s.historico_afastamentos : [];
    for (let j = 0; j < historico.length; j++) {
      const sub = historico[j];
      if (!sub.cod_sit_af || !sub.cod_sit_af.trim()) {
        return `Erro no Registro #${i + 1} (${label}) - Afastamento #${j + 1}: O código de afastamento (Cód AF) é obrigatório.`;
      }
      if (!sub.inicio || !sub.inicio.trim()) {
        return `Erro no Registro #${i + 1} (${label}) - Afastamento #${j + 1}: A data de início do afastamento é obrigatória.`;
      }
      if (!sub.observacao || !sub.observacao.trim()) {
        return `Erro no Registro #${i + 1} (${label}) - Afastamento #${j + 1}: O motivo/observação do afastamento é obrigatório.`;
      }
    }
  }
  return null;
}

interface AfastamentosSectionProps {
  afastamentos?: HistoricoAfastamento[];
  onChange: (next: HistoricoAfastamento[]) => void;
}

export function AfastamentosSection({ afastamentos = [], onChange }: AfastamentosSectionProps) {
  const handleAdd = () => {
    const novo: HistoricoAfastamento = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      cod_sit_af: '',
      inicio: '',
      fim: '',
      observacao: '',
    };
    onChange([...afastamentos, novo]);
  };

  const handleUpdate = (afIdx: number, field: keyof HistoricoAfastamento, value: string) => {
    const next = afastamentos.map((item, idx) =>
      idx === afIdx ? { ...item, [field]: value } : item,
    );
    onChange(next);
  };

  const handleRemove = (afIdx: number) => {
    onChange(afastamentos.filter((_, idx) => idx !== afIdx));
  };

  return (
    <div className="pt-3 border-t border-dashed border-slate-300 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold font-mono text-amber-900 uppercase inline-flex items-center gap-1.5">
          <CalendarOff className="w-3.5 h-3.5 text-amber-700" />
          Afastamentos Secundários do Servidor
          <span className="bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded text-[9.5px] leading-none">
            {afastamentos.length}
          </span>
        </span>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-md text-[10.5px] font-bold font-mono uppercase tracking-wide transition-colors cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Registrar Afastamento neste Servidor
        </button>
      </div>

      {afastamentos.length > 0 && (
        <div className="space-y-2">
          {afastamentos.map((af, afIdx) => (
            <div
              key={af.id || afIdx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-amber-50/60 p-2.5 rounded-lg border border-amber-200 items-end text-xs"
            >
              <div className="sm:col-span-2">
                <label className="block text-[9px] font-bold text-amber-900 uppercase font-mono mb-0.5">
                  Cód AF *
                </label>
                <input
                  type="text"
                  value={af.cod_sit_af || ''}
                  onChange={(e) => handleUpdate(afIdx, 'cod_sit_af', e.target.value)}
                  placeholder="Ex: 06"
                  className="w-full px-2 py-1.5 border border-amber-300 rounded bg-white font-mono text-xs focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[9px] font-bold text-amber-900 uppercase font-mono mb-0.5">
                  Início *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={normalizeDisplayDate(af.inicio)}
                  onChange={(e) => handleUpdate(afIdx, 'inicio', formatDateMask(e.target.value))}
                  placeholder="DD/MM/AAAA"
                  maxLength={10}
                  className="w-full px-2 py-1.5 border border-amber-300 rounded bg-white font-mono text-xs focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[9px] font-bold text-amber-900 uppercase font-mono mb-0.5">
                  Fim
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={normalizeDisplayDate(af.fim)}
                  onChange={(e) => handleUpdate(afIdx, 'fim', formatDateMask(e.target.value))}
                  placeholder="DD/MM/AAAA"
                  maxLength={10}
                  className="w-full px-2 py-1.5 border border-amber-300 rounded bg-white font-mono text-xs focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[9px] font-bold text-amber-900 uppercase font-mono mb-0.5">
                  Motivo / Observação *
                </label>
                <input
                  type="text"
                  value={af.observacao || ''}
                  onChange={(e) => handleUpdate(afIdx, 'observacao', e.target.value)}
                  placeholder="Motivo do afastamento"
                  className="w-full px-2 py-1.5 border border-amber-300 rounded bg-white font-sans text-xs focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="sm:col-span-1 flex sm:justify-end pb-0.5">
                <button
                  type="button"
                  onClick={() => handleRemove(afIdx)}
                  className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded cursor-pointer"
                  title="Remover afastamento"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
