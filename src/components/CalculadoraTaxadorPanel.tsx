import { useEffect, useState } from 'react';
import { BookOpenCheck, Calculator, Table2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CurrencyInput, formatBRLInput } from './CurrencyInput';
import {
  arredondarAulasMagisterio,
  calcularAdicionalExigenciaCurricular,
  DEFAULT_TAXAS_GLOBAIS,
  mergeTaxasGlobais,
  TABELA_CARGA_HORARIA_MAGISTERIO_LIST,
  VALORES_REFERENCIA_SRE,
} from '../utils/magisterioCalculos';
import type { FaixaPrevidenciaria, TaxasGlobaisConfig } from '../types';

const DEFAULT_INSS: FaixaPrevidenciaria[] = [
  { faixa_ordem: 1, valor_min: 0, valor_max: 1518.0, aliquota: 7.5, parcela_deduzir: 0 },
  { faixa_ordem: 2, valor_min: 1518.01, valor_max: 2793.88, aliquota: 9.0, parcela_deduzir: 22.77 },
  { faixa_ordem: 3, valor_min: 2793.89, valor_max: 4190.83, aliquota: 12.0, parcela_deduzir: 106.59 },
  { faixa_ordem: 4, valor_min: 4190.84, valor_max: 8157.41, aliquota: 14.0, parcela_deduzir: 190.4 },
];

const DEFAULT_RPPS: FaixaPrevidenciaria[] = [
  { faixa_ordem: 1, valor_min: 0, valor_max: 1500.0, aliquota: 11.0, parcela_deduzir: 0 },
  { faixa_ordem: 2, valor_min: 1500.01, valor_max: 3000.0, aliquota: 12.0, parcela_deduzir: 15.0 },
  { faixa_ordem: 3, valor_min: 3000.01, valor_max: 6000.0, aliquota: 13.0, parcela_deduzir: 45.0 },
  { faixa_ordem: 4, valor_min: 6000.01, valor_max: 999999.99, aliquota: 14.5, parcela_deduzir: 135.0 },
];

function calcularPrevidencia(
  salario: number,
  regime: 'INSS' | 'RPPS',
  faixasInss: FaixaPrevidenciaria[],
  faixasRpps: FaixaPrevidenciaria[],
) {
  const tabela = regime === 'INSS' ? faixasInss : faixasRpps;
  if (salario <= 0 || tabela.length === 0) {
    return {
      desconto: 0,
      aliquotaEfetiva: 0,
      faixa: tabela[0] || DEFAULT_INSS[0],
    };
  }
  const teto = tabela[tabela.length - 1].valor_max;
  const base = Math.min(salario, teto);
  const faixa =
    tabela.find((f) => base >= f.valor_min && base <= f.valor_max) || tabela[tabela.length - 1];
  const desconto = Math.max(0, base * (faixa.aliquota / 100) - faixa.parcela_deduzir);
  const aliquotaEfetiva = salario > 0 ? (desconto / salario) * 100 : 0;
  return { desconto, aliquotaEfetiva, faixa };
}

