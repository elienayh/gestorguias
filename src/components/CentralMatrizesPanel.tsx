import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Database,
  Download,
  FileSpreadsheet,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../lib/api';
import { CurrencyInput, formatBRLInput } from './CurrencyInput';
import { DEFAULT_TAXAS_GLOBAIS, mergeTaxasGlobais } from '../utils/magisterioCalculos';
import type {
  AuthorizedUser,
  ComponenteCurricularItem,
  FaixaPrevidenciaria,
  MatrizStatusMap,
  TaxasGlobaisConfig,
} from '../types';

interface CentralMatrizesPanelProps {
  currentUser: AuthorizedUser;
}

const formatBRL = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(val) ? val : 0,
  );

export function CentralMatrizesPanel({ currentUser }: CentralMatrizesPanelProps) {
  const isAdmin = currentUser.perfil === 'ADMIN_SRE';

  const [status, setStatus] = useState<MatrizStatusMap | null>(null);
  const [componentes, setComponentes] = useState<ComponenteCurricularItem[]>([]);
  const [inss, setInss] = useState<FaixaPrevidenciaria[]>([]);
  const [rpps, setRpps] = useState<FaixaPrevidenciaria[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState<{
    taxas: TaxasGlobaisConfig;
    inss: FaixaPrevidenciaria[];
    rpps: FaixaPrevidenciaria[];
  } | null>(null);

  const [taxas, setTaxas] = useState<TaxasGlobaisConfig>(() => ({
    ...DEFAULT_TAXAS_GLOBAIS,
    cargos: { ...DEFAULT_TAXAS_GLOBAIS.cargos },
  }));

  // Trava de segurança: edição SEMPRE bloqueada por padrão
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [confirmingUnlock, setConfirmingUnlock] = useState(false);
  const [savingTaxas, setSavingTaxas] = useState(false);

  const [searchComp, setSearchComp] = useState('');
  const [uploadTipo, setUploadTipo] = useState<'componentes' | 'inss' | 'rpps'>('componentes');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    const [st, cmp, tg] = await Promise.all([
      apiFetch<{ status: MatrizStatusMap }>('/api/matrizes/status').catch(() => null),
      apiFetch<{ componentes: ComponenteCurricularItem[] }>('/api/matrizes/componentes').catch(
        () => ({ componentes: [] }),
      ),
      apiFetch<{
        taxas: TaxasGlobaisConfig;
        inss: FaixaPrevidenciaria[];
        rpps: FaixaPrevidenciaria[];
      }>('/api/taxas-globais').catch(async () => {
        const fx = await apiFetch<{ inss: FaixaPrevidenciaria[]; rpps: FaixaPrevidenciaria[] }>(
          '/api/matrizes/faixas',
        ).catch(() => ({ inss: [], rpps: [] }));
        const fallbackTaxas: TaxasGlobaisConfig = {
          ...DEFAULT_TAXAS_GLOBAIS,
          cargos: { ...DEFAULT_TAXAS_GLOBAIS.cargos },
          atualizadoPor: null,
          atualizadoEm: null,
        };
        return {
          taxas: fallbackTaxas,
          inss: fx.inss || [],
          rpps: fx.rpps || [],
        };
      }),
    ]);

    if (st) setStatus(st.status);
    setComponentes(cmp.componentes || []);

    const mergedTaxas: TaxasGlobaisConfig = {
      ...mergeTaxasGlobais(tg.taxas),
      atualizadoPor: tg.taxas?.atualizadoPor || null,
      atualizadoEm: tg.taxas?.atualizadoEm || null,
    };
    const inssList = (tg.inss || []).map((f) => ({ ...f }));
    const rppsList = (tg.rpps || []).map((f) => ({ ...f }));

    setTaxas(mergedTaxas);
    setInss(inssList);
    setRpps(rppsList);
    setSavedSnapshot({
      taxas: {
        ...mergedTaxas,
        cargos: Object.fromEntries(
          Object.entries(mergedTaxas.cargos).map(([k, v]) => [k, { ...v }]),
        ),
      },
      inss: inssList.map((f) => ({ ...f })),
      rpps: rppsList.map((f) => ({ ...f })),
    });
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleDiscardEdits = () => {
    if (savedSnapshot) {
      setTaxas({
        ...savedSnapshot.taxas,
        cargos: Object.fromEntries(
          Object.entries(savedSnapshot.taxas.cargos).map(([k, v]) => [k, { ...v }]),
        ),
      });
      setInss(savedSnapshot.inss.map((f) => ({ ...f })));
      setRpps(savedSnapshot.rpps.map((f) => ({ ...f })));
    }
    setIsUnlocked(false);
    setConfirmingUnlock(false);
    setFeedback(null);
  };

  const handleSaveTaxas = async () => {
    if (!isAdmin || !isUnlocked) return;
    setSavingTaxas(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        taxas: TaxasGlobaisConfig;
        inss: FaixaPrevidenciaria[];
        rpps: FaixaPrevidenciaria[];
      }>('/api/taxas-globais', {
        method: 'PUT',
        body: JSON.stringify({
          taxas: {
            anoVigencia: Number(taxas.anoVigencia) || 2026,
            salarioMinimo: Number(taxas.salarioMinimo) || 0,
            aliquotaIpsemg: Number(taxas.aliquotaIpsemg) || 0,
            tetoInss: Number(taxas.tetoInss) || 0,
            cargos: taxas.cargos,
          },
          inss: inss.map((f, idx) => ({
            faixa_ordem: idx + 1,
            valor_min: Number(f.valor_min) || 0,
            valor_max: Number(f.valor_max) || 0,
            aliquota: Number(f.aliquota) || 0,
            parcela_deduzir: Number(f.parcela_deduzir) || 0,
            vigencia_ano: Number(taxas.anoVigencia) || 2026,
          })),
          rpps: rpps.map((f, idx) => ({
            faixa_ordem: idx + 1,
            valor_min: Number(f.valor_min) || 0,
            valor_max: Number(f.valor_max) || 0,
            aliquota: Number(f.aliquota) || 0,
            parcela_deduzir: Number(f.parcela_deduzir) || 0,
            vigencia_ano: Number(taxas.anoVigencia) || 2026,
          })),
        }),
      });

      const updatedTaxas: TaxasGlobaisConfig = {
        ...mergeTaxasGlobais(res.taxas),
        atualizadoPor: res.taxas?.atualizadoPor || currentUser.email,
        atualizadoEm: res.taxas?.atualizadoEm || new Date().toISOString(),
      };
      const updatedInss = (res.inss || inss).map((f) => ({ ...f }));
      const updatedRpps = (res.rpps || rpps).map((f) => ({ ...f }));

      setTaxas(updatedTaxas);
      setInss(updatedInss);
      setRpps(updatedRpps);
      setSavedSnapshot({
        taxas: {
          ...updatedTaxas,
          cargos: Object.fromEntries(
            Object.entries(updatedTaxas.cargos).map(([k, v]) => [k, { ...v }]),
          ),
        },
        inss: updatedInss.map((f) => ({ ...f })),
        rpps: updatedRpps.map((f) => ({ ...f })),
      });

      // Rebloqueia automaticamente após salvar para evitar edição acidental
      setIsUnlocked(false);
      setConfirmingUnlock(false);
      setFeedback({
        type: 'success',
        text: `Taxas globais (${updatedTaxas.anoVigencia}) salvas com sucesso! Os campos foram bloqueados novamente por segurança.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar taxas globais.',
      });
    } finally {
      setSavingTaxas(false);
    }
  };

  const updateCargoField = (
    cargo: string,
    field: 'vencimentoIntegral' | 'valorDiaAula',
    val: string | number,
  ) => {
    const num = Math.max(0, typeof val === 'number' ? val : Number(val) || 0);
    setTaxas((prev) => ({
      ...prev,
      cargos: {
        ...prev.cargos,
        [cargo]: {
          ...prev.cargos[cargo],
          [field]: num,
        },
      },
    }));
  };

  const updateFaixa = (
    regime: 'inss' | 'rpps',
    index: number,
    field: keyof FaixaPrevidenciaria,
    val: string | number,
  ) => {
    const num = Math.max(0, typeof val === 'number' ? val : Number(val) || 0);
    const setter = regime === 'inss' ? setInss : setRpps;
    setter((prev) => prev.map((row, idx) => (idx === index ? { ...row, [field]: num } : row)));
  };

  const addFaixa = (regime: 'inss' | 'rpps') => {
    const setter = regime === 'inss' ? setInss : setRpps;
    setter((prev) => {
      const lastMax = prev.length > 0 ? Number(prev[prev.length - 1].valor_max) : 0;
      const nextMin = lastMax >= 900000 ? 0 : Number((lastMax + 0.01).toFixed(2));
      return [
        ...prev,
        {
          faixa_ordem: prev.length + 1,
          valor_min: nextMin,
          valor_max: Number((nextMin + 1000).toFixed(2)),
          aliquota: 0,
          parcela_deduzir: 0,
          vigencia_ano: Number(taxas.anoVigencia) || 2026,
        },
      ];
    });
  };

  const removeFaixa = (regime: 'inss' | 'rpps', index: number) => {
    const setter = regime === 'inss' ? setInss : setRpps;
    setter((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((row, idx) => ({ ...row, faixa_ordem: idx + 1 })),
    );
  };

  const handleExportAll = () => {
    try {
      const wb = XLSX.utils.book_new();

      const paramsRows = [
        { parametro: 'anoVigencia', valor: Number(taxas.anoVigencia) || 2026 },
        { parametro: 'salarioMinimo', valor: Number(taxas.salarioMinimo) || 0 },
        { parametro: 'aliquotaIpsemg', valor: Number(taxas.aliquotaIpsemg) || 0 },
        { parametro: 'tetoInss', valor: Number(taxas.tetoInss) || 0 },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(paramsRows), 'Parametros');

      const cargosRows = Object.entries(taxas.cargos).map(([cargo, val]) => ({
        cargo,
        vencimentoIntegral: Number(val.vencimentoIntegral) || 0,
        valorDiaAula: Number(val.valorDiaAula) || 0,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cargosRows), 'Cargos');

      const inssRows = inss.map((f, idx) => ({
        faixa_ordem: idx + 1,
        valor_min: Number(f.valor_min) || 0,
        valor_max: Number(f.valor_max) || 0,
        aliquota: Number(f.aliquota) || 0,
        parcela_deduzir: Number(f.parcela_deduzir) || 0,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(inssRows), 'INSS');

      const rppsRows = rpps.map((f, idx) => ({
        faixa_ordem: idx + 1,
        valor_min: Number(f.valor_min) || 0,
        valor_max: Number(f.valor_max) || 0,
        aliquota: Number(f.aliquota) || 0,
        parcela_deduzir: Number(f.parcela_deduzir) || 0,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rppsRows), 'RPPS');

      const filename = `taxas_globais_see_mg_${taxas.anoVigencia}.xlsx`;
      XLSX.writeFile(wb, filename);
      setFeedback({
        type: 'success',
        text: `Arquivo "${filename}" exportado com parâmetros, cargos, INSS e RPPS-MG.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao exportar planilha.',
      });
    }
  };

  const toCleanNum = (v: unknown, fallback = 0): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const str = String(v ?? '').trim();
    if (!str) return fallback;
    const normalized =
      str.includes(',') && str.includes('.')
        ? str.replace(/\./g, '').replace(',', '.')
        : str.replace(',', '.');
    const n = Number(normalized.replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  const handleImportAll = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isUnlocked) return;
    setFeedback(null);

    try {
      const lower = file.name.toLowerCase();
      let nextTaxas: TaxasGlobaisConfig = {
        ...taxas,
        cargos: Object.fromEntries(
          Object.entries(taxas.cargos).map(([k, v]) => [k, { ...v }]),
        ),
      };
      let nextInss = inss.map((f) => ({ ...f }));
      let nextRpps = rpps.map((f) => ({ ...f }));
      let importedSections = 0;

      if (lower.endsWith('.json')) {
        const parsed = JSON.parse(await file.text());
        if (parsed?.taxas) {
          nextTaxas = {
            ...mergeTaxasGlobais(parsed.taxas),
            atualizadoPor: taxas.atualizadoPor,
            atualizadoEm: taxas.atualizadoEm,
          };
          importedSections++;
        }
        if (Array.isArray(parsed?.inss) && parsed.inss.length > 0) {
          nextInss = parsed.inss.map((f: Record<string, unknown>, idx: number) => ({
            faixa_ordem: Math.max(1, Math.round(toCleanNum(f.faixa_ordem, idx + 1))),
            valor_min: toCleanNum(f.valor_min, 0),
            valor_max: toCleanNum(f.valor_max, 0),
            aliquota: toCleanNum(f.aliquota, 0),
            parcela_deduzir: toCleanNum(f.parcela_deduzir, 0),
            vigencia_ano: nextTaxas.anoVigencia,
          }));
          importedSections++;
        }
        if (Array.isArray(parsed?.rpps) && parsed.rpps.length > 0) {
          nextRpps = parsed.rpps.map((f: Record<string, unknown>, idx: number) => ({
            faixa_ordem: Math.max(1, Math.round(toCleanNum(f.faixa_ordem, idx + 1))),
            valor_min: toCleanNum(f.valor_min, 0),
            valor_max: toCleanNum(f.valor_max, 0),
            aliquota: toCleanNum(f.aliquota, 0),
            parcela_deduzir: toCleanNum(f.parcela_deduzir, 0),
            vigencia_ano: nextTaxas.anoVigencia,
          }));
          importedSections++;
        }
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });

        const findSheet = (nameRegex: RegExp) => {
          const found = wb.SheetNames.find((n) => nameRegex.test(n));
          return found ? wb.Sheets[found] : null;
        };

        const paramSheet = findSheet(/param/i);
        if (paramSheet) {
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(paramSheet, {
            defval: '',
          });
          for (const r of rows) {
            const key = String(r.parametro ?? r.Parametro ?? r.chave ?? '').trim();
            const val = toCleanNum(r.valor ?? r.Valor, -1);
            if (val < 0) continue;
            if (/^ano/i.test(key)) nextTaxas.anoVigencia = Math.round(val);
            if (/salario/i.test(key)) nextTaxas.salarioMinimo = Number(val.toFixed(2));
            if (/ipsemg/i.test(key)) nextTaxas.aliquotaIpsemg = Number(Math.min(50, val).toFixed(2));
            if (/teto/i.test(key)) nextTaxas.tetoInss = Number(val.toFixed(2));
          }
          importedSections++;
        }

        const cargosSheet = findSheet(/cargo/i);
        if (cargosSheet) {
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(cargosSheet, {
            defval: '',
          });
          const importedCargos: Record<string, { vencimentoIntegral: number; valorDiaAula: number }> =
            { ...nextTaxas.cargos };
          let count = 0;
          for (const r of rows) {
            const cargoName = String(r.cargo ?? r.Cargo ?? r.simbolo ?? '').trim().toUpperCase();
            if (!cargoName) continue;
            const vInt = toCleanNum(
              r.vencimentoIntegral ?? r.vencimento_integral ?? r['Vencimento Integral'],
              -1,
            );
            const vDia = toCleanNum(r.valorDiaAula ?? r.valor_dia_aula ?? r['Valor Dia/Aula'], -1);
            if (vInt >= 0 && vDia >= 0) {
              importedCargos[cargoName] = {
                vencimentoIntegral: Number(vInt.toFixed(2)),
                valorDiaAula: Number(vDia.toFixed(2)),
              };
              count++;
            }
          }
          if (count > 0) {
            nextTaxas.cargos = importedCargos;
            importedSections++;
          }
        }

        const parseFaixaSheet = (sheet: XLSX.WorkSheet | null) => {
          if (!sheet) return null;
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
          const parsed = rows
            .map((r, idx) => ({
              faixa_ordem: Math.max(
                1,
                Math.round(toCleanNum(r.faixa_ordem ?? r.ordem ?? r.faixa, idx + 1)),
              ),
              valor_min: Number(toCleanNum(r.valor_min ?? r.de, 0).toFixed(2)),
              valor_max: Number(toCleanNum(r.valor_max ?? r.ate ?? r.teto, 0).toFixed(2)),
              aliquota: Number(Math.min(100, toCleanNum(r.aliquota ?? r.aliq, 0)).toFixed(2)),
              parcela_deduzir: Number(
                toCleanNum(r.parcela_deduzir ?? r.deducao, 0).toFixed(2),
              ),
              vigencia_ano: nextTaxas.anoVigencia,
            }))
            .filter((f) => f.valor_max > 0);
          return parsed.length > 0 ? parsed : null;
        };

        const parsedInss = parseFaixaSheet(findSheet(/inss/i));
        if (parsedInss) {
          nextInss = parsedInss;
          importedSections++;
        }

        const parsedRpps = parseFaixaSheet(findSheet(/rpps/i));
        if (parsedRpps) {
          nextRpps = parsedRpps;
          importedSections++;
        }
      }

      if (importedSections === 0) {
        setFeedback({
          type: 'error',
          text: 'Nenhuma aba válida encontrada (esperado: Parametros, Cargos, INSS ou RPPS). Exporte o modelo primeiro para seguir o formato exato.',
        });
        return;
      }

      setTaxas(nextTaxas);
      setInss(nextInss);
      setRpps(nextRpps);
      setFeedback({
        type: 'success',
        text: `Arquivo "${file.name}" carregado na tela (${importedSections} seção/ões). Revise os valores abaixo e clique em "Salvar Taxas Globais" para confirmar.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao ler o arquivo importado.',
      });
    }
  };

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !isUnlocked) return;
    setBusy(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('files', uploadFile);
      const res = await apiFetch<{ totalInserido?: number; total?: number }>(
        `/api/matrizes/ingestao/${uploadTipo}`,
        {
          method: 'POST',
          body: fd,
        },
      );
      setUploadFile(null);
      setFeedback({
        type: 'success',
        text: `Matriz (${uploadTipo.toUpperCase()}) atualizada com sucesso (${res.totalInserido ?? res.total ?? '—'} registros).`,
      });
      await loadAll();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar matriz.',
      });
    } finally {
      setBusy(false);
    }
  };

  const filteredComps = componentes
    .filter((c) => {
      const t = searchComp.trim().toLowerCase();
      if (!t) return true;
      return c.codigo.toLowerCase().includes(t) || c.descricao.toLowerCase().includes(t);
    })
    .slice(0, 60);

  return (
    <div className="space-y-6">
      {/* Cabeçalho com Botão de Trava de Segurança */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Central de Matrizes Globais e Taxas Anuais
          </h2>
          <p className="text-sm text-slate-600">
            Salários base, descontos (IPSEMG, INSS, RPPS-MG) e Componentes Curriculares aplicados em
            todo o sistema.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#EBF3FA] text-[#18375B] border border-slate-300 hover:border-[#18375B] text-xs font-bold cursor-pointer shadow-xs transition-colors whitespace-nowrap"
            title="Exportar parâmetros, cargos, INSS e RPPS-MG para Excel (.xlsx)"
          >
            <Download className="w-4 h-4" />
            Exportar Tudo
          </button>

          {isAdmin && (
            <>
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx,.xls,.json"
                onChange={handleImportAll}
                className="hidden"
              />
              <button
                type="button"
                disabled={!isUnlocked}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-amber-50 text-slate-800 border border-slate-300 hover:border-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold cursor-pointer shadow-xs transition-colors whitespace-nowrap"
                title={
                  isUnlocked
                    ? 'Importar arquivo .xlsx ou .json para preencher todos os valores'
                    : 'Libere a edição primeiro para importar'
                }
              >
                <Upload className="w-4 h-4" />
                Importar Tudo
              </button>

              {!isUnlocked ? (
                <button
                  type="button"
                  onClick={() => setConfirmingUnlock(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-amber-50 text-slate-800 hover:text-amber-900 border-2 border-slate-300 hover:border-amber-400 text-xs font-bold uppercase tracking-wider cursor-pointer shadow-xs transition-colors whitespace-nowrap"
                >
                  <Lock className="w-4 h-4 text-amber-600" />
                  Liberar Edição de Taxas
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleDiscardEdits}
                    disabled={savingTaxas}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Cancelar e Bloquear
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTaxas}
                    disabled={savingTaxas}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#137333] hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider cursor-pointer shadow-sm whitespace-nowrap"
                  >
                    <Save className="w-4 h-4" />
                    {savingTaxas ? 'Salvando...' : 'Salvar Taxas Globais'}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirmação Inline antes de Liberar Edição */}
      {isAdmin && confirmingUnlock && !isUnlocked && (
        <div className="p-4 rounded-xl bg-amber-50 border-2 border-amber-400 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm animate-fadeIn">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-0.5">
              <p className="font-extrabold uppercase tracking-wide">
                Confirmar liberação de edição das taxas globais?
              </p>
              <p>
                Qualquer alteração em salário base, IPSEMG, INSS ou RPPS-MG será aplicada
                imediatamente às calculadoras de QI, Ocorrência e Taxação após salvar.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmingUnlock(false)}
              className="px-3.5 py-2 text-xs font-semibold bg-white border border-amber-300 text-amber-950 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                setIsUnlocked(true);
                setConfirmingUnlock(false);
                setFeedback(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <LockOpen className="w-3.5 h-3.5" />
              Confirmar e Liberar
            </button>
          </div>
        </div>
      )}

      {/* Aviso de Modo de Edição Ativo */}
      {isUnlocked && (
        <div className="p-3.5 rounded-xl bg-amber-100/80 border border-amber-400 flex items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-bold">
            <LockOpen className="w-4 h-4 text-amber-800 shrink-0" />
            <span>
              Modo de edição ativo — altere os valores abaixo e clique em{' '}
              <strong>Salvar Taxas Globais</strong>. Ao salvar, a trava será reativada
              automaticamente.
            </span>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#EBF3FA] border-blue-200 text-[#18375B]'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Cards de Status das Matrizes */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Status das Taxas</span>
            {isUnlocked ? (
              <LockOpen className="w-4 h-4 text-amber-600" />
            ) : (
              <Lock className="w-4 h-4 text-[#18375B]" />
            )}
          </div>
          <p className="text-lg font-display font-extrabold text-slate-900">
            {isUnlocked ? 'Edição Liberada' : 'Protegido (Bloqueado)'}
          </p>
          <p className="text-[11px] font-mono text-slate-500">Vigência {taxas.anoVigencia}</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <BookOpen className="w-4 h-4 text-[#18375B]" />
            Componentes Curriculares
          </div>
          <p className="text-xl font-mono font-bold tabular-nums text-slate-900">
            {status?.componentes.totalRegistros ?? componentes.length}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {status?.componentes.nomeArquivo || 'Base oficial integrada'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Database className="w-4 h-4 text-sky-700" />
            Faixas INSS (Contratados)
          </div>
          <p className="text-xl font-mono font-bold tabular-nums text-slate-900">
            {inss.length} faixas
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            Teto: {formatBRL(taxas.tetoInss)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <FileSpreadsheet className="w-4 h-4 text-amber-700" />
            Faixas RPPS-MG (Efetivos)
          </div>
          <p className="text-xl font-mono font-bold tabular-nums text-slate-900">
            {rpps.length} faixas
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            IPSEMG: {Number(taxas.aliquotaIpsemg).toFixed(2).replace('.', ',')}%
          </p>
        </div>
      </div>

      {/* Parâmetros Anuais Globais (Bloqueados por padrão) */}
      <section
        className={`bg-white rounded-xl overflow-hidden border transition-colors ${
          isUnlocked ? 'border-amber-400 ring-2 ring-amber-200/60' : 'border-slate-200'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isUnlocked ? (
              <LockOpen className="w-4 h-4 text-amber-700" />
            ) : (
              <Lock className="w-4 h-4 text-[#18375B]" />
            )}
            <h3 className="font-display text-sm font-bold text-slate-900">
              Parâmetros Gerais Anuais (Salário Base & Descontos)
            </h3>
          </div>
          {taxas.atualizadoEm && (
            <span className="text-[11px] font-mono text-slate-500">
              Última atualização: {new Date(taxas.atualizadoEm).toLocaleString('pt-BR')}
              {taxas.atualizadoPor ? ` · ${taxas.atualizadoPor}` : ''}
            </span>
          )}
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Ano de Vigência
            </label>
            <input
              type="number"
              min={2000}
              max={2100}
              disabled={!isUnlocked}
              value={taxas.anoVigencia}
              onChange={(e) =>
                setTaxas((p) => ({ ...p, anoVigencia: parseInt(e.target.value, 10) || 2026 }))
              }
              className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Salário Mínimo Base (R$)
            </label>
            <CurrencyInput
              disabled={!isUnlocked}
              value={taxas.salarioMinimo}
              onChangeValue={(val) => setTaxas((p) => ({ ...p, salarioMinimo: val }))}
              className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Desconto IPSEMG (%)
            </label>
            <input
              type="number"
              step="0.1"
              min={0}
              max={50}
              disabled={!isUnlocked}
              value={taxas.aliquotaIpsemg}
              onChange={(e) =>
                setTaxas((p) => ({
                  ...p,
                  aliquotaIpsemg: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                }))
              }
              className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Teto INSS (R$)
            </label>
            <CurrencyInput
              disabled={!isUnlocked}
              value={taxas.tetoInss}
              onChangeValue={(val) => setTaxas((p) => ({ ...p, tetoInss: val }))}
              className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Tabela de Vencimentos por Cargo */}
        <div className="border-t border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10.5px]">
                <th className="py-2.5 px-5 font-bold">Cargo / Símbolo SRE</th>
                <th className="py-2.5 px-4 font-bold">Vencimento Integral (R$)</th>
                <th className="py-2.5 px-4 font-bold">Valor Dia / Aula (R$)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {Object.entries(taxas.cargos).map(([cargo, val]) => (
                <tr key={cargo} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-5 font-bold text-[#18375B]">{cargo}</td>
                  <td className="py-2 px-4">
                    <CurrencyInput
                      disabled={!isUnlocked}
                      value={val.vencimentoIntegral}
                      onChangeValue={(v) => updateCargoField(cargo, 'vencimentoIntegral', v)}
                      className="w-44 px-2.5 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-700 disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="py-2 px-4">
                    <CurrencyInput
                      disabled={!isUnlocked}
                      value={val.valorDiaAula}
                      onChangeValue={(v) => updateCargoField(cargo, 'valorDiaAula', v)}
                      className="w-40 px-2.5 py-1.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-700 disabled:cursor-not-allowed"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Faixas Previdenciárias Editáveis (quando desbloqueado) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(
          [
            { key: 'inss' as const, title: 'Tabela INSS Vigente (Contratados)', rows: inss },
            { key: 'rpps' as const, title: 'Tabela RPPS-MG Vigente (Efetivos)', rows: rpps },
          ] as const
        ).map((tbl) => (
          <section
            key={tbl.key}
            className={`bg-white rounded-xl overflow-hidden border transition-colors ${
              isUnlocked ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'
            }`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-slate-900">{tbl.title}</span>
              {isUnlocked && (
                <button
                  type="button"
                  onClick={() => addFaixa(tbl.key)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#18375B] hover:bg-[#2A527A] text-white text-[10.5px] font-bold cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Faixa
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-[10.5px] uppercase">
                    <th className="py-2 px-3">Faixa</th>
                    <th className="py-2 px-2">De (R$)</th>
                    <th className="py-2 px-2">Até (R$)</th>
                    <th className="py-2 px-2">Alíq. (%)</th>
                    <th className="py-2 px-2">Dedução (R$)</th>
                    {isUnlocked && <th className="py-2 px-2 w-8" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {tbl.rows.map((f, idx) => (
                    <tr key={`${tbl.key}-${idx}`}>
                      <td className="py-2 px-3 font-bold text-slate-700">{idx + 1}ª</td>
                      <td className="py-1.5 px-2">
                        {isUnlocked ? (
                          <CurrencyInput
                            showPrefix={false}
                            value={f.valor_min}
                            onChangeValue={(v) => updateFaixa(tbl.key, idx, 'valor_min', v)}
                            className="w-24 px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                          />
                        ) : (
                          formatBRLInput(Number(f.valor_min), false)
                        )}
                      </td>
                      <td className="py-1.5 px-2">
                        {isUnlocked ? (
                          <CurrencyInput
                            showPrefix={false}
                            value={f.valor_max}
                            onChangeValue={(v) => updateFaixa(tbl.key, idx, 'valor_max', v)}
                            className="w-28 px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                          />
                        ) : Number(f.valor_max) >= 900000 ? (
                          'Sem teto'
                        ) : (
                          formatBRLInput(Number(f.valor_max), false)
                        )}
                      </td>
                      <td className="py-1.5 px-2 font-semibold">
                        {isUnlocked ? (
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={100}
                            value={f.aliquota}
                            onChange={(e) => updateFaixa(tbl.key, idx, 'aliquota', e.target.value)}
                            className="w-16 px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                          />
                        ) : (
                          `${Number(f.aliquota).toFixed(2).replace('.', ',')}%`
                        )}
                      </td>
                      <td className="py-1.5 px-2">
                        {isUnlocked ? (
                          <CurrencyInput
                            showPrefix={false}
                            value={f.parcela_deduzir}
                            onChangeValue={(v) => updateFaixa(tbl.key, idx, 'parcela_deduzir', v)}
                            className="w-24 px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                          />
                        ) : (
                          formatBRLInput(Number(f.parcela_deduzir), false)
                        )}
                      </td>
                      {isUnlocked && (
                        <td className="py-1.5 px-2 text-center">
                          {tbl.rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeFaixa(tbl.key, idx)}
                              className="p-1 text-slate-400 hover:text-[#E30613] cursor-pointer"
                              title="Remover faixa"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      {/* Upload Excel para Admin (também protegido pela trava de edição) */}
      {isAdmin && (
        <form
          onSubmit={handleUpload}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-display text-base font-bold text-slate-900">
              Atualizar Matriz via Planilha (.xlsx / .csv)
            </h3>
            {!isUnlocked && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-slate-500">
                <Lock className="w-3.5 h-3.5" /> Libere a edição acima para importar
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Matriz de Destino
              </label>
              <select
                disabled={!isUnlocked}
                value={uploadTipo}
                onChange={(e) =>
                  setUploadTipo(e.target.value as 'componentes' | 'inss' | 'rpps')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                <option value="componentes">Componentes Curriculares (codigo, descricao)</option>
                <option value="inss">
                  Faixas INSS (ordem, valor_min, valor_max, aliquota, deducao)
                </option>
                <option value="rpps">
                  Faixas RPPS-MG (ordem, valor_min, valor_max, aliquota, deducao)
                </option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Planilha Excel / CSV
              </label>
              <input
                type="file"
                disabled={!isUnlocked}
                accept=".xlsx,.xls,.csv"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                className="w-full text-xs border border-slate-300 rounded-lg p-1.5 disabled:bg-slate-100 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={busy || !uploadFile || !isUnlocked}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-50 text-white rounded-lg cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                {busy ? 'Importando...' : 'Atualizar Matriz'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Consulta Dicionário de Componentes Curriculares */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Consulta de Componentes Curriculares ({componentes.length})
          </h3>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchComp}
              onChange={(e) => setSearchComp(e.target.value)}
              placeholder="Buscar código ou disciplina..."
              className="pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-full sm:w-64"
            />
          </div>
        </div>
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-2 px-4">Código</th>
                <th className="py-2 px-4">Descrição por Extenso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredComps.map((c) => (
                <tr key={c.codigo}>
                  <td className="py-2 px-4 font-mono font-semibold text-slate-900">{c.codigo}</td>
                  <td className="py-2 px-4 text-slate-700">{c.descricao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
