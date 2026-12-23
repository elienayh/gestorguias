import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  isSupabaseClientConfigured,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutGoogle,
} from '../lib/supabase';
import schemaSql from '../../supabase/schema.sql?raw';

interface LoginViewProps {
  authError: { message: string; code?: string; email?: string } | null;
  serverSupabaseReady: boolean | null;
  dbIssue?: string | null;
  onRetrySession: () => void;
}

type LoginStep = 'EMAIL' | 'PASSWORD' | 'ONBOARDING';

const ENV_TEMPLATE = `VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua-chave-anon"
SUPABASE_URL="https://seu-projeto.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="sua-chave-service-role"
ADMIN_EMAILS="elienayhemerson@gmail.com"`;

export function LoginView({
  authError,
  serverSupabaseReady,
  dbIssue,
  onRetrySession,
}: LoginViewProps) {
  const [step, setStep] = useState<LoginStep>('EMAIL');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nome, setNome] = useState('');
  const [masp, setMasp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const canLogin = isSupabaseClientConfigured && serverSupabaseReady !== false;

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao iniciar autenticação Google.';
      setLocalError(msg);
      setGoogleLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogle();
    onRetrySession();
  };

  const handleCheckEmail = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Informe um endereço de e-mail válido.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLocalError(data.message || data.error || 'Erro ao verificar o e-mail.');
        return;
      }

      setEmail(cleanEmail);
      if (data.status === 'NOT_FOUND' || data.status === 'INACTIVE') {
        setLocalError(data.message || 'E-mail não autorizado para acesso.');
        return;
      }

      if (data.status === 'GOOGLE_ONLY') {
        setInfoMessage(
          data.message ||
            'Este e-mail já está vinculado ao login com Google. Clique em "Entrar com Google".',
        );
        return;
      }

      if (data.status === 'ONBOARDING') {
        setPassword('');
        setConfirmPassword('');
        setStep('ONBOARDING');
        setInfoMessage(
          'E-mail autorizado encontrado! Complete seus dados e crie sua senha para ativar seu primeiro acesso.',
        );
        return;
      }

      setPassword('');
      setStep('PASSWORD');
    } catch {
      setLocalError('Erro de conexão ao verificar seu e-mail.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!password) {
      setLocalError('Digite sua senha.');
      return;
    }
    setLoading(true);
    try {
      await signInWithEmailPassword(email, password);
      onRetrySession();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.toLowerCase().includes('invalid login credentials')) {
        setLocalError('Senha incorreta. Confira seus dados e tente novamente.');
      } else {
        setLocalError(raw || 'Não foi possível entrar com e-mail e senha.');
      }
      setLoading(false);
    }
  };

  const handleCompleteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoMessage(null);

    if (nome.trim().length < 3) {
      setLocalError('Informe seu nome completo.');
      return;
    }
    if (masp.trim().length < 3) {
      setLocalError('Informe seu MASP ou número de registro.');
      return;
    }
    if (password.length < 8) {
      setLocalError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('As senhas digitadas não conferem.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/complete-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          nome: nome.trim(),
          masp: masp.trim(),
          password,
          confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLocalError(data.error || data.message || 'Erro ao concluir cadastro.');
        setLoading(false);
        return;
      }

      // Login automático após ativação
      await signInWithEmailPassword(email, password);
      onRetrySession();
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'Erro ao ativar seu acesso. Tente novamente.',
      );
      setLoading(false);
    }
  };

  const handleBackToEmail = () => {
    setStep('EMAIL');
    setPassword('');
    setConfirmPassword('');
    setLocalError(null);
    setInfoMessage(null);
  };

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const passwordsMatch =
    password.length >= 8 && confirmPassword.length > 0 && password === confirmPassword;

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0F172A] p-6 relative overflow-hidden font-sans">
      {/* Gradientes institucionais escuros idênticos ao portal original */}
      <div className="absolute -top-[10%] -left-[10%] w-[50%] h-[50%] rounded-full bg-blue-700/15 blur-[120px] pointer-events-none" />
      <div className="absolute -bottom-[10%] -right-[10%] w-[50%] h-[50%] rounded-full bg-indigo-700/15 blur-[120px] pointer-events-none" />
      <div className="absolute top-[30%] right-[10%] w-[35%] h-[35%] rounded-full bg-cyan-600/10 blur-[100px] pointer-events-none" />

      <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden relative z-10 animate-fadeIn">
        {/* Linha Vermelho MG */}
        <div className="h-[4px] w-full bg-[#E30613]" />

        <div className="p-8 space-y-5">
          {/* Cabeçalho do Card */}
          <div className="text-center space-y-2.5">
            <div className="inline-flex bg-[#18375B] text-white p-3.5 rounded-2xl shadow-md">
              {step === 'ONBOARDING' ? (
                <UserPlus className="w-7 h-7" />
              ) : (
                <Database className="w-7 h-7" />
              )}
            </div>
            <div>
              <h1 className="font-display font-black text-2xl tracking-tight text-slate-900 uppercase">
                {step === 'ONBOARDING' ? 'Primeiro Acesso' : 'PORTAL DE GUIAS SEE-MG'}
              </h1>
              <p className="text-[10px] font-mono uppercase tracking-widest text-slate-500 font-semibold mt-1">
                GOVERNO DE MINAS GERAIS • G-GUIA.IA
              </p>
            </div>
            {step === 'EMAIL' && (
              <p className="text-xs text-slate-600 leading-relaxed pt-0.5">
                Entre com sua conta <strong>Google</strong> ou utilize seu{' '}
                <strong>e-mail pré-cadastrado</strong> pelo administrador.
              </p>
            )}
          </div>

          {dbIssue && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2.5">
              <p className="font-bold">Atenção na conexão com o Supabase</p>
              <p className="leading-relaxed">{dbIssue}</p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold hover:bg-amber-950 cursor-pointer"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql ? 'SQL Copiado!' : 'Copiar schema.sql'}
                </button>
                <button
                  type="button"
                  onClick={onRetrySession}
                  className="underline font-medium text-amber-900 hover:text-amber-950 cursor-pointer"
                >
                  Verificar novamente
                </button>
              </div>
            </div>
          )}

          {authError && (
            <div className="bg-red-50 border border-red-200 p-4 rounded-xl text-left space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#E30613] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-red-900 text-xs font-mono uppercase font-black">
                    Acesso não autorizado
                  </p>
                  <p className="text-xs text-red-800 leading-relaxed">{authError.message}</p>
                  {authError.email && (
                    <p className="font-mono text-[11px] text-red-700 pt-0.5">
                      Conta conectada: {authError.email}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E30613] hover:text-red-900 underline cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair e escolher outra conta
              </button>
            </div>
          )}

          {infoMessage && (
            <div className="p-3 rounded-xl bg-[#EBF3FA] border border-blue-200 text-xs text-[#18375B] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{infoMessage}</span>
            </div>
          )}

          {localError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{localError}</span>
            </div>
          )}

          {!canLogin ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-amber-950">
                    Configuração pendente do Supabase
                  </p>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Execute <code className="font-mono">supabase/schema.sql</code> no Supabase,
                    habilite Google e E-mail em Authentication e configure:
                  </p>
                </div>
              </div>
              <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[10.5px] font-mono overflow-x-auto leading-relaxed">
                {ENV_TEMPLATE}
              </pre>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleCopyEnv}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950 hover:text-amber-800 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copiado' : 'Copiar variáveis'}
                </button>
                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#18375B] hover:underline"
                >
                  Painel Supabase <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          ) : step === 'EMAIL' ? (
            <div className="space-y-4">
              {/* Opção 1: Login via E-mail Pré-Cadastrado */}
              <form onSubmit={handleCheckEmail} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Acessar com E-mail Institucional / Outro
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="seu.email@exemplo.gov.br"
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#18375B] text-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full bg-[#18375B] hover:bg-[#2A527A] active:scale-[0.99] text-white rounded-xl py-3 px-4 font-bold uppercase tracking-wider transition-all disabled:opacity-60 cursor-pointer text-xs shadow-md flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {loading ? 'VERIFICANDO...' : 'CONTINUAR COM E-MAIL'}
                  {!loading && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-[10px] font-mono uppercase tracking-widest text-slate-400 font-semibold">
                  ou
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              {/* Opção 2: Login com Conta Google */}
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={googleLoading || loading}
                className="w-full bg-white hover:bg-slate-50 active:scale-[0.99] text-slate-800 border-2 border-slate-200 hover:border-slate-300 rounded-xl py-3 px-4 font-bold uppercase tracking-wider transition-all disabled:opacity-60 cursor-pointer text-xs flex items-center justify-center gap-3 whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.6 0 9.4-4 9.4-9.5 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                {googleLoading ? 'REDIRECIONANDO...' : 'ENTRAR COM GOOGLE'}
              </button>
            </div>
          ) : step === 'PASSWORD' ? (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    Conta verificada
                  </span>
                  <span className="text-xs font-mono font-bold text-[#18375B] truncate block">
                    {email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleBackToEmail}
                  className="text-[11px] font-semibold text-slate-600 hover:text-[#18375B] underline shrink-0 cursor-pointer"
                >
                  Trocar
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Senha de Acesso
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full px-4 pr-10 py-3 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#18375B] text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#18375B] hover:bg-[#2A527A] text-white rounded-xl py-3.5 px-4 font-bold uppercase tracking-wider transition-all disabled:opacity-60 cursor-pointer text-xs shadow-md"
              >
                {loading ? 'ENTRANDO...' : 'ENTRAR NO SISTEMA'}
              </button>

              <button
                type="button"
                onClick={handleBackToEmail}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar
              </button>
            </form>
          ) : (
            <form onSubmit={handleCompleteOnboarding} className="space-y-3.5">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold text-[#18375B] truncate">{email}</span>
                <button
                  type="button"
                  onClick={handleBackToEmail}
                  className="text-[11px] font-semibold text-slate-600 hover:text-[#18375B] underline shrink-0 cursor-pointer"
                >
                  Alterar
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: Maria Aparecida Silva"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#18375B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  MASP / Registro *
                </label>
                <input
                  type="text"
                  required
                  value={masp}
                  onChange={(e) => setMasp(e.target.value)}
                  placeholder="Ex: 1234567-8"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#18375B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Criar Senha (mín. 8 caracteres) *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo de 8 caracteres"
                    className="w-full px-3.5 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-[#18375B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Confirmar Senha *
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha criada"
                    className={`w-full px-3.5 pr-10 py-2.5 text-sm bg-slate-50 border rounded-xl focus:outline-none ${
                      confirmPassword.length > 0 && password !== confirmPassword
                        ? 'border-red-400 focus:border-red-600'
                        : passwordsMatch
                        ? 'border-emerald-500 focus:border-emerald-600'
                        : 'border-slate-300 focus:border-[#18375B]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {confirmPassword.length > 0 && (
                  <p
                    className={`mt-1 text-[11px] font-semibold flex items-center gap-1 ${
                      password === confirmPassword && password.length >= 8
                        ? 'text-emerald-700'
                        : 'text-red-600'
                    }`}
                  >
                    {password === confirmPassword ? (
                      password.length >= 8 ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Senhas conferem
                        </>
                      ) : (
                        'Use no mínimo 8 caracteres'
                      )
                    ) : (
                      'As senhas não conferem'
                    )}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !passwordsMatch}
                className="w-full bg-[#137333] hover:bg-emerald-800 text-white rounded-xl py-3.5 px-4 font-bold uppercase tracking-wider transition-all disabled:opacity-60 cursor-pointer text-xs shadow-md"
              >
                {loading ? 'ATIVANDO ACESSO...' : 'CONCLUIR CADASTRO E ENTRAR'}
              </button>

              <button
                type="button"
                onClick={handleBackToEmail}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-slate-100 text-center space-y-1">
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Sem acesso ainda? Solicite ao administrador o pré-cadastro do seu e-mail com o perfil
              correspondente (Secretário, Diretor, Taxador ou Admin).
            </p>
            <p className="text-[10px] font-mono text-slate-400 pt-0.5">
              Google OAuth ou E-mail Pré-Cadastrado • Supabase Auth
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
