import { useState, type FormEvent } from 'react';
import { Building2, Calendar, Plus, Save, Shield, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuditLogRecord, EscolaRecord, SreRecord } from '../types';

interface AdminUnitsPanelProps {
  sres: SreRecord[];
  escolas: EscolaRecord[];
  settings: Record<string, string>;
  auditLogs: AuditLogRecord[];
  onRefresh: () => Promise<void>;
}

export function AdminUnitsPanel({
  sres,
  escolas,
  settings,
  auditLogs,
  onRefresh,
}: AdminUnitsPanelProps) {
  const [sreNome, setSreNome] = useState('');
  const [sreCodigo, setSreCodigo] = useState('');
  const [sreCidade, setSreCidade] = useState('');

  const [escCodigo, setEscCodigo] = useState('');
  const [escNome, setEscNome] = useState('');
  const [escMunicipio, setEscMunicipio] = useState('');
  const [escSreId, setEscSreId] = useState('');

  const [janelaQi, setJanelaQi] = useState(settings.janela_qi_aberta !== 'false');
  const [janelaFaltas, setJanelaFaltas] = useState(settings.janela_faltas_aberta !== 'false');
  const [limiteQi, setLimiteQi] = useState(settings.data_limite_qi || '');
  const [limiteFaltas, setLimiteFaltas] = useState(settings.data_limite_faltas || '');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const handleCreateSre = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/sres', {
        method: 'POST',
        body: JSON.stringify({ nome: sreNome, codigo: sreCodigo, cidade: sreCidade }),
      });
      setSreNome('');
      setSreCodigo('');
      setSreCidade('');
      setFeedback({ type: 'success', text: 'SRE cadastrada com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao cadastrar SRE.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEscola = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/escolas', {
        method: 'POST',
        body: JSON.stringify({
          codigo_inep: escCodigo,
          nome: escNome,
          municipio: escMunicipio,
          sre_id: escSreId || null,
        }),
      });
      setEscCodigo('');
      setEscNome('');
      setEscMunicipio('');
      setFeedback({ type: 'success', text: 'Escola cadastrada com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao cadastrar escola.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          janela_qi_aberta: String(janelaQi),
          janela_faltas_aberta: String(janelaFaltas),
          data_limite_qi: limiteQi,
          data_limite_faltas: limiteFaltas,
        }),
      });
      setFeedback({ type: 'success', text: 'Configurações de prazos atualizadas.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSre = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/sres/${id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEscola = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/escolas/${id}`, { method: 'DELETE' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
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

      {/* Janelas de Envio */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Calendar className="w-5 h-5 text-emerald-700" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Controle Temporal de Envio de Guias
            </h2>
            <p className="text-xs text-slate-500">
              Define se as escolas podem criar e enviar novas Guias de QI e Faltas.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-4 rounded-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Guias de QI</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={janelaQi}
                  onChange={(e) => setJanelaQi(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                {janelaQi ? 'Janela Aberta' : 'Janela Fechada'}
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Data limite de referência</label>
              <input
                type="datetime-local"
                value={limiteQi}
                onChange={(e) => setLimiteQi(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Faltas e Ocorrências</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={janelaFaltas}
                  onChange={(e) => setJanelaFaltas(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                {janelaFaltas ? 'Janela Aberta' : 'Janela Fechada'}
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Data limite de referência</label>
              <input
                type="datetime-local"
                value={limiteFaltas}
                onChange={(e) => setLimiteFaltas(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Salvar Prazos
            </button>
          </div>
        </form>
      </section>

      {/* Grid SREs & Escolas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* SREs */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-emerald-700" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Regionais (SREs) · {sres.length}
            </h3>
          </div>

          <form onSubmit={handleCreateSre} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={sreNome}
              onChange={(e) => setSreNome(e.target.value)}
              placeholder="Nome (ex: SRE Carangola)"
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={sreCodigo}
              onChange={(e) => setSreCodigo(e.target.value)}
              placeholder="Código"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={sreCidade}
              onChange={(e) => setSreCidade(e.target.value)}
              placeholder="Cidade sede"
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Adicionar
            </button>
          </form>

          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {sres.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{s.nome}</p>
                  <p className="text-xs text-slate-500 font-mono">
                    {s.codigo ? `Cód. ${s.codigo}` : 'Sem código'}
                    {s.cidade ? ` · ${s.cidade}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteSre(s.id)}
                  className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                  title="Remover SRE"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {sres.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">Nenhuma SRE cadastrada.</p>
            )}
          </div>
        </section>

        {/* Escolas */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-emerald-700" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Unidades Escolares · {escolas.length}
            </h3>
          </div>

          <form onSubmit={handleCreateEscola} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={escCodigo}
              onChange={(e) => setEscCodigo(e.target.value)}
              placeholder="Cód. INEP"
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              value={escNome}
              onChange={(e) => setEscNome(e.target.value)}
              placeholder="Nome da Escola"
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={escMunicipio}
              onChange={(e) => setEscMunicipio(e.target.value)}
              placeholder="Município"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={escSreId}
              onChange={(e) => setEscSreId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">SRE...</option>
              {sres.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Adicionar
            </button>
          </form>

          <div className="divide-y divide-slate-200 border-t border-slate-200 max-h-80 overflow-y-auto">
            {escolas.map((esc) => (
              <div key={esc.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{esc.nome}</p>
                  <p className="text-xs text-slate-500 font-mono">
                    INEP {esc.codigo_inep}
                    {esc.municipio ? ` · ${esc.municipio}` : ''}
                    {esc.sre_nome ? ` · ${esc.sre_nome}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteEscola(esc.id)}
                  className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                  title="Remover Escola"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {escolas.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">Nenhuma escola cadastrada.</p>
            )}
          </div>
        </section>
      </div>

      {/* Auditoria */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h3 className="font-display text-base font-bold text-slate-900">
            Registro Recente de Auditoria
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Data/Hora</th>
                <th className="py-2.5 px-4">Usuário</th>
                <th className="py-2.5 px-4">Perfil</th>
                <th className="py-2.5 px-4">Ação</th>
                <th className="py-2.5 px-4">Entidade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {auditLogs.slice(0, 25).map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-800">{log.actor_email}</td>
                  <td className="py-2.5 px-4 text-slate-600">{log.actor_perfil}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{log.acao}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">{log.entidade}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Nenhum evento registrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
