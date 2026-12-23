import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileCheck2, ShieldAlert } from 'lucide-react';
import type { PublicConferenciaData } from '../types';
import { StatusLabel } from './StatusLabel';

interface ConferenciaPublicaViewProps {
  tipo: string;
  id: string;
  onExit: () => void;
}

export function ConferenciaPublicaView({ tipo, id, onExit }: ConferenciaPublicaViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublicConferenciaData | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/public/conferencia/${encodeURIComponent(tipo)}/${encodeURIComponent(id)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Documento não localizado.');
        return json.autenticidade as PublicConferenciaData;
      })
      .then((item) => {
        if (active) setData(item);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao consultar documento.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tipo, id]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4">
      <div className="max-w-2xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <span className="font-display text-lg font-bold text-slate-900">
            G-Guia.IA · Conferência de Autenticidade
          </span>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Ir para o Portal
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          {loading ? (
            <div className="py-10 text-center space-y-2">
              <div className="w-7 h-7 border-2 border-slate-300 border-t-[#18375B] rounded-full animate-spin mx-auto" />
              <p className="text-sm text-slate-600">Validando selo criptográfico no Supabase...</p>
            </div>
          ) : error || !data ? (
            <div className="py-8 text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
              <h1 className="font-display text-lg font-bold text-slate-900">
                Documento não validado
              </h1>
              <p className="text-sm text-slate-600">{error || 'Registro inexistente.'}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <FileCheck2 className="w-7 h-7 text-[#18375B] shrink-0" />
                  <div>
                    <h1 className="font-display text-lg font-bold text-slate-900">
                      Documento Oficial Localizado
                    </h1>
                    <p className="text-xs font-mono text-slate-500">
                      Tipo: {data.tipo.toUpperCase()} · Lote {data.numero_lote}
                    </p>
                  </div>
                </div>
                <StatusLabel status={data.status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Unidade Escolar</p>
                  <p className="font-semibold text-slate-900">{data.escola_nome}</p>
                  <p className="text-xs font-mono text-slate-500">INEP {data.escola_codigo}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">SRE / Município</p>
                  <p className="font-semibold text-slate-900">{data.sre_nome}</p>
                  <p className="text-xs text-slate-500">{data.escola_municipio}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Mês de Referência</p>
                  <p className="font-mono font-semibold text-slate-900">{data.mes_referencia}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Servidores Registrados</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-900">
                    {data.total_servidores}
                  </p>
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Cadeia de Assinaturas Eletrônicas
                </h2>
                {[
                  { label: 'Emissor Escolar', stamp: data.signature_emissor },
                  { label: 'Diretor Escolar', stamp: data.signature_diretor },
                  { label: 'Taxador SRE', stamp: data.homologacao_taxador },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{item.label}</p>
                      {item.stamp ? (
                        <p className="text-slate-600">
                          {item.stamp.nome} ·{' '}
                          {item.stamp.signed_at
                            ? new Date(item.stamp.signed_at).toLocaleString('pt-BR')
                            : '—'}
                        </p>
                      ) : (
                        <p className="text-slate-400">Etapa ainda não assinada</p>
                      )}
                    </div>
                    {item.stamp && (
                      <div className="inline-flex items-center gap-1.5 text-[#18375B] font-mono text-[11px]">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.stamp.hash.slice(0, 18)}…</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
