import { useState } from 'react';
import { Calculator } from 'lucide-react';

interface FaixaPrevidencia {
  ordem: number;
  min: number;
  max: number;
  aliquota: number;
  deducao: number;
}

const FAIXAS_INSS: FaixaPrevidencia[] = [
  { ordem: 1, min: 0, max: 1518.0, aliquota: 7.5, deducao: 0 },
  { ordem: 2, min: 1518.01, max: 2793.88, aliquota: 9.0, deducao: 22.77 },
  { ordem: 3, min: 2793.89, max: 4190.83, aliquota: 12.0, deducao: 106.59 },
  { ordem: 4, min: 4190.84, max: 8157.41, aliquota: 14.0, deducao: 190.4 },
];

const FAIXAS_RPPS_MG: FaixaPrevidencia[] = [
  { ordem: 1, min: 0, max: 1500.0, aliquota: 11.0, deducao: 0 },
  { ordem: 2, min: 1500.01, max: 3000.0, aliquota: 12.0, deducao: 15.0 },
  { ordem: 3, min: 3000.01, max: 6000.0, aliquota: 13.0, deducao: 45.0 },
  { ordem: 4, min: 6000.01, max: 999999.99, aliquota: 14.5, deducao: 135.0 },
];

function arredondarOficialSeeMg(valor: number): number {
  const inteiro = Math.floor(valor);
  const fracao = valor - inteiro;
  return fracao >= 0.5 ? inteiro + 1 : inteiro;
}

function calcularPrevidencia(salario: number, regime: 'INSS' | 'RPPS') {
  const tabela = regime === 'INSS' ? FAIXAS_INSS : FAIXAS_RPPS_MG;
  if (salario <= 0) return { desconto: 0, aliquotaEfetiva: 0, faixa: tabela[0] };
  const teto = tabela[tabela.length - 1].max;
  const base = Math.min(salario, teto);
  const faixa = tabela.find((f) => base >= f.min && base <= f.max) || tabela[tabela.length - 1];
  const desconto = Math.max(0, base * (faixa.aliquota / 100) - faixa.deducao);
  const aliquotaEfetiva = salario > 0 ? (desconto / salario) * 100 : 0;
  return { desconto, aliquotaEfetiva, faixa };
}

export function CalculadoraTaxadorPanel() {
  const [aulasMensais, setAulasMensais] = useState(80);
  const [diasTrabalhados, setDiasTrabalhados] = useState(15);

  const [salarioBruto, setSalarioBruto] = useState(3450);
  const [regime, setRegime] = useState<'INSS' | 'RPPS'>('INSS');

  const brutoProporcional = (Math.max(0, aulasMensais) / 30) * Math.max(0, Math.min(30, diasTrabalhados));
  const aulasArredondadas = arredondarOficialSeeMg(brutoProporcional);

  const prev = calcularPrevidencia(salarioBruto, regime);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
      {/* Proporcionalidade SEE-MG */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex items-center gap-2.5">
          <Calculator className="w-5 h-5 text-emerald-700" />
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
            <p className="text-2xl font-mono font-bold tabular-nums text-emerald-700 mt-1">
              {aulasArredondadas} aulas
            </p>
          </div>
        </div>
      </section>

      {/* Simulador Previdenciário */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Simulador Previdenciário
            </h2>
            <p className="text-xs text-slate-500">
              Cálculo progressivo para conferência de folha INSS / RPPS-MG.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setRegime('INSS')}
              className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                regime === 'INSS'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              INSS
            </button>
            <button
              type="button"
              onClick={() => setRegime('RPPS')}
              className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                regime === 'RPPS'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              RPPS-MG
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Remuneração Base (R$)
          </label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={salarioBruto}
            onChange={(e) => setSalarioBruto(Number(e.target.value) || 0)}
            className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
          />
        </div>

        <div className="p-5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-slate-500">Alíquota Faixa</p>
            <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-1">
              {prev.faixa.aliquota.toFixed(1)}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Alíquota Efetiva</p>
            <p className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-1">
              {prev.aliquotaEfetiva.toFixed(2)}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Desconto Estimado</p>
            <p className="text-lg font-mono font-bold tabular-nums text-emerald-700 mt-1">
              R$ {prev.desconto.toFixed(2)}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
