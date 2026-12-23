import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Eye,
  Filter,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../lib/api';
import type {
  AuthorizedUser,
  GuiaFaltasRecord,
  GuiaOcorrenciaRecord,
  GuiaQiRecord,
  NotificacaoUrgente,
  RetentionStatusResponse,
  SreMetricsResponse,
  SreRecord,
} from '../types';
import { GuiaDeQiDocument } from './GuiaDeQiDocument';
import { StatusLabel } from './StatusLabel';

interface SreCockpitPanelProps {
  currentUser: AuthorizedUser;
  sres: SreRecord[];
  guiasQi: GuiaQiRecord[];
  guiasOcorrencia: GuiaOcorrenciaRecord[];
  guiasFaltas: GuiaFaltasRecord[];
  selectedSreId?: string;
  onRefresh: () => Promise<void>;
}

interface UnifiedRow {
  id: string;
  fluxo: 'QI' | 'OCORRENCIA' | 'FALTAS';
  lote: string;
  mes_referencia: string;
  escola_nome: string;
  sre_nome: string;
  sre_id: string | null;
  status: GuiaQiRecord['status'];
  resumo: string;
  raw: GuiaQiRecord | GuiaFaltasRecord;
}

export function SreCockpitPanel({
  currentUser,
  sres,
  guiasQi,
  guiasOcorrencia,
  guiasFaltas,
  selectedSreId = '',
  onRefresh,
}: SreCockpitPanelProps) {
  const [metrics, setMetrics] = useState<SreMetricsResponse | null>(null);
  const [notificacoes, setNotificacoes] = useState<NotificacaoUrgente[]>([]);
  const [retention, setRetention] = useState<RetentionStatusResponse | null>(null);

  const [fluxoFilter, setFluxoFilter] = useState<'TODOS' | 'QI' | 'OCORRENCIA' | 'FALTAS'>('TODOS');
  const [statusFilter, setStatusFilter] = useState<string>('AGUARDANDO_TAXACAO');
  const [search, setSearch] = useState('');

  const [previewDoc, setPreviewDoc] = useState<{
    guia: GuiaQiRecord;
    flowType: 'QI' | 'OCORRENCIA';
  } | null>(null);
  const [returnModal, setReturnModal] = useState<{
    guia: GuiaQiRecord;
    flowType: 'QI' | 'OCORRENCIA';
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR';
  } | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadCockpitData = useCallback(async () => {
    const qs = selectedSreId ? `?sre_id=${encodeURIComponent(selectedSreId)}` : '';
    const [m, n, r] = await Promise.all([
      apiFetch<SreMetricsResponse>(`/api/sre/metrics${qs}`).catch(() => null),
      apiFetch<{ notificacoes: NotificacaoUrgente[] }>('/api/notificacoes-urgentes').catch(() => ({
        notificacoes: [],
      })),
      apiFetch<RetentionStatusResponse>('/api/retention/status').catch(() => null),
    ]);
    setMetrics(m);
    setNotificacoes(n.notificacoes || []);
    setRetention(r);
  }, [selectedSreId]);

  useEffect(() => {
    void loadCockpitData();
  }, [loadCockpitData]);

  const handleDismissNotif = async (id: string) => {
    await apiFetch(`/api/notificacoes-urgentes/${id}/dispensar`, { method: 'POST' });
    setNotificacoes((prev) => prev.filter((x) => x.id !== id));
  };

  const handleTramitarDoc = async (
    guia: GuiaQiRecord,
    flowType: 'QI' | 'OCORRENCIA',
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
      const base = flowType === 'OCORRENCIA' ? '/api/guias-ocorrencia' : '/api/guias-qi';
      await apiFetch(`${base}/${guia.id}/tramitar`, {
        method: 'POST',
        body: JSON.stringify({ acao, motivo_devolucao: motivo }),
      });
      setPreviewDoc(null);
      setReturnModal(null);
      setReturnReason('');
      setFeedback({ type: 'success', text: 'Ação registrada na fila regional.' });
      await Promise.all([onRefresh(), loadCockpitData()]);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao tramitar guia.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickApproveFalta = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/guias-faltas/${id}/tramitar`, {
        method: 'POST',
        body: JSON.stringify({ acao: 'APROVAR_TAXADOR' }),
      });
      setFeedback({ type: 'success', text: 'Guia de Faltas homologada pela SRE.' });
      await Promise.all([onRefresh(), loadCockpitData()]);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao homologar falta.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRetentionCleanup = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ removed: { qi: number; ocorrencia: number; faltas: number } }>(
        '/api/retention/cleanup',
        { method: 'POST' },
      );
      setFeedback({
        type: 'success',
        text: `Limpeza concluída: ${res.removed.qi} QI, ${res.removed.ocorrencia} Ocorrência(s), ${res.removed.faltas} Falta(s) removidas (> 90 dias).`,
      });
      await Promise.all([onRefresh(), loadCockpitData()]);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao executar limpeza.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      guiasQi,
      guiasOcorrencia,
      guiasFaltas,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_guias_sre_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const unifiedRows: UnifiedRow[] = [
    ...guiasQi.map((g) => ({
      id: g.id,
      fluxo: 'QI' as const,
      lote: g.numero_lote,
      mes_referencia: g.mes_referencia,
      escola_nome: g.escola_nome || '—',
      sre_nome: g.sre_nome || '—',
      sre_id: g.sre_id,
      status: g.status,
      resumo: `${g.servidores?.length || 0} servidor(es)`,
      raw: g,
    })),
    ...guiasOcorrencia.map((g) => ({
      id: g.id,
      fluxo: 'OCORRENCIA' as const,
      lote: g.numero_lote,
      mes_referencia: g.mes_referencia,
      escola_nome: g.escola_nome || '—',
      sre_nome: g.sre_nome || '—',
      sre_id: g.sre_id,
      status: g.status,
      resumo: `${g.servidores?.length || 0} servidor(es)`,
      raw: g,
    })),
    ...guiasFaltas.map((g) => ({
      id: g.id,
      fluxo: 'FALTAS' as const,
      lote: `FALTAS-${g.masp}`,
      mes_referencia: g.mes_referencia,
      escola_nome: g.escola_nome || '—',
      sre_nome: g.sre_nome || '—',
      sre_id: g.sre_id,
      status: g.status,
      resumo: `${g.nome_servidor} (${g.dias}d)`,
      raw: g,
    })),
  ].filter((row) => {
    if (selectedSreId && row.sre_id !== selectedSreId) return false;
    if (fluxoFilter !== 'TODOS' && row.fluxo !== fluxoFilter) return false;
    if (statusFilter !== 'TODOS' && row.status !== statusFilter) return false;
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      row.lote.toLowerCase().includes(term) ||
      row.escola_nome.toLowerCase().includes(term) ||
      row.resumo.toLowerCase().includes(term)
    );
  });

  const activeSreName = selectedSreId
    ? sres.find((s) => s.id === selectedSreId)?.nome || 'SRE Selecionada'
    : 'Todas as SREs';

  const chartData = (metrics?.porEscola || []).slice(0, 8).map((e) => ({
    name: e.escola_nome.length > 20 ? `${e.escola_nome.slice(0, 20)}…` : e.escola_nome,
    Pendentes: e.pendentes,
    Homologadas: e.aprovadas,
    Devolvidas: e.devolvidas,
  }));

  const totalExpirado =
    (retention?.expiredCounts.qi || 0) +
    (retention?.expiredCounts.ocorrencia || 0) +
    (retention?.expiredCounts.faltas || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Cockpit Regional SRE · {activeSreName}
          </h2>
          <p className="text-sm text-slate-600">
            Central de conferência, homologação de taxação, alertas prioritários e retenção.
          </p>
        </div>

        <button
          type="button"
          onClick={handleBackupJson}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4 text-[#18375B]" />
          Exportar Backup JSON
        </button>
      </div>

      {/* Alertas Prioritários */}
      {notificacoes.length > 0 && (
        <div className="space-y-2">
          {notificacoes.slice(0, 3).map((n) => (
            <div
              key={n.id}
              className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex items-start justify-between gap-4 text-xs text-amber-950"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">{n.titulo}</p>
                  <p className="text-amber-900">{n.mensagem}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDismissNotif(n.id)}
                className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
                title="Dispensar alerta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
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

      {/* KPIs Consolidados */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Fila de Taxação (SRE)</p>
          <p className="text-2xl font-mono font-bold tabular-nums text-sky-700 mt-1">
            {metrics?.byStatus.AGUARDANDO_TAXACAO ??
              unifiedRows.filter((r) => r.status === 'AGUARDANDO_TAXACAO').length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Aguardando análise</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Homologadas</p>
          <p className="text-2xl font-mono font-bold tabular-nums text-[#18375B] mt-1">
            {metrics?.byStatus.APROVADA ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-1">Guias concluídas</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Devolvidas</p>
          <p className="text-2xl font-mono font-bold tabular-nums text-rose-700 mt-1">
            {metrics?.byStatus.REPROVADA ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-1">Em correção escolar</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Geral</p>
          <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
            {metrics?.totais.geral ?? guiasQi.length + guiasOcorrencia.length + guiasFaltas.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {metrics?.totais.qi ?? guiasQi.length} QI ·{' '}
            {metrics?.totais.ocorrencia ?? guiasOcorrencia.length} Ocorr. ·{' '}
            {metrics?.totais.faltas ?? guiasFaltas.length} Faltas
          </p>
        </div>
      </div>

      {/* Gráfico por Escola */}
      {chartData.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900">
            Distribuição de Guias por Unidade Escolar
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Pendentes" fill="#0284c7" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Homologadas" fill="#047857" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Devolvidas" fill="#be123c" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Fila Unificada da SRE */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="w-4 h-4 text-slate-400" />
            {(['TODOS', 'QI', 'OCORRENCIA', 'FALTAS'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFluxoFilter(f)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                  fluxoFilter === f
                    ? 'bg-[#18375B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f === 'TODOS' ? 'Todos Fluxos' : f}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
            >
              <option value="AGUARDANDO_TAXACAO">Na Fila SRE</option>
              <option value="TODOS">Todas Situações</option>
              <option value="AGUARDANDO_ASSINATURA">Aguardando Diretor</option>
              <option value="APROVADA">Homologadas</option>
              <option value="REPROVADA">Devolvidas</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar lote ou escola..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Fluxo / Lote</th>
                <th className="py-3 px-4">Unidade Escolar</th>
                <th className="py-3 px-4">Resumo</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Conferência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {unifiedRows.map((row) => (
                <tr key={`${row.fluxo}-${row.id}`} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold text-slate-900">
                      [{row.fluxo}] {row.lote}
                    </div>
                    <div className="text-xs font-mono text-slate-500">
                      Ref. {row.mes_referencia}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{row.escola_nome}</div>
                    <div className="text-xs text-slate-500">{row.sre_nome}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700">{row.resumo}</td>
                  <td className="py-3 px-4">
                    <StatusLabel status={row.status} />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    {row.fluxo === 'FALTAS' ? (
                      row.status === 'AGUARDANDO_TAXACAO' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleQuickApproveFalta(row.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#18375B] hover:bg-[#2A527A] text-white rounded-md cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Homologar Falta
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Ver na aba Faltas</span>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            guia: row.raw as GuiaQiRecord,
                            flowType: row.fluxo === 'OCORRENCIA' ? 'OCORRENCIA' : 'QI',
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Analisar / Homologar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {unifiedRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    Nenhuma guia encontrada para este filtro na fila regional.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Política de Retenção de 90 dias */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Archive className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Política de Retenção Documental (90 dias)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Registros anteriores a 90 dias elegíveis para expurgo após backup:{' '}
              <strong className="font-mono">{totalExpirado}</strong> guia(s).
            </p>
          </div>
        </div>
        {currentUser.perfil === 'ADMIN_SRE' && (
          <button
            type="button"
            disabled={busy || totalExpirado === 0}
            onClick={handleRetentionCleanup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-rose-300 text-rose-700 hover:bg-rose-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Limpar Expirados (&gt; 90 dias)
          </button>
        )}
      </section>

      {previewDoc && (
        <GuiaDeQiDocument
          guia={previewDoc.guia}
          flowType={previewDoc.flowType}
          currentUser={currentUser}
          busy={busy}
          onClose={() => setPreviewDoc(null)}
          onTramitar={(guia, acao) => handleTramitarDoc(guia, previewDoc.flowType, acao)}
          onRequestReturn={(guia, acao) =>
            setReturnModal({ guia, flowType: previewDoc.flowType, acao })
          }
        />
      )}

      {returnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              Parecer de Devolução à Escola
            </h3>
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
                onClick={() => setReturnModal(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || !returnReason.trim()}
                onClick={() =>
                  handleTramitarDoc(
                    returnModal.guia,
                    returnModal.flowType,
                    returnModal.acao,
                    returnReason,
                  )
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
