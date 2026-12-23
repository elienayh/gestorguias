import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  Eye,
  FilePlus2,
  FileText,
  FileUp,
  Layers,
  Lock,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { TABELA_CARGA_HORARIA_MAGISTERIO_LIST } from '../utils/magisterioCalculos';
import {
  REGRA_RETORNO_ANTECIPADO_FERIAS,
  gerarTextoRetornoAntecipadoFerias,
  verificarRiscoViradaAno,
} from '../utils/faltasRegras';
import type {
  AuthorizedUser,
  EscolaRecord,
  GuiaOcorrenciaRecord,
  GuiaStatus,
  RequerimentoRecord,
  ServidorQiItem,
} from '../types';
import { GuiaDeQiDocument } from './GuiaDeQiDocument';
import { StatusLabel } from './StatusLabel';
import { AfastamentosSection, validateServidoresAfastamentos } from './AfastamentosSection';

interface GuiaOcorrenciaPanelProps {
  currentUser: AuthorizedUser;
  guias: GuiaOcorrenciaRecord[];
  escolas: EscolaRecord[];
  settings?: Record<string, string>;
  schemaPending?: boolean;
  onRefresh: () => Promise<void>;
}

const emptyServidor = (): ServidorQiItem => ({
  id: crypto.randomUUID(),
  masp: '',
  adm: '01',
  nome: '',
  cargo: 'PEBD',
  cod_sit_ex: '01',
  cod_sit_af: '',
  periodo_inicio: '',
  periodo_fim: '',
  aulas_mensais: 108,
  dias: 30,
  informacoes: '',
  historico_afastamentos: [],
});

const STATUS_TABS: { key: 'TODOS' | GuiaStatus; label: string }[] = [
  { key: 'TODOS', label: 'Todas' },
  { key: 'EM_PREENCHIMENTO', label: 'Preenchimento' },
  { key: 'AGUARDANDO_ASSINATURA', label: 'Para Diretor' },
  { key: 'AGUARDANDO_TAXACAO', label: 'Na SRE' },
  { key: 'APROVADA', label: 'Homologadas' },
  { key: 'REPROVADA', label: 'Devolvidas' },
];

interface OcorrenciaDraft {
  showEditor: boolean;
  editingId: string | null;
  mesReferencia: string;
  numeroLote: string;
  escolaId: string;
  observacoes: string;
  servidores: ServidorQiItem[];
}

function getDraftKey(userId: string) {
  return `gguia_draft_ocorrencia:${userId}`;
}

