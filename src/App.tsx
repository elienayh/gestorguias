import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  Calculator,
  CalendarClock,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { AdminUnitsPanel } from './components/AdminUnitsPanel';
import { AdminUsersPanel } from './components/AdminUsersPanel';
import { CalculadoraTaxadorPanel } from './components/CalculadoraTaxadorPanel';
import { GuiaFaltasPanel } from './components/GuiaFaltasPanel';
import { GuiaQiPanel } from './components/GuiaQiPanel';
import { LoginView } from './components/LoginView';
import { StatusLabel } from './components/StatusLabel';
import { ApiError, apiFetch } from './lib/api';
import { isSupabaseClientConfigured, signOutGoogle, supabase } from './lib/supabase';
import {
  PERFIL_LABEL,
  type AuditLogRecord,
  type AuthorizedUser,
  type EscolaRecord,
  type GuiaFaltasRecord,
  type GuiaQiRecord,
  type SreRecord,
} from './types';

type ActiveSection =
  | 'painel'
  | 'guias-qi'
  | 'guias-faltas'
  | 'calculadora'
  | 'usuarios'
  | 'unidades';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [serverSupabaseReady, setServerSupabaseReady] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthorizedUser | null>(null);
  const [currentSre, setCurrentSre] = useState<SreRecord | null>(null);
  const [currentEscola, setCurrentEscola] = useState<EscolaRecord | null>(null);
  const [authError, setAuthError] = useState<{
    message: string;
    code?: string;
    email?: string;
  } | null>(null);

  const [section, setSection] = useState<ActiveSection>('painel');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Dados carregados após autenticação
  const [guiasQi, setGuiasQi] = useState<GuiaQiRecord[]>([]);
  const [guiasFaltas, setGuiasFaltas] = useState<GuiaFaltasRecord[]>([]);
  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [sres, setSres] = useState<SreRecord[]>([]);
  const [escolas, setEscolas] = useState<EscolaRecord[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Modal de edição do próprio perfil
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileNome, setProfileNome] = useState('');
  const [profileMasp, setProfileMasp] = useState('');
  const [profileCargo, setProfileCargo] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadWorkspaceData = useCallback(async (user: AuthorizedUser) => {
    setRefreshing(true);
    try {
      const requests: Promise<unknown>[] = [
        apiFetch<{ guias: GuiaQiRecord[] }>('/api/guias-qi'),
        apiFetch<{ guias: GuiaFaltasRecord[] }>('/api/guias-faltas'),
        apiFetch<{ sres: SreRecord[] }>('/api/sres'),
        apiFetch<{ escolas: EscolaRecord[] }>('/api/escolas'),
        apiFetch<{ settings: Record<string, string> }>('/api/settings'),
      ];

      if (user.perfil === 'ADMIN_SRE') {
        requests.push(apiFetch<{ users: AuthorizedUser[] }>('/api/admin/users'));
        requests.push(apiFetch<{ logs: AuditLogRecord[] }>('/api/audit-logs'));
      }

      const results = await Promise.all(requests);
      setGuiasQi((results[0] as { guias: GuiaQiRecord[] }).guias || []);
      setGuiasFaltas((results[1] as { guias: GuiaFaltasRecord[] }).guias || []);
      setSres((results[2] as { sres: SreRecord[] }).sres || []);
      setEscolas((results[3] as { escolas: EscolaRecord[] }).escolas || []);
      setSettings((results[4] as { settings: Record<string, string> }).settings || {});

      if (user.perfil === 'ADMIN_SRE') {
        setUsers((results[5] as { users: AuthorizedUser[] }).users || []);
        setAuditLogs((results[6] as { logs: AuditLogRecord[] }).logs || []);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const syncSession = useCallback(async () => {
    setBooting(true);
    setAuthError(null);
    try {
      const health = await fetch('/api/health')
        .then((r) => r.json())
        .catch(() => ({ supabaseConfigured: false }));
      setServerSupabaseReady(Boolean(health.supabaseConfigured));

      if (!isSupabaseClientConfigured || !supabase) {
        setCurrentUser(null);
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setCurrentUser(null);
        return;
      }

      const me = await apiFetch<{
        user: AuthorizedUser;
        sre: SreRecord | null;
        escola: EscolaRecord | null;
      }>('/api/auth/me');

      setCurrentUser(me.user);
      setCurrentSre(me.sre);
      setCurrentEscola(me.escola);
      setProfileNome(me.user.nome || '');
      setProfileMasp(me.user.masp || '');
      setProfileCargo(me.user.cargo || '');

      await loadWorkspaceData(me.user);
    } catch (err: unknown) {
      setCurrentUser(null);
      if (err instanceof ApiError && err.status === 403) {
        setAuthError({
          message: err.message,
          code: err.code,
          email: err.email,
        });
      } else if (err instanceof ApiError && err.status !== 401) {
        setAuthError({ message: err.message, code: err.code });
      }
    } finally {
      setBooting(false);
    }
  }, [loadWorkspaceData]);

  useEffect(() => {
    syncSession();

    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        syncSession();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [syncSession]);

  const handleLogout = async () => {
    await signOutGoogle();
    setCurrentUser(null);
    setCurrentSre(null);
    setCurrentEscola(null);
    setAuthError(null);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: AuthorizedUser }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          nome: profileNome,
          masp: profileMasp,
          cargo: profileCargo,
        }),
      });
      setCurrentUser(res.user);
      setShowProfileModal(false);
    } finally {
      setSavingProfile(false);
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-slate-300 border-t-emerald-700 rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Verificando sessão Google...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        authError={authError}
        serverSupabaseReady={serverSupabaseReady}
        onRetrySession={syncSession}
      />
    );
  }

  const navItems: { id: ActiveSection; label: string; icon: typeof LayoutDashboard; show: boolean }[] = [
    { id: 'painel', label: 'Visão Geral', icon: LayoutDashboard, show: true },
    { id: 'guias-qi', label: 'Guias de QI', icon: FileSpreadsheet, show: true },
    { id: 'guias-faltas', label: 'Faltas e Ocorrências', icon: FileText, show: true },
    { id: 'calculadora', label: 'Calculadora', icon: Calculator, show: true },
    {
      id: 'usuarios',
      label: 'Usuários e Perfis',
      icon: Users,
      show: currentUser.perfil === 'ADMIN_SRE',
    },
    {
      id: 'unidades',
      label: 'SREs, Escolas e Prazos',
      icon: Building2,
      show: currentUser.perfil === 'ADMIN_SRE',
    },
  ];

  const activeNavLabel = navItems.find((n) => n.id === section)?.label || 'Painel';

  const pendentesAssinatura =
    guiasQi.filter((g) => g.status === 'AGUARDANDO_ASSINATURA').length +
    guiasFaltas.filter((g) => g.status === 'AGUARDANDO_ASSINATURA').length;
  const pendentesSre =
    guiasQi.filter((g) => g.status === 'AGUARDANDO_TAXACAO').length +
    guiasFaltas.filter((g) => g.status === 'AGUARDANDO_TAXACAO').length;
  const homologadas =
    guiasQi.filter((g) => g.status === 'APROVADA').length +
    guiasFaltas.filter((g) => g.status === 'APROVADA').length;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="px-6 py-5 border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            G-Guia.IA
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-emerald-50 text-emerald-900 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-slate-900 truncate">{currentUser.nome}</p>
            <p className="text-xs text-emerald-700 font-medium">
              {PERFIL_LABEL[currentUser.perfil]}
            </p>
            <p className="text-[11px] font-mono text-slate-500 truncate">{currentUser.email}</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5" />
              Meus Dados
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
              title="Sair"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col justify-between p-4 border-r border-slate-200">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <span className="font-display text-lg font-bold text-slate-900">G-Guia.IA</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {navItems
                  .filter((item) => item.show)
                  .map((item) => {
                    const Icon = item.icon;
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSection(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                          active
                            ? 'bg-emerald-50 text-emerald-900 font-semibold'
                            : 'text-slate-600'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
              </nav>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700"
            >
              <LogOut className="w-4 h-4" />
              Sair ({currentUser.email})
            </button>
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>G-Guia.IA</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden md:inline text-xs text-slate-600 whitespace-nowrap">
              {currentEscola
                ? `${currentEscola.nome} · INEP ${currentEscola.codigo_inep}`
                : currentSre
                ? currentSre.nome
                : PERFIL_LABEL[currentUser.perfil]}
            </span>
            <button
              type="button"
              onClick={() => loadWorkspaceData(currentUser)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-8">
          {section === 'painel' && (
            <div className="space-y-8">
              {/* Resumo Institucional */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Olá, {currentUser.nome}
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    {PERFIL_LABEL[currentUser.perfil]}
                    {currentEscola ? ` · ${currentEscola.nome}` : ''}
                    {currentSre ? ` · ${currentSre.nome}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <CalendarClock className="w-4 h-4 text-emerald-700" />
                  <span>
                    QI: {settings.janela_qi_aberta !== 'false' ? 'Aberta' : 'Fechada'} · Faltas:{' '}
                    {settings.janela_faltas_aberta !== 'false' ? 'Aberta' : 'Fechada'}
                  </span>
                </div>
              </div>

              {/* KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Total de Guias</p>
                  <p className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
                    {guiasQi.length + guiasFaltas.length}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {guiasQi.length} QI · {guiasFaltas.length} Faltas
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Aguardando Diretor</p>
                  <p className="text-2xl font-mono font-bold tabular-nums text-amber-700 mt-1">
                    {pendentesAssinatura}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Pendentes de assinatura escolar</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Em Taxação na SRE</p>
                  <p className="text-2xl font-mono font-bold tabular-nums text-sky-700 mt-1">
                    {pendentesSre}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Fila para análise regional</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Homologadas</p>
                  <p className="text-2xl font-mono font-bold tabular-nums text-emerald-700 mt-1">
                    {homologadas}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Concluídas e assinadas</p>
                </div>
              </div>

              {/* Últimas Guias de QI */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Guias de QI Recentes
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSection('guias-qi')}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  >
                    Gerenciar Guias de QI →
                  </button>
                </div>
                <div className="divide-y divide-slate-200">
                  {guiasQi.slice(0, 5).map((g) => (
                    <div
                      key={g.id}
                      className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {g.numero_lote} · {g.escola_nome}
                        </p>
                        <p className="text-xs font-mono text-slate-500">
                          Ref. {g.mes_referencia} · {g.servidores?.length || 0} servidor(es)
                        </p>
                      </div>
                      <StatusLabel status={g.status} />
                    </div>
                  ))}
                  {guiasQi.length === 0 && (
                    <div className="px-6 py-8 text-center text-sm text-slate-500">
                      Nenhuma Guia de QI cadastrada até o momento.
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {section === 'guias-qi' && (
            <GuiaQiPanel
              currentUser={currentUser}
              guias={guiasQi}
              escolas={escolas}
              onRefresh={() => loadWorkspaceData(currentUser)}
            />
          )}

          {section === 'guias-faltas' && (
            <GuiaFaltasPanel
              currentUser={currentUser}
              guias={guiasFaltas}
              escolas={escolas}
              onRefresh={() => loadWorkspaceData(currentUser)}
            />
          )}

          {section === 'calculadora' && <CalculadoraTaxadorPanel />}

          {section === 'usuarios' && currentUser.perfil === 'ADMIN_SRE' && (
            <AdminUsersPanel
              currentUser={currentUser}
              users={users}
              sres={sres}
              escolas={escolas}
              onRefresh={() => loadWorkspaceData(currentUser)}
            />
          )}

          {section === 'unidades' && currentUser.perfil === 'ADMIN_SRE' && (
            <AdminUnitsPanel
              sres={sres}
              escolas={escolas}
              settings={settings}
              auditLogs={auditLogs}
              onRefresh={() => loadWorkspaceData(currentUser)}
            />
          )}
        </main>
      </div>

      {/* Modal Meus Dados */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                Meus Dados Cadastrais
              </h3>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  E-mail Google
                </label>
                <input
                  type="text"
                  disabled
                  value={currentUser.email}
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={profileNome}
                  onChange={(e) => setProfileNome(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">MASP</label>
                <input
                  type="text"
                  value={profileMasp}
                  onChange={(e) => setProfileMasp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cargo</label>
                <input
                  type="text"
                  value={profileCargo}
                  onChange={(e) => setProfileCargo(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                >
                  {savingProfile ? 'Salvando...' : 'Salvar Dados'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
