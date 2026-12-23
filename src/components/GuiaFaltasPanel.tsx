import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  Info,
  Lock,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import html2pdf from 'html2pdf.js';
import { apiFetch } from '../lib/api';
import {
  type AuthorizedUser,
  type EscolaRecord,
  type GuiaFaltasRecord,
  type GuiaStatus,
} from '../types';
import {
  REGRAS_FALTAS,
  REGRAS_GERAIS_FALTAS,
  BUCKET_LABELS,
  calcularFaltaSeeMg,
  formatHa,
  getRegraFaltaById,
  inferTipoFaltaFromMotivo,
  type BucketDesconto,
  type TipoFaltaId,
} from '../utils/faltasRegras';
import { StatusLabel } from './StatusLabel';

interface GuiaFaltasPanelProps {
  currentUser: AuthorizedUser;
  guias: GuiaFaltasRecord[];
  escolas: EscolaRecord[];
  settings?: Record<string, string>;
  onRefresh: () => Promise<void>;
}

const CARGO_SUGGESTIONS = [
  'PEB - Professor de Educação Básica',
  'EEB - Especialista em Educação Básica',
  'ATB - Assistente Técnico de Educação Básica',
  'ASB - Auxiliar de Serviços de Educação Básica',
  'AEB - Analista de Educação Básica',
  'TDE - Técnico da Educação',
];

interface FaltasDraft {
  showCreate: boolean;
  editingId: string | null;
  escolaId: string;
  mesReferencia: string;
  masp: string;
  nomeServidor: string;
  cargo: string;
  vinculo: 'Efetivo' | 'Contratado';
  tipoFaltaId: TipoFaltaId;
  motivo: string;
  periodoInicio: string;
  periodoFim: string;
  dias: number;
  qtdAulasDia: string;
  qtdHorasModulo: string;
  cadastrosMensais: Partial<Record<BucketDesconto, string>>;
  saldosCascata: Partial<Record<BucketDesconto, string>>;
  mgData: string;
  mgPagina: string;
  mgColuna: string;
  diasRestantes: string;
  informacoes: string;
  manualTextOverride: boolean;
}

function getFaltasDraftKey(userId: string) {
  return `gguia_draft_faltas:${userId}`;
}

