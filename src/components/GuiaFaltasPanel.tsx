import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  FilePlus2,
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
  type GuiaFaltasRecord,
  type GuiaStatus,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface GuiaFaltasPanelProps {
  currentUser: AuthorizedUser;
  guias: GuiaFaltasRecord[];
  escolas: EscolaRecord[];
  onRefresh: () => Promise<void>;
}

const MOTIVOS_PADRAO = [
  'Falta injustificada — Tipo 1',
  'Greve com desconto — Tipo 2',
  'Falta de módulo — Tipo 1',
  'Licença indeferida — Tipo 1',
  'Eleição (TRE) — Falta Tipo 27',
  'Falta folga compensativa — Tipo 9',
];

export function GuiaFaltasPanel({
  currentUser,
  guias,
  escolas,
  onRefresh,
}: GuiaFaltasPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | GuiaStatus>('TODOS');
  const [showCreate, setShowCreate] = useState(false);
  const [previewItem, setPreviewItem] = useState<GuiaFaltasRecord | null>(null);
  const [returnTarget, setReturnTarget] = useState<{
    item: GuiaFaltasRecord;
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR';
  } | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const [escolaId, setEscolaId] = useState(currentUser.escola_id || '');
  const [mesReferencia, setMesReferencia] = useState(new Date().toISOString().slice(0, 7));
  const [masp, setMasp] = useState('');
  const [nomeServidor, setNomeServidor] = useState('');
  const [cargo, setCargo] = useState('PEB');
  const [vinculo, setVinculo] = useState<'Efetivo' | 'Contratado'>('Efetivo');
  const [motivo, setMotivo] = useState(MOTIVOS_PADRAO[0]);
  const [periodoInicio, setPeriodoInicio] = useState('');
  const [periodoFim, setPeriodoFim] = useState('');
  const [dias, setDias] = useState(1);
  const [informacoes, setInformacoes] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const canCreate = ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  const handlePeriodoChange = (inicio: string, fim: string) => {
    setPeriodoInicio(inicio);
    setPeriodoFim(fim);
    if (inicio && fim) {
      const d1 = new Date(`${inicio}T00:00:00`);
      const d2 = new Date(`${fim}T00:00:00`);
      if (!isNaN(d1.getTime()) && !isNaN(d2.getTime()) && d2 >= d1) {
        const diff = Math.floor((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        setDias(diff);
      }
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/guias-faltas', {
        method: 'POST',
        body: JSON.stringify({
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
          informacoes,
        }),
      });
      setShowCreate(false);
      setMasp('');
      setNomeServidor('');
      setInformacoes('');
      setFeedback({ type: 'success', text: 'Guia de Faltas registrada.' });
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Guias de Faltas e Ocorrências
          </h2>
          <p className="text-sm text-slate-600">
            Registro de ocorrências de frequência, conferência escolar e homologação na SRE.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setEscolaId(currentUser.escola_id || escolas[0]?.id || '');
              setShowCreate(true);
            }}
            disabled={currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            Registrar Falta / Ocorrência
          </button>
        )}
      </div>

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
                <th className="py-3 px-4">Ocorrência</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((g) => (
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
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewItem(g)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Detalhes / Tramitar
                      </button>
                      {['EM_PREENCHIMENTO', 'REPROVADA'].includes(g.status) && canCreate && (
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
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500">
                    Nenhuma Guia de Faltas registrada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Criar Falta */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Registrar Falta / Ocorrência
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4">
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
                      <option value="">Selecione...</option>
                      {escolas.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.codigo_inep} · {e.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">MASP *</label>
                  <input
                    type="text"
                    required
                    value={masp}
                    onChange={(e) => setMasp(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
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

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome Completo do Servidor *
                  </label>
                  <input
                    type="text"
                    required
                    value={nomeServidor}
                    onChange={(e) => setNomeServidor(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cargo *</label>
                  <input
                    type="text"
                    required
                    value={cargo}
                    onChange={(e) => setCargo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Vínculo *</label>
                  <select
                    value={vinculo}
                    onChange={(e) => setVinculo(e.target.value as 'Efetivo' | 'Contratado')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Efetivo">Efetivo</option>
                    <option value="Contratado">Contratado</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Motivo *</label>
                  <select
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {MOTIVOS_PADRAO.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Início</label>
                  <input
                    type="date"
                    value={periodoInicio}
                    onChange={(e) => handlePeriodoChange(e.target.value, periodoFim)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fim</label>
                  <input
                    type="date"
                    value={periodoFim}
                    onChange={(e) => handlePeriodoChange(periodoInicio, e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantidade de Dias *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    required
                    value={dias}
                    onChange={(e) => setDias(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Descrição / Informações Oficiais *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={informacoes}
                    onChange={(e) => setInformacoes(e.target.value)}
                    placeholder="Ex: 01 dia de falta injustificada referente ao dia..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar Ocorrência'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detalhes & Tramitação */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden print-container">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between no-print">
              <div className="flex items-center gap-3">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Guia de Faltas · {previewItem.nome_servidor}
                </h3>
                <StatusLabel status={previewItem.status} />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <div className="grid grid-cols-2 gap-4 p-4 rounded-lg border border-slate-200">
                <div>
                  <span className="text-xs text-slate-500">Unidade Escolar</span>
                  <p className="font-semibold text-slate-900">{previewItem.escola_nome}</p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Referência / Dias</span>
                  <p className="font-mono text-slate-900">
                    {previewItem.mes_referencia} · {previewItem.dias} dia(s)
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">MASP / Vínculo</span>
                  <p className="font-mono text-slate-900">
                    {previewItem.masp} · {previewItem.vinculo}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Motivo</span>
                  <p className="font-medium text-slate-900">{previewItem.motivo}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1">Informações</p>
                <p className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800">
                  {previewItem.informacoes}
                </p>
              </div>

              {previewItem.motivo_devolucao && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-900">
                  <span className="font-semibold">Motivo da Devolução:</span>{' '}
                  {previewItem.motivo_devolucao}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200">
                  <p className="font-semibold text-slate-700">Emissor</p>
                  <p className="mt-1 text-slate-900">
                    {previewItem.signature_emissor?.nome || 'Pendente'}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <p className="font-semibold text-slate-700">Diretor</p>
                  <p className="mt-1 text-slate-900">
                    {previewItem.signature_diretor?.nome || 'Pendente'}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <p className="font-semibold text-slate-700">Taxador SRE</p>
                  <p className="mt-1 text-slate-900">
                    {previewItem.homologacao_taxador?.nome || 'Pendente'}
                  </p>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end gap-3 no-print">
              {['EM_PREENCHIMENTO', 'REPROVADA'].includes(previewItem.status) &&
                ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTramitar(previewItem.id, 'ENVIAR_DIRETOR')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Enviar ao Diretor
                  </button>
                )}

              {previewItem.status === 'AGUARDANDO_ASSINATURA' &&
                ['DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setReturnTarget({ item: previewItem, acao: 'DEVOLVER_EMISSOR' })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Devolver
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTramitar(previewItem.id, 'ASSINAR_DIRETOR')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Assinar e Enviar à SRE
                    </button>
                  </>
                )}

              {previewItem.status === 'AGUARDANDO_TAXACAO' &&
                ['TAXADOR', 'ADMIN_SRE'].includes(currentUser.perfil) && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setReturnTarget({ item: previewItem, acao: 'REPROVAR_TAXADOR' })
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-sm font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Devolver à Escola
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTramitar(previewItem.id, 'APROVAR_TAXADOR')}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Homologar na SRE
                    </button>
                  </>
                )}
            </div>
          </div>
        </div>
      )}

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
              placeholder="Descreva o ajuste necessário..."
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
                  handleTramitar(returnTarget.item.id, returnTarget.acao, returnReason)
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