export function CalculadoraTaxadorPanel() {
  const [aulasMensais, setAulasMensais] = useState(108);
  const [diasTrabalhados, setDiasTrabalhados] = useState(15);

  const [salarioBruto, setSalarioBruto] = useState(2920.79);
  const [regime, setRegime] = useState<'INSS' | 'RPPS'>('INSS');

  const [faixasInss, setFaixasInss] = useState<FaixaPrevidenciaria[]>(DEFAULT_INSS);
  const [faixasRpps, setFaixasRpps] = useState<FaixaPrevidenciaria[]>(DEFAULT_RPPS);
  const [taxasGlobais, setTaxasGlobais] = useState<TaxasGlobaisConfig>(() => ({
    ...DEFAULT_TAXAS_GLOBAIS,
    cargos: { ...VALORES_REFERENCIA_SRE },
  }));

  // Simulador AEC
  const [aecSemanais, setAecSemanais] = useState(4);
  const [aecDias, setAecDias] = useState(30);
  const [aecValorAula, setAecValorAula] = useState(27.04);

  useEffect(() => {
    apiFetch<{
      taxas: TaxasGlobaisConfig;
      inss: FaixaPrevidenciaria[];
      rpps: FaixaPrevidenciaria[];
    }>('/api/taxas-globais')
      .then((res) => {
        if (res.taxas) {
          const merged = mergeTaxasGlobais(res.taxas);
          setTaxasGlobais(merged);
          if (merged.cargos['PEBD 1A']) {
            setSalarioBruto(merged.cargos['PEBD 1A'].vencimentoIntegral);
            setAecValorAula(merged.cargos['PEBD 1A'].valorDiaAula);
          }
        }
        if (res.inss?.length) setFaixasInss(res.inss);
        if (res.rpps?.length) setFaixasRpps(res.rpps);
      })
      .catch(() => {
        // Mantém fallback padrão 2026
      });
  }, []);

  const brutoProporcional =
    (Math.max(0, aulasMensais) / 30) * Math.max(0, Math.min(30, diasTrabalhados));
  const arred = arredondarAulasMagisterio(brutoProporcional);
  const prev = calcularPrevidencia(salarioBruto, regime, faixasInss, faixasRpps);
  const aec = calcularAdicionalExigenciaCurricular(aecSemanais, aecDias, aecValorAula);

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Proporcionalidade SEE-MG */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-[#18375B]" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Proporcionalidade de Aulas (SEE-MG)
              </h2>
              <p className="text-xs text-slate-500">
                Fórmula oficial: (Aulas Mensais ÷ 30) × Dias · Fração ≥ 0,5 arredonda para cima.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Aulas Mensais (Módulo)
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={aulasMensais}
                onChange={(e) => setAulasMensais(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Dias no Mês (1 a 30)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={diasTrabalhados}
                onChange={(e) => setDiasTrabalhados(Number(e.target.value) || 0)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="p-5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 gap-6">
            <div>
              <p className="text-xs text-slate-500">Cálculo Bruto</p>
              <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
                {brutoProporcional.toFixed(2)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Resultado Oficial Taxação</p>
              <p className="text-2xl font-mono font-bold tabular-nums text-[#18375B] mt-1">
                {arred.aulasArredondadas} aulas
              </p>
            </div>
          </div>
        </section>

        {/* Simulador Previdenciário */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Simulador Previdenciário (INSS / RPPS-MG)
              </h2>
              <p className="text-xs text-slate-500">
                Sincronizado com a Central de Matrizes Globais vigentes.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-100">
              {(['INSS', 'RPPS'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setRegime(item)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    regime === item ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Remuneração Bruta (R$)
            </label>
            <CurrencyInput
              value={salarioBruto}
              onChangeValue={(val) => setSalarioBruto(val)}
              className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="p-5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-slate-500">Faixa</p>
              <p className="text-base font-mono font-bold text-slate-900 mt-1">
                {prev.faixa.faixa_ordem}ª ({prev.faixa.aliquota}%)
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Alíquota Efetiva</p>
              <p className="text-base font-mono font-bold tabular-nums text-slate-900 mt-1">
                {prev.aliquotaEfetiva.toFixed(2)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Desconto</p>
              <p className="text-base font-mono font-bold tabular-nums text-[#18375B] mt-1">
                {formatBRLInput(prev.desconto)}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Simulador de Adicional de Exigência Curricular (AEC) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <BookOpenCheck className="w-5 h-5 text-[#18375B]" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Simulador de Adicional de Exigência Curricular (AEC)
            </h2>
            <p className="text-xs text-slate-500">
              Apuração de aulas semanais AEC (11-278 a 11-290) com arredondamento proporcional de 30
              dias.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Aulas Semanais AEC
            </label>
            <input
              type="number"
              min={1}
              max={16}
              value={aecSemanais}
              onChange={(e) => setAecSemanais(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dias Trabalhados (1–30)
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={aecDias}
              onChange={(e) => setAecDias(Number(e.target.value) || 1)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Valor Aula / Dia (R$)
            </label>
            <CurrencyInput
              value={aecValorAula}
              onChangeValue={(val) => setAecValorAula(val)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Módulo Mensal</p>
            <p className="font-mono font-bold text-slate-900 text-base mt-0.5">
              {aec.aulasMensais} aulas
            </p>
          </div>
          <div>
            <p className="text-slate-500">Aulas Exatas</p>
            <p className="font-mono font-bold text-slate-900 text-base mt-0.5">
              {aec.aulasExatas.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Aulas Pagas (Arred.)</p>
            <p className="font-mono font-bold text-[#18375B] text-base mt-0.5">
              {aec.aulasPagas} aulas
            </p>
          </div>
          <div>
            <p className="text-slate-500">Valor Bruto Estimado</p>
            <p className="font-mono font-bold text-[#18375B] text-base mt-0.5">
              {formatBRLInput(aec.valorTotal)}
            </p>
          </div>
        </div>
      </section>

      {/* Tabelas Oficiais de Referência SEE-MG */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2 bg-slate-50">
            <Table2 className="w-4 h-4 text-[#18375B]" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Tabela Oficial de Carga Horária do Magistério (1 a 16 aulas)
            </h3>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/70">
                  <th className="py-2 px-4">Aulas Semanais</th>
                  <th className="py-2 px-4">Carga Semanal</th>
                  <th className="py-2 px-4">Aulas Mensais</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {TABELA_CARGA_HORARIA_MAGISTERIO_LIST.map((item) => (
                  <tr
                    key={item.aulasSemanais}
                    onClick={() => setAulasMensais(item.aulasMensais)}
                    className="hover:bg-[#EBF3FA]/50 cursor-pointer"
                    title="Clique para usar na calculadora acima"
                  >
                    <td className="py-2 px-4 font-semibold">{item.aulasSemanais}</td>
                    <td className="py-2 px-4 text-slate-600">{item.horasSemanais}</td>
                    <td className="py-2 px-4 font-bold text-[#18375B]">{item.aulasMensais}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Valores de Referência por Cargo (SRE · Vigência {taxasGlobais.anoVigencia})
            </h3>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/70">
                <th className="py-2 px-4">Cargo / Símbolo</th>
                <th className="py-2 px-4">Vencimento Integral</th>
                <th className="py-2 px-4">Valor Dia / Aula</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
              {Object.entries(taxasGlobais.cargos).map(([cargo, val]) => (
                <tr
                  key={cargo}
                  onClick={() => {
                    setSalarioBruto(val.vencimentoIntegral);
                    setAecValorAula(val.valorDiaAula);
                  }}
                  className="hover:bg-[#EBF3FA]/50 cursor-pointer"
                  title="Clique para carregar nos simuladores"
                >
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{cargo}</td>
                  <td className="py-2.5 px-4">{formatBRLInput(val.vencimentoIntegral)}</td>
                  <td className="py-2.5 px-4 text-[#18375B] font-semibold">
                    {formatBRLInput(val.valorDiaAula)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
