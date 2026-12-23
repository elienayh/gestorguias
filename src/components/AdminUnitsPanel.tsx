import { useEffect, useState, type FormEvent } from 'react';
import { Building2, Calendar, Edit3, Plus, Save, Shield, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuditLogRecord, EscolaRecord, SreRecord } from '../types';

interface AdminUnitsPanelProps {
  sres: SreRecord[];
  escolas: EscolaRecord[];
  settings: Record<string, string>;
  auditLogs: AuditLogRecord[];
  onRefresh: () => Promise<void>;
}

interface UnitsDraft {
  sreNome: string;
  sreCodigo: string;
  sreCidade: string;
  escCodigo: string;
  escNome: string;
  escMunicipio: string;
  escSreId: string;
}

const UNITS_DRAFT_KEY = 'gguia_draft_admin_units';

function loadUnitsDraft(): Partial<UnitsDraft> {
  try {
    const raw = sessionStorage.getItem(UNITS_DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<UnitsDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function AdminUnitsPanel({
  sres,
  escolas,
  settings,
  auditLogs,
  onRefresh,
}: AdminUnitsPanelProps) {
  const initialDraft = loadUnitsDraft();

  const [sreNome, setSreNome] = useState(initialDraft.sreNome || '');
  const [sreCodigo, setSreCodigo] = useState(initialDraft.sreCodigo || '');
  const [sreCidade, setSreCidade] = useState(initialDraft.sreCidade || '');

  const [escCodigo, setEscCodigo] = useState(initialDraft.escCodigo || '');
  const [escNome, setEscNome] = useState(initialDraft.escNome || '');
  const [escMunicipio, setEscMunicipio] = useState(initialDraft.escMunicipio || '');
  const [escSreId, setEscSreId] = useState(initialDraft.escSreId || '');

  const [janelaQi, setJanelaQi] = useState(settings.janela_qi_aberta !== 'false');
  const [janelaOcorrencia, setJanelaOcorrencia] = useState(
    settings.janela_ocorrencia_aberta !== 'false',
  );
  const [janelaFaltas, setJanelaFaltas] = useState(settings.janela_faltas_aberta !== 'false');
  const [limiteQi, setLimiteQi] = useState(settings.data_limite_qi || '');
  const [limiteOcorrencia, setLimiteOcorrencia] = useState(
    settings.data_limite_ocorrencia || '',
  );
  const [limiteFaltas, setLimiteFaltas] = useState(settings.data_limite_faltas || '');

  const [editSre, setEditSre] = useState<SreRecord | null>(null);
  const [editEscola, setEditEscola] = useState<EscolaRecord | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const payload: UnitsDraft = {
        sreNome,
        sreCodigo,
        sreCidade,
        escCodigo,
        escNome,
        escMunicipio,
        escSreId,
      };
      sessionStorage.setItem(UNITS_DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // ignora restrições de storage
    }
  }, [sreNome, sreCodigo, sreCidade, escCodigo, escNome, escMunicipio, escSreId]);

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

  const handleUpdateSre = async (e: FormEvent) => {
    e.preventDefault();
    if (!editSre) return;
    setBusy(true);
    try {
      await apiFetch(`/api/sres/${editSre.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nome: editSre.nome,
          codigo: editSre.codigo,
          cidade: editSre.cidade,
          superintendente: editSre.superintendente,
        }),
      });
      setEditSre(null);
      setFeedback({ type: 'success', text: 'SRE atualizada com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar SRE.',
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

  const handleUpdateEscola = async (e: FormEvent) => {
    e.preventDefault();
    if (!editEscola) return;
    setBusy(true);
    try {
      await apiFetch(`/api/escolas/${editEscola.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          codigo_inep: editEscola.codigo_inep,
          nome: editEscola.nome,
          municipio: editEscola.municipio,
          sre_id: editEscola.sre_id || null,
        }),
      });
      setEditEscola(null);
      setFeedback({ type: 'success', text: 'Unidade Escolar atualizada com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar escola.',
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
          janela_ocorrencia_aberta: String(janelaOcorrencia),
          janela_faltas_aberta: String(janelaFaltas),
          data_limite_qi: limiteQi,
          data_limite_ocorrencia: limiteOcorrencia,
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
              ? 'bg-[#EBF3FA] border-blue-200 text-[#18375B]'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Janelas de Envio */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Calendar className="w-5 h-5 text-[#18375B]" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Controle Temporal de Envio de Guias
            </h2>
            <p className="text-xs text-slate-500">
              Define se as escolas podem criar, importar ou enviar novas Guias de QI, Ocorrências e
              Faltas.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Guias de QI</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={janelaQi}
                  onChange={(e) => setJanelaQi(e.target.checked)}
                  className="rounded border-slate-300 text-[#18375B]"
                />
                {janelaQi ? 'Aberta' : 'Fechada'}
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Data limite</label>
              <input
                type="datetime-local"
                value={limiteQi}
                onChange={(e) => setLimiteQi(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Ocorrências</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={janelaOcorrencia}
                  onChange={(e) => setJanelaOcorrencia(e.target.checked)}
                  className="rounded border-slate-300 text-[#18375B]"
                />
                {janelaOcorrencia ? 'Aberta' : 'Fechada'}
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Data limite</label>
              <input
                type="datetime-local"
                value={limiteOcorrencia}
                onChange={(e) => setLimiteOcorrencia(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">Faltas</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={janelaFaltas}
                  onChange={(e) => setJanelaFaltas(e.target.checked)}
                  className="rounded border-slate-300 text-[#18375B]"
                />
                {janelaFaltas ? 'Aberta' : 'Fechada'}
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Data limite</label>
              <input
                type="datetime-local"
                value={limiteFaltas}
                onChange={(e) => setLimiteFaltas(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="md:col-span-3 flex justify-end">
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
            <Shield className="w-5 h-5 text-[#18375B]" />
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
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#18375B] hover:bg-[#2A527A] text-white text-sm font-semibold cursor-pointer"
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
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditSre(s)}
                    className="p-1.5 text-slate-400 hover:text-[#18375B] cursor-pointer"
                    title="Editar SRE"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSre(s.id)}
                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                    title="Remover SRE"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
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
            <Building2 className="w-5 h-5 text-[#18375B]" />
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
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#18375B] hover:bg-[#2A527A] text-white text-sm font-semibold cursor-pointer"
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
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditEscola(esc)}
                    className="p-1.5 text-slate-400 hover:text-[#18375B] cursor-pointer"
                    title="Editar Escola"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEscola(esc.id)}
                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                    title="Remover Escola"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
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

      {/* Modal Editar SRE */}
      {editSre && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateSre}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Editar SRE</h3>
              <button
                type="button"
                onClick={() => setEditSre(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={editSre.nome}
              onChange={(e) => setEditSre({ ...editSre, nome: e.target.value })}
              placeholder="Nome"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={editSre.codigo || ''}
              onChange={(e) => setEditSre({ ...editSre, codigo: e.target.value })}
              placeholder="Código"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={editSre.cidade || ''}
              onChange={(e) => setEditSre({ ...editSre, cidade: e.target.value })}
              placeholder="Cidade"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditSre(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Editar Escola */}
      {editEscola && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateEscola}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                Editar Unidade Escolar
              </h3>
              <button
                type="button"
                onClick={() => setEditEscola(null)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={editEscola.codigo_inep}
              onChange={(e) => setEditEscola({ ...editEscola, codigo_inep: e.target.value })}
              placeholder="Código INEP"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              value={editEscola.nome}
              onChange={(e) => setEditEscola({ ...editEscola, nome: e.target.value })}
              placeholder="Nome da Escola"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={editEscola.municipio || ''}
              onChange={(e) => setEditEscola({ ...editEscola, municipio: e.target.value })}
              placeholder="Município"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <select
              value={editEscola.sre_id || ''}
              onChange={(e) => setEditEscola({ ...editEscola, sre_id: e.target.value || null })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Sem SRE vinculada</option>
              {sres.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditEscola(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
