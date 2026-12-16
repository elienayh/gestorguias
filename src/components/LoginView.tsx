import { useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, LogOut, ShieldCheck } from 'lucide-react';
import { isSupabaseClientConfigured, signInWithGoogle, signOutGoogle } from '../lib/supabase';

interface LoginViewProps {
  authError: { message: string; code?: string; email?: string } | null;
  serverSupabaseReady: boolean | null;
  onRetrySession: () => void;
}

const ENV_TEMPLATE = `VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_ANON_KEY="sua-chave-anon"
SUPABASE_URL="https://seu-projeto.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="sua-chave-service-role"
ADMIN_EMAILS="elienayhemerson@gmail.com"`;

export function LoginView({ authError, serverSupabaseReady, onRetrySession }: LoginViewProps) {
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const canLogin = isSupabaseClientConfigured && serverSupabaseReady !== false;

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao iniciar autenticação Google.';
      setLocalError(msg);
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogle();
    onRetrySession();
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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            G-Guia.IA
          </span>
          <span className="text-sm text-slate-500 whitespace-nowrap shrink-0">
            Portal de Gestão de Guias · SEE-MG
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Coluna Institucional */}
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wide text-emerald-700">
                Quadro Informativo · Faltas e Ocorrências · Taxação Regional
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight max-w-xl">
                Gestão, assinatura e taxação de guias escolares em um fluxo único.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Acesso exclusivo via conta Google autorizada pela administração. Emissores,
                diretores escolares e taxadores das SREs operam com rastreabilidade completa e
                banco PostgreSQL no Supabase.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
              <div>
                <p className="text-sm font-semibold text-slate-900">Acesso sem senha</p>
                <p className="text-xs text-slate-500 mt-1">
                  Autenticação exclusivamente via Google OAuth com controle por e-mail cadastrado.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">Assinatura e Tramitação</p>
                <p className="text-xs text-slate-500 mt-1">
                  Fluxo oficial da secretaria à direção escolar e homologação na SRE com hash SHA-256.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">Supabase + Vercel</p>
                <p className="text-xs text-slate-500 mt-1">
                  Persistência relacional com RLS ativo e deploy serverless pronto para produção.
                </p>
              </div>
            </div>
          </div>

          {/* Coluna de Acesso */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-2">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 pt-2">
                Entrar no Portal
              </h2>
              <p className="text-sm text-slate-600">
                Utilize sua conta Google previamente cadastrada pelo administrador do sistema.
              </p>
            </div>

            {authError && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-900 space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Acesso não autorizado</p>
                    <p className="text-xs text-red-800 leading-relaxed">{authError.message}</p>
                    {authError.email && (
                      <p className="font-mono text-xs text-red-700 pt-1">
                        Conta conectada: {authError.email}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-900 underline"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair e escolher outra conta Google
                </button>
              </div>
            )}

            {localError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{localError}</span>
              </div>
            )}

            {!canLogin ? (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-amber-950">
                      Configuração pendente do Supabase
                    </p>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Para ativar o login com Google e o banco PostgreSQL, execute{' '}
                      <code className="font-mono">supabase/schema.sql</code> no Supabase, habilite o
                      provedor Google em Authentication e configure as variáveis abaixo no AI Studio
                      e na Vercel:
                    </p>
                  </div>
                </div>

                <div className="relative">
                  <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                    {ENV_TEMPLATE}
                  </pre>
                  <button
                    type="button"
                    onClick={handleCopyEnv}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-950 hover:text-amber-800"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Variáveis copiadas' : 'Copiar modelo de variáveis'}
                  </button>
                </div>

                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-900"
                >
                  Abrir painel do Supabase
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.6 0 9.4-4 9.4-9.5 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                {loading ? 'Redirecionando para o Google...' : 'Entrar com Google'}
              </button>
            )}

            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500">
              Se você ainda não possui acesso, solicite ao administrador o cadastro do seu e-mail
              Google com o perfil correspondente (Secretário, Diretor, Taxador ou Admin).
            </div>
          </div>
        </div>
      </main>

      <footer className="w-full border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>G-Guia.IA · Gestão de Guias Escolares</span>
          <span>Autenticação Google via Supabase Auth</span>
        </div>
      </footer>
    </div>
  );
}
