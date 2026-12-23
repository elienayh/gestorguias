import { useEffect, useState, type FormEvent } from 'react';
import { Check, Plus, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  PERFIL_LABEL,
  type AuthorizedUser,
  type EscolaRecord,
  type PerfilUsuario,
  type SreRecord,
} from '../types';

interface AdminUsersPanelProps {
  currentUser: AuthorizedUser;
  users: AuthorizedUser[];
  sres: SreRecord[];
  escolas: EscolaRecord[];
  onRefresh: () => Promise<void>;
}

const PERFIS: { value: PerfilUsuario; label: string; desc: string }[] = [
  {
    value: 'SECRETARIO',
    label: 'Secretário / Emissor',
    desc: 'Lança guias de QI e faltas na escola e envia para assinatura.',
  },
  {
    value: 'DIRETOR',
    label: 'Diretor Escolar',
    desc: 'Confere, assina eletronicamente e tramita guias da escola para a SRE.',
  },
  {
    value: 'TAXADOR',
    label: 'Taxador SRE',
    desc: 'Analisa, calcula proporcionalidade e homologa/devolve guias na SRE.',
  },
  {
    value: 'ADMIN_SRE',
    label: 'Administrador Geral',
    desc: 'Cadastra e-mails e perfis, gerencia SREs, escolas e prazos.',
  },
];

interface AdminUserDraft {
  email: string;
  nome: string;
  perfil: PerfilUsuario;
  sreId: string;
  escolaId: string;
  masp: string;
  cargo: string;
}

function getAdminUserDraftKey(userId: string) {
  return `gguia_draft_admin_user:${userId}`;
}