function loadFaltasDraft(userId: string): Partial<FaltasDraft> {
  try {
    const raw = sessionStorage.getItem(getFaltasDraftKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<FaltasDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function GuiaFaltasPanel({
  currentUser,
  guias,
  escolas,
  settings = {},
  onRefresh,
}: GuiaFaltasPanelProps) {
  const initialDraft = loadFaltasDraft(currentUser.id);
  const mirrorRef = useRef<HTMLDivElement | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | GuiaStatus>('TODOS');
  const [showCreate, setShowCreate] = useState(Boolean(initialDraft.showCreate));
  const [editingId, setEditingId] = useState<string | null>(initialDraft.editingId || null);
  const [previewItem, setPreviewItem] = useState<GuiaFaltasRecord | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const [returnTarget, setReturnTarget] = useState<{
    item: GuiaFaltasRecord;
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR';
  } | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const [escolaId, setEscolaId] = useState(
    initialDraft.escolaId ?? (currentUser.escola_id || ''),
  );
  const [mesReferencia, setMesReferencia] = useState(
    initialDraft.mesReferencia || new Date().toISOString().slice(0, 7),
  );
  const [masp, setMasp] = useState(initialDraft.masp || '');
  const [nomeServidor, setNomeServidor] = useState(initialDraft.nomeServidor || '');
  const [cargo, setCargo] = useState(initialDraft.cargo || CARGO_SUGGESTIONS[0]);
  const [vinculo, setVinculo] = useState<'Efetivo' | 'Contratado'>(
    initialDraft.vinculo || 'Efetivo',
  );
  const initialTipoId: TipoFaltaId =
    initialDraft.tipoFaltaId ||
    (initialDraft.motivo ? inferTipoFaltaFromMotivo(initialDraft.motivo) : REGRAS_FALTAS[0].id);

  const [tipoFaltaId, setTipoFaltaId] = useState<TipoFaltaId>(initialTipoId);
  const [motivo, setMotivo] = useState(
    initialDraft.motivo || getRegraFaltaById(initialTipoId).titulo,
  );
  const [periodoInicio, setPeriodoInicio] = useState(initialDraft.periodoInicio || '');
  const [periodoFim, setPeriodoFim] = useState(initialDraft.periodoFim || '');
  const [dias, setDias] = useState(initialDraft.dias || 1);
  const [qtdAulasDia, setQtdAulasDia] = useState(initialDraft.qtdAulasDia || '');
  const [qtdHorasModulo, setQtdHorasModulo] = useState(initialDraft.qtdHorasModulo || '');
  const [cadastrosMensais, setCadastrosMensais] = useState<
    Partial<Record<BucketDesconto, string>>
  >(initialDraft.cadastrosMensais || { RB: '108', AEC: '', AEJ: '' });
  const [saldosCascata, setSaldosCascata] = useState<Partial<Record<BucketDesconto, string>>>(
    initialDraft.saldosCascata || { AEC_AEJ: '', AEJ: '', AEC: '', RB: '' },
  );
  const [mgData, setMgData] = useState(initialDraft.mgData || '');
  const [mgPagina, setMgPagina] = useState(initialDraft.mgPagina || '');
  const [mgColuna, setMgColuna] = useState(initialDraft.mgColuna || '');
  const [diasRestantes, setDiasRestantes] = useState(initialDraft.diasRestantes || '');
  const [manualTextOverride, setManualTextOverride] = useState(
    Boolean(initialDraft.manualTextOverride),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [informacoes, setInformacoes] = useState(initialDraft.informacoes || '');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const parseOptNum = (v?: string) => {
    if (!v || !v.trim()) return 0;
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  };

  const calcResult = calcularFaltaSeeMg({
    tipoId: tipoFaltaId,
    dataInicio: periodoInicio,
    dataFim: periodoFim,
    diasFalta: dias,
    qtdAulasDia: parseOptNum(qtdAulasDia),
    qtdHorasModulo: parseOptNum(qtdHorasModulo),
    cadastrosMensais: {
      RB: parseOptNum(cadastrosMensais.RB),
      AEC: parseOptNum(cadastrosMensais.AEC),
      AEJ: parseOptNum(cadastrosMensais.AEJ),
    },
    saldosCascata: {
      AEC_AEJ: parseOptNum(saldosCascata.AEC_AEJ),
      AEJ: parseOptNum(saldosCascata.AEJ),
      AEC: parseOptNum(saldosCascata.AEC),
      RB: parseOptNum(saldosCascata.RB),
    },
    mgData,
    mgPagina,
    mgColuna,
    diasRestantes: diasRestantes.trim() !== '' ? parseOptNum(diasRestantes) : undefined,
  });

  useEffect(() => {
    if (!showCreate || manualTextOverride) return;
    setInformacoes(calcResult.textoGerado);
  }, [showCreate, manualTextOverride, calcResult.textoGerado]);

  useEffect(() => {
    if (!showCreate) return;
    try {
      const payload: FaltasDraft = {
        showCreate: true,
        editingId,
        escolaId,
        mesReferencia,
        masp,
        nomeServidor,
        cargo,
        vinculo,
        tipoFaltaId,
        motivo,
        periodoInicio,
        periodoFim,
        dias,
        qtdAulasDia,
        qtdHorasModulo,
        cadastrosMensais,
        saldosCascata,
        mgData,
        mgPagina,
        mgColuna,
        diasRestantes,
        informacoes,
        manualTextOverride,
      };
      sessionStorage.setItem(getFaltasDraftKey(currentUser.id), JSON.stringify(payload));
    } catch {
      // ignora
    }
  }, [
    currentUser.id,
    showCreate,
    editingId,
    escolaId,
    mesReferencia,
    masp,
    nomeServidor,
    cargo,
    vinculo,
    tipoFaltaId,
    motivo,
    periodoInicio,
    periodoFim,
    dias,
    qtdAulasDia,
    qtdHorasModulo,
    cadastrosMensais,
    saldosCascata,
    mgData,
    mgPagina,
    mgColuna,
    diasRestantes,
    informacoes,
    manualTextOverride,
  ]);

  useEffect(() => {
    if (!previewItem) {
      setQrUrl('');
      return;
    }
    const url = `${window.location.origin}/?conferencia=faltas:${previewItem.id}`;
    QRCode.toDataURL(url, { width: 120, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [previewItem]);

  const closeCreateModal = () => {
    setShowCreate(false);
    setEditingId(null);
    try {
      sessionStorage.removeItem(getFaltasDraftKey(currentUser.id));
    } catch {
      // ignora
    }
  };

  const janelaFechada =
    currentUser.perfil !== 'ADMIN_SRE' && settings.janela_faltas_aberta === 'false';
  const canCreate = ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  const handlePeriodoChange = (inicio: string, fim: string) => {
    setFormError(null);
    setPeriodoInicio(inicio);
    setPeriodoFim(fim);
    if (inicio && fim) {
      const d1 = new Date(`${inicio}T00:00:00`);
      const d2 = new Date(`${fim}T00:00:00`);
      if (!isNaN(d1.getTime()) && !isNaN(d2.getTime()) && d2 >= d1) {
        const diff = Math.floor((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        setDias(diff);
      }
    } else if (inicio || fim) {
      setDias(1);
    }
  };

  const handleTipoChange = (newId: TipoFaltaId) => {
    const regra = getRegraFaltaById(newId);
    setFormError(null);
    setTipoFaltaId(newId);
    setMotivo(regra.titulo);
    setManualTextOverride(false);
  };

  const openNewModal = () => {
    const defaultRegra = REGRAS_FALTAS[0];
    setEditingId(null);
    setEscolaId(currentUser.escola_id || escolas[0]?.id || '');
    setMesReferencia(new Date().toISOString().slice(0, 7));
    setMasp('');
    setNomeServidor('');
    setCargo(CARGO_SUGGESTIONS[0]);
    setVinculo('Efetivo');
    setTipoFaltaId(defaultRegra.id);
    setMotivo(defaultRegra.titulo);
    setPeriodoInicio('');
    setPeriodoFim('');
    setDias(1);
    setQtdAulasDia('');
    setQtdHorasModulo('');
    setCadastrosMensais({ RB: '108', AEC: '', AEJ: '' });
    setSaldosCascata({ AEC_AEJ: '', AEJ: '', AEC: '', RB: '' });
    setMgData('');
    setMgPagina('');
    setMgColuna('');
    setDiasRestantes('');
    setManualTextOverride(false);
    setFormError(null);
    setInformacoes('');
    setShowCreate(true);
  };

  const openEditModal = (g: GuiaFaltasRecord) => {
    const inferred = inferTipoFaltaFromMotivo(g.motivo);
    setEditingId(g.id);
    setEscolaId(g.escola_id);
    setMesReferencia(g.mes_referencia);
    setMasp(g.masp);
    setNomeServidor(g.nome_servidor);
    setCargo(g.cargo);
    setVinculo(g.vinculo);
    setTipoFaltaId(inferred);
    setMotivo(g.motivo);
    setPeriodoInicio(g.periodo_inicio || '');
    setPeriodoFim(g.periodo_fim || '');
    setDias(g.dias || 1);
    setQtdAulasDia('');
    setQtdHorasModulo('');
    setCadastrosMensais({ RB: '108', AEC: '', AEJ: '' });
    setSaldosCascata({ AEC_AEJ: '', AEJ: '', AEC: '', RB: '' });
    setMgData('');
    setMgPagina('');
    setMgColuna('');
    setDiasRestantes('');
    setManualTextOverride(true);
    setFormError(null);
    setInformacoes(g.informacoes);
    setShowCreate(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (calcResult.regra.exigeMg && !manualTextOverride) {
      if (!mgData.trim() || !mgPagina.trim() || !mgColuna.trim()) {
        setFormError(
          'Para Licença Negada / Indeferida, informe Data do MG, Página e Coluna.',
        );
        return;
      }
    }
    if (calcResult.regra.exigeDiasRestantes && !manualTextOverride) {
      if (diasRestantes.trim() === '') {
        setFormError(
          'Para Folga Compensativa / Férias Regulamentares (Tipo 9), informe os dias restantes.',
        );
        return;
      }
    }

    setBusy(true);
    setFeedback(null);
    try {
      // Garante que nenhuma menção à natureza da falta seja persistida na guia
      const textoLimpo = informacoes
        .replace(/\s*\(?\s*natureza\s+da\s+falta[^)]*\)?/gi, '')
        .trim();
      const payload = {
        escola_id: escolaId || undefined,
        mes_referencia: mesReferencia,
        masp,
        nome_servidor: nomeServidor,
        cargo,
        vinculo,
        motivo,
        periodo_inicio: periodoInicio || null,
        periodo_fim: periodoFim || null,
        dias,
        informacoes: textoLimpo,
      };
      if (editingId) {
        await apiFetch(`/api/guias-faltas/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de Faltas atualizada.' });
      } else {
        await apiFetch('/api/guias-faltas', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de Faltas registrada.' });
      }
      closeCreateModal();
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar Guia de Faltas.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTramitar = async (
    id: string,
    acao:
      | 'ENVIAR_DIRETOR'
      | 'ASSINAR_DIRETOR'
      | 'DEVOLVER_EMISSOR'
      | 'APROVAR_TAXADOR'
      | 'REPROVAR_TAXADOR',
    motivoDevolucao?: string,
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/guias-faltas/${id}/tramitar`, {
        method: 'POST',
        body: JSON.stringify({ acao, motivo_devolucao: motivoDevolucao }),
      });
      setPreviewItem(null);
      setReturnTarget(null);
      setReturnReason('');
      setFeedback({ type: 'success', text: 'Tramitação de falta registrada.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao tramitar ocorrência.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/guias-faltas/${id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (!mirrorRef.current || !previewItem) return;
    setExportingPdf(true);
    try {
      await html2pdf()
        .set({
          margin: 10,
          filename: `Faltas_${previewItem.masp}_${previewItem.mes_referencia}.pdf`,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: { scale: 2 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(mirrorRef.current)
        .save();
    } finally {
      setExportingPdf(false);
    }
  };

  const filtered = guias.filter((g) => {
    const matchStatus = statusFilter === 'TODOS' || g.status === statusFilter;
    const term = search.trim().toLowerCase();
    const matchTerm =
      !term ||
      g.nome_servidor.toLowerCase().includes(term) ||
      g.masp.toLowerCase().includes(term) ||
      (g.escola_nome || '').toLowerCase().includes(term);
    return matchStatus && matchTerm;
  });

  return (
    <div className="space-y-6">
      <datalist id="cargos-seemg-list">
        {CARGO_SUGGESTIONS.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Guias de Faltas (SEE-MG)
          </h2>
          <p className="text-sm text-slate-600">
            Assistente inteligente SEE-MG com cálculo automático RB/AEC/AEJ, edição e homologação.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openNewModal}
            disabled={janelaFechada || (currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#F37021] hover:bg-[#E05E10] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            Registrar Falta
          </button>
        )}
      </div>

      {janelaFechada && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-900 flex items-center gap-3">
          <Lock className="w-4 h-4 shrink-0 text-rose-700" />
          <span>
            Janela de lançamento de Faltas fechada pela administração
            {settings.data_limite_faltas ? ` (prazo: ${settings.data_limite_faltas})` : ''}.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-orange-50 border-orange-200 text-orange-950'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              ['TODOS', 'Todas'],
              ['EM_PREENCHIMENTO', 'Preenchimento'],
              ['AGUARDANDO_ASSINATURA', 'Para Diretor'],
              ['AGUARDANDO_TAXACAO', 'Na SRE'],
              ['APROVADA', 'Homologadas'],
              ['REPROVADA', 'Devolvidas'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                statusFilter === key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar servidor, MASP ou escola"
            className="pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white w-full sm:w-72"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Servidor</th>
                <th className="py-3 px-4">Escola / Referência</th>
                <th className="py-3 px-4">Motivo / Informações</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((g) => {
                const isEditable =
                  ['EM_PREENCHIMENTO', 'REPROVADA'].includes(g.status) && canCreate;
                return (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{g.nome_servidor}</div>
                      <div className="text-xs font-mono text-slate-500">
                        MASP {g.masp} · {g.cargo} · {g.vinculo}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900 font-medium">{g.escola_nome}</div>
                      <div className="text-xs font-mono text-slate-500">
                        Ref. {g.mes_referencia} · {g.dias} dia(s)
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 max-w-xs">
                      <div className="font-medium text-slate-900">{g.motivo}</div>
                      <div className="truncate text-slate-500">{g.informacoes}</div>
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={g.status} />
                      {g.motivo_devolucao && (
                        <p className="text-xs text-rose-700 mt-1">{g.motivo_devolucao}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(g)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Espelho / Tramitar
                        </button>
                        {isEditable && !janelaFechada && (
                          <button
                            type="button"
                            onClick={() => openEditModal(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        )}
                        {(currentUser.perfil === 'ADMIN_SRE' || isEditable) && (
                          <button
                            type="button"
                            onClick={() => handleDelete(g.id)}
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    Nenhuma Guia de Faltas registrada até o momento.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Cadastro / Edição */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {editingId ? 'Editar Guia de Faltas' : 'Registrar Guia de Faltas (SEE-MG)'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assistente inteligente com cálculo e redação oficial conforme regras SEE-MG.
                </p>
              </div>
              <button
                type="button"
                onClick={closeCreateModal}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-700 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {currentUser.perfil === 'ADMIN_SRE' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Unidade Escolar *
                    </label>
                    <select
                      required
                      value={escolaId}
                      onChange={(e) => setEscolaId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Selecione a escola</option>
                      {escolas.map((esc) => (
                        <option key={esc.id} value={esc.id}>
                          {esc.nome} ({esc.codigo_inep})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mês de Referência *
                  </label>
                  <input
                    type="month"
                    required
                    value={mesReferencia}
                    onChange={(e) => setMesReferencia(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Situação Funcional *
                  </label>
                  <select
                    value={vinculo}
                    onChange={(e) =>
                      setVinculo(e.target.value === 'Contratado' ? 'Contratado' : 'Efetivo')
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Efetivo">Efetivo</option>
                    <option value="Contratado">Contratado (Designado)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">MASP *</label>
                  <input
                    type="text"
                    required
                    value={masp}
                    onChange={(e) => setMasp(e.target.value)}
                    placeholder="0000000-0"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cargo *</label>
                  <input
                    type="text"
                    required
                    list="cargos-seemg-list"
                    value={cargo}
                    onChange={(e) => setCargo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do Servidor *
                  </label>
                  <input
                    type="text"
                    required
                    value={nomeServidor}
                    onChange={(e) => setNomeServidor(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo de Falta Oficial SEE-MG *
                  </label>
                  <select
                    value={tipoFaltaId}
                    onChange={(e) => handleTipoChange(e.target.value as TipoFaltaId)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium text-slate-900"
                  >
                    {REGRAS_FALTAS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.titulo}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500 flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    Para Retorno Antecipado de Férias de ATB / Secretário, utilize o assistente na
                    Guia Geral (Ocorrências).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {calcResult.regra.id === 'folga_compensativa_ferias'
                      ? 'Data da Folga / Início *'
                      : 'Data da Falta / Início *'}
                  </label>
                  <input
                    type="date"
                    value={periodoInicio}
                    onChange={(e) => handlePeriodoChange(e.target.value, periodoFim)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data Fim (opcional · {dias} dia(s))
                  </label>
                  <input
                    type="date"
                    value={periodoFim}
                    onChange={(e) => handlePeriodoChange(periodoInicio, e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {/* Assistente Inteligente de Cálculo SEE-MG */}
                <div className="sm:col-span-2 rounded-xl border border-orange-200 bg-orange-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-orange-950">
                        <Calculator className="w-4 h-4 text-[#F37021]" />
                        Assistente de Cálculo · {calcResult.regra.tipoLabel}
                      </div>
                      <p className="text-[11px] text-orange-900/80">
                        {calcResult.regra.descricaoCalculo}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-orange-200 text-orange-900">
                      {REGRAS_GERAIS_FALTAS.observacaoGeral}
                    </span>
                  </div>

                  {/* AULAS_NO_DIA / DURACAO_MODULO (CASCATA) */}
                  {(calcResult.regra.modoCalculo === 'AULAS_NO_DIA' ||
                    calcResult.regra.modoCalculo === 'DURACAO_MODULO') && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            {calcResult.regra.modoCalculo === 'AULAS_NO_DIA'
                              ? 'Aulas no dia da falta (h/a) *'
                              : 'Duração do módulo (h/a) *'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="Ex: 4"
                            value={
                              calcResult.regra.modoCalculo === 'AULAS_NO_DIA'
                                ? qtdAulasDia
                                : qtdHorasModulo
                            }
                            onChange={(e) => {
                              if (calcResult.regra.modoCalculo === 'AULAS_NO_DIA') {
                                setQtdAulasDia(e.target.value);
                              } else {
                                setQtdHorasModulo(e.target.value);
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>

                      <div>
                        <p className="text-[11px] font-semibold text-slate-700 mb-1.5">
                          Aulas disponíveis por função (ordem de desconto:{' '}
                          {calcResult.regra.ordemDesconto
                            .map((b) => BUCKET_LABELS[b])
                            .join(' → ')}
                          )
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {calcResult.regra.ordemDesconto.map((bucket) => (
                            <div key={bucket}>
                              <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                                {BUCKET_LABELS[bucket]} (h/a)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="1"
                                placeholder="0"
                                value={saldosCascata[bucket] ?? ''}
                                onChange={(e) =>
                                  setSaldosCascata((p) => ({ ...p, [bucket]: e.target.value }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* PROPORCIONAL_30 (CASCATA Regente Turma ou SEPARADO Greve/Licença/TRE) */}
                  {calcResult.regra.modoCalculo === 'PROPORCIONAL_30' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                            Nº de dias de falta
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={dias}
                            onChange={(e) => setDias(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        {(['RB', 'AEC', 'AEJ'] as BucketDesconto[])
                          .filter((b) => calcResult.regra.ordemDesconto.includes(b))
                          .map((bucket) => (
                            <div key={bucket}>
                              <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                                Mensal {BUCKET_LABELS[bucket]} (h/a)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="1"
                                placeholder="0"
                                value={cadastrosMensais[bucket] ?? ''}
                                onChange={(e) =>
                                  setCadastrosMensais((p) => ({ ...p, [bucket]: e.target.value }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                              />
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* Campos obrigatórios do Minas Gerais (Licença Negada/Indeferida) */}
                  {calcResult.regra.exigeMg && (
                    <div className="pt-2 border-t border-orange-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10.5px] font-semibold text-slate-700 mb-1">
                          Data do MG *
                        </label>
                        <input
                          type="date"
                          required={!manualTextOverride}
                          value={mgData}
                          onChange={(e) => {
                            setFormError(null);
                            setMgData(e.target.value);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-semibold text-slate-700 mb-1">
                          Página *
                        </label>
                        <input
                          type="text"
                          required={!manualTextOverride}
                          placeholder="Ex: 14"
                          value={mgPagina}
                          onChange={(e) => {
                            setFormError(null);
                            setMgPagina(e.target.value);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-semibold text-slate-700 mb-1">
                          Coluna *
                        </label>
                        <input
                          type="text"
                          required={!manualTextOverride}
                          placeholder="Ex: 02"
                          value={mgColuna}
                          onChange={(e) => {
                            setFormError(null);
                            setMgColuna(e.target.value);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {/* Folga Compensativa / Férias Regulamentares (Tipo 9) */}
                  {calcResult.regra.exigeDiasRestantes && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10.5px] font-semibold text-slate-700 mb-1">
                            Dias usufruídos *
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={dias}
                            onChange={(e) => setDias(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-semibold text-slate-700 mb-1">
                            Dias restantes *
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={365}
                            required={!manualTextOverride}
                            placeholder="Ex: 5"
                            value={diasRestantes}
                            onChange={(e) => {
                              setFormError(null);
                              setDiasRestantes(e.target.value);
                            }}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>

                      <div
                        className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                          calcResult.alertaViradaAno
                            ? 'bg-rose-50 border-rose-300 text-rose-900 font-medium'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            calcResult.alertaViradaAno ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        />
                        <span>
                          {calcResult.mensagemViradaAno ||
                            REGRAS_GERAIS_FALTAS.alertaViradaAnoFerias}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Resumo Automático da Distribuição RB / AEC / AEJ */}
                  {calcResult.regra.modoDesconto !== 'DIAS' && (
                    <div className="pt-2.5 border-t border-orange-200/80 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        {calcResult.detalhes.map((d) => (
                          <span
                            key={d.bucket}
                            className={`px-2 py-1 rounded border ${
                              d.desconto > 0
                                ? 'bg-white border-emerald-300 text-emerald-900 font-bold'
                                : 'bg-white/60 border-slate-200 text-slate-500'
                            }`}
                          >
                            {d.label}: {formatHa(d.desconto)}
                            {calcResult.regra.modoDesconto === 'SEPARADO' && d.base > 0 && (
                              <span className="text-[10px] font-normal text-slate-500 ml-1">
                                ({d.exato.toFixed(2).replace('.', ',')})
                              </span>
                            )}
                          </span>
                        ))}
                        <span className="ml-auto px-2.5 py-1 rounded bg-slate-900 text-white font-bold text-[11px]">
                          Total: {formatHa(calcResult.totalAulasDesconto)}
                          {calcResult.houveArredondamento && (
                            <span className="font-normal text-orange-200 ml-1">
                              (exato {calcResult.totalAulasExatas.toFixed(2).replace('.', ',')})
                            </span>
                          )}
                        </span>
                      </div>

                      {calcResult.saldosVazios && (
                        <p className="text-[11px] text-amber-800 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Informe os valores de {calcResult.regra.ordemDesconto.map((b) => BUCKET_LABELS[b]).join(', ')} para calcular automaticamente a distribuição.
                        </p>
                      )}
                      {!calcResult.saldosVazios && calcResult.naoAlocado > 0 && (
                        <p className="text-[11px] text-rose-700 font-medium flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Atenção: restaram {formatHa(calcResult.naoAlocado)} sem saldo suficiente
                          nas funções informadas.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-medium text-slate-700">
                      Redação Oficial da Guia (editável) *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setManualTextOverride(false);
                        setInformacoes(calcResult.textoGerado);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F37021] hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Regerar redação oficial
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={informacoes}
                    onChange={(e) => {
                      setManualTextOverride(true);
                      setInformacoes(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  {manualTextOverride && (
                    <p className="mt-1 text-[10.5px] text-slate-500">
                      Edição manual ativa — alterações nos campos acima não sobrescreverão o texto
                      até clicar em &ldquo;Regerar redação oficial&rdquo;.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold bg-[#F37021] hover:bg-[#E05E10] text-white rounded-lg cursor-pointer"
                >
                  {busy ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Salvar Ocorrência'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Espelho Oficial e Tramitação de Faltas */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-3">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Espelho de Guia de Faltas
                </h3>
                <StatusLabel status={previewItem.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingPdf ? 'Gerando...' : 'Baixar PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1 text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 bg-slate-50/50">
              <div
                ref={mirrorRef}
                className="bg-white border border-slate-300 rounded-lg p-6 space-y-5 text-sm"
              >
                <div className="flex justify-between items-start gap-4 border-b-2 border-slate-900 pb-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase text-slate-500">
                      Secretaria de Estado de Educação de Minas Gerais · SEE-MG
                    </p>
                    <h4 className="font-display text-lg font-bold text-slate-900 uppercase">
                      Guia de Faltas e Ocorrências de Frequência
                    </h4>
                    <p className="text-xs text-slate-600 mt-1">
                      <strong>Unidade:</strong> {previewItem.escola_nome} · INEP{' '}
                      {previewItem.escola_codigo} · {previewItem.sre_nome}
                    </p>
                    <p className="text-xs font-mono text-slate-500">
                      Competência: {previewItem.mes_referencia}
                    </p>
                  </div>
                  {qrUrl ? (
                    <img src={qrUrl} alt="QR Conferência" className="w-16 h-16 shrink-0" />
                  ) : (
                    <QrCode className="w-14 h-14 text-slate-400 shrink-0" />
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border border-slate-200 rounded p-3 bg-slate-50">
                  <div>
                    <span className="text-slate-500 block">MASP</span>
                    <strong className="font-mono">{previewItem.masp}</strong>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 block">Servidor</span>
                    <strong>{previewItem.nome_servidor}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Cargo / Vínculo</span>
                    <strong>
                      {previewItem.cargo} · {previewItem.vinculo}
                    </strong>
                  </div>
                </div>

                <div className="p-4 rounded border border-slate-300 space-y-1.5 text-xs">
                  <p className="font-bold text-slate-900">Motivo: {previewItem.motivo}</p>
                  <p className="text-slate-700 leading-relaxed">{previewItem.informacoes}</p>
                  <p className="font-mono text-slate-500">
                    Período: {previewItem.periodo_inicio || '—'} a {previewItem.periodo_fim || '—'}{' '}
                    · {previewItem.dias} dia(s)
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-200">
                  <div className="p-2.5 border border-slate-200 rounded">
                    <p className="font-semibold text-slate-500">Emissor</p>
                    <p className="font-medium text-slate-900">
                      {previewItem.signature_emissor?.nome || 'Pendente'}
                    </p>
                  </div>
                  <div className="p-2.5 border border-slate-200 rounded">
                    <p className="font-semibold text-slate-500">Direção Escolar</p>
                    <p className="font-medium text-slate-900">
                      {previewItem.signature_diretor?.nome || 'Pendente'}
                    </p>
                  </div>
                  <div className="p-2.5 border border-slate-200 rounded">
                    <p className="font-semibold text-slate-500">Homologação SRE</p>
                    <p className="font-medium text-slate-900">
                      {previewItem.homologacao_taxador?.nome || 'Pendente'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ações de Tramitação */}
              <div className="flex flex-wrap justify-end gap-2 pt-2 no-print">
                {['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
                  ['EM_PREENCHIMENTO', 'REPROVADA'].includes(previewItem.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTramitar(previewItem.id, 'ENVIAR_DIRETOR')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Enviar ao Diretor
                    </button>
                  )}

                {['DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
                  ['AGUARDANDO_ASSINATURA', 'EM_PREENCHIMENTO', 'REPROVADA'].includes(
                    previewItem.status,
                  ) && (
                    <>
                      {previewItem.status === 'AGUARDANDO_ASSINATURA' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setReturnTarget({ item: previewItem, acao: 'DEVOLVER_EMISSOR' })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-rose-300 text-rose-700 rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Devolver ao Emissor
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTramitar(previewItem.id, 'ASSINAR_DIRETOR')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#F37021] hover:bg-[#E05E10] text-white rounded-lg cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Assinar e Enviar à SRE
                      </button>
                    </>
                  )}

                {['TAXADOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
                  previewItem.status === 'AGUARDANDO_TAXACAO' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setReturnTarget({ item: previewItem, acao: 'REPROVAR_TAXADOR' })
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-rose-300 text-rose-700 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Devolver à Escola
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTramitar(previewItem.id, 'APROVAR_TAXADOR')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#F37021] hover:bg-[#E05E10] text-white rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Homologar na SRE
                      </button>
                    </>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Motivo da Devolução</h3>
            <textarea
              rows={3}
              required
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReturnTarget(null);
                  setReturnReason('');
                }}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || !returnReason.trim()}
                onClick={() =>
                  handleTramitar(returnTarget.item.id, returnTarget.acao, returnReason)
                }
                className="px-4 py-2 text-sm font-semibold bg-rose-700 text-white rounded-lg cursor-pointer"
              >
                Confirmar Devolução
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
