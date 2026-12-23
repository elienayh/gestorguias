import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Download, LifeBuoy, MessageSquarePlus, Send } from 'lucide-react';
import html2pdf from 'html2pdf.js';
import { apiFetch } from '../lib/api';
import type { AuthorizedUser, SuporteChamado } from '../types';

interface SuporteManuaisPanelProps {
  currentUser: AuthorizedUser;
}

const MANUAIS = [
  {
    id: 'emissor',
    perfil: 'Secretário / Emissor Escolar',
    passos: [
      'Importe os PDFs do SISAP/SYSAP em lote na aba Guias de QI ou Ocorrências ou lance os servidores manualmente.',
      'Quando houver múltiplas guias da mesma escola, marque as caixas de seleção e clique em Unificar Selecionadas.',
      'Para faltas e ocorrências de frequência, escolha um dos 7 motivos oficiais SEE-MG e ajuste período e texto.',
      'Revise os dados e clique em Enviar ao Diretor para registrar sua assinatura eletrônica SHA-256.',
    ],
  },
  {
    id: 'diretor',
    perfil: 'Diretor Escolar',
    passos: [
      'Cadastre ou revogue os e-mails Google dos secretários/emissores da sua escola na aba Delegação Escolar.',
      'Acesse Guias de QI, Ocorrências e Faltas filtrando por Para Diretor.',
      'Abra o Espelho Oficial, confira as informações e clique em Assinar e Enviar à SRE (ou Devolver ao Emissor com parecer).',
    ],
  },
  {
    id: 'taxador',
    perfil: 'Taxador SRE',
    passos: [
      'No Cockpit Regional SRE, acompanhe os indicadores, gráficos por escola e alertas urgentes.',
      'Na fila Aguardando Taxação, abra o Espelho Oficial com a Memória de Conferência (regra 30 dias / fração ≥ 0,5).',
      'Utilize a Calculadora SEE-MG para validar INSS, RPPS-MG, carga horária do magistério (1–16 aulas) e AEC.',
      'Clique em Homologar na SRE ou Devolver à Escola informando o motivo.',
    ],
  },
  {
    id: 'admin',
    perfil: 'Administrador Geral SRE',
    passos: [
      'Cadastre SREs, Escolas (INEP) e janelas/prazos de envio de QI, Ocorrências e Faltas.',
      'Autorize os e-mails Google de Administradores, Taxadores, Diretores e Secretários.',
      'Atualize as tabelas globais de Componentes Curriculares, INSS e RPPS via planilhas na Central de Matrizes.',
    ],
  },
];

