import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  FilePlus2,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  type AuthorizedUser,
  type EscolaRecord,
  type GuiaQiRecord,
  type GuiaStatus,
  type ServidorQiItem,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface GuiaQiPanelProps {
  currentUser: AuthorizedUser;
  guias: GuiaQiRecord[];
  escolas: EscolaRecord[];
  onRefresh: () => Promise<void>;
}

const emptyServidor = (): ServidorQiItem => ({
  id: crypto.randomUUID(),
  masp: '',
  adm: '1',
  nome: '',
  cargo: 'PEB',
  cod_sit_ex: '01',
  cod_sit_af: '',
  periodo_inicio: '',
  periodo_fim: '',
  aulas_mensais: 80,
  dias: 30,
  informacoes: '',
});

const STATUS_TABS: { key: 'TODOS' | GuiaStatus; label: string }[] = [
  { key: 'TODOS', label: 'Todas' },
  { key: 'EM_PREENCHIMENTO', label: 'Preenchimento' },
  { key: 'AGUARDANDO_ASSINATURA', label: 'Para Diretor' },
  { key: 'AGUARDANDO_TAXACAO', label: 'Na SRE' },
  { key: 'APROVADA', label: 'Homologadas' },
  { key: 'REPROVADA', label: 'Devolvidas' },
];

