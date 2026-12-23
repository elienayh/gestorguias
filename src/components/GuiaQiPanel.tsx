import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Eye,
  FilePlus2,
  FileUp,
  Layers,
  Lock,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import tabelaComponentes from '../data/tabela_componentes_curriculares.json';
import { apiFetch } from '../lib/api';
import {
  arredondarAulasMagisterio,
  TABELA_CARGA_HORARIA_MAGISTERIO_LIST,
} from '../utils/magisterioCalculos';
import {
  type AuthorizedUser,
  type EscolaRecord,
  type GuiaQiRecord,
  type GuiaStatus,
  type ServidorQiItem,
} from '../types';
import { GuiaDeQiDocument } from './GuiaDeQiDocument';
import { StatusLabel } from './StatusLabel';
import { AfastamentosSection, validateServidoresAfastamentos } from './AfastamentosSection';

interface GuiaQiPanelProps {
  currentUser: AuthorizedUser;
  guias: GuiaQiRecord[];
  escolas: EscolaRecord[];
  settings?: Record<string, string>;
  onRefresh: () => Promise<void>;
}

const COMPONENTE_OPTIONS = Object.entries(tabelaComponentes as Record<string, string>);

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
  componente_curricular: '',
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

interface QiDraft {
  showEditor: boolean;
  editingId: string | null;
  mesReferencia: string;
  numeroLote: string;
  escolaId: string;
  observacoes: string;
  servidores: ServidorQiItem[];
}

function getQiDraftKey(userId: string) {
  return `gguia_draft_qi:${userId}`;
}

