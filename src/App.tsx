import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  Calendar,
  ChevronDown,
  Clock,
  Database,
  FileText,
  LifeBuoy,
  LogOut,
  RefreshCw,
  Shield,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { AdminUnitsPanel } from './components/AdminUnitsPanel';
import { AdminUsersPanel } from './components/AdminUsersPanel';
import { CalculadoraTaxadorPanel } from './components/CalculadoraTaxadorPanel';
import { CentralMatrizesPanel } from './components/CentralMatrizesPanel';
import { ConferenciaPublicaView } from './components/ConferenciaPublicaView';
import { DelegacaoEscolaPanel } from './components/DelegacaoEscolaPanel';
import { GuiaFaltasPanel } from './components/GuiaFaltasPanel';
import { GuiaOcorrenciaPanel } from './components/GuiaOcorrenciaPanel';
import { GuiaQiPanel } from './components/GuiaQiPanel';
import { LoginView } from './components/LoginView';
import { ProfileSelectorView } from './components/ProfileSelectorView';
import { RelatoriosRegionaisPanel } from './components/RelatoriosRegionaisPanel';
import { SreCockpitPanel } from './components/SreCockpitPanel';
import { SuporteManuaisPanel } from './components/SuporteManuaisPanel';
import { ApiError, apiFetch } from './lib/api';
import { isSupabaseClientConfigured, signOutGoogle, supabase } from './lib/supabase';
import {
  PERFIL_LABEL,
  type AuditLogRecord,
  type AuthorizedUser,
  type EscolaRecord,
  type GuiaFaltasRecord,
  type GuiaOcorrenciaRecord,
  type GuiaQiRecord,
  type SreRecord,
} from './types';

type FlowType = 'QI' | 'OCORRENCIA' | 'FALTAS';
type WorkspaceTab =
  | 'guias'
  | 'cockpit'
  | 'calculadora'
  | 'delegacao'
  | 'relatorios'
  | 'matrizes'
  | 'usuarios'
  | 'unidades';

const VALID_FLOWS: FlowType[] = ['QI', 'OCORRENCIA', 'FALTAS'];
const VALID_TABS: WorkspaceTab[] = [
  'guias',
  'cockpit',
  'calculadora',
  'delegacao',
  'relatorios',
  'matrizes',
  'usuarios',
  'unidades',
];

function parsePublicConferenciaFromUrl(): { tipo: string; id: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get('conferencia');
    if (!val || !val.includes(':')) return null;
    const [tipo, id] = val.split(':');
    if (!tipo || !id) return null;
    return { tipo, id };
  } catch {
    return null;
  }
}