export function GuiaQiPanel({ currentUser, guias, escolas, onRefresh }: GuiaQiPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'TODOS' | GuiaStatus>('TODOS');
  const [search, setSearch] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewGuia, setPreviewGuia] = useState<GuiaQiRecord | null>(null);
  const [returnTarget, setReturnTarget] = useState<{
    guia: GuiaQiRecord;
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR';
  } | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const [mesReferencia, setMesReferencia] = useState(
    new Date().toISOString().slice(0, 7),
  );
  const [numeroLote, setNumeroLote] = useState('');
  const [escolaId, setEscolaId] = useState(currentUser.escola_id || '');
  const [observacoes, setObservacoes] = useState('');
  const [servidores, setServidores] = useState<ServidorQiItem[]>([emptyServidor()]);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const canCreate = ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  const openNewEditor = () => {
    setEditingId(null);
    setMesReferencia(new Date().toISOString().slice(0, 7));
    setNumeroLote('');
    setEscolaId(currentUser.escola_id || escolas[0]?.id || '');
    setObservacoes('');
    setServidores([emptyServidor()]);
    setShowEditor(true);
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
    setFeedback(null);
  };

  const updateServidor = (idx: number, patch: Partial<ServidorQiItem>) => {
    setServidores((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleSaveGuia = async (e: FormEvent) => {
    e.preventDefault();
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
      setShowEditor(false);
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
      {/* Cabeçalho e Ação */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Guias de QI (Quadro Informativo)
          </h2>
          <p className="text-sm text-slate-600">
            Emissão, conferência escolar, assinatura eletrônica e homologação regional.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openNewEditor}
            disabled={currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            Nova Guia de QI
          </button>
        )}
      </div>

      {currentUser.perfil !== 'ADMIN_SRE' &&
        ['SECRETARIO', 'DIRETOR'].includes(currentUser.perfil) &&
        !currentUser.escola_id && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
            Sua conta ainda não foi vinculada a uma Unidade Escolar. Solicite ao administrador a
            vinculação da sua escola no painel de Usuários e Perfis.
          </div>
        )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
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
                  ['EM_PREENCHIMENTO', 'REPROVADA'].includes(g.status) &&
                  ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);
                return (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{g.numero_lote}</div>
                      <div className="text-xs font-mono text-slate-500">Ref. {g.mes_referencia}</div>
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
                        <p className="text-xs text-red-700 mt-1 max-w-xs truncate">
                          Motivo: {g.motivo_devolucao}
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
                          Abrir / Tramitar
                        </button>
                        {isEditable && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditEditor(g)}
                              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(g.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500">
                    Nenhuma Guia de QI encontrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Editor de Guia de QI */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingId ? 'Editar Guia de QI' : 'Nova Guia de QI'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGuia} className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Mês de Referência *
                  </label>
                  <input
                    type="month"
                    required
                    value={mesReferencia}
                    onChange={(e) => setMesReferencia(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Número do Lote (opcional)
                  </label>
                  <input
                    type="text"
                    value={numeroLote}
                    onChange={(e) => setNumeroLote(e.target.value)}
                    placeholder="Gerado automaticamente"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                {currentUser.perfil === 'ADMIN_SRE' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Unidade Escolar *
                    </label>
                    <select
                      required
                      value={escolaId}
                      onChange={(e) => setEscolaId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Selecione a escola...</option>
                      {escolas.map((esc) => (
                        <option key={esc.id} value={esc.id}>
                          {esc.codigo_inep} · {esc.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900">
                    Servidores Lançados ({servidores.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setServidores((prev) => [...prev, emptyServidor()])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Servidor
                  </button>
                </div>

                {servidores.map((srv, idx) => (
                  <div
                    key={srv.id}
                    className="p-4 rounded-lg border border-slate-200 bg-slate-50/50 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">
                        Registro #{idx + 1}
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
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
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
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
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
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Cargo / Símbolo *
                        </label>
                        <input
                          type="text"
                          required
                          value={srv.cargo}
                          onChange={(e) => updateServidor(idx, { cargo: e.target.value })}
                          placeholder="PEB / ATB / ASB"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Sit. Ex. / Af.
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={srv.cod_sit_ex}
                            onChange={(e) => updateServidor(idx, { cod_sit_ex: e.target.value })}
                            placeholder="Ex"
                            className="w-1/2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                          />
                          <input
                            type="text"
                            value={srv.cod_sit_af}
                            onChange={(e) => updateServidor(idx, { cod_sit_af: e.target.value })}
                            placeholder="Af"
                            className="w-1/2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Início
                        </label>
                        <input
                          type="date"
                          value={srv.periodo_inicio}
                          onChange={(e) => updateServidor(idx, { periodo_inicio: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Fim
                        </label>
                        <input
                          type="date"
                          value={srv.periodo_fim}
                          onChange={(e) => updateServidor(idx, { periodo_fim: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Aulas/Mês
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={srv.aulas_mensais}
                          onChange={(e) =>
                            updateServidor(idx, { aulas_mensais: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Dias
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={srv.dias}
                          onChange={(e) =>
                            updateServidor(idx, { dias: Number(e.target.value) || 1 })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Informações / Componente / AEC
                        </label>
                        <input
                          type="text"
                          value={srv.informacoes}
                          onChange={(e) => updateServidor(idx, { informacoes: e.target.value })}
                          placeholder="Ex: Matemática · Substituição / AEC"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Observações da Unidade Escolar
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar Guia de QI'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Conferência, Assinatura e Impressão Oficial */}
      {previewGuia && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden print-container">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between no-print">
              <div className="flex items-center gap-4">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Guia de QI · {previewGuia.numero_lote}
                </h3>
                <StatusLabel status={previewGuia.status} />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir / PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewGuia(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Cabeçalho Oficial SEE-MG */}
              <div className="border border-slate-300 rounded-lg p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">
                      Secretaria de Estado de Educação de Minas Gerais · Quadro Informativo (QI)
                    </p>
                    <h4 className="font-display text-lg font-bold text-slate-900">
                      {previewGuia.escola_nome}
                    </h4>
                  </div>
                  <div className="text-right font-mono text-xs text-slate-600">
                    <div>Lote: {previewGuia.numero_lote}</div>
                    <div>Referência: {previewGuia.mes_referencia}</div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600 pt-1">
                  <div>
                    <span className="font-semibold text-slate-800">INEP:</span>{' '}
                    <span className="font-mono">{previewGuia.escola_codigo}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Município:</span>{' '}
                    {previewGuia.escola_municipio}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Regional:</span>{' '}
                    {previewGuia.sre_nome}
                  </div>
                </div>
              </div>

              {previewGuia.motivo_devolucao && (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-900">
                  <span className="font-semibold">Motivo da Devolução:</span>{' '}
                  {previewGuia.motivo_devolucao}
                </div>
              )}

              {/* Tabela de Servidores */}
              <div className="overflow-x-auto border border-slate-300 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 font-semibold text-slate-700">
                      <th className="py-2.5 px-3">MASP / Adm</th>
                      <th className="py-2.5 px-3">Nome do Servidor</th>
                      <th className="py-2.5 px-3">Cargo</th>
                      <th className="py-2.5 px-3">Sit. Ex/Af</th>
                      <th className="py-2.5 px-3">Período</th>
                      <th className="py-2.5 px-3">Proporc.</th>
                      <th className="py-2.5 px-3">Informações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(previewGuia.servidores || []).map((srv) => {
                      const propRaw = ((srv.aulas_mensais || 0) / 30) * (srv.dias || 0);
                      const floor = Math.floor(propRaw);
                      const propRounded = propRaw - floor >= 0.5 ? floor + 1 : floor;
                      return (
                        <tr key={srv.id}>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {srv.masp} / {srv.adm || '1'}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">{srv.nome}</td>
                          <td className="py-2.5 px-3">{srv.cargo}</td>
                          <td className="py-2.5 px-3 font-mono">
                            {srv.cod_sit_ex || '—'} / {srv.cod_sit_af || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            {srv.periodo_inicio || '—'} até {srv.periodo_fim || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {propRounded} ({srv.dias}d)
                          </td>
                          <td className="py-2.5 px-3">{srv.informacoes || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Carimbos de Assinatura Eletrônica */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 space-y-1">
                  <p className="text-xs font-semibold text-slate-700">Emissor / Secretaria</p>
                  {previewGuia.signature_emissor ? (
                    <>
                      <p className="text-sm font-medium text-slate-900">
                        {previewGuia.signature_emissor.nome}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {previewGuia.signature_emissor.email}
                      </p>
                      <p className="text-[10px] font-mono text-emerald-700 break-all pt-1">
                        SHA-256: {previewGuia.signature_emissor.hash.slice(0, 24)}...
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">Pendente de envio</p>
                  )}
                </div>

                <div className="p-4 rounded-lg border border-slate-200 space-y-1">
                  <p className="text-xs font-semibold text-slate-700">Diretor Escolar</p>
                  {previewGuia.signature_diretor ? (
                    <>
                      <p className="text-sm font-medium text-slate-900">
                        {previewGuia.signature_diretor.nome}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {previewGuia.signature_diretor.email}
                      </p>
                      <p className="text-[10px] font-mono text-emerald-700 break-all pt-1">
                        SHA-256: {previewGuia.signature_diretor.hash.slice(0, 24)}...
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">Aguardando assinatura</p>
                  )}
                </div>

                <div className="p-4 rounded-lg border border-slate-200 space-y-1">
                  <p className="text-xs font-semibold text-slate-700">Taxador SRE</p>
                  {previewGuia.homologacao_taxador ? (
                    <>
                      <p className="text-sm font-medium text-slate-900">
                        {previewGuia.homologacao_taxador.nome}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {previewGuia.homologacao_taxador.email}
                      </p>
                      <p className="text-[10px] font-mono text-emerald-700 break-all pt-1">
                        SHA-256: {previewGuia.homologacao_taxador.hash.slice(0, 24)}...
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">Aguardando homologação SRE</p>
                  )}
                </div>
              </div>
            </div>

            {/* Barra de Tramitação */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-3 no-print">
              {['EM_PREENCHIMENTO', 'REPROVADA'].includes(previewGuia.status) &&
                ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTramitar(previewGuia.id, 'ENVIAR_DIRETOR')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Assinar Emissor e Enviar ao Diretor
                  </button>
                )}

              {previewGuia.status === 'AGUARDANDO_ASSINATURA' &&
                ['DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setReturnTarget({ guia: previewGuia, acao: 'DEVOLVER_EMISSOR' })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Devolver ao Emissor
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTramitar(previewGuia.id, 'ASSINAR_DIRETOR')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Assinar como Diretor e Enviar à SRE
                    </button>
                  </>
                )}

              {previewGuia.status === 'AGUARDANDO_TAXACAO' &&
                ['TAXADOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setReturnTarget({ guia: previewGuia, acao: 'REPROVAR_TAXADOR' })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Devolver à Escola
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTramitar(previewGuia.id, 'APROVAR_TAXADOR')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Homologar Guia na SRE
                    </button>
                  </>
                )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Motivo de Devolução */}
      {returnTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h4 className="font-display text-base font-bold text-slate-900">
              Justificativa da Devolução
            </h4>
            <textarea
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Descreva a inconsistência encontrada para correção..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReturnTarget(null);
                  setReturnReason('');
                }}
                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!returnReason.trim() || busy}
                onClick={() =>
                  handleTramitar(returnTarget.guia.id, returnTarget.acao, returnReason)
                }
                className="px-4 py-1.5 text-sm font-semibold bg-red-700 hover:bg-red-800 text-white rounded-lg disabled:opacity-50 cursor-pointer"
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