export function SuporteManuaisPanel({ currentUser }: SuporteManuaisPanelProps) {
  const manualRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<'chamados' | 'manuais'>('chamados');
  const [chamados, setChamados] = useState<SuporteChamado[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);

  const [assunto, setAssunto] = useState('');
  const [categoria, setCategoria] = useState('DUVIDA_TAXACAO');
  const [prioridade, setPrioridade] = useState<'BAIXA' | 'NORMAL' | 'ALTA' | 'URGENTE'>('NORMAL');
  const [mensagem, setMensagem] = useState('');

  const [replyTarget, setReplyTarget] = useState<SuporteChamado | null>(null);
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadChamados = useCallback(async () => {
    const res = await apiFetch<{ chamados: SuporteChamado[]; schemaPending?: boolean }>(
      '/api/suporte/chamados',
    ).catch(() => ({ chamados: [], schemaPending: false }));
    setChamados(res.chamados || []);
    setSchemaPending(Boolean(res.schemaPending));
  }, []);

  useEffect(() => {
    void loadChamados();
  }, [loadChamados]);

  const handleCreateChamado = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/suporte/chamados', {
        method: 'POST',
        body: JSON.stringify({ assunto, categoria, prioridade, mensagem }),
      });
      setAssunto('');
      setMensagem('');
      setFeedback({ type: 'success', text: 'Chamado registrado na Central de Suporte.' });
      await loadChamados();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao abrir chamado.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResponder = async (e: FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/api/suporte/chamados/${replyTarget.id}/responder`, {
        method: 'POST',
        body: JSON.stringify({ resposta: replyText, status: 'RESOLVIDO' }),
      });
      setReplyTarget(null);
      setReplyText('');
      await loadChamados();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadManual = async () => {
    if (!manualRef.current) return;
    await html2pdf()
      .set({
        margin: 12,
        filename: 'Manual_Operacional_G_Guia_SEEMG.pdf',
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      })
      .from(manualRef.current)
      .save();
  };

  const isStaff = ['TAXADOR', 'ADMIN_SRE'].includes(currentUser.perfil);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Central de Suporte e Manuais Operacionais
          </h2>
          <p className="text-sm text-slate-600">
            Atendimento técnico entre escolas e SRE e manuais oficiais por perfil de acesso.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('chamados')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'chamados' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            Chamados
          </button>
          <button
            type="button"
            onClick={() => setTab('manuais')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'manuais' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Manuais do Sistema
          </button>
        </div>
      </div>

      {schemaPending && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
          Execute o script atualizado <code className="font-mono font-bold">supabase/schema.sql</code>{' '}
          para habilitar o armazenamento de chamados de suporte.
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

      {tab === 'chamados' ? (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateChamado}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <MessageSquarePlus className="w-4 h-4 text-[#18375B]" />
              Abrir Novo Chamado
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                type="text"
                required
                placeholder="Assunto do chamado *"
                value={assunto}
                onChange={(e) => setAssunto(e.target.value)}
                className="sm:col-span-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="DUVIDA_TAXACAO">Dúvida de Taxação / Cálculo</option>
                <option value="IMPORTACAO_PDF">Extração de PDF SISAP</option>
                <option value="ACESSO_ESCOLA">Cadastro / Acesso Escolar</option>
                <option value="OUTRO">Outros</option>
              </select>
              <select
                value={prioridade}
                onChange={(e) =>
                  setPrioridade(e.target.value as 'BAIXA' | 'NORMAL' | 'ALTA' | 'URGENTE')
                }
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="BAIXA">Prioridade Baixa</option>
                <option value="NORMAL">Prioridade Normal</option>
                <option value="ALTA">Prioridade Alta (Gera Alerta)</option>
                <option value="URGENTE">Urgente (Gera Alerta SRE)</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              placeholder="Descreva sua solicitação, MASP ou lote envolvido..."
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#18375B] hover:bg-[#2A527A] text-white rounded-lg cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Registrar Chamado
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {chamados.map((c) => (
              <div
                key={c.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      {c.protocolo}
                    </span>
                    <span className="font-semibold text-slate-900">{c.assunto}</span>
                  </div>
                  <span className="text-xs font-semibold text-[#18375B]">
                    {c.status} · {c.prioridade}
                  </span>
                </div>
                <p className="text-slate-700">{c.mensagem}</p>
                <p className="text-xs text-slate-500">
                  Por {c.autor_nome} ({c.escola_nome || c.autor_email}) ·{' '}
                  {new Date(c.created_at).toLocaleString('pt-BR')}
                </p>

                {c.resposta && (
                  <div className="mt-2 p-3 rounded-lg bg-[#EBF3FA] border border-blue-200 text-xs text-[#18375B]">
                    <strong>Resposta SRE ({c.respondido_por}): </strong>
                    {c.resposta}
                  </div>
                )}

                {isStaff && c.status !== 'RESOLVIDO' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTarget(c);
                        setReplyText('');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Responder e Concluir
                    </button>
                  </div>
                )}
              </div>
            ))}
            {chamados.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                Nenhum chamado de suporte registrado.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleDownloadManual}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Baixar Manual Completo em PDF
            </button>
          </div>
          <div ref={manualRef} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {MANUAIS.map((m) => (
              <section
                key={m.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-3"
              >
                <h3 className="font-display text-base font-bold text-slate-900">{m.perfil}</h3>
                <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-700 leading-relaxed">
                  {m.passos.map((p, idx) => (
                    <li key={idx}>{p}</li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </div>
      )}

      {replyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleResponder}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-slate-900">
              Responder Protocolo {replyTarget.protocolo}
            </h3>
            <textarea
              rows={4}
              required
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Escreva a orientação técnica para a escola..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold bg-[#18375B] text-white rounded-lg cursor-pointer"
              >
                Enviar Resposta
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
