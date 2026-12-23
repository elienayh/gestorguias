import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { UserCheck, UserPlus, UserX } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { PERFIL_LABEL, type AuthorizedUser, type EscolaRecord } from '../types';

interface DelegacaoEscolaPanelProps {
  currentUser: AuthorizedUser;
  escolas: EscolaRecord[];
}

export function DelegacaoEscolaPanel({ currentUser, escolas }: DelegacaoEscolaPanelProps) {
  const [selectedEscolaId, setSelectedEscolaId] = useState(
    currentUser.escola_id || escolas[0]?.id || '',
  );
  const [members, setMembers] = useState<AuthorizedUser[]>([]);
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [masp, setMasp] = useState('');
  const [cargo, setCargo] = useState('Secretário Escolar');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadMembers = useCallback(async () => {
    const targetId = currentUser.perfil === 'ADMIN_SRE' ? selectedEscolaId : currentUser.escola_id;
    if (!targetId) {
      setMembers([]);
      return;
    }
    setLoading(true);
    try {
      const qs =
        currentUser.perfil === 'ADMIN_SRE' ? `?escola_id=${encodeURIComponent(targetId)}` : '';
      const res = await apiFetch<{ members: AuthorizedUser[] }>(`/api/school/team${qs}`);
      setMembers(res.members || []);
    } finally {
      setLoading(false);
    }
  }, [currentUser.perfil, currentUser.escola_id, selectedEscolaId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/school/team', {
        method: 'POST',
        body: JSON.stringify({
          email,
          nome,
          masp,
          cargo,
          escola_id: currentUser.perfil === 'ADMIN_SRE' ? selectedEscolaId : undefined,
        }),
      });
      setEmail('');
      setNome('');
      setMasp('');
      setFeedback({
        type: 'success',
        text: 'Emissor escolar cadastrado com acesso via conta Google.',
      });
      await loadMembers();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao delegar acesso escolar.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAtivo = async (member: AuthorizedUser) => {
    setBusy(true);
    try {
      await apiFetch(`/api/school/team/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !member.ativo }),
      });
      await loadMembers();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Delegação de Emissores Escolares
          </h2>
          <p className="text-sm text-slate-600">
            Autorize o e-mail Google dos secretários e assistentes que preenchem guias da sua
            escola.
          </p>
        </div>
        {currentUser.perfil === 'ADMIN_SRE' && (
          <select
            value={selectedEscolaId}
            onChange={(e) => setSelectedEscolaId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {escolas.map((esc) => (
              <option key={esc.id} value={esc.id}>
                {esc.nome} ({esc.codigo_inep})
              </option>
            ))}
          </select>
        )}
      </div>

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

      <form
        onSubmit={handleAddMember}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <h3 className="font-display text-base font-bold text-slate-900">
          Autorizar Novo Secretário / Emissor
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              E-mail Google *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="secretario@gmail.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome Completo *
            </label>
            <input
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">MASP</label>
            <input
              type="text"
              value={masp}
              onChange={(e) => setMasp(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cargo / Função</label>
            <input
              type="text"
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy || (currentUser.perfil !== 'ADMIN_SRE' && !currentUser.escola_id)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-50 text-white rounded-lg cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Delegar Acesso
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Servidor</th>
                <th className="py-3 px-4">E-mail Google</th>
                <th className="py-3 px-4">Perfil</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Carregando equipe...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Nenhum membro vinculado a esta Unidade Escolar.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{m.nome}</div>
                      <div className="text-xs font-mono text-slate-500">
                        MASP {m.masp || '—'} · {m.cargo || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{m.email}</td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">
                      {PERFIL_LABEL[m.perfil]}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={m.ativo ? 'text-[#18375B] font-semibold' : 'text-rose-700'}>
                        {m.ativo ? 'Ativo' : 'Bloqueado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {m.id !== currentUser.id && m.perfil === 'SECRETARIO' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleAtivo(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          {m.ativo ? (
                            <>
                              <UserX className="w-3.5 h-3.5 text-rose-700" />
                              Revogar
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3.5 h-3.5 text-[#18375B]" />
                              Reativar
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