function loadQiDraft(userId: string): Partial<QiDraft> {
  try {
    const raw = sessionStorage.getItem(getQiDraftKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<QiDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function GuiaQiPanel({
  currentUser,
  guias,
  escolas,
  settings = {},
  onRefresh,
}: GuiaQiPanelProps) {
  const initialDraft = loadQiDraft(currentUser.id);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<'TODOS' | GuiaStatus>('TODOS');
  const [search, setSearch] = useState('');
  const [showEditor, setShowEditor] = useState(Boolean(initialDraft.showEditor));
  const [editingId, setEditingId] = useState<string | null>(initialDraft.editingId || null);
  const [previewGuia, setPreviewGuia] = useState<GuiaQiRecord | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [returnTarget, setReturnTarget] = useState<{
    guia: GuiaQiRecord;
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

  // Estado do Upload de PDF em Lote
  const [showPdfBox, setShowPdfBox] = useState(false);
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [pdfMes, setPdfMes] = useState(new Date().toISOString().slice(0, 7));
  const [pdfEscolaId, setPdfEscolaId] = useState(currentUser.escola_id || escolas[0]?.id || '');

  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (!showEditor) return;
    try {
      const payload: QiDraft = {
        showEditor: true,
        editingId,
        mesReferencia,
        numeroLote,
        escolaId,
        observacoes,
        servidores,
      };
      sessionStorage.setItem(getQiDraftKey(currentUser.id), JSON.stringify(payload));
    } catch {
      // ignora restrições de storage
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

  const clearQiDraft = () => {
    try {
      sessionStorage.removeItem(getQiDraftKey(currentUser.id));
    } catch {
      // ignora
    }
  };

  const closeEditor = () => {
    setShowEditor(false);
    clearQiDraft();
  };

  const janelaFechada =
    currentUser.perfil !== 'ADMIN_SRE' && settings.janela_qi_aberta === 'false';
  const canCreate = ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  const openNewEditor = () => {
    setEditingId(null);
    setMesReferencia(new Date().toISOString().slice(0, 7));
    setNumeroLote('');
    setEscolaId(currentUser.escola_id || escolas[0]?.id || '');
    setObservacoes('');
    setServidores([emptyServidor()]);
    setShowEditor(true);
    setEditorError(null);
    setFeedback(null);
  };

  const openEditEditor = (guia: GuiaQiRecord) => {
    setEditingId(guia.id);
    setMesReferencia(guia.mes_referencia);
    setNumeroLote(guia.numero_lote);
    setEscolaId(guia.escola_id);
    setObservacoes(guia.observacoes || '');
    setServidores(
      Array.isArray(guia.servidores) && guia.servidores.length > 0
        ? guia.servidores
        : [emptyServidor()],
    );
    setShowEditor(true);
    setEditorError(null);
    setFeedback(null);
  };

  const updateServidor = (idx: number, patch: Partial<ServidorQiItem>) => {
    setEditorError(null);
    setServidores((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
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
        await apiFetch(`/api/guias-qi/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de QI atualizada.' });
      } else {
        await apiFetch('/api/guias-qi', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({ type: 'success', text: 'Guia de QI criada com sucesso.' });
      }
      closeEditor();
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar Guia de QI.',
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
      for (const f of pdfFiles) {
        fd.append('pdfs', f);
      }
      if (pdfMes) fd.append('mes_referencia', pdfMes);
      if (pdfEscolaId) fd.append('escola_id', pdfEscolaId);

      const res = await apiFetch<{
        created: GuiaQiRecord[];
        errors: { file: string; reason: string }[];
      }>('/api/guias-qi/upload-pdf', {
        method: 'POST',
        body: fd,
      });

      const okCount = res.created?.length || 0;
      const errCount = res.errors?.length || 0;
      setFeedback({
        type: errCount > 0 && okCount === 0 ? 'error' : 'success',
        text:
          errCount > 0
            ? `${okCount} guia(s) extraída(s) de PDF; ${errCount} arquivo(s) com aviso: ${res.errors
                .map((x) => `${x.file} (${x.reason})`)
                .join('; ')}`
            : `${okCount} Guia(s) de QI extraída(s) automaticamente do PDF SISAP/SYSAP.`,
      });
      setPdfFiles([]);
      setShowPdfBox(false);
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao processar arquivos PDF.',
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
      const res = await apiFetch<{ guia: GuiaQiRecord }>('/api/guias-qi/unificar', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      setSelectedIds([]);
      setFeedback({
        type: 'success',
        text: `Lote unificado ${res.guia.numero_lote} criado com ${res.guia.servidores?.length || 0} registro(s).`,
      });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao unificar guias selecionadas.',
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
      await apiFetch(`/api/guias-qi/${id}/tramitar`, {
        method: 'POST',
        body: JSON.stringify({ acao, motivo_devolucao: motivo }),
      });
      setPreviewGuia(null);
      setReturnTarget(null);
      setReturnReason('');
      setFeedback({ type: 'success', text: 'Tramitação registrada com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao tramitar Guia de QI.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/guias-qi/${id}`, { method: 'DELETE' });
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      setFeedback({ type: 'success', text: 'Guia de QI excluída.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao excluir Guia de QI.',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const filtered = guias.filter((g) => {
    const matchStatus = statusFilter === 'TODOS' || g.status === statusFilter;
    const term = search.trim().toLowerCase();
    const matchTerm =
      !term ||
      g.numero_lote.toLowerCase().includes(term) ||
      (g.escola_nome || '').toLowerCase().includes(term) ||
      (g.escola_codigo || '').toLowerCase().includes(term) ||
      g.mes_referencia.toLowerCase().includes(term) ||
      (g.servidores || []).some(
        (s) => s.nome.toLowerCase().includes(term) || s.masp.toLowerCase().includes(term),
      );
    return matchStatus && matchTerm;
  });

  return (
    <div className="space-y-6">
      <datalist id="componentes-curriculares-list">
        {COMPONENTE_OPTIONS.map(([cod, desc]) => (
          <option key={cod} value={`${cod} - ${desc}`} />
        ))}
      </datalist>

      {/* Cabeçalho e Ações */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Guias de QI (Quadro Informativo)
          </h2>
          <p className="text-sm text-slate-600">
            Importação automática de PDF SISAP/SYSAP, preenchimento manual, unificação e assinatura
            digital.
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
                Unificar Selecionadas ({selectedIds.length})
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
              Importar PDF (Lote)
            </button>

            <button
              type="button"
              onClick={openNewEditor}
              disabled={janelaFechada || (currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Nova Guia Manual
            </button>
          </div>
        )}
      </div>

      {janelaFechada && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-900 flex items-center gap-3">
          <Lock className="w-4 h-4 shrink-0 text-rose-700" />
          <span>
            A janela de envio de Guias de QI encontra-se fechada pela administração
            {settings.data_limite_qi ? ` (prazo: ${settings.data_limite_qi})` : ''}. Você ainda pode
            consultar os espelhos já emitidos.
          </span>
        </div>
      )}

      {currentUser.perfil !== 'ADMIN_SRE' &&
        ['SECRETARIO', 'DIRETOR'].includes(currentUser.perfil) &&
        !currentUser.escola_id && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
            Sua conta ainda não foi vinculada a uma Unidade Escolar. Solicite ao administrador ou
            diretor a vinculação da sua escola.
          </div>
        )}

      {/* Caixa de Importação PDF em Lote */}
      {showPdfBox && canCreate && (
        <form
          onSubmit={handleUploadPdfs}
          className="bg-white border border-blue-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Extração Automática de PDF (SISAP / SYSAP)
              </h3>
              <p className="text-xs text-slate-600">
                Envie até 10 arquivos PDF simultaneamente; o parser extrai MASP, Admissão, Cargo,
                Situação e Atribuições automaticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPdfBox(false)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Competência (Mês/Ano)
              </label>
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
                      {esc.nome} ({esc.codigo_inep})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={currentUser.perfil === 'ADMIN_SRE' ? '' : 'md:col-span-2'}>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Arquivos PDF (máx. 10 por envio)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={(e) => setPdfFiles(Array.from(e.target.files || []))}
                className="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#EBF3FA] file:text-[#18375B] hover:file:bg-blue-100 border border-slate-300 rounded-lg p-1"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500 font-mono">
              {pdfFiles.length > 0
                ? `${pdfFiles.length} PDF(s) selecionado(s): ${pdfFiles.map((f) => f.name).join(', ')}`
                : 'Nenhum arquivo selecionado.'}
            </span>
            <button
              type="submit"
              disabled={busy || pdfFiles.length === 0}
              className="px-4 py-2 text-xs font-semibold bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-50 text-white rounded-lg cursor-pointer"
            >
              {busy ? 'Processando PDFs...' : 'Extrair e Gerar Guias'}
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

      {/* Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
            placeholder="Buscar lote, escola, MASP ou servidor"
            className="pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white w-full sm:w-72"
          />
        </div>
      </div>

      {/* Tabela de Guias */}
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
                  <tr
                    key={g.id}
                    className={`hover:bg-slate-50/70 ${isSelected ? 'bg-[#EBF3FA]/50' : ''}`}
                  >
                    {canCreate && (
                      <td className="py-3 pl-4 pr-2">
                        <button
                          type="button"
                          onClick={() => toggleSelect(g.id)}
                          className="text-slate-500 hover:text-[#18375B] cursor-pointer"
                          title="Selecionar para unificação"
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
                      <div className="font-mono font-semibold text-slate-900">
                        {g.numero_lote}
                        {g.is_unified ? ' · UNIF' : ''}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        Ref. {g.mes_referencia}
                        {g.origem_tipo ? ` · ${g.origem_tipo}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{g.escola_nome}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        INEP {g.escola_codigo} · {g.sre_nome}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                      {g.servidores?.length || 0} registro(s)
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
                          onClick={() => setPreviewGuia(g)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Espelho / Tramitar
                        </button>

                        {isEditable && !janelaFechada && (
                          <button
                            type="button"
                            onClick={() => openEditEditor(g)}
                            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            Editar
                          </button>
                        )}

                        {(currentUser.perfil === 'ADMIN_SRE' || isEditable) && (
                          <button
                            type="button"
                            onClick={() => handleDelete(g.id)}
                            disabled={busy}
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                            title="Excluir guia"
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
                    Nenhuma Guia de QI encontrada para os filtros selecionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Editor Manual de Guia de QI */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Editar Guia de QI' : 'Nova Guia de QI'}
              </h3>
              <button
                type="button"
                onClick={closeEditor}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGuia} className="p-6 overflow-y-auto space-y-6">
              {editorError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-xs font-semibold text-red-900">
                  {editorError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                    Número do Lote (opcional)
                  </label>
                  <input
                    type="text"
                    value={numeroLote}
                    onChange={(e) => setNumeroLote(e.target.value)}
                    placeholder="Gerado automaticamente se vazio"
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
                      <option value="">Selecione a escola</option>
                      {escolas.map((esc) => (
                        <option key={esc.id} value={esc.id}>
                          {esc.nome} ({esc.codigo_inep})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-bold text-slate-900">
                    Servidores da Guia ({servidores.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setServidores((prev) => [...prev, emptyServidor()])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Servidor
                  </button>
                </div>

                {servidores.map((srv, idx) => {
                  const propBruta =
                    srv.aulas_mensais > 0 ? (srv.aulas_mensais / 30) * (srv.dias || 30) : 0;
                  const arred = arredondarAulasMagisterio(propBruta);
                  return (
                    <div
                      key={srv.id}
                      className="p-4 border border-slate-200 rounded-lg bg-slate-50/70 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-600">
                          Servidor #{idx + 1} · Taxação estimada: {arred.aulasArredondadas} aulas
                        </span>
                        {servidores.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setServidores((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-xs text-red-700 hover:underline cursor-pointer"
                          >
                            Remover
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            MASP *
                          </label>
                          <input
                            type="text"
                            required
                            value={srv.masp}
                            onChange={(e) => updateServidor(idx, { masp: e.target.value })}
                            placeholder="0000000-0"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Adm
                          </label>
                          <input
                            type="text"
                            value={srv.adm}
                            onChange={(e) => updateServidor(idx, { adm: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Nome Completo *
                          </label>
                          <input
                            type="text"
                            required
                            value={srv.nome}
                            onChange={(e) => updateServidor(idx, { nome: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Cargo *
                          </label>
                          <input
                            type="text"
                            required
                            value={srv.cargo}
                            onChange={(e) => updateServidor(idx, { cargo: e.target.value })}
                            placeholder="PEBD, EEB, ATB..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Cód. EX / Cód. AF
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={srv.cod_sit_ex}
                              onChange={(e) => updateServidor(idx, { cod_sit_ex: e.target.value })}
                              placeholder="EX: 18"
                              title="Código Situação Exercício (EX)"
                              className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                            />
                            <input
                              type="text"
                              value={srv.cod_sit_af}
                              onChange={(e) => updateServidor(idx, { cod_sit_af: e.target.value })}
                              placeholder="AF: 06"
                              title="Código Situação Afastamento (AF)"
                              className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Início
                          </label>
                          <input
                            type="date"
                            value={srv.periodo_inicio}
                            onChange={(e) => updateServidor(idx, { periodo_inicio: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Término
                          </label>
                          <input
                            type="date"
                            value={srv.periodo_fim}
                            onChange={(e) => updateServidor(idx, { periodo_fim: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Carga (SEE-MG)
                          </label>
                          <select
                            value={srv.aulas_mensais}
                            onChange={(e) =>
                              updateServidor(idx, { aulas_mensais: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          >
                            {TABELA_CARGA_HORARIA_MAGISTERIO_LIST.map((ch) => (
                              <option key={ch.aulasSemanais} value={ch.aulasMensais}>
                                {ch.aulasSemanais}h/a sem → {ch.aulasMensais} mensais
                              </option>
                            ))}
                            {!TABELA_CARGA_HORARIA_MAGISTERIO_LIST.some(
                              (ch) => ch.aulasMensais === srv.aulas_mensais,
                            ) && (
                              <option value={srv.aulas_mensais}>
                                {srv.aulas_mensais} aulas/mês
                              </option>
                            )}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Dias (1–30)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={srv.dias}
                            onChange={(e) =>
                              updateServidor(idx, { dias: Number(e.target.value) || 1 })
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Componente Curricular (Campo 18)
                          </label>
                          <input
                            type="text"
                            list="componentes-curriculares-list"
                            value={srv.componente_curricular || ''}
                            onChange={(e) =>
                              updateServidor(idx, { componente_curricular: e.target.value })
                            }
                            placeholder="Ex: 11-102 - Língua Portuguesa"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Campo 05 · Informações Adicionais / Atribuição / Afastamento
                        </label>
                        <input
                          type="text"
                          value={srv.informacoes}
                          onChange={(e) => updateServidor(idx, { informacoes: e.target.value })}
                          placeholder="Ex: QI DE CONTRATAÇÃO DE 01/08/2026 A 30/08/2026 · NAT. 11-378"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                      </div>

                      <AfastamentosSection
                        afastamentos={srv.historico_afastamentos || []}
                        onChange={(next) =>
                          updateServidor(idx, { historico_afastamentos: next })
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações Gerais
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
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
                  className="px-5 py-2 text-sm font-semibold bg-[#18375B] hover:bg-[#2A527A] text-white rounded-lg cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar Guia de QI'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Espelho Oficial SEE-MG da Guia de QI */}
      {previewGuia && (
        <GuiaDeQiDocument
          guia={previewGuia}
          flowType="QI"
          currentUser={currentUser}
          busy={busy}
          onClose={() => setPreviewGuia(null)}
          onTramitar={(guia, acao) => handleTramitar(guia.id, acao)}
          onRequestReturn={(guia, acao) => setReturnTarget({ guia, acao })}
        />
      )}

      {/* Modal de Devolução com Motivo */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              {returnTarget.acao === 'DEVOLVER_EMISSOR'
                ? 'Devolver Guia ao Emissor'
                : 'Devolver Guia para Correção Escolar'}
            </h3>
            <textarea
              rows={3}
              required
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Descreva os ajustes necessários na guia..."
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
                className="px-4 py-2 text-sm font-semibold bg-rose-700 hover:bg-rose-800 text-white rounded-lg cursor-pointer"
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