function loadDraft(userId: string): Partial<OcorrenciaDraft> {
  try {
    const raw = sessionStorage.getItem(getDraftKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<OcorrenciaDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function GuiaOcorrenciaPanel({
  currentUser,
  guias,
  escolas,
  settings = {},
  schemaPending = false,
  onRefresh,
}: GuiaOcorrenciaPanelProps) {
  const initialDraft = loadDraft(currentUser.id);

  const [statusFilter, setStatusFilter] = useState<'TODOS' | GuiaStatus>('TODOS');
  const [search, setSearch] = useState('');
  const [showEditor, setShowEditor] = useState(Boolean(initialDraft.showEditor));
  const [editingId, setEditingId] = useState<string | null>(initialDraft.editingId || null);
  const [previewGuia, setPreviewGuia] = useState<GuiaOcorrenciaRecord | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [returnTarget, setReturnTarget] = useState<{
    guia: GuiaOcorrenciaRecord;
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR';
  } | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const [mesReferencia, setMesReferencia] = useState(
    initialDraft.mesReferencia || new Date().toISOString().slice(0, 7),
  );
  const [numeroLote, setNumeroLote] = useState(initialDraft.numeroLote || '');
  const [escolaId, setEscolaId] = useState(
    initialDraft.escolaId ?? (currentUser.escola_id || ''),
  );
  const [observacoes, setObservacoes] = useState(initialDraft.observacoes || '');
  const [servidores, setServidores] = useState<ServidorQiItem[]>(
    Array.isArray(initialDraft.servidores) && initialDraft.servidores.length > 0
      ? initialDraft.servidores
      : [emptyServidor()],
  );

  // Importação PDF
  const [showPdfBox, setShowPdfBox] = useState(false);
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [pdfMes, setPdfMes] = useState(new Date().toISOString().slice(0, 7));
  const [pdfEscolaId, setPdfEscolaId] = useState(currentUser.escola_id || escolas[0]?.id || '');

  // Requerimentos vinculados
  const [reqGuia, setReqGuia] = useState<GuiaOcorrenciaRecord | null>(null);
  const [requerimentos, setRequerimentos] = useState<RequerimentoRecord[]>([]);
  const [reqLoading, setReqLoading] = useState(false);
  const [reqMasp, setReqMasp] = useState('');
  const [reqNome, setReqNome] = useState('');
  const [reqTipo, setReqTipo] = useState('Requerimento Funcional');
  const [reqPeriodo, setReqPeriodo] = useState('');
  const [reqObs, setReqObs] = useState('');
  const [reqPdfFile, setReqPdfFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [retornoFeriasMap, setRetornoFeriasMap] = useState<
    Record<
      string,
      {
        open: boolean;
        feriasInicio: string;
        feriasFim: string;
        dataRetorno: string;
        diasUteisRestantes: string;
      }
    >
  >({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (!showEditor) return;
    try {
      const payload: OcorrenciaDraft = {
        showEditor: true,
        editingId,
        mesReferencia,
        numeroLote,
        escolaId,
        observacoes,
        servidores,
      };
      sessionStorage.setItem(getDraftKey(currentUser.id), JSON.stringify(payload));
    } catch {
      // ignora
    }
  }, [
    currentUser.id,
    showEditor,
    editingId,
    mesReferencia,
    numeroLote,
    escolaId,
    observacoes,
    servidores,
  ]);

  const closeEditor = () => {
    setShowEditor(false);
    setEditorError(null);
    try {
      sessionStorage.removeItem(getDraftKey(currentUser.id));
    } catch {
      // ignora
    }
  };

  const janelaFechada =
    currentUser.perfil !== 'ADMIN_SRE' && settings.janela_ocorrencia_aberta === 'false';
  const canCreate = ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  const openRequerimentosModal = async (guia: GuiaOcorrenciaRecord) => {
    setReqGuia(guia);
    setReqLoading(true);
    try {
      const res = await apiFetch<{ requerimentos: RequerimentoRecord[] }>(
        `/api/guias-ocorrencia/${guia.id}/requerimentos`,
      );
      setRequerimentos(res.requerimentos || []);
    } catch {
      setRequerimentos([]);
    } finally {
      setReqLoading(false);
    }
  };

  const handleCreateRequerimento = async (e: FormEvent) => {
    e.preventDefault();
    if (!reqGuia) return;
    setBusy(true);
    try {
      const fd = new FormData();
      if (reqMasp) fd.append('masp', reqMasp);
      if (reqNome) fd.append('nome_servidor', reqNome);
      if (reqTipo) fd.append('tipo_ocorrencia', reqTipo);
      if (reqPeriodo) fd.append('periodo', reqPeriodo);
      if (reqObs) fd.append('observacao', reqObs);
      if (reqPdfFile) fd.append('pdf', reqPdfFile);

      await apiFetch(`/api/guias-ocorrencia/${reqGuia.id}/requerimentos`, {
        method: 'POST',
        body: fd,
      });

      setReqMasp('');
      setReqNome('');
      setReqPeriodo('');
      setReqObs('');
      setReqPdfFile(null);
      await openRequerimentosModal(reqGuia);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao anexar requerimento.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRequerimento = async (reqId: string) => {
    if (!reqGuia) return;
    setBusy(true);
    try {
      await apiFetch(`/api/requerimentos/${reqId}`, { method: 'DELETE' });
      await openRequerimentosModal(reqGuia);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGuia = async (e: FormEvent) => {
    e.preventDefault();
    const afError = validateServidoresAfastamentos(servidores);
    if (afError) {
      setEditorError(afError);
      return;
    }
    setEditorError(null);
    setBusy(true);
    setFeedback(null);
    try {
      const payload = {
        numero_lote: numeroLote || undefined,
        mes_referencia: mesReferencia,
        escola_id: escolaId || undefined,
        observacoes,
        servidores,
      };
      if (editingId) {
        await apiFetch(`/api/guias-ocorrencia/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de Ocorrência atualizada.' });
      } else {
        await apiFetch('/api/guias-ocorrencia', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de Ocorrência criada.' });
      }
      closeEditor();
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar Guia de Ocorrência.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPdfs = async (e: FormEvent) => {
    e.preventDefault();
    if (pdfFiles.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      for (const f of pdfFiles) fd.append('pdfs', f);
      if (pdfMes) fd.append('mes_referencia', pdfMes);
      if (pdfEscolaId) fd.append('escola_id', pdfEscolaId);

      const res = await apiFetch<{
        created: GuiaOcorrenciaRecord[];
        errors: { file: string; reason: string }[];
      }>('/api/guias-ocorrencia/upload-pdf', {
        method: 'POST',
        body: fd,
      });

      setFeedback({
        type: res.errors?.length && !res.created?.length ? 'error' : 'success',
        text: `${res.created?.length || 0} Guia(s) de Ocorrência extraída(s) de PDF.`,
      });
      setPdfFiles([]);
      setShowPdfBox(false);
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao processar PDFs de Ocorrência.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnificar = async () => {
    if (selectedIds.length < 2) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ guia: GuiaOcorrenciaRecord }>('/api/guias-ocorrencia/unificar', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      setSelectedIds([]);
      setFeedback({
        type: 'success',
        text: `Guia unificada ${res.guia.numero_lote} criada com sucesso.`,
      });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao unificar guias.',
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
    motivo?: string,
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/guias-ocorrencia/${id}/tramitar`, {
        method: 'POST',
        body: JSON.stringify({ acao, motivo_devolucao: motivo }),
      });
      setPreviewGuia(null);
      setReturnTarget(null);
      setReturnReason('');
      setFeedback({ type: 'success', text: 'Tramitação registrada.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao tramitar guia.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/guias-ocorrencia/${id}`, { method: 'DELETE' });
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const filtered = guias.filter((g) => {
    const matchStatus = statusFilter === 'TODOS' || g.status === statusFilter;
    const term = search.trim().toLowerCase();
    const matchTerm =
      !term ||
      g.numero_lote.toLowerCase().includes(term) ||
      (g.escola_nome || '').toLowerCase().includes(term) ||
      (g.servidores || []).some(
        (s) => s.nome.toLowerCase().includes(term) || s.masp.toLowerCase().includes(term),
      );
    return matchStatus && matchTerm;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Guias de Ocorrência e Requerimentos
          </h2>
          <p className="text-sm text-slate-600">
            Fluxo dedicado para ocorrências funcionais, importação PDF e requerimentos anexos por
            guia.
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length >= 2 && (
              <button
                type="button"
                disabled={busy || janelaFechada}
                onClick={handleUnificar}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#18375B] text-[#18375B] bg-[#EBF3FA] hover:bg-blue-100 text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-4 h-4" />
                Unificar ({selectedIds.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPdfEscolaId(currentUser.escola_id || escolas[0]?.id || '');
                setShowPdfBox((v) => !v);
              }}
              disabled={janelaFechada || (currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              <FileUp className="w-4 h-4 text-[#18375B]" />
              Importar PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setMesReferencia(new Date().toISOString().slice(0, 7));
                setNumeroLote('');
                setEscolaId(currentUser.escola_id || escolas[0]?.id || '');
                setObservacoes('');
                setServidores([emptyServidor()]);
                setShowEditor(true);
              }}
              disabled={janelaFechada || (currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Nova Ocorrência
            </button>
          </div>
        )}
      </div>

      {schemaPending && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
          As novas tabelas estendidas (Guias de Ocorrência e Requerimentos) ainda não foram
          executadas no SQL Editor do Supabase. Execute o arquivo{' '}
          <code className="font-mono font-bold">supabase/schema.sql</code> para habilitar este
          módulo.
        </div>
      )}

      {janelaFechada && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-900 flex items-center gap-3">
          <Lock className="w-4 h-4 shrink-0 text-rose-700" />
          <span>
            Janela de lançamento de Ocorrências fechada pela administração
            {settings.data_limite_ocorrencia ? ` (prazo: ${settings.data_limite_ocorrencia})` : ''}.
          </span>
        </div>
      )}

      {showPdfBox && canCreate && (
        <form
          onSubmit={handleUploadPdfs}
          className="bg-white border border-blue-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-900">
              Importar PDFs para Guia de Ocorrência
            </h3>
            <button
              type="button"
              onClick={() => setShowPdfBox(false)}
              className="p-1 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Competência</label>
              <input
                type="month"
                value={pdfMes}
                onChange={(e) => setPdfMes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            {currentUser.perfil === 'ADMIN_SRE' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unidade Escolar
                </label>
                <select
                  value={pdfEscolaId}
                  onChange={(e) => setPdfEscolaId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {escolas.map((esc) => (
                    <option key={esc.id} value={esc.id}>
                      {esc.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={currentUser.perfil === 'ADMIN_SRE' ? '' : 'md:col-span-2'}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Arquivos PDF (até 10)
              </label>
              <input
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={(e) => setPdfFiles(Array.from(e.target.files || []))}
                className="w-full text-xs border border-slate-300 rounded-lg p-1.5"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy || pdfFiles.length === 0}
              className="px-4 py-2 text-xs font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
            >
              {busy ? 'Importando...' : 'Processar PDFs'}
            </button>
          </div>
        </form>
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

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                statusFilter === tab.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar lote, escola ou servidor"
            className="pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white w-full sm:w-72"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                {canCreate && <th className="py-3 pl-4 pr-2 w-10">Sel.</th>}
                <th className="py-3 px-4">Lote / Referência</th>
                <th className="py-3 px-4">Unidade Escolar</th>
                <th className="py-3 px-4">Servidores</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((g) => {
                const isEditable =
                  ['EM_PREENCHIMENTO', 'REPROVADA'].includes(g.status) && canCreate;
                const isSelected = selectedIds.includes(g.id);
                return (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    {canCreate && (
                      <td className="py-3 pl-4 pr-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) =>
                              prev.includes(g.id)
                                ? prev.filter((x) => x !== g.id)
                                : [...prev, g.id],
                            )
                          }
                          className="text-slate-500 hover:text-[#18375B] cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#18375B]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{g.numero_lote}</div>
                      <div className="text-xs font-mono text-slate-500">
                        Ref. {g.mes_referencia}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{g.escola_nome}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        INEP {g.escola_codigo} · {g.sre_nome}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {g.servidores?.length || 0}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={g.status} />
                      {g.motivo_devolucao && (
                        <p className="text-xs text-rose-700 mt-1 max-w-xs">
                          Devolução: {g.motivo_devolucao}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openRequerimentosModal(g)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#18375B]" />
                          Requerimentos
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewGuia(g)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Espelho
                        </button>
                        {isEditable && !janelaFechada && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(g.id);
                              setMesReferencia(g.mes_referencia);
                              setNumeroLote(g.numero_lote);
                              setEscolaId(g.escola_id);
                              setObservacoes(g.observacoes || '');
                              setServidores(
                                g.servidores?.length ? g.servidores : [emptyServidor()],
                              );
                              setShowEditor(true);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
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
                  <td
                    colSpan={canCreate ? 6 : 5}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    Nenhuma Guia de Ocorrência cadastrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Editor */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Editar Guia de Ocorrência' : 'Nova Guia de Ocorrência'}
              </h3>
              <button
                type="button"
                onClick={closeEditor}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveGuia} className="p-6 overflow-y-auto space-y-5">
              {editorError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs font-semibold text-red-900">
                  {editorError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Competência *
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
                    Lote (opcional)
                  </label>
                  <input
                    type="text"
                    value={numeroLote}
                    onChange={(e) => setNumeroLote(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                {currentUser.perfil === 'ADMIN_SRE' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Unidade Escolar *
                    </label>
                    <select
                      required
                      value={escolaId}
                      onChange={(e) => setEscolaId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {escolas.map((esc) => (
                        <option key={esc.id} value={esc.id}>
                          {esc.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">
                    Servidores ({servidores.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setServidores((prev) => [...prev, emptyServidor()])}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                </div>

                {servidores.map((srv, idx) => (
                  <div
                    key={srv.id}
                    className="p-4 border border-slate-200 rounded-lg bg-slate-50/70 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold font-mono text-[#18375B]">
                        REGISTRO #{idx + 1}
                      </span>
                      {servidores.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditorError(null);
                            setServidores((p) => p.filter((_, i) => i !== idx));
                          }}
                          className="text-xs text-red-700 hover:underline font-semibold cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          MASP *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="0000000-0"
                          value={srv.masp}
                          onChange={(e) => {
                            setEditorError(null);
                            setServidores((p) =>
                              p.map((x, i) => (i === idx ? { ...x, masp: e.target.value } : x)),
                            );
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Adm
                        </label>
                        <input
                          type="text"
                          placeholder="01"
                          value={srv.adm || '01'}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) => (i === idx ? { ...x, adm: e.target.value } : x)),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Nome do Servidor *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Nome completo"
                          value={srv.nome}
                          onChange={(e) => {
                            setEditorError(null);
                            setServidores((p) =>
                              p.map((x, i) => (i === idx ? { ...x, nome: e.target.value } : x)),
                            );
                          }}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Cargo *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="PEBD, EEB, ATB..."
                          value={srv.cargo}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) => (i === idx ? { ...x, cargo: e.target.value } : x)),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Cód. EX / Cód. AF
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            placeholder="EX: 18"
                            title="Código Situação Exercício (EX)"
                            value={srv.cod_sit_ex || ''}
                            onChange={(e) =>
                              setServidores((p) =>
                                p.map((x, i) =>
                                  i === idx ? { ...x, cod_sit_ex: e.target.value } : x,
                                ),
                              )
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          />
                          <input
                            type="text"
                            placeholder="AF: 06"
                            title="Código Situação Afastamento (AF)"
                            value={srv.cod_sit_af || ''}
                            onChange={(e) => {
                              setEditorError(null);
                              setServidores((p) =>
                                p.map((x, i) =>
                                  i === idx ? { ...x, cod_sit_af: e.target.value } : x,
                                ),
                              );
                            }}
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Início
                        </label>
                        <input
                          type="date"
                          value={srv.periodo_inicio || ''}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, periodo_inicio: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Término
                        </label>
                        <input
                          type="date"
                          value={srv.periodo_fim || ''}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, periodo_fim: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Carga (SEE-MG)
                        </label>
                        <select
                          value={srv.aulas_mensais}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, aulas_mensais: Number(e.target.value) } : x,
                              ),
                            )
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          {TABELA_CARGA_HORARIA_MAGISTERIO_LIST.map((ch) => (
                            <option key={ch.aulasSemanais} value={ch.aulasMensais}>
                              {ch.aulasSemanais}h/a → {ch.aulasMensais}m
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-medium text-slate-600 mb-1">
                          Dias (1–30)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={srv.dias ?? 30}
                          onChange={(e) =>
                            setServidores((p) =>
                              p.map((x, i) =>
                                i === idx ? { ...x, dias: Number(e.target.value) || 1 } : x,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label className="block text-[10.5px] font-medium text-slate-600">
                          Informações Adicionais / Campo 05
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const key = srv.id || `idx-${idx}`;
                            setRetornoFeriasMap((prev) => {
                              const current = prev[key] || {
                                open: false,
                                feriasInicio: '',
                                feriasFim: '',
                                dataRetorno: '',
                                diasUteisRestantes: '',
                              };
                              return { ...prev, [key]: { ...current, open: !current.open } };
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[10px] font-semibold text-amber-900 cursor-pointer"
                        >
                          <CalendarClock className="w-3 h-3 text-amber-700" />
                          Retorno Antecipado de Férias (ATB / Secretário)
                        </button>
                      </div>

                      {(() => {
                        const key = srv.id || `idx-${idx}`;
                        const rf = retornoFeriasMap[key];
                        if (!rf?.open) return null;
                        const updateRf = (
                          patch: Partial<{
                            feriasInicio: string;
                            feriasFim: string;
                            dataRetorno: string;
                            diasUteisRestantes: string;
                          }>,
                        ) => {
                          setRetornoFeriasMap((prev) => ({
                            ...prev,
                            [key]: { ...(prev[key] || rf), ...patch },
                          }));
                        };
                        const previewText = gerarTextoRetornoAntecipadoFerias(rf);
                        const virada = verificarRiscoViradaAno(
                          rf.dataRetorno || rf.feriasFim,
                          rf.diasUteisRestantes.trim() !== ''
                            ? Number(rf.diasUteisRestantes)
                            : undefined,
                        );
                        return (
                          <div className="mb-2 p-3 rounded-lg border border-amber-200 bg-amber-50/50 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10.5px] font-bold text-amber-950">
                                {REGRA_RETORNO_ANTECIPADO_FERIAS.titulo}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRetornoFeriasMap((prev) => ({
                                    ...prev,
                                    [key]: { ...rf, open: false },
                                  }))
                                }
                                className="text-[10px] text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Fechar
                              </button>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div>
                                <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                                  Férias Início *
                                </label>
                                <input
                                  type="date"
                                  value={rf.feriasInicio}
                                  onChange={(e) => updateRf({ feriasInicio: e.target.value })}
                                  className="w-full px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                                  Férias Fim *
                                </label>
                                <input
                                  type="date"
                                  value={rf.feriasFim}
                                  onChange={(e) => updateRf({ feriasFim: e.target.value })}
                                  className="w-full px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                                  Data de Retorno *
                                </label>
                                <input
                                  type="date"
                                  value={rf.dataRetorno}
                                  onChange={(e) => updateRf({ dataRetorno: e.target.value })}
                                  className="w-full px-2 py-1 text-[11px] border border-slate-300 rounded bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-medium text-slate-700 mb-0.5">
                                  Dias úteis restantes *
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={365}
                                  placeholder="Ex: 5"
                                  value={rf.diasUteisRestantes}
                                  onChange={(e) => updateRf({ diasUteisRestantes: e.target.value })}
                                  className="w-full px-2 py-1 text-[11px] font-mono border border-slate-300 rounded bg-white"
                                />
                              </div>
                            </div>

                            <div
                              className={`p-2 rounded border text-[10.5px] flex items-start gap-1.5 ${
                                virada.risco
                                  ? 'bg-rose-50 border-rose-300 text-rose-900 font-medium'
                                  : 'bg-white border-amber-200 text-amber-900'
                              }`}
                            >
                              <AlertTriangle
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                  virada.risco ? 'text-rose-700' : 'text-amber-700'
                                }`}
                              />
                              <span>
                                {virada.mensagem || REGRA_RETORNO_ANTECIPADO_FERIAS.alerta}
                              </span>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-amber-200/70">
                              <p className="text-[10.5px] text-slate-700 italic leading-snug flex-1">
                                &ldquo;{previewText}&rdquo;
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditorError(null);
                                  setServidores((p) =>
                                    p.map((x, i) =>
                                      i === idx ? { ...x, informacoes: previewText } : x,
                                    ),
                                  );
                                }}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-semibold cursor-pointer shrink-0"
                              >
                                <Sparkles className="w-3 h-3" />
                                Aplicar texto no Campo 05
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      <input
                        type="text"
                        placeholder="Detalhamento da ocorrência, período, justificativa ou afastamento"
                        value={srv.informacoes}
                        onChange={(e) => {
                          setEditorError(null);
                          setServidores((p) =>
                            p.map((x, i) =>
                              i === idx ? { ...x, informacoes: e.target.value } : x,
                            ),
                          );
                        }}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                      />
                    </div>

                    <AfastamentosSection
                      afastamentos={srv.historico_afastamentos || []}
                      onChange={(next) => {
                        setEditorError(null);
                        setServidores((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, historico_afastamentos: next } : x,
                          ),
                        );
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={closeEditor}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar Guia'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Requerimentos Vinculados */}
      {reqGuia && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Requerimentos Anexos · Lote {reqGuia.numero_lote}
                </h3>
                <p className="text-xs text-slate-500">{reqGuia.escola_nome}</p>
              </div>
              <button
                type="button"
                onClick={() => setReqGuia(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {canCreate && (
                <form
                  onSubmit={handleCreateRequerimento}
                  className="p-4 border border-slate-200 rounded-lg bg-slate-50 space-y-3"
                >
                  <p className="text-xs font-bold uppercase text-slate-700">
                    Anexar Novo Requerimento (Manual ou PDF)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="MASP (opcional se PDF)"
                      value={reqMasp}
                      onChange={(e) => setReqMasp(e.target.value)}
                      className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Nome do Servidor (opcional se PDF)"
                      value={reqNome}
                      onChange={(e) => setReqNome(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Tipo de Requerimento"
                      value={reqTipo}
                      onChange={(e) => setReqTipo(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Período (ex: 01/08 a 15/08)"
                      value={reqPeriodo}
                      onChange={(e) => setReqPeriodo(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Observação do requerimento"
                    value={reqObs}
                    onChange={(e) => setReqObs(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={(e) => setReqPdfFile(e.target.files?.[0] || null)}
                      className="text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-1.5 text-xs font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
                    >
                      Anexar Requerimento
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {reqLoading ? (
                  <p className="text-sm text-slate-500">Carregando requerimentos...</p>
                ) : requerimentos.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-4">
                    Nenhum requerimento anexado a esta guia.
                  </p>
                ) : (
                  requerimentos.map((req) => (
                    <div
                      key={req.id}
                      className="p-3.5 border border-slate-200 rounded-lg flex items-start justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {req.nome_servidor} ·{' '}
                          <span className="font-mono text-slate-600">{req.masp}</span>
                        </p>
                        <p className="text-slate-600">
                          {req.tipo_ocorrencia} {req.periodo ? `· ${req.periodo}` : ''} · Origem:{' '}
                          {req.origem_tipo}
                        </p>
                      </div>
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRequerimento(req.id)}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {previewGuia && (
        <GuiaDeQiDocument
          guia={previewGuia}
          flowType="OCORRENCIA"
          currentUser={currentUser}
          busy={busy}
          onClose={() => setPreviewGuia(null)}
          onTramitar={(guia, acao) => handleTramitar(guia.id, acao)}
          onRequestReturn={(guia, acao) => setReturnTarget({ guia, acao })}
        />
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
                  handleTramitar(returnTarget.guia.id, returnTarget.acao, returnReason)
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