function loadAdminUserDraft(userId: string): Partial<AdminUserDraft> {
  try {
    const raw = sessionStorage.getItem(getAdminUserDraftKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<AdminUserDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function AdminUsersPanel({
  currentUser,
  users,
  sres,
  escolas,
  onRefresh,
}: AdminUsersPanelProps) {
  const initialDraft = loadAdminUserDraft(currentUser.id);

  const [email, setEmail] = useState(initialDraft.email || '');
  const [nome, setNome] = useState(initialDraft.nome || '');
  const [perfil, setPerfil] = useState<PerfilUsuario>(initialDraft.perfil || 'SECRETARIO');
  const [sreId, setSreId] = useState(initialDraft.sreId || '');
  const [escolaId, setEscolaId] = useState(initialDraft.escolaId || '');
  const [masp, setMasp] = useState(initialDraft.masp || '');
  const [cargo, setCargo] = useState(initialDraft.cargo || '');

  const [search, setSearch] = useState('');
  const [filterPerfil, setFilterPerfil] = useState<string>('TODOS');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    try {
      const payload: AdminUserDraft = {
        email,
        nome,
        perfil,
        sreId,
        escolaId,
        masp,
        cargo,
      };
      sessionStorage.setItem(getAdminUserDraftKey(currentUser.id), JSON.stringify(payload));
    } catch {
      // ignora restrições de storage
    }
  }, [currentUser.id, email, nome, perfil, sreId, escolaId, masp, cargo]);

  const filteredEscolas = sreId ? escolas.filter((e) => e.sre_id === sreId) : escolas;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          nome,
          perfil,
          sre_id: sreId || null,
          escola_id: escolaId || null,
          masp: masp || null,
          cargo: cargo || null,
        }),
      });
      setEmail('');
      setNome('');
      setMasp('');
      setCargo('');
      try {
        sessionStorage.removeItem(getAdminUserDraftKey(currentUser.id));
      } catch {
        // ignora
      }
      setFeedback({ type: 'success', text: 'E-mail autorizado cadastrado com sucesso.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao cadastrar e-mail.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePerfil = async (userId: string, newPerfil: PerfilUsuario) => {
    setBusyId(userId);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ perfil: newPerfil }),
      });
      setFeedback({ type: 'success', text: 'Perfil atualizado.' });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar perfil.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAtivo = async (user: AuthorizedUser) => {
    setBusyId(user.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !user.ativo }),
      });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao alterar status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (user: AuthorizedUser) => {
    setBusyId(user.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: `Acesso de ${user.email} removido.` });
      await onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao remover usuário.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const visibleUsers = users.filter((u) => {
    const matchesSearch =
      !search.trim() ||
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      u.nome.toLowerCase().includes(search.toLowerCase()) ||
      (u.escola_nome || '').toLowerCase().includes(search.toLowerCase());
    const matchesPerfil = filterPerfil === 'TODOS' || u.perfil === filterPerfil;
    return matchesSearch && matchesPerfil;
  });

  return (
    <div className="space-y-8">
      {/* Formulário de Cadastro de E-mail + Perfil */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Cadastrar E-mail Autorizado e Definir Perfil
          </h2>
          <p className="text-sm text-slate-600">
            Apenas e-mails cadastrados e ativos nesta lista conseguem acessar o portal (via Google
            ou criando senha no primeiro acesso por e-mail).
          </p>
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

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                E-mail Autorizado *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@educacao.mg.gov.br ou @gmail.com"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nome Completo *
              </label>
              <input
                type="text"
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Nome do servidor"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">MASP</label>
              <input
                type="text"
                value={masp}
                onChange={(e) => setMasp(e.target.value)}
                placeholder="Ex: 1234567-8"
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              />
            </div>
          </div>

          {/* Seleção explícita de Perfil */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Marque o Perfil de Acesso *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {PERFIS.map((opt) => {
                const selected = perfil === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPerfil(opt.value)}
                    className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#18375B] bg-[#EBF3FA]/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          selected ? 'text-[#18375B]' : 'text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </span>
                      {selected && <Check className="w-4 h-4 text-[#18375B] shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Vínculo SRE / Escola */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                SRE Vinculada
              </label>
              <select
                value={sreId}
                onChange={(e) => {
                  setSreId(e.target.value);
                  setEscolaId('');
                }}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              >
                <option value="">Todas / Não vinculada</option>
                {sres.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Escola Vinculada (para Diretor / Secretário)
              </label>
              <select
                value={escolaId}
                onChange={(e) => setEscolaId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              >
                <option value="">Nenhuma / Global</option>
                {filteredEscolas.map((esc) => (
                  <option key={esc.id} value={esc.id}>
                    {esc.codigo_inep} · {esc.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Cargo</label>
              <input
                type="text"
                value={cargo}
                onChange={(e) => setCargo(e.target.value)}
                placeholder="Ex: Diretor Escolar, ATB, Taxador"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#18375B]/20 focus:border-[#18375B]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#18375B] hover:bg-[#2A527A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Cadastrando...' : 'Autorizar E-mail e Perfil'}
            </button>
          </div>
        </form>
      </section>

      {/* Tabela de Usuários Cadastrados */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              E-mails Autorizados ({visibleUsers.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Altere o perfil ou ative/desative acessos em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar e-mail, nome ou escola"
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#18375B] w-64"
              />
            </div>

            <select
              value={filterPerfil}
              onChange={(e) => setFilterPerfil(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#18375B]"
            >
              <option value="TODOS">Todos os perfis</option>
              <option value="ADMIN_SRE">Administrador Geral</option>
              <option value="TAXADOR">Taxador SRE</option>
              <option value="DIRETOR">Diretor Escolar</option>
              <option value="SECRETARIO">Secretário / Emissor</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Usuário</th>
                <th className="py-3 px-4">Perfil</th>
                <th className="py-3 px-4">Vínculo</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {visibleUsers.map((u) => {
                const isSelf = u.id === currentUser.id;
                const isBusy = busyId === u.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {u.nome}
                        {isSelf && (
                          <span className="text-xs font-normal text-slate-500 ml-2">(você)</span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {u.email}
                        {u.masp ? ` · MASP ${u.masp}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.perfil}
                        disabled={isSelf || isBusy}
                        onChange={(e) =>
                          handleChangePerfil(u.id, e.target.value as PerfilUsuario)
                        }
                        className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white disabled:opacity-60 focus:outline-none focus:border-[#18375B]"
                      >
                        {Object.entries(PERFIL_LABEL).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {u.escola_nome ? (
                        <div>
                          <div className="font-medium text-slate-800">{u.escola_nome}</div>
                          <div className="font-mono text-slate-500">
                            INEP {u.escola_codigo} {u.sre_nome ? `· ${u.sre_nome}` : ''}
                          </div>
                        </div>
                      ) : u.sre_nome ? (
                        <span>{u.sre_nome}</span>
                      ) : (
                        <span className="text-slate-400">Escopo Global</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium ${
                          u.ativo ? 'text-[#18375B]' : 'text-slate-500'
                        }`}
                      >
                        {u.ativo ? (
                          <UserCheck className="w-3.5 h-3.5" />
                        ) : (
                          <UserX className="w-3.5 h-3.5" />
                        )}
                        {u.ativo ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSelf || isBusy}
                          onClick={() => handleToggleAtivo(u)}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          {u.ativo ? 'Desativar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || isBusy}
                          onClick={() => handleDelete(u)}
                          title="Excluir acesso"
                          className="p-1.5 text-slate-500 hover:text-red-700 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {visibleUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    Nenhum usuário encontrado com os filtros informados.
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
