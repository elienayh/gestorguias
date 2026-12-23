import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import html2pdf from 'html2pdf.js';
import {
  STATUS_LABEL,
  type EscolaRecord,
  type GuiaFaltasRecord,
  type GuiaOcorrenciaRecord,
  type GuiaQiRecord,
  type SreRecord,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface RelatoriosRegionaisPanelProps {
  sres: SreRecord[];
  escolas: EscolaRecord[];
  guiasQi: GuiaQiRecord[];
  guiasOcorrencia: GuiaOcorrenciaRecord[];
  guiasFaltas: GuiaFaltasRecord[];
}

export function RelatoriosRegionaisPanel({
  sres,
  escolas,
  guiasQi,
  guiasOcorrencia,
  guiasFaltas,
}: RelatoriosRegionaisPanelProps) {
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [sreId, setSreId] = useState('');
  const [escolaId, setEscolaId] = useState('');
  const [fluxo, setFluxo] = useState<'TODOS' | 'QI' | 'OCORRENCIA' | 'FALTAS'>('TODOS');
  const [status, setStatus] = useState('TODOS');
  const [mes, setMes] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const rows = useMemo(() => {
    const all = [
      ...guiasQi.map((g) => ({
        id: g.id,
        fluxo: 'QI' as const,
        lote: g.numero_lote,
        mes: g.mes_referencia,
        escola_id: g.escola_id,
        escola_nome: g.escola_nome || '—',
        sre_id: g.sre_id || '',
        sre_nome: g.sre_nome || '—',
        qtd: g.servidores?.length || 0,
        status: g.status,
        created_at: g.created_at,
      })),
      ...guiasOcorrencia.map((g) => ({
        id: g.id,
        fluxo: 'OCORRENCIA' as const,
        lote: g.numero_lote,
        mes: g.mes_referencia,
        escola_id: g.escola_id,
        escola_nome: g.escola_nome || '—',
        sre_id: g.sre_id || '',
        sre_nome: g.sre_nome || '—',
        qtd: g.servidores?.length || 0,
        status: g.status,
        created_at: g.created_at,
      })),
      ...guiasFaltas.map((g) => ({
        id: g.id,
        fluxo: 'FALTAS' as const,
        lote: g.masp,
        mes: g.mes_referencia,
        escola_id: g.escola_id,
        escola_nome: g.escola_nome || '—',
        sre_id: g.sre_id || '',
        sre_nome: g.sre_nome || '—',
        qtd: 1,
        status: g.status,
        created_at: g.created_at,
      })),
    ];

    return all.filter((r) => {
      if (sreId && r.sre_id !== sreId) return false;
      if (escolaId && r.escola_id !== escolaId) return false;
      if (fluxo !== 'TODOS' && r.fluxo !== fluxo) return false;
      if (status !== 'TODOS' && r.status !== status) return false;
      if (mes && r.mes !== mes) return false;
      return true;
    });
  }, [guiasQi, guiasOcorrencia, guiasFaltas, sreId, escolaId, fluxo, status, mes]);

  const handleExportExcel = () => {
    const data = rows.map((r) => ({
      Fluxo: r.fluxo,
      Lote_MASP: r.lote,
      Competencia: r.mes,
      Unidade_Escolar: r.escola_nome,
      SRE: r.sre_nome,
      Registros: r.qtd,
      Situacao: STATUS_LABEL[r.status] || r.status,
      Criado_Em: new Date(r.created_at).toLocaleString('pt-BR'),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Auditoria Regional');
    XLSX.writeFile(wb, `Relatorio_Regional_Guias_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportPdf = async () => {
    if (!reportRef.current) return;
    setExportingPdf(true);
    try {
      await html2pdf()
        .set({
          margin: 10,
          filename: `Relatorio_Regional_Guias_${new Date().toISOString().slice(0, 10)}.pdf`,
          image: { type: 'jpeg', quality: 0.95 },
          html2canvas: { scale: 2 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
        })
        .from(reportRef.current)
        .save();
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Relatórios Regionais e Auditoria
          </h2>
          <p className="text-sm text-slate-600">
            Consolidado por SRE, escola e competência com exportação em Excel (.xlsx) e PDF.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-[#18375B] text-[#18375B] bg-[#EBF3FA] hover:bg-blue-100 rounded-lg cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {exportingPdf ? 'Gerando PDF...' : 'Exportar PDF'}
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select
          value={sreId}
          onChange={(e) => setSreId(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="">Todas as SREs</option>
          {sres.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome}
            </option>
          ))}
        </select>
        <select
          value={escolaId}
          onChange={(e) => setEscolaId(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="">Todas as Escolas</option>
          {escolas.map((esc) => (
            <option key={esc.id} value={esc.id}>
              {esc.nome}
            </option>
          ))}
        </select>
        <select
          value={fluxo}
          onChange={(e) => setFluxo(e.target.value as 'TODOS' | 'QI' | 'OCORRENCIA' | 'FALTAS')}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="TODOS">Todos os Fluxos</option>
          <option value="QI">Guias de QI</option>
          <option value="OCORRENCIA">Ocorrências</option>
          <option value="FALTAS">Guias de Faltas</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="TODOS">Todas Situações</option>
          <option value="AGUARDANDO_TAXACAO">Na SRE</option>
          <option value="APROVADA">Homologadas</option>
          <option value="REPROVADA">Devolvidas</option>
          <option value="AGUARDANDO_ASSINATURA">Aguardando Diretor</option>
          <option value="EM_PREENCHIMENTO">Em Preenchimento</option>
        </select>
        <input
          type="month"
          value={mes}
          onChange={(e) => setMes(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        />
      </div>

      {/* Tabela Imprimível */}
      <div ref={reportRef} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span className="font-semibold text-slate-900">
            Total filtrado: <strong className="font-mono">{rows.length}</strong> guia(s)
          </span>
          <span className="font-mono">Gerado em {new Date().toLocaleDateString('pt-BR')}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-4">Fluxo</th>
                <th className="py-2.5 px-4">Lote / MASP</th>
                <th className="py-2.5 px-4">Competência</th>
                <th className="py-2.5 px-4">Unidade Escolar</th>
                <th className="py-2.5 px-4">SRE</th>
                <th className="py-2.5 px-4">Registros</th>
                <th className="py-2.5 px-4">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((r) => (
                <tr key={`${r.fluxo}-${r.id}`}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{r.fluxo}</td>
                  <td className="py-2.5 px-4 font-mono">{r.lote}</td>
                  <td className="py-2.5 px-4 font-mono">{r.mes}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{r.escola_nome}</td>
                  <td className="py-2.5 px-4 text-slate-600">{r.sre_nome}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums">{r.qtd}</td>
                  <td className="py-2.5 px-4">
                    <StatusLabel status={r.status} />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Nenhum registro encontrado para os filtros aplicados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