export default function App() {
  const [publicConferencia, setPublicConferencia] = useState<{ tipo: string; id: string } | null>(
    () => parsePublicConferenciaFromUrl(),
  );

  const [booting, setBooting] = useState(true);
  const [serverSupabaseReady, setServerSupabaseReady] = useState<boolean | null>(null);
  const [dbIssue, setDbIssue] = useState<string | null>(null);
  const [extendedSchemaReady, setExtendedSchemaReady] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<AuthorizedUser | null>(null);
  const [currentSre, setCurrentSre] = useState<SreRecord | null>(null);
  const [currentEscola, setCurrentEscola] = useState<EscolaRecord | null>(null);
  const [authError, setAuthError] = useState<{
    message: string;
    code?: string;
    email?: string;
  } | null>(null);

  // Estado de navegação fiel ao portal original (persistido em sessionStorage)
  const [selectedFlow, setSelectedFlow] = useState<FlowType | null>(() => {
    try {
      const saved = sessionStorage.getItem('gguia_selected_flow') as FlowType | null;
      return saved && VALID_FLOWS.includes(saved) ? saved : null;
    } catch {
      return null;
    }
  });
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    try {
      const saved = sessionStorage.getItem('gguia_workspace_tab') as WorkspaceTab | null;
      return saved && VALID_TABS.includes(saved) ? saved : 'guias';
    } catch {
      return 'guias';
    }
  });
  const [adminContext, setAdminContext] = useState<'ADMIN_SRE' | 'TAXADOR' | null>(() => {
    try {
      const saved = sessionStorage.getItem('gguia_admin_context');
      return saved === 'ADMIN_SRE' || saved === 'TAXADOR' ? saved : null;
    } catch {
      return null;
    }
  });
  const [selectedAdminSreId, setSelectedAdminSreId] = useState<string>(() => {
    try {
      return sessionStorage.getItem('gguia_selected_sre') || '';
    } catch {
      return '';
    }
  });

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showManualsModal, setShowManualsModal] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const hasBootedRef = useRef(false);
  const currentUserEmailRef = useRef<string | null>(null);
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    try {
      if (selectedFlow) sessionStorage.setItem('gguia_selected_flow', selectedFlow);
      else sessionStorage.removeItem('gguia_selected_flow');
    } catch {
      // ignora
    }
  }, [selectedFlow]);

  useEffect(() => {
    try {
      sessionStorage.setItem('gguia_workspace_tab', activeTab);
    } catch {
      // ignora
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      if (adminContext) sessionStorage.setItem('gguia_admin_context', adminContext);
      else sessionStorage.removeItem('gguia_admin_context');
    } catch {
      // ignora
    }
  }, [adminContext]);

  useEffect(() => {
    try {
      if (selectedAdminSreId) sessionStorage.setItem('gguia_selected_sre', selectedAdminSreId);
      else sessionStorage.removeItem('gguia_selected_sre');
    } catch {
      // ignora
    }
  }, [selectedAdminSreId]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Dados carregados após autenticação
  const [guiasQi, setGuiasQi] = useState<GuiaQiRecord[]>([]);
  const [guiasOcorrencia, setGuiasOcorrencia] = useState<GuiaOcorrenciaRecord[]>([]);
  const [ocorrenciaSchemaPending, setOcorrenciaSchemaPending] = useState(false);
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
        apiFetch<{ guias: GuiaOcorrenciaRecord[]; schemaPending?: boolean }>(
          '/api/guias-ocorrencia',
        ).catch(() => ({ guias: [], schemaPending: true })),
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
      const ocRes = results[2] as { guias: GuiaOcorrenciaRecord[]; schemaPending?: boolean };
      setGuiasOcorrencia(ocRes.guias || []);
      setOcorrenciaSchemaPending(Boolean(ocRes.schemaPending));
      setSres((results[3] as { sres: SreRecord[] }).sres || []);
      setEscolas((results[4] as { escolas: EscolaRecord[] }).escolas || []);
      setSettings((results[5] as { settings: Record<string, string> }).settings || {});

      if (user.perfil === 'ADMIN_SRE') {
        setUsers((results[6] as { users: AuthorizedUser[] }).users || []);
        setAuditLogs((results[7] as { logs: AuditLogRecord[] }).logs || []);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const syncSession = useCallback(
    async (options?: { background?: boolean }) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      const isInitialBoot = !hasBootedRef.current && !options?.background;
      if (isInitialBoot) setBooting(true);
      setAuthError(null);
      try {
        const health = await fetch('/api/health')
          .then((r) => r.json())
          .catch(() => ({
            supabaseConfigured: false,
            dbIssue: null,
            extendedSchemaReady: true,
          }));
        setServerSupabaseReady(Boolean(health.supabaseConfigured));
        setDbIssue(health.dbIssue || null);
        setExtendedSchemaReady(health.extendedSchemaReady !== false);

        if (!isSupabaseClientConfigured || !supabase) {
          currentUserEmailRef.current = null;
          setCurrentUser(null);
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          currentUserEmailRef.current = null;
          setCurrentUser(null);
          return;
        }

        const me = await apiFetch<{
          user: AuthorizedUser;
          sre: SreRecord | null;
          escola: EscolaRecord | null;
        }>('/api/auth/me');

        currentUserEmailRef.current = me.user.email.trim().toLowerCase();
        setCurrentUser(me.user);
        setCurrentSre(me.sre);
        setCurrentEscola(me.escola);
        setProfileNome(me.user.nome || '');
        setProfileMasp(me.user.masp || '');
        setProfileCargo(me.user.cargo || '');

        await loadWorkspaceData(me.user);
      } catch (err: unknown) {
        currentUserEmailRef.current = null;
        setCurrentUser(null);
        if (err instanceof ApiError && err.status === 403) {
          setAuthError({ message: err.message, code: err.code, email: err.email });
        } else if (err instanceof ApiError && err.status !== 401) {
          setAuthError({ message: err.message, code: err.code });
        }
      } finally {
        hasBootedRef.current = true;
        syncInFlightRef.current = false;
        setBooting(false);
      }
    },
    [loadWorkspaceData],
  );

  useEffect(() => {
    if (publicConferencia) return;
    syncSession();

    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        currentUserEmailRef.current = null;
        setCurrentUser(null);
        setCurrentSre(null);
        setCurrentEscola(null);
        setAuthError(null);
        return;
      }

      if (event === 'SIGNED_IN') {
        const nextEmail = session?.user?.email?.trim().toLowerCase() || null;
        // Supabase reemite SIGNED_IN ao focar/voltar à aba; ignora se for o mesmo usuário já ativo
        if (nextEmail && currentUserEmailRef.current === nextEmail) {
          return;
        }
        syncSession({ background: hasBootedRef.current });
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [syncSession, publicConferencia]);

  const handleLogout = async () => {
    await signOutGoogle();
    currentUserEmailRef.current = null;
    setCurrentUser(null);
    setCurrentSre(null);
    setCurrentEscola(null);
    setAuthError(null);
    setSelectedFlow(null);
    setAdminContext(null);
    setActiveTab('guias');
    setAccountMenuOpen(false);
    try {
      sessionStorage.removeItem('gguia_selected_flow');
      sessionStorage.removeItem('gguia_workspace_tab');
      sessionStorage.removeItem('gguia_admin_context');
      sessionStorage.removeItem('gguia_selected_sre');
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('gguia_draft_')) {
          sessionStorage.removeItem(key);
        }
      }
    } catch {
      // ignora
    }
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

  if (publicConferencia) {
    return (
      <ConferenciaPublicaView
        tipo={publicConferencia.tipo}
        id={publicConferencia.id}
        onExit={() => {
          window.history.replaceState({}, '', '/');
          setPublicConferencia(null);
        }}
      />
    );
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-slate-300 border-t-[#18375B] rounded-full animate-spin mx-auto" />
          <p className="text-xs font-mono uppercase tracking-wider text-slate-600 font-semibold">
            Verificando sessão Google...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        authError={authError}
        serverSupabaseReady={serverSupabaseReady}
        dbIssue={dbIssue}
        onRetrySession={syncSession}
      />
    );
  }

  const isTrueAdmin = currentUser.perfil === 'ADMIN_SRE';
  const effectiveRole = isTrueAdmin && adminContext ? adminContext : currentUser.perfil;

  const getRoleLabel = () => {
    if (isTrueAdmin && adminContext === 'TAXADOR') return 'TAXADOR SRE';
    if (isTrueAdmin && adminContext === 'ADMIN_SRE') return 'ADMINISTRADOR REGIONAL SRE';
    return PERFIL_LABEL[currentUser.perfil].toUpperCase();
  };

  // Tela 1 para ADMIN_SRE: Seleção de SRE e Perfil Operacional (igual ao original)
  if (isTrueAdmin && !adminContext) {
    return (
      <ProfileSelectorView
        currentUser={currentUser}
        sres={sres}
        initialSreId={selectedAdminSreId}
        onSelect={(role, sreId, openSresProvisioning) => {
          setAdminContext(role);
          setSelectedAdminSreId(sreId);
          if (openSresProvisioning) {
            setSelectedFlow('QI');
            setActiveTab('unidades');
          } else {
            setSelectedFlow(null);
            setActiveTab('guias');
          }
        }}
        onLogout={handleLogout}
      />
    );
  }

  const isQiLocked = settings.janela_qi_aberta === 'false' && effectiveRole !== 'ADMIN_SRE';
  const isOcorrenciaLocked =
    settings.janela_ocorrencia_aberta === 'false' && effectiveRole !== 'ADMIN_SRE';
  const isFaltasLocked =
    settings.janela_faltas_aberta === 'false' && effectiveRole !== 'ADMIN_SRE';

  const selectedSreObj = sres.find((s) => s.id === selectedAdminSreId) || currentSre;

  const openModule = (flow: FlowType) => {
    setSelectedFlow(flow);
    setActiveTab('guias');
  };

  // Popup de conta no cabeçalho (idêntico ao GoogleAccountSelectorPopup do original)
  const accountPopup = (
    <div ref={accountMenuRef} className="relative">
      <button
        type="button"
        onClick={() => setAccountMenuOpen((o) => !o)}
        className="flex items-center gap-2.5 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
      >
        <div className="w-8 h-8 rounded-full bg-[#18375B] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
          {(currentUser.nome || currentUser.email || 'U').charAt(0).toUpperCase()}
        </div>
        <div className="hidden md:block text-left leading-tight min-w-0 max-w-[180px]">
          <p className="text-xs font-bold text-slate-900 truncate">{currentUser.nome}</p>
          <p className="text-[9.5px] font-mono text-[#18375B] font-semibold truncate">
            {getRoleLabel()}
          </p>
        </div>
        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      </button>

      {accountMenuOpen && (
        <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-xl z-[1200] overflow-hidden animate-fadeIn">
          <div className="p-4 bg-[#F4F6F9] border-b border-slate-200 space-y-1">
            <p className="text-xs font-extrabold text-slate-900 truncate">{currentUser.nome}</p>
            <p className="text-[11px] font-mono text-slate-500 truncate">{currentUser.email}</p>
            <p className="text-[10px] font-mono font-bold text-[#18375B] uppercase pt-1">
              {getRoleLabel()}
            </p>
            {(currentEscola || selectedSreObj) && (
              <p className="text-[10px] text-slate-600 truncate">
                {currentEscola
                  ? `${currentEscola.nome} · INEP ${currentEscola.codigo_inep}`
                  : selectedSreObj
                  ? `SRE ${selectedSreObj.nome}`
                  : ''}
              </p>
            )}
          </div>

          <div className="p-2 space-y-0.5 text-xs">
            {isTrueAdmin && (
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setAdminContext(null);
                  setSelectedFlow(null);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-700 hover:bg-[#EBF3FA] hover:text-[#18375B] font-medium cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                Trocar SRE / Perfil Operacional
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setShowManualsModal(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              Manuais do Sistema
            </button>
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setShowProfileModal(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-700 hover:bg-slate-100 font-medium cursor-pointer"
            >
              <UserCog className="w-4 h-4" />
              Meus Dados Cadastrais
            </button>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#E30613] hover:bg-red-50 font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sair da Conta Google
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Rodapé institucional fixo discreto + botão flutuante de Suporte
  const institutionalFooter = (
    <footer className="bg-white border-t border-slate-200 px-6 py-3 no-print">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>© 2026 G-Guia.IA · Portal de Guias SEE-MG</span>
        <span className="font-mono text-[10px] text-slate-400">
          Governo de Minas Gerais · Plataforma Unificada
        </span>
      </div>
    </footer>
  );

  const floatingSupportButton = (
    <button
      type="button"
      onClick={() => setShowSupportModal(true)}
      className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#18375B] hover:bg-[#2A527A] text-white text-xs font-bold shadow-lg border border-white/20 cursor-pointer transition-transform hover:-translate-y-0.5 no-print"
      title="Abrir Suporte e Chamados"
    >
      <LifeBuoy className="w-4 h-4" />
      <span className="hidden sm:inline">Suporte</span>
    </button>
  );

  // Modais globais (Meus Dados, Manuais, Suporte)
  const globalModals = (
    <>
      {showProfileModal && (
        <div className="fixed inset-0 z-[1300] bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="h-[3px] bg-[#E30613]" />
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">MASP</label>
                <input
                  type="text"
                  value={profileMasp}
                  onChange={(e) => setProfileMasp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cargo</label>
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
                  className="px-4 py-2 text-sm font-bold bg-[#18375B] hover:bg-[#2A527A] text-white rounded-lg cursor-pointer"
                >
                  {savingProfile ? 'Salvando...' : 'Salvar Dados'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {(showSupportModal || showManualsModal) && (
        <div className="fixed inset-0 z-[1300] bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="h-[3px] bg-[#E30613]" />
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="bg-[#18375B] text-white p-2 rounded-lg">
                  {showManualsModal ? (
                    <BookOpen className="w-4 h-4" />
                  ) : (
                    <LifeBuoy className="w-4 h-4" />
                  )}
                </div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  {showManualsModal ? 'Manuais e Orientações do Sistema' : 'Central de Suporte'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSupportModal(false);
                  setShowManualsModal(false);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 bg-[#F4F6F9]">
              <SuporteManuaisPanel currentUser={currentUser} />
            </div>
          </div>
        </div>
      )}
    </>
  );

  // Tela 2: Hub / Seletor de Módulos (3 cards idênticos ao original)
  if (!selectedFlow) {
    const qiCount = guiasQi.length;
    const ocCount = guiasOcorrencia.length;
    const faltasCount = guiasFaltas.length;

    return (
      <div className="min-h-screen bg-[#F4F6F9] text-slate-800 font-sans flex flex-col justify-between">
        <header className="sticky top-0 z-[1000] border-b border-slate-200 px-4 sm:px-6 py-3.5 flex justify-between items-center bg-white shadow-sm relative">
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-[#E30613]" />
          <div className="flex items-center gap-3 mt-0.5 min-w-0">
            <div className="bg-[#18375B] text-white p-2.5 rounded-xl shadow-sm shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display font-extrabold text-lg sm:text-xl tracking-tight text-slate-900 leading-none truncate">
                PORTAL DE GUIAS SEE-MG
              </h1>
              <p className="text-[10px] uppercase tracking-widest text-slate-600 font-mono font-semibold mt-1 truncate">
                GOVERNO DE MINAS GERAIS • PLATAFORMA UNIFICADA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowManualsModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#18375B] hover:bg-[#2A527A] text-white font-bold text-xs rounded-xl shadow-sm transition-all cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" />
              <span className="hidden sm:inline">Manuais do Sistema</span>
            </button>
            {accountPopup}
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center p-6 max-w-6xl mx-auto w-full space-y-8 my-auto">
          {isTrueAdmin && !extendedSchemaReady && (
            <div className="w-full p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              <strong>Atualização do Banco Supabase Pendente:</strong> execute{' '}
              <code className="font-mono font-bold">supabase/schema.sql</code> no SQL Editor do
              Supabase para ativar todas as tabelas de Ocorrências, Matrizes e Suporte.
            </div>
          )}

          <div className="text-center space-y-3 mt-2">
            <span className="inline-block bg-[#18375B] text-white text-[9.5px] font-mono tracking-widest uppercase py-1 px-3 font-semibold rounded-full shadow-xs">
              PORTAL UNIFICADO • {selectedSreObj ? `SRE ${selectedSreObj.nome}` : 'SEE-MG'}
            </span>
            <h2 className="font-display font-black text-3xl md:text-5xl text-slate-900 tracking-tight leading-none">
              Gerenciamento de <span className="text-[#18375B]">Guias</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
            {/* Card 1: Guia de QI */}
            <div
              className={`bg-white rounded-2xl p-8 transition-all flex flex-col justify-between h-full border shadow-md ${
                isQiLocked
                  ? 'border-amber-200 bg-amber-50/40 opacity-90'
                  : 'border-slate-200 hover:border-slate-300 hover:shadow-lg hover:-translate-y-1'
              }`}
            >
              <div className="space-y-5">
                <div
                  className={`w-14 h-14 flex items-center justify-center rounded-2xl border ${
                    isQiLocked
                      ? 'bg-amber-100/70 text-amber-700 border-amber-200'
                      : 'bg-[#EBF3FA] text-[#18375B] border-blue-100'
                  }`}
                >
                  {isQiLocked ? <Clock className="w-6 h-6" /> : <FileText className="w-6 h-6" />}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display font-extrabold text-xl tracking-tight text-slate-900">
                      Gerenciar Guia de QI
                    </h3>
                    {isQiLocked ? (
                      <span className="bg-amber-50 text-amber-800 text-[10px] font-mono tracking-wider font-extrabold uppercase px-2.5 py-0.5 rounded-full border border-amber-300">
                        Reservado
                      </span>
                    ) : (
                      <span className="bg-blue-50 text-[#18375B] text-[10px] font-mono tracking-wider font-bold uppercase px-2.5 py-0.5 rounded-full border border-blue-200">
                        QI Ativo
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Consolidação de cotas, validação de lotações organizacionais de pessoal,
                    assinatura eletrônica, calculadora Taxador SRE e tramitação.
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 mt-3">
                    {qiCount} guia(s) registrada(s)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openModule('QI')}
                className={`mt-7 w-full font-bold py-3.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm ${
                  isQiLocked
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                    : 'bg-[#18375B] hover:bg-[#2A527A] text-white'
                }`}
              >
                {isQiLocked ? 'Janela Fechada (Visualizar)' : 'Gerenciar Guia de QI'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Card 2: Guia de Ocorrência */}
            <div
              className={`bg-white rounded-2xl p-8 transition-all flex flex-col justify-between h-full border shadow-md ${
                isOcorrenciaLocked
                  ? 'border-amber-200 bg-amber-50/40 opacity-90'
                  : 'border-slate-200 hover:border-slate-300 hover:shadow-lg hover:-translate-y-1'
              }`}
            >
              <div className="space-y-5">
                <div
                  className={`w-14 h-14 flex items-center justify-center rounded-2xl border ${
                    isOcorrenciaLocked
                      ? 'bg-amber-100/70 text-amber-700 border-amber-200'
                      : 'bg-[#EBF3FA] text-[#18375B] border-blue-100'
                  }`}
                >
                  {isOcorrenciaLocked ? (
                    <Clock className="w-6 h-6" />
                  ) : (
                    <Activity className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display font-extrabold text-xl tracking-tight text-slate-900">
                      Gerenciar Guia de Ocorrência
                    </h3>
                    {isOcorrenciaLocked ? (
                      <span className="bg-amber-50 text-amber-800 text-[10px] font-mono tracking-wider font-extrabold uppercase px-2.5 py-0.5 rounded-full border border-amber-300">
                        Reservado
                      </span>
                    ) : (
                      <span className="bg-blue-50 text-[#18375B] text-[10px] font-mono tracking-wider font-bold uppercase px-2.5 py-0.5 rounded-full border border-blue-200">
                        Ativo
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Apuração de intercorrências administrativas, requerimentos, retificações urgentes
                    e cálculo completo com a Calculadora Taxador SRE.
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 mt-3">
                    {ocCount} guia(s) registrada(s)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openModule('OCORRENCIA')}
                className={`mt-7 w-full font-bold py-3.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm ${
                  isOcorrenciaLocked
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                    : 'bg-[#18375B] hover:bg-[#2A527A] text-white'
                }`}
              >
                {isOcorrenciaLocked ? 'Janela Fechada (Visualizar)' : 'Gerenciar Guia de Ocorrência'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Card 3: Guia de Faltas (Destaque Laranja #F37021 original) */}
            <div className="bg-white rounded-2xl p-8 transition-all flex flex-col justify-between h-full border border-slate-200 hover:border-orange-300 shadow-md hover:shadow-lg hover:-translate-y-1">
              <div className="space-y-5">
                <div className="w-14 h-14 flex items-center justify-center rounded-2xl border bg-orange-50 text-[#F37021] border-orange-200">
                  <Calendar className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display font-extrabold text-xl tracking-tight text-slate-900">
                      Gerenciar Guia de Faltas
                    </h3>
                    <span className="bg-orange-50 text-[#F37021] border border-orange-200 font-bold text-[10px] font-mono tracking-wider uppercase px-2.5 py-0.5 rounded-full">
                      {isFaltasLocked ? 'Reservado' : 'Ativo'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Lançamento de faltas de servidores com histórico detalhado, conferência por
                    unidade escolar e tramitação para homologação na SRE.
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 mt-3">
                    {faltasCount} guia(s) registrada(s)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openModule('FALTAS')}
                className="mt-7 w-full font-bold py-3.5 px-4 rounded-xl text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm bg-[#F37021] hover:bg-[#E05E10] text-white"
              >
                Gerenciar Guia de Faltas
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </main>

        {institutionalFooter}
        {floatingSupportButton}
        {globalModals}
      </div>
    );
  }

  // Tela 3: Workspace do Módulo Selecionado (Cabeçalho Superior + Abas Horizontais — Sem Sidebar!)
  const isRegionalStaff = effectiveRole === 'ADMIN_SRE' || effectiveRole === 'TAXADOR';
  const canDelegateSchool =
    currentUser.perfil === 'DIRETOR' || effectiveRole === 'ADMIN_SRE';

  const moduleMeta =
    selectedFlow === 'FALTAS'
      ? {
          title: 'GUIA DE FALTAS',
          subtitle: 'Módulo de Controle e Tramitação de Faltas',
          accentBg: 'bg-[#F37021]',
          accentText: 'text-[#F37021]',
          accentBorder: 'border-[#F37021]',
          accentLight: 'bg-orange-50',
          icon: Calendar,
        }
      : selectedFlow === 'OCORRENCIA'
      ? {
          title: 'GUIA DE OCORRÊNCIA',
          subtitle: 'Apuração de Intercorrências, Requerimentos e Taxação SRE',
          accentBg: 'bg-[#18375B]',
          accentText: 'text-[#18375B]',
          accentBorder: 'border-[#18375B]',
          accentLight: 'bg-[#EBF3FA]',
          icon: Activity,
        }
      : {
          title: 'GUIA DE QI',
          subtitle: 'Quadro Informativo de Pessoal • Fluxo Oficial SEE-MG',
          accentBg: 'bg-[#18375B]',
          accentText: 'text-[#18375B]',
          accentBorder: 'border-[#18375B]',
          accentLight: 'bg-[#EBF3FA]',
          icon: FileText,
        };

  const ModuleIcon = moduleMeta.icon;

  const tabs: { id: WorkspaceTab; label: string; icon: typeof FileText; show: boolean }[] = [
    {
      id: 'guias',
      label:
        selectedFlow === 'FALTAS'
          ? 'Guias de Faltas'
          : selectedFlow === 'OCORRENCIA'
          ? 'Guias de Ocorrência'
          : 'Guias de QI',
      icon: FileText,
      show: true,
    },
    {
      id: 'cockpit',
      label: 'Cockpit Regional SRE',
      icon: Activity,
      show: isRegionalStaff,
    },
    {
      id: 'calculadora',
      label: 'Calculadora Taxador',
      icon: Calculator,
      show: true,
    },
    {
      id: 'delegacao',
      label: 'Delegação Escolar',
      icon: UserCheck,
      show: canDelegateSchool,
    },
    {
      id: 'relatorios',
      label: 'Relatórios',
      icon: BarChart3,
      show: isRegionalStaff,
    },
    {
      id: 'matrizes',
      label: 'Matrizes Globais',
      icon: Database,
      show: isRegionalStaff,
    },
    {
      id: 'usuarios',
      label: 'Usuários & Perfis',
      icon: Users,
      show: effectiveRole === 'ADMIN_SRE',
    },
    {
      id: 'unidades',
      label: 'SREs, Escolas & Prazos',
      icon: Building2,
      show: effectiveRole === 'ADMIN_SRE',
    },
  ];

  const visibleTabs = tabs.filter((t) => t.show);
  const safeTab: WorkspaceTab = visibleTabs.some((t) => t.id === activeTab) ? activeTab : 'guias';

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-800 flex flex-col font-sans">
      {/* Cabeçalho Institucional Sticky */}
      <header className="sticky top-0 z-[1000] bg-white border-b border-slate-200 shadow-sm relative no-print">
        <div className="h-[3px] w-full bg-[#E30613]" />
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`${moduleMeta.accentBg} text-white p-2.5 rounded-xl shadow-sm shrink-0`}>
              <ModuleIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display font-black text-base sm:text-lg tracking-tight text-slate-900 leading-none">
                  {moduleMeta.title}
                </h1>
                {selectedSreObj && isRegionalStaff && (
                  <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full">
                    SRE {selectedSreObj.nome}
                  </span>
                )}
              </div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-mono font-semibold mt-1 truncate">
                {moduleMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedFlow(null)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 font-bold text-xs rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Alternar Módulo</span>
            </button>

            <button
              type="button"
              onClick={() => loadWorkspaceData(currentUser)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl cursor-pointer whitespace-nowrap"
              title="Atualizar dados"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Atualizar</span>
            </button>

            <button
              type="button"
              onClick={() => setShowManualsModal(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 bg-[#18375B] hover:bg-[#2A527A] text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Manuais</span>
            </button>

            {accountPopup}
          </div>
        </div>

        {/* Barra de Abas Horizontais do Módulo (sem barra lateral!) */}
        <div className="border-t border-slate-200 bg-slate-50/80">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto py-1.5">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = safeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    isActive
                      ? `${moduleMeta.accentBg} text-white shadow-xs`
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Área Principal */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6 animate-fadeIn">
        {isTrueAdmin && !extendedSchemaReady && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 no-print">
            <strong>Atualização do Banco Supabase Pendente:</strong> execute o script{' '}
            <code className="font-mono font-bold">supabase/schema.sql</code> no SQL Editor do
            Supabase para habilitar todas as tabelas de Ocorrências, Requerimentos, Matrizes e
            Suporte.
          </div>
        )}

        {safeTab === 'guias' && selectedFlow === 'QI' && (
          <GuiaQiPanel
            currentUser={currentUser}
            guias={guiasQi}
            escolas={escolas}
            settings={settings}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}

        {safeTab === 'guias' && selectedFlow === 'OCORRENCIA' && (
          <GuiaOcorrenciaPanel
            currentUser={currentUser}
            guias={guiasOcorrencia}
            escolas={escolas}
            settings={settings}
            schemaPending={ocorrenciaSchemaPending}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}

        {safeTab === 'guias' && selectedFlow === 'FALTAS' && (
          <GuiaFaltasPanel
            currentUser={currentUser}
            guias={guiasFaltas}
            escolas={escolas}
            settings={settings}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}

        {safeTab === 'cockpit' && isRegionalStaff && (
          <SreCockpitPanel
            currentUser={currentUser}
            sres={sres}
            guiasQi={guiasQi}
            guiasOcorrencia={guiasOcorrencia}
            guiasFaltas={guiasFaltas}
            selectedSreId={selectedAdminSreId}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}

        {safeTab === 'calculadora' && <CalculadoraTaxadorPanel />}

        {safeTab === 'delegacao' && canDelegateSchool && (
          <DelegacaoEscolaPanel currentUser={currentUser} escolas={escolas} />
        )}

        {safeTab === 'relatorios' && isRegionalStaff && (
          <RelatoriosRegionaisPanel
            sres={sres}
            escolas={escolas}
            guiasQi={guiasQi}
            guiasOcorrencia={guiasOcorrencia}
            guiasFaltas={guiasFaltas}
          />
        )}

        {safeTab === 'matrizes' && isRegionalStaff && (
          <CentralMatrizesPanel currentUser={currentUser} />
        )}

        {safeTab === 'usuarios' && effectiveRole === 'ADMIN_SRE' && (
          <AdminUsersPanel
            currentUser={currentUser}
            users={users}
            sres={sres}
            escolas={escolas}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}

        {safeTab === 'unidades' && effectiveRole === 'ADMIN_SRE' && (
          <AdminUnitsPanel
            sres={sres}
            escolas={escolas}
            settings={settings}
            auditLogs={auditLogs}
            onRefresh={() => loadWorkspaceData(currentUser)}
          />
        )}
      </main>

      {institutionalFooter}
      {floatingSupportButton}
      {globalModals}
    </div>
  );
}
