import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Table2,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import html2pdf from 'html2pdf.js';
import { apiFetch } from '../lib/api';
import { CurrencyInput } from './CurrencyInput';
import {
  formatVerbaComDescricao,
  lookupVerbaSisap,
} from '../utils/verbasSisapLookup';
import {
  DEFAULT_TAXAS_GLOBAIS,
  TABELA_CARGA_HORARIA_MAGISTERIO_LIST,
  VALORES_REFERENCIA_SRE,
  arredondarAulasMagisterio,
  buildGroupedServerRows,
  calcularAdicionalExigenciaCurricular,
  calcularPeriodoMesQI,
  extrairCargaHorariaMagisterioQI,
  getAulasMensaisMagisterio,
  mergeTaxasGlobais,
  resolveCargoSimbolo,
} from '../utils/magisterioCalculos';
import type {
  AuthorizedUser,
  FaixaPrevidenciaria,
  GuiaQiRecord,
  ServidorQiItem,
  TaxasGlobaisConfig,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface GuiaDeQiDocumentProps {
  guia: GuiaQiRecord;
  flowType: 'QI' | 'OCORRENCIA';
  currentUser: AuthorizedUser;
  busy?: boolean;
  onClose: () => void;
  onTramitar?: (
    guia: GuiaQiRecord,
    acao:
      | 'ENVIAR_DIRETOR'
      | 'ASSINAR_DIRETOR'
      | 'DEVOLVER_EMISSOR'
      | 'APROVAR_TAXADOR'
      | 'REPROVAR_TAXADOR',
  ) => Promise<void> | void;
  onRequestReturn?: (
    guia: GuiaQiRecord,
    acao: 'DEVOLVER_EMISSOR' | 'REPROVAR_TAXADOR',
  ) => void;
}

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(val) ? val : 0,
  );

function parseDataBrSimple(dtStr: string): { dia: number; mes: number; ano: number } | null {
  if (!dtStr || typeof dtStr !== 'string') return null;
  const brMatch = dtStr.trim().match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (brMatch) {
    return {
      dia: parseInt(brMatch[1], 10),
      mes: parseInt(brMatch[2], 10),
      ano: parseInt(brMatch[3], 10),
    };
  }
  const isoMatch = dtStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return {
      dia: parseInt(isoMatch[3], 10),
      mes: parseInt(isoMatch[2], 10),
      ano: parseInt(isoMatch[1], 10),
    };
  }
  return null;
}

function calcularDiasBase30(dtIniStr: string, dtFimStr: string): number {
  const pIni = parseDataBrSimple(dtIniStr);
  const pFim = parseDataBrSimple(dtFimStr);
  if (!pIni) return 30;
  const diaIniEfetivo = Math.min(pIni.dia, 30);
  if (!pFim) {
    return Math.max(1, Math.min(30, 30 - diaIniEfetivo + 1));
  }
  const diaFimCalculo =
    pFim.mes === pIni.mes && pFim.ano === pIni.ano ? Math.min(pFim.dia, 30) : 30;
  return Math.max(1, Math.min(30, diaFimCalculo - diaIniEfetivo + 1));
}

function calcularINSS_SRE(
  base: number,
  faixasLive?: FaixaPrevidenciaria[],
  tetoOverride?: number,
): number {
  if (base <= 0) return 0;
  const inssFaixas = (faixasLive || [])
    .slice()
    .sort((a, b) => Number(a.faixa_ordem || a.valor_min) - Number(b.faixa_ordem || b.valor_min));

  if (inssFaixas.length > 0) {
    const last = inssFaixas[inssFaixas.length - 1];
    const teto =
      tetoOverride && tetoOverride > 0
        ? tetoOverride
        : Number(last.valor_max) || DEFAULT_TAXAS_GLOBAIS.tetoInss;
    const baseClamped = Math.min(base, teto);
    const faixa =
      inssFaixas.find(
        (f) =>
          baseClamped >= Number(f.valor_min || 0) &&
          baseClamped <= Number(f.valor_max || Number.POSITIVE_INFINITY),
      ) || last;
    const rawAliq = Number(faixa.aliquota || 0);
    const aliq = rawAliq > 1 ? rawAliq / 100 : rawAliq;
    const ded = Number(faixa.parcela_deduzir || 0);
    return Math.max(0, Number((baseClamped * aliq - ded).toFixed(2)));
  }

  // Tabela oficial INSS 2026 SRE (fallback garantido)
  const clamped = tetoOverride && tetoOverride > 0 ? Math.min(base, tetoOverride) : base;
  if (clamped <= 1621.0) return Number((clamped * 0.075).toFixed(2));
  if (clamped <= 2902.84) return Number((clamped * 0.09 - 24.32).toFixed(2));
  if (clamped <= 4354.27) return Number((clamped * 0.12 - 111.4).toFixed(2));
  if (clamped <= 8475.55) return Number((clamped * 0.14 - 198.49).toFixed(2));
  return Number((8475.55 * 0.14 - 198.49).toFixed(2));
}

function DocumentLifecycleProgressBar({ status, signed }: { status?: string; signed: boolean }) {
  const isReprovada = status === 'REPROVADA';
  let activeIndex = 0;
  if (signed || status === 'APROVADA') {
    activeIndex = 3;
  } else if (status === 'AGUARDANDO_ASSINATURA') {
    activeIndex = 2;
  } else if (status === 'AGUARDANDO_TAXACAO') {
    activeIndex = 1;
  } else {
    activeIndex = 0;
  }

  const steps = [
    {
      title: isReprovada ? 'Devolvido p/ Correção' : 'Em Elaboração',
      subtitle: isReprovada ? 'Ajustar inconsistências' : 'Preenchimento na escola',
      icon: isReprovada ? (
        <AlertTriangle className="w-4 h-4 text-[#E30613]" />
      ) : (
        <FileText className="w-4 h-4" />
      ),
    },
    {
      title: 'Análise SRE',
      subtitle: 'Conferência e taxação',
      icon: <Calculator className="w-4 h-4" />,
    },
    {
      title: 'Assinatura Direção',
      subtitle: 'Validação institucional',
      icon: <ShieldCheck className="w-4 h-4" />,
    },
    {
      title: 'Homologado',
      subtitle: 'Concluído e assinado',
      icon: <CheckCircle2 className="w-4 h-4" />,
    },
  ];

  // Fluxo real deste portal: 0=Em elaboração -> 1=Assinatura Direção -> 2=Análise SRE -> 3=Homologado
  const orderedSteps = [steps[0], steps[2], steps[1], steps[3]];
  let orderedActive = 0;
  if (signed || status === 'APROVADA') orderedActive = 3;
  else if (status === 'AGUARDANDO_TAXACAO') orderedActive = 2;
  else if (status === 'AGUARDANDO_ASSINATURA') orderedActive = 1;
  else orderedActive = 0;
  void activeIndex;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 no-print">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {orderedSteps.map((step, idx) => {
          const isDone = idx < orderedActive || orderedActive === 3;
          const isCurrent = idx === orderedActive && orderedActive < 3;
          return (
            <div
              key={step.title}
              className={`flex items-center gap-3 p-2.5 rounded-lg border transition-colors ${
                isReprovada && idx === 0
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : isDone
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : isCurrent
                  ? 'border-[#18375B]/40 bg-[#EBF3FA] text-[#18375B]'
                  : 'border-slate-200 bg-slate-50 text-slate-400'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border ${
                  isReprovada && idx === 0
                    ? 'bg-red-100 border-red-300 text-[#E30613]'
                    : isDone
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : isCurrent
                    ? 'bg-[#18375B] border-[#18375B] text-white'
                    : 'bg-white border-slate-200 text-slate-400'
                }`}
              >
                {step.icon}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide truncate">
                  {step.title}
                </p>
                <p className="text-[10px] opacity-80 truncate">{step.subtitle}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function serverKey(srv: ServidorQiItem, fallbackIdx?: number): string {
  const masp = String(srv?.masp || '').trim();
  const adm = String(srv?.adm || '01').trim();
  if (masp) return `${masp}__${adm}`;
  return String(srv?.id || `SRV_${fallbackIdx ?? 0}`);
}

export function GuiaDeQiDocument({
  guia,
  flowType,
  currentUser,
  busy = false,
  onClose,
  onTramitar,
  onRequestReturn,
}: GuiaDeQiDocumentProps) {
  const docRef = useRef<HTMLDivElement | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const isTaxadorOrAdmin =
    currentUser.perfil === 'TAXADOR' || currentUser.perfil === 'ADMIN_SRE';

  const servidores = useMemo(() => guia.servidores || [], [guia.servidores]);
  const groupedRows = useMemo(() => buildGroupedServerRows(servidores), [servidores]);

  // Painel Calculadora Taxador SRE embutido (disponível para QI e OCORRÊNCIA)
  const [showCalculator, setShowCalculator] = useState<boolean>(isTaxadorOrAdmin);
  const [showCargaTableModal, setShowCargaTableModal] = useState<boolean>(false);
  const [faixasLive, setFaixasLive] = useState<FaixaPrevidenciaria[]>([]);
  const [taxasGlobais, setTaxasGlobais] = useState<TaxasGlobaisConfig>(() => ({
    ...DEFAULT_TAXAS_GLOBAIS,
    cargos: { ...VALORES_REFERENCIA_SRE },
  }));
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [activeKey, setActiveKey] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  // Estados por servidor selecionado na Calculadora
  const [calcContractType, setCalcContractType] = useState<
    Record<string, 'Administrativo' | 'Magistério'>
  >({});
  const [calcCargo, setCalcCargo] = useState<Record<string, string>>({});
  const [calcAulasSemanais, setCalcAulasSemanais] = useState<Record<string, number>>({});
  const [calcAulasMensais, setCalcAulasMensais] = useState<Record<string, number>>({});
  const [calcCargaOrigem, setCalcCargaOrigem] = useState<Record<string, string>>({});
  const [calcDiasTrabalhados, setCalcDiasTrabalhados] = useState<Record<string, number>>({});
  const [calcPeriodoBase, setCalcPeriodoBase] = useState<Record<string, string>>({});
  const [calcPeriodoOriginalQI, setCalcPeriodoOriginalQI] = useState<Record<string, string>>({});
  const [calcDataInicio, setCalcDataInicio] = useState<Record<string, string>>({});
  const [calcDataTermino, setCalcDataTermino] = useState<Record<string, string>>({});
  const [calcExplicacaoPeriodo, setCalcExplicacaoPeriodo] = useState<Record<string, string>>({});
  const [calcAdesaoIpsemg, setCalcAdesaoIpsemg] = useState<Record<string, boolean>>({});
  const [calcAdicionalExigencia, setCalcAdicionalExigencia] = useState<Record<string, boolean>>(
    {},
  );
  const [calcAulasAdicional, setCalcAulasAdicional] = useState<Record<string, number>>({});
  const [calcSegundaAdmissao, setCalcSegundaAdmissao] = useState<Record<string, boolean>>({});
  const [calcSegundaRecebido, setCalcSegundaRecebido] = useState<Record<string, number>>({});
  const [calcSegundaDescontado, setCalcSegundaDescontado] = useState<Record<string, number>>({});
  const [calcNome, setCalcNome] = useState<Record<string, string>>({});
  const [calcMasp, setCalcMasp] = useState<Record<string, string>>({});
  const [calcAdm, setCalcAdm] = useState<Record<string, string>>({});
  const [calcObservacao, setCalcObservacao] = useState<Record<string, string>>({});
  const [calcCodVerbaPrincipal, setCalcCodVerbaPrincipal] = useState<Record<string, string>>({});
  const [calcCodVerbaAec, setCalcCodVerbaAec] = useState<Record<string, string>>({});
  const [calcCodVerbaSegunda, setCalcCodVerbaSegunda] = useState<Record<string, string>>({});
  const [calcCodVerbaInss, setCalcCodVerbaInss] = useState<Record<string, string>>({});
  const [calcCodVerbaIpsemg, setCalcCodVerbaIpsemg] = useState<Record<string, string>>({});
  const [calcCodVerbaDebitoSegunda, setCalcCodVerbaDebitoSegunda] = useState<Record<string, string>>({});
  const [expandedInfoRows, setExpandedInfoRows] = useState<Record<string, boolean>>({});
  const [savingVerbas, setSavingVerbas] = useState(false);
  const [verbasFeedback, setVerbasFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Carrega taxas globais anuais e faixas INSS do banco (fallback automático para 2026)
  useEffect(() => {
    if (!isTaxadorOrAdmin) return;
    apiFetch<{
      taxas: TaxasGlobaisConfig;
      inss: FaixaPrevidenciaria[];
      rpps: FaixaPrevidenciaria[];
    }>('/api/taxas-globais')
      .then((res) => {
        if (res.taxas) {
          setTaxasGlobais(mergeTaxasGlobais(res.taxas));
        }
        if (Array.isArray(res.inss) && res.inss.length > 0) {
          setFaixasLive(res.inss);
        }
      })
      .catch(() => {
        // usa tabela oficial fallback
      });
  }, [isTaxadorOrAdmin]);

  const initServerCalc = (srv: ServidorQiItem, key: string, forceReset = false) => {
    if (!forceReset && calcContractType[key]) return;
    const info = calcularPeriodoMesQI(srv);
    const ch = extrairCargaHorariaMagisterioQI(srv);
    const cargoStr = resolveCargoSimbolo(srv).toUpperCase();
    const isMag =
      cargoStr.includes('PEB') || cargoStr.includes('PROF') || cargoStr.includes('DOCENTE');

    setCalcContractType((p) => ({ ...p, [key]: isMag ? 'Magistério' : 'Administrativo' }));
    setCalcCargo((p) => ({
      ...p,
      [key]: isMag
        ? cargoStr.includes('PEBS')
          ? 'PEBS 1A'
          : 'PEBD 1A'
        : cargoStr.includes('ATB')
        ? 'ATB 1A'
        : cargoStr.includes('AEB')
        ? 'AEB D1'
        : cargoStr.includes('EEB')
        ? 'EEB D1'
        : 'ASB 1A',
    }));
    setCalcAulasSemanais((p) => ({ ...p, [key]: ch.aulasSemanais }));
    setCalcAulasMensais((p) => ({ ...p, [key]: ch.aulasMensais }));
    setCalcCargaOrigem((p) => ({ ...p, [key]: ch.origemTexto }));
    setCalcDiasTrabalhados((p) => ({ ...p, [key]: info.diasTrabalhados }));
    setCalcPeriodoBase((p) => ({ ...p, [key]: info.periodoBaseFormatado }));
    setCalcPeriodoOriginalQI((p) => ({ ...p, [key]: info.periodoOriginalFormatado }));
    setCalcDataInicio((p) => ({ ...p, [key]: info.periodoBaseInicio }));
    setCalcDataTermino((p) => ({ ...p, [key]: info.periodoBaseTermino }));
    setCalcExplicacaoPeriodo((p) => ({ ...p, [key]: info.explicacao }));
    setCalcAdesaoIpsemg((p) => ({ ...p, [key]: forceReset ? false : p[key] ?? false }));
    setCalcAdicionalExigencia((p) => ({
      ...p,
      [key]: forceReset ? ch.aecAulas > 0 : p[key] ?? ch.aecAulas > 0,
    }));
    setCalcAulasAdicional((p) => ({ ...p, [key]: forceReset ? ch.aecAulas : p[key] ?? ch.aecAulas }));
    setCalcSegundaAdmissao((p) => ({ ...p, [key]: forceReset ? false : p[key] ?? false }));
    setCalcSegundaRecebido((p) => ({ ...p, [key]: forceReset ? 0 : p[key] ?? 0 }));
    setCalcSegundaDescontado((p) => ({ ...p, [key]: forceReset ? 0 : p[key] ?? 0 }));
    setCalcNome((p) => ({ ...p, [key]: srv.nome || '' }));
    setCalcMasp((p) => ({ ...p, [key]: srv.masp || '' }));
    setCalcAdm((p) => ({ ...p, [key]: srv.adm || '01' }));
    setCalcObservacao((p) => ({ ...p, [key]: forceReset ? '' : p[key] ?? '' }));
    setCalcCodVerbaPrincipal((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.contratoPrincipal ?? '',
    }));
    setCalcCodVerbaAec((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.aec ?? '',
    }));
    setCalcCodVerbaSegunda((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.segundaAdmissao ?? '',
    }));
    setCalcCodVerbaInss((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.inss ?? '',
    }));
    setCalcCodVerbaIpsemg((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.ipsemg ?? '',
    }));
    setCalcCodVerbaDebitoSegunda((p) => ({
      ...p,
      [key]: forceReset ? '' : p[key] ?? srv.codigos_verba?.debitoSegundaAdmissao ?? '',
    }));
  };

  const handleToggleServerForCalc = (srv: ServidorQiItem) => {
    if (!isTaxadorOrAdmin) return;
    const key = serverKey(srv);
    initServerCalc(srv, key, false);
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        setActiveKey(key);
        return prev;
      }
      return [...prev, key];
    });
    setActiveKey(key);
    setShowCalculator(true);
  };

  const handleRemoveServerFromCalc = (key: string) => {
    setSelectedKeys((prev) => {
      const next = prev.filter((k) => k !== key);
      if (activeKey === key) setActiveKey(next[0] || '');
      return next;
    });
  };

  const computeServerMetrics = (srv: ServidorQiItem, key: string) => {
    const contractType = calcContractType[key] || 'Administrativo';
    const cargo = calcCargo[key] || (contractType === 'Magistério' ? 'PEBD 1A' : 'ASB 1A');
    const aulasSemanais = calcAulasSemanais[key] ?? (contractType === 'Magistério' ? 16 : 0);
    const aulasMensais = calcAulasMensais[key] ?? (contractType === 'Magistério' ? 108 : 0);
    const diasTrabalhados = calcDiasTrabalhados[key] ?? 30;
    const adesaoIpsemg = calcAdesaoIpsemg[key] ?? false;
    const adicionalExigencia = calcAdicionalExigencia[key] ?? false;
    const aulasAdicionais = calcAulasAdicional[key] ?? 0;
    const segundaAdmissao = calcSegundaAdmissao[key] ?? false;
    const segundaRecebido = calcSegundaRecebido[key] ?? 0;
    const segundaDescontado = calcSegundaDescontado[key] ?? 0;

    const cargoRef = taxasGlobais.cargos[cargo] ||
      VALORES_REFERENCIA_SRE[cargo] || {
        vencimentoIntegral: 0,
        valorDiaAula: 0,
      };

    let valorContratoPrincipal = 0;
    let aulasPagasNoPeriodo = 0;
    let aulasInfoMagisterio = {
      aulasExatas: 0,
      aulasArredondadas: 0,
      fracao: 0,
      arredondouParaCima: false,
      houveArredondamento: false,
    };

    if (contractType === 'Administrativo') {
      valorContratoPrincipal =
        diasTrabalhados === 30
          ? cargoRef.vencimentoIntegral
          : Number((diasTrabalhados * cargoRef.valorDiaAula).toFixed(2));
    } else if (diasTrabalhados === 30) {
      aulasPagasNoPeriodo = aulasMensais;
      aulasInfoMagisterio = {
        aulasExatas: aulasMensais,
        aulasArredondadas: aulasMensais,
        fracao: 0,
        arredondouParaCima: false,
        houveArredondamento: false,
      };
      valorContratoPrincipal =
        aulasSemanais === 16
          ? cargoRef.vencimentoIntegral
          : Number((aulasMensais * cargoRef.valorDiaAula).toFixed(2));
    } else {
      const calcBruto = (aulasMensais / 30) * diasTrabalhados;
      const resArred = arredondarAulasMagisterio(calcBruto);
      aulasPagasNoPeriodo = resArred.aulasArredondadas;
      aulasInfoMagisterio = {
        ...resArred,
        houveArredondamento:
          resArred.aulasArredondadas !== Number(resArred.aulasExatas.toFixed(2)),
      };
      valorContratoPrincipal = Number((aulasPagasNoPeriodo * cargoRef.valorDiaAula).toFixed(2));
    }

    const infoAEC = calcularAdicionalExigenciaCurricular(
      adicionalExigencia ? aulasAdicionais : 0,
      diasTrabalhados,
      cargoRef.valorDiaAula,
    );
    const valorAdicionalCurricular = infoAEC.valorTotal;
    const valorSegundaAdmissao = segundaAdmissao ? segundaRecebido : 0;
    const totalCreditos = Number(
      (valorContratoPrincipal + valorAdicionalCurricular + valorSegundaAdmissao).toFixed(2),
    );

    const ipsemgAliq = Number(taxasGlobais.aliquotaIpsemg) || 0;
    const descontoINSS = calcularINSS_SRE(totalCreditos, faixasLive, taxasGlobais.tetoInss);
    const descontoIpsemg = adesaoIpsemg
      ? Number((totalCreditos * (ipsemgAliq / 100)).toFixed(2))
      : 0;
    const debitoSegundaAdmissao = segundaAdmissao ? segundaDescontado : 0;
    const totalDebitos = Number(
      (descontoINSS + descontoIpsemg + debitoSegundaAdmissao).toFixed(2),
    );
    const valorLiquido = Number(Math.max(0, totalCreditos - totalDebitos).toFixed(2));

    return {
      contractType,
      cargo,
      cargoRef,
      aulasSemanais,
      aulasMensais,
      cargaHorariaOrigem: calcCargaOrigem[key] || '',
      diasTrabalhados,
      periodoBase: calcPeriodoBase[key] || '01/08/2026 a 30/08/2026',
      periodoOriginalQI: calcPeriodoOriginalQI[key] || '',
      dataInicioBase: calcDataInicio[key] || '01/08/2026',
      dataTerminoBase: calcDataTermino[key] || '30/08/2026',
      explicacaoPeriodo: calcExplicacaoPeriodo[key] || '',
      adesaoIpsemg,
      adicionalExigencia,
      aulasAdicionais,
      segundaAdmissao,
      segundaRecebido,
      segundaDescontado,
      nomeRecibo: calcNome[key] ?? srv.nome ?? '',
      maspRecibo: calcMasp[key] ?? srv.masp ?? '',
      admRecibo: calcAdm[key] ?? srv.adm ?? '01',
      observacaoRecibo: calcObservacao[key] ?? '',
      valorContratoPrincipal,
      aulasPagasNoPeriodo,
      aulasInfoMagisterio,
      infoAEC,
      valorAdicionalCurricular,
      valorSegundaAdmissao,
      totalCreditos,
      descontoINSS,
      descontoIpsemg,
      debitoSegundaAdmissao,
      totalDebitos,
      valorLiquido,
      codVerbaPrincipal: (
        calcCodVerbaPrincipal[key] ?? srv.codigos_verba?.contratoPrincipal ?? ''
      ).trim(),
      codVerbaAec: (calcCodVerbaAec[key] ?? srv.codigos_verba?.aec ?? '').trim(),
      codVerbaSegunda: (
        calcCodVerbaSegunda[key] ?? srv.codigos_verba?.segundaAdmissao ?? ''
      ).trim(),
      codVerbaInss: (calcCodVerbaInss[key] ?? srv.codigos_verba?.inss ?? '').trim(),
      codVerbaIpsemg: (calcCodVerbaIpsemg[key] ?? srv.codigos_verba?.ipsemg ?? '').trim(),
      codVerbaDebitoSegunda: (
        calcCodVerbaDebitoSegunda[key] ?? srv.codigos_verba?.debitoSegundaAdmissao ?? ''
      ).trim(),
    };
  };

  const handleSaveCodigosVerba = async () => {
    setSavingVerbas(true);
    setVerbasFeedback(null);
    try {
      const codigosPorServidor: Record<
        string,
        {
          contratoPrincipal?: string;
          aec?: string;
          segundaAdmissao?: string;
          inss?: string;
          ipsemg?: string;
          debitoSegundaAdmissao?: string;
        }
      > = {};
      servidores.forEach((srv, idx) => {
        const key = serverKey(srv, idx);
        const cp = (calcCodVerbaPrincipal[key] ?? srv.codigos_verba?.contratoPrincipal ?? '').trim();
        const aec = (calcCodVerbaAec[key] ?? srv.codigos_verba?.aec ?? '').trim();
        const seg = (calcCodVerbaSegunda[key] ?? srv.codigos_verba?.segundaAdmissao ?? '').trim();
        const inss = (calcCodVerbaInss[key] ?? srv.codigos_verba?.inss ?? '').trim();
        const ipsemg = (calcCodVerbaIpsemg[key] ?? srv.codigos_verba?.ipsemg ?? '').trim();
        const debSeg = (
          calcCodVerbaDebitoSegunda[key] ?? srv.codigos_verba?.debitoSegundaAdmissao ?? ''
        ).trim();
        codigosPorServidor[srv.id || key] = {
          ...(cp ? { contratoPrincipal: cp } : {}),
          ...(aec ? { aec } : {}),
          ...(seg ? { segundaAdmissao: seg } : {}),
          ...(inss ? { inss } : {}),
          ...(ipsemg ? { ipsemg } : {}),
          ...(debSeg ? { debitoSegundaAdmissao: debSeg } : {}),
        };
        codigosPorServidor[`${(srv.masp || '').trim()}-${(srv.adm || '01').trim()}`] =
          codigosPorServidor[srv.id || key];
        codigosPorServidor[`idx-${idx}`] = codigosPorServidor[srv.id || key];
      });
      await apiFetch(`/api/guias-${tipoSlug}/${guia.id}/codigos-verba`, {
        method: 'PATCH',
        body: JSON.stringify({ codigosPorServidor }),
      });
      setVerbasFeedback({ type: 'success', text: 'Códigos das verbas salvos na guia.' });
    } catch (err: unknown) {
      setVerbasFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar códigos das verbas.',
      });
    } finally {
      setSavingVerbas(false);
    }
  };

  const selectedServersEntries = useMemo(() => {
    return selectedKeys
      .map((k) => {
        const srv = servidores.find((s, i) => serverKey(s, i) === k);
        return srv ? { key: k, srv } : null;
      })
      .filter((x): x is { key: string; srv: ServidorQiItem } => Boolean(x));
  }, [selectedKeys, servidores]);

  const tipoSlug = flowType === 'OCORRENCIA' ? 'ocorrencia' : 'qi';
  const conferenceUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?conferencia=${tipoSlug}:${guia.id}`
      : `/?conferencia=${tipoSlug}:${guia.id}`;

  useEffect(() => {
    let mounted = true;
    QRCode.toDataURL(conferenceUrl, {
      width: 140,
      margin: 1,
      color: { dark: '#18375B', light: '#ffffff' },
    })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {
        if (mounted) setQrDataUrl('');
      });
    return () => {
      mounted = false;
    };
  }, [conferenceUrl]);

  const handleExportPdf = async () => {
    if (!docRef.current) return;
    setExportingPdf(true);
    try {
      // Aguarda renderização para exibir informações adicionais ocultas no PDF
      await new Promise((resolve) => setTimeout(resolve, 90));
      const filename = `${flowType}_${guia.numero_lote}_${guia.mes_referencia}.pdf`.replace(
        /[^a-zA-Z0-9._-]/g,
        '_',
      );
      await html2pdf()
        .set({
          margin: 8,
          filename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
        })
        .from(docRef.current)
        .save();
    } finally {
      setExportingPdf(false);
    }
  };

  const canSendDirector =
    ['SECRETARIO', 'DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
    ['EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status);
  const canDirectorSign =
    ['DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
    ['AGUARDANDO_ASSINATURA', 'EM_PREENCHIMENTO', 'REPROVADA'].includes(guia.status);
  const canDirectorReturn =
    ['DIRETOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
    guia.status === 'AGUARDANDO_ASSINATURA';
  const canTaxadorAct =
    ['TAXADOR', 'ADMIN_SRE'].includes(currentUser.perfil) &&
    guia.status === 'AGUARDANDO_TAXACAO';

  const activeEntry =
    selectedServersEntries.find((e) => e.key === activeKey) || selectedServersEntries[0] || null;

  const activeCalc = activeEntry ? computeServerMetrics(activeEntry.srv, activeEntry.key) : null;

  const totalConsolidado = useMemo(() => {
    if (selectedServersEntries.length < 2) return null;
    let totalCred = 0;
    let totalDeb = 0;
    let totalLiq = 0;
    for (const item of selectedServersEntries) {
      const c = computeServerMetrics(item.srv, item.key);
      totalCred += c.totalCreditos;
      totalDeb += c.totalDebitos;
      totalLiq += c.valorLiquido;
    }
    return { totalCred, totalDeb, totalLiq };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedServersEntries,
    calcContractType,
    calcCargo,
    calcAulasSemanais,
    calcAulasMensais,
    calcDiasTrabalhados,
    calcAdesaoIpsemg,
    calcAdicionalExigencia,
    calcAulasAdicional,
    calcSegundaAdmissao,
    calcSegundaRecebido,
    calcSegundaDescontado,
    faixasLive,
  ]);

  return (
    <div className="fixed inset-0 z-50 bg-[#0F172A]/75 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div
        className={`bg-white border border-slate-300 rounded-2xl w-full ${
          showCalculator && isTaxadorOrAdmin ? 'max-w-[1440px]' : 'max-w-6xl'
        } max-h-[95vh] flex flex-col overflow-hidden shadow-2xl transition-all`}
      >
        {/* Barra Superior Institucional MG */}
        <div className="relative px-5 py-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-[#E30613]" />
          <div className="flex items-center gap-3 min-w-0 pt-0.5">
            <div className="bg-[#18375B] text-white p-2 rounded-lg shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 truncate uppercase tracking-tight">
                {flowType === 'OCORRENCIA'
                  ? 'Espelho Oficial — Guia de Ocorrência'
                  : 'Espelho Oficial — Guia de QI (Quadro Informativo)'}
              </h3>
              <p className="text-[11px] font-mono text-slate-500">
                Lote {guia.numero_lote} · Ref. {guia.mes_referencia} · {guia.escola_nome || '—'}
              </p>
            </div>
            <StatusLabel status={guia.status} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isTaxadorOrAdmin && (
              <button
                type="button"
                onClick={() => setShowCalculator((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer whitespace-nowrap transition-colors ${
                  showCalculator
                    ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                    : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" />
                Calculadora Taxador SRE
              </button>
            )}

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'Gerando...' : 'Baixar PDF'}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>

            {onTramitar && canSendDirector && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onTramitar(guia, 'ENVIAR_DIRETOR')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#18375B] hover:bg-[#2A527A] text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Enviar ao Diretor
              </button>
            )}

            {onTramitar && canDirectorSign && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onTramitar(guia, 'ASSINAR_DIRETOR')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#137333] hover:bg-emerald-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Assinar e Enviar à SRE
              </button>
            )}

            {onRequestReturn && canDirectorReturn && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onRequestReturn(guia, 'DEVOLVER_EMISSOR')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-red-300 text-[#E30613] bg-white hover:bg-red-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Devolver ao Emissor
              </button>
            )}

            {onTramitar && canTaxadorAct && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onTramitar(guia, 'APROVAR_TAXADOR')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#137333] hover:bg-emerald-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Homologar na SRE
                </button>
                {onRequestReturn && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRequestReturn(guia, 'REPROVAR_TAXADOR')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-red-300 text-[#E30613] bg-white hover:bg-red-50 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Devolver à Escola
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Conteúdo Principal Split: Documento Oficial + Calculadora Taxador SRE */}
        <div className="flex-1 overflow-hidden flex flex-col lg:flex-row bg-[#F4F6F9]">
          {/* Lado Esquerdo: Espelho Oficial do Documento */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            <DocumentLifecycleProgressBar
              status={guia.status}
              signed={guia.status === 'APROVADA' || Boolean(guia.homologacao_taxador)}
            />

            {isTaxadorOrAdmin && showCalculator && servidores.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-2 no-print">
                <span>
                  <strong>Dica de Taxação:</strong> Clique em qualquer linha de servidor na tabela
                  abaixo para abrir o cálculo individual na <strong>Calculadora Taxador SRE</strong>{' '}
                  ao lado.
                </span>
                <span className="font-mono font-bold bg-amber-200/70 px-2 py-0.5 rounded text-[10px] shrink-0">
                  {selectedKeys.length} selecionado(s)
                </span>
              </div>
            )}

            <div
              ref={docRef}
              className="printable-document bg-white border-2 border-black p-5 sm:p-7 max-w-[1060px] mx-auto space-y-5 text-slate-900 shadow-sm"
            >
              {/* Cabeçalho Oficial SEE-MG */}
              <div className="flex flex-col sm:flex-row justify-between gap-4 border-b-2 border-black pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2.5 h-2.5 bg-[#E30613]" />
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#18375B]">
                      Governo de Minas Gerais · Secretaria de Estado de Educação (SEE-MG)
                    </p>
                  </div>
                  <h1 className="font-display text-lg sm:text-xl font-black uppercase text-slate-900">
                    {flowType === 'OCORRENCIA'
                      ? 'Guia de Ocorrência Funcional (SISAP / SRE)'
                      : 'Quadro Informativo de Pessoal — Guia de QI'}
                  </h1>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 pt-2 text-xs">
                    <p>
                      <span className="font-semibold text-slate-600">Unidade Escolar:</span>{' '}
                      <span className="font-bold">{guia.escola_nome || '—'}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-600">Código INEP:</span>{' '}
                      <span className="font-mono font-bold">{guia.escola_codigo || '—'}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-600">Município / SRE:</span>{' '}
                      <span>
                        {guia.escola_municipio || '—'} · {guia.sre_nome || '—'}
                      </span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-600">Competência / Lote:</span>{' '}
                      <span className="font-mono font-bold">
                        {guia.mes_referencia} · {guia.numero_lote}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-start sm:self-center border border-slate-300 rounded p-2 bg-slate-50">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="QR Code de Autenticidade"
                      className="w-20 h-20 object-contain"
                    />
                  ) : (
                    <QrCode className="w-16 h-16 text-slate-400" />
                  )}
                  <div className="text-[10px] text-slate-600 max-w-[130px] leading-tight space-y-1">
                    <p className="font-bold text-[#18375B] uppercase">Conferência Pública</p>
                    <p>Leia o QR Code para validar as assinaturas eletrônicas deste documento.</p>
                    <p className="font-mono text-[9px] text-slate-500 break-all">
                      ID: {guia.id.slice(0, 12)}
                    </p>
                  </div>
                </div>
              </div>

              {guia.motivo_devolucao && (
                <div className="p-3 border border-red-300 bg-red-50 text-xs text-red-900 rounded">
                  <span className="font-bold uppercase">Devolução / Motivo de Correção: </span>
                  {guia.motivo_devolucao}
                </div>
              )}

              {/* Tabela Oficial Campos 01 a 05 */}
              <div className="overflow-x-auto border-2 border-black">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#18375B] text-white text-[10.5px] uppercase tracking-wider">
                      <th className="border-r border-white/20 px-2.5 py-2.5 text-left font-bold">
                        01 · MASP / Adm
                      </th>
                      <th className="border-r border-white/20 px-2.5 py-2.5 text-left font-bold">
                        02 · Nome do Servidor / Cargo
                      </th>
                      <th className="border-r border-white/20 px-2 py-2.5 text-center font-bold">
                        03 · Sit. Ex.
                      </th>
                      <th className="border-r border-white/20 px-2 py-2.5 text-center font-bold">
                        04 · Sit. Af.
                      </th>
                      <th className="px-2.5 py-2.5 text-left font-bold">
                        <div className="flex items-center justify-between gap-2">
                          <span>05 · Informações Adicionais / Atribuição / Afastamentos</span>
                          {groupedRows.some((r) => !r.isAfastamentoRow && Boolean(r.infoAdicional)) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const targetRows = groupedRows.filter(
                                  (r) => !r.isAfastamentoRow && Boolean(r.infoAdicional),
                                );
                                const allOpen = targetRows.every((r) => expandedInfoRows[r.rowKey]);
                                const next: Record<string, boolean> = {};
                                targetRows.forEach((r) => {
                                  next[r.rowKey] = !allOpen;
                                });
                                setExpandedInfoRows(next);
                              }}
                              className="no-print inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[9.5px] font-semibold uppercase tracking-wide text-white cursor-pointer shrink-0"
                            >
                              {groupedRows
                                .filter((r) => !r.isAfastamentoRow && Boolean(r.infoAdicional))
                                .every((r) => expandedInfoRows[r.rowKey]) ? (
                                <>
                                  <EyeOff className="w-3 h-3" /> Ocultar todas
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" /> Exibir todas
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedRows.map((row) => {
                      const sKey = serverKey(row.rawSrv);
                      const isSelected = selectedKeys.includes(sKey);
                      const isActive = activeKey === sKey;
                      return (
                        <tr
                          key={row.rowKey}
                          onClick={() => {
                            if (isTaxadorOrAdmin) handleToggleServerForCalc(row.rawSrv);
                          }}
                          className={`border-b border-slate-300 align-top transition-colors ${
                            isTaxadorOrAdmin ? 'cursor-pointer hover:bg-amber-50/70' : ''
                          } ${
                            isActive && showCalculator
                              ? 'bg-amber-100/70'
                              : isSelected && showCalculator
                              ? 'bg-blue-50/60'
                              : row.isAfastamentoRow
                              ? 'bg-amber-50/30'
                              : ''
                          }`}
                        >
                          {row.isFirstInGroup && (
                            <>
                              <td
                                rowSpan={row.groupTotalRows}
                                className="border-r border-slate-300 px-2.5 py-2.5 font-mono whitespace-nowrap"
                              >
                                <div className="flex items-center gap-1.5">
                                  {isTaxadorOrAdmin && (
                                    <span
                                      className={`w-2 h-2 rounded-full no-print shrink-0 ${
                                        isActive
                                          ? 'bg-amber-600'
                                          : isSelected
                                          ? 'bg-[#18375B]'
                                          : 'bg-slate-300'
                                      }`}
                                    />
                                  )}
                                  <span className="font-bold text-slate-900">
                                    {row.masp || '—'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 pl-3.5">
                                  Adm: {row.adm || '01'}
                                </div>
                              </td>
                              <td
                                rowSpan={row.groupTotalRows}
                                className="border-r border-slate-300 px-2.5 py-2.5"
                              >
                                <div className="font-bold text-slate-900 uppercase">
                                  {row.nome || '—'}
                                </div>
                                <div className="text-[11px] font-mono text-[#18375B] font-semibold mt-0.5">
                                  {row.cargo}
                                </div>
                                {isTaxadorOrAdmin && (
                                  <span className="inline-flex items-center gap-0.5 mt-1 text-[9.5px] font-bold text-amber-800 no-print">
                                    <Calculator className="w-2.5 h-2.5" />
                                    {isSelected ? 'Na Calculadora' : 'Calcular'}
                                  </span>
                                )}
                              </td>
                            </>
                          )}
                          <td className="border-r border-slate-300 px-2 py-2 text-center font-mono">
                            {row.isAfastamentoRow ? (
                              <span className="text-[9.5px] font-bold text-amber-800 uppercase">
                                SUB
                              </span>
                            ) : (
                              row.cod_sit_ex || '-'
                            )}
                          </td>
                          <td
                            className={`border-r border-slate-300 px-2 py-2 text-center font-mono ${
                              row.isAfastamentoRow ? 'font-bold text-amber-900' : ''
                            }`}
                          >
                            {row.cod_sit_af || '-'}
                          </td>
                          <td className="px-2.5 py-2 whitespace-pre-line font-mono text-[11px] leading-relaxed text-slate-800">
                            {row.isAfastamentoRow ? (
                              <div className="space-y-0.5 text-amber-950">
                                <span className="font-bold">
                                  Afastamento {row.afSeq}: {row.startFormatted} a{' '}
                                  {row.endFormatted}
                                </span>
                                <span className="block text-[10.5px] text-slate-700">
                                  Motivo: {row.motivoText || 'Não informado'}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                {Boolean(row.infoAdicional) && (() => {
                                  const isInfoOpen = Boolean(expandedInfoRows[row.rowKey]) || exportingPdf;
                                  return (
                                    <div>
                                      {!exportingPdf && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedInfoRows((prev) => ({
                                              ...prev,
                                              [row.rowKey]: !prev[row.rowKey],
                                            }));
                                          }}
                                          className="no-print inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[10px] font-sans font-semibold text-slate-700 cursor-pointer transition-colors"
                                        >
                                          {expandedInfoRows[row.rowKey] ? (
                                            <>
                                              <EyeOff className="w-3 h-3 text-slate-500" />
                                              Ocultar detalhes
                                            </>
                                          ) : (
                                            <>
                                              <Eye className="w-3 h-3 text-[#18375B]" />
                                              Exibir detalhes
                                            </>
                                          )}
                                        </button>
                                      )}
                                      <div
                                        className={`${
                                          isInfoOpen ? 'block mt-1' : 'hidden print:block'
                                        }`}
                                      >
                                        {row.infoAdicional}
                                      </div>
                                    </div>
                                  );
                                })()}
                                {(() => {
                                  const rawSrv = row.rawSrv as ServidorQiItem | undefined;
                                  const k = rawSrv ? serverKey(rawSrv) : '';
                                  const hasCalc = Boolean(isSelected && rawSrv && k);
                                  const metrics = hasCalc ? computeServerMetrics(rawSrv!, k) : null;

                                  const cp = (
                                    (k ? calcCodVerbaPrincipal[k] : undefined) ??
                                    rawSrv?.codigos_verba?.contratoPrincipal ??
                                    ''
                                  ).trim();
                                  const aec = (
                                    (k ? calcCodVerbaAec[k] : undefined) ??
                                    rawSrv?.codigos_verba?.aec ??
                                    ''
                                  ).trim();
                                  const seg = (
                                    (k ? calcCodVerbaSegunda[k] : undefined) ??
                                    rawSrv?.codigos_verba?.segundaAdmissao ??
                                    ''
                                  ).trim();
                                  const inss = (
                                    (k ? calcCodVerbaInss[k] : undefined) ??
                                    rawSrv?.codigos_verba?.inss ??
                                    ''
                                  ).trim();
                                  const ipsemg = (
                                    (k ? calcCodVerbaIpsemg[k] : undefined) ??
                                    rawSrv?.codigos_verba?.ipsemg ??
                                    ''
                                  ).trim();
                                  const debSeg = (
                                    (k ? calcCodVerbaDebitoSegunda[k] : undefined) ??
                                    rawSrv?.codigos_verba?.debitoSegundaAdmissao ??
                                    ''
                                  ).trim();

                                  const rawItems: Array<{
                                    key: string;
                                    label: string;
                                    code: string;
                                    kind: 'credit' | 'debit';
                                    valor?: number;
                                  }> = [
                                    {
                                      key: 'cp',
                                      label: 'Contrato Principal',
                                      code: cp,
                                      kind: 'credit',
                                      valor: metrics?.valorContratoPrincipal,
                                    },
                                    {
                                      key: 'aec',
                                      label: 'Adicional Exigência (AEC)',
                                      code: aec,
                                      kind: 'credit',
                                      valor: metrics?.valorAdicionalCurricular,
                                    },
                                    {
                                      key: 'seg',
                                      label: '2ª Admissão',
                                      code: seg,
                                      kind: 'credit',
                                      valor: metrics?.valorSegundaAdmissao,
                                    },
                                    {
                                      key: 'inss',
                                      label: 'INSS (Progressivo)',
                                      code: inss,
                                      kind: 'debit',
                                      valor: metrics?.descontoINSS,
                                    },
                                    {
                                      key: 'ipsemg',
                                      label: `IPSEMG (${Number(taxasGlobais.aliquotaIpsemg)
                                        .toFixed(1)
                                        .replace('.', ',')}%)`,
                                      code: ipsemg,
                                      kind: 'debit',
                                      valor: metrics?.descontoIpsemg,
                                    },
                                    {
                                      key: 'debSeg',
                                      label: 'Débito 2ª Admissão',
                                      code: debSeg,
                                      kind: 'debit',
                                      valor: metrics?.debitoSegundaAdmissao,
                                    },
                                  ];

                                  const entries = rawItems
                                    .filter((e) => Boolean(e.code) || (metrics && (e.valor ?? 0) > 0))
                                    .map((e) => ({
                                      ...e,
                                      info: e.code ? lookupVerbaSisap(e.code) : null,
                                    }));

                                  if (entries.length === 0 && !metrics) return null;

                                  const hasMismatch = entries.some(
                                    (e) =>
                                      (e.kind === 'credit' && e.info?.tipo === 'DESCONTO') ||
                                      (e.kind === 'debit' && e.info?.tipo === 'VANTAGEM'),
                                  );

                                  return (
                                    <div
                                      className={`text-[9.5px] font-mono tabular-nums px-2 py-1.5 rounded border space-y-0.5 ${
                                        hasMismatch
                                          ? 'bg-red-50/80 border-red-300'
                                          : 'bg-white/95 border-slate-300'
                                      }`}
                                    >
                                      {entries.map((e) => {
                                        const isMismatch =
                                          (e.kind === 'credit' && e.info?.tipo === 'DESCONTO') ||
                                          (e.kind === 'debit' && e.info?.tipo === 'VANTAGEM');
                                        const colorClass =
                                          e.kind === 'credit'
                                            ? 'text-emerald-800'
                                            : 'text-red-700';
                                        return (
                                          <div
                                            key={e.key}
                                            className={`flex items-start justify-between gap-2 leading-snug ${colorClass}`}
                                          >
                                            <div className="min-w-0 break-words">
                                              {e.code ? (
                                                <>
                                                  <span className="font-bold">[{e.code}]</span>{' '}
                                                  <span>{e.info ? e.info.descricao : e.label}</span>
                                                </>
                                              ) : (
                                                <span>{e.label}</span>
                                              )}
                                              {isMismatch && e.info && (
                                                <span className="ml-1 font-sans font-bold uppercase text-[8px] text-red-700">
                                                  ({e.info.tipo})
                                                </span>
                                              )}
                                            </div>
                                            {e.valor !== undefined && (
                                              <span className="font-bold shrink-0 whitespace-nowrap">
                                                {e.kind === 'debit' ? '- ' : '+ '}
                                                {formatCurrency(e.valor)}
                                              </span>
                                            )}
                                          </div>
                                        );
                                      })}

                                      {metrics && (
                                        <div className="border-t border-dashed border-slate-300 pt-1 mt-1 space-y-0.5">
                                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[9px]">
                                            <span className="text-emerald-800 font-semibold">
                                              Créditos: {formatCurrency(metrics.totalCreditos)}
                                            </span>
                                            <span className="text-red-700 font-semibold">
                                              Débitos: {formatCurrency(metrics.totalDebitos)}
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-emerald-950">
                                            <span>TOTAL LÍQUIDO:</span>
                                            <span className="whitespace-nowrap">
                                              {formatCurrency(metrics.valorLiquido)}
                                            </span>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {groupedRows.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          Nenhum servidor lançado nesta guia.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {guia.observacoes && (
                <div className="text-xs border-t border-slate-200 pt-3">
                  <span className="font-bold text-slate-800">Observações Gerais: </span>
                  <span className="text-slate-600">{guia.observacoes}</span>
                </div>
              )}

              {/* Assinaturas Eletrônicas */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t-2 border-black text-xs">
                <div className="border border-slate-300 p-3 bg-slate-50 space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#18375B]">
                    1 · Emissor Escolar
                  </p>
                  {guia.signature_emissor ? (
                    <>
                      <p className="font-bold text-slate-900">{guia.signature_emissor.nome}</p>
                      <p className="font-mono text-[11px] text-slate-600">
                        MASP: {guia.signature_emissor.masp}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {guia.signature_emissor.signed_at
                          ? new Date(guia.signature_emissor.signed_at).toLocaleString('pt-BR')
                          : '—'}
                      </p>
                      <p className="font-mono text-[9.5px] text-emerald-700 truncate">
                        SHA-256: {guia.signature_emissor.hash}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-400 italic pt-1">Aguardando envio pelo emissor.</p>
                  )}
                </div>

                <div className="border border-slate-300 p-3 bg-slate-50 space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#18375B]">
                    2 · Direção Escolar
                  </p>
                  {guia.signature_diretor ? (
                    <>
                      <p className="font-bold text-slate-900">{guia.signature_diretor.nome}</p>
                      <p className="font-mono text-[11px] text-slate-600">
                        MASP: {guia.signature_diretor.masp}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {guia.signature_diretor.signed_at
                          ? new Date(guia.signature_diretor.signed_at).toLocaleString('pt-BR')
                          : '—'}
                      </p>
                      <p className="font-mono text-[9.5px] text-emerald-700 truncate">
                        SHA-256: {guia.signature_diretor.hash}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-400 italic pt-1">Aguardando assinatura da Direção.</p>
                  )}
                </div>

                <div className="border border-slate-300 p-3 bg-slate-50 space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#18375B]">
                    3 · Homologação Taxador SRE
                  </p>
                  {guia.homologacao_taxador ? (
                    <>
                      <p className="font-bold text-slate-900">{guia.homologacao_taxador.nome}</p>
                      <p className="font-mono text-[11px] text-slate-600">
                        MASP: {guia.homologacao_taxador.masp}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {guia.homologacao_taxador.homologado_em
                          ? new Date(guia.homologacao_taxador.homologado_em).toLocaleString('pt-BR')
                          : '—'}
                      </p>
                      <p className="font-mono text-[9.5px] text-emerald-700 truncate">
                        SHA-256: {guia.homologacao_taxador.hash}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-400 italic pt-1">Pendente de homologação pela SRE.</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Lado Direito: Calculadora de Pagamentos (Taxador SRE) — Exact Original Port */}
          {isTaxadorOrAdmin && showCalculator && (
            <aside className="w-full lg:w-[430px] xl:w-[460px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-300 bg-white overflow-y-auto flex flex-col no-print">
              <div className="sticky top-0 z-10 bg-[#18375B] text-white px-4 py-3 flex items-center justify-between gap-2 border-b-2 border-[#E30613]">
                <div className="flex items-center gap-2 min-w-0">
                  <Calculator className="w-4 h-4 text-amber-300 shrink-0" />
                  <div className="min-w-0">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider truncate">
                      Calculadora de Pagamentos
                    </h4>
                    <p className="text-[9.5px] font-mono text-blue-200 truncate">
                      Taxador SRE • Base Comercial 30 Dias
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowCargaTableModal(true)}
                    title="Tabela de Carga Horária Magistério SEE-MG"
                    className="p-1.5 bg-white/10 hover:bg-white/20 rounded text-white cursor-pointer"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCalculator(false)}
                    className="p-1.5 bg-white/10 hover:bg-white/20 rounded text-white cursor-pointer"
                    title="Recolher Calculadora"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-4 flex-1 bg-[#F4F6F9]">
                {selectedServersEntries.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
                    <div className="flex items-center gap-2 font-bold text-amber-950 text-xs uppercase">
                      <AlertTriangle className="w-4 h-4 text-amber-700" />
                      <span>Nenhum servidor selecionado</span>
                    </div>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      Clique em qualquer registro na{' '}
                      <strong>{flowType === 'OCORRENCIA' ? 'Guia de Ocorrência' : 'Guia de QI'}</strong>{' '}
                      ao lado ou escolha um servidor abaixo para calcular proventos e encargos:
                    </p>
                    <div className="space-y-1.5 max-h-96 overflow-y-auto">
                      {servidores.map((srv, idx) => (
                        <button
                          key={serverKey(srv, idx)}
                          type="button"
                          onClick={() => handleToggleServerForCalc(srv)}
                          className="w-full text-left p-2.5 bg-white border border-amber-200 hover:border-amber-500 hover:bg-amber-100/60 rounded-lg transition-all flex items-center justify-between gap-2 cursor-pointer group"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-900 truncate group-hover:text-amber-950">
                              {srv.nome || 'Servidor'}
                            </div>
                            <div className="font-mono text-[9.5px] text-slate-500">
                              MASP: {srv.masp} • ADM: {srv.adm || '01'} • {resolveCargoSimbolo(srv)}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold font-mono bg-amber-100 text-amber-900 group-hover:bg-amber-600 group-hover:text-white px-2 py-1 rounded shrink-0">
                            Calcular <ChevronRight className="w-3 h-3" />
                          </span>
                        </button>
                      ))}
                      {servidores.length === 0 && (
                        <p className="text-xs text-slate-500 italic">
                          Nenhum servidor cadastrado nesta guia.
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Tabs para múltiplos servidores selecionados */}
                    {selectedServersEntries.length > 1 && (
                      <div className="bg-[#FAF9F5] border border-amber-300/70 p-2.5 rounded-lg">
                        <p className="text-[9.5px] font-bold text-amber-900 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          Selecione para Editar ({selectedServersEntries.length}):
                        </p>
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                          {selectedServersEntries.map(({ key, srv }) => {
                            const active = key === (activeEntry?.key || '');
                            return (
                              <div key={key} className="inline-flex items-center">
                                <button
                                  type="button"
                                  onClick={() => setActiveKey(key)}
                                  className={`px-2 py-1 text-[9.5px] font-bold uppercase truncate max-w-[130px] cursor-pointer border rounded-l ${
                                    active
                                      ? 'bg-amber-900 text-white border-amber-900'
                                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                  }`}
                                >
                                  {srv.nome ? srv.nome.split(' ')[0] : 'SRV'} ({srv.adm || '01'})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveServerFromCalc(key)}
                                  className={`px-1 py-1 text-[9.5px] border border-l-0 rounded-r cursor-pointer ${
                                    active
                                      ? 'bg-amber-800 text-white border-amber-900'
                                      : 'bg-white text-slate-400 border-slate-300 hover:text-red-600'
                                  }`}
                                  title="Remover da calculadora"
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {activeEntry && activeCalc && (
                      <>
                        {/* Cabeçalho do Servidor em Cálculo */}
                        <div className="bg-white border-2 border-[#18375B] p-3 rounded-lg space-y-2 shadow-2xs">
                          <div className="flex justify-between items-start gap-2">
                            <div className="min-w-0">
                              <span className="text-[8.5px] font-bold uppercase tracking-widest text-slate-400 block">
                                Servidor em Cálculo
                              </span>
                              <p className="font-extrabold text-[12.5px] text-slate-900 uppercase truncate leading-tight">
                                {activeEntry.srv.nome}
                              </p>
                              <p className="text-[9.5px] text-slate-600 mt-0.5 font-mono">
                                MASP: {activeEntry.srv.masp} | ADM: {activeEntry.srv.adm || '01'} |{' '}
                                {resolveCargoSimbolo(activeEntry.srv)}
                              </p>
                            </div>
                            <span className="bg-[#18375B] text-white font-mono text-[9px] font-bold px-2 py-0.5 uppercase tracking-wide shrink-0">
                              Taxação SRE
                            </span>
                          </div>

                          <div className="bg-[#EBF3FA] border border-blue-200 p-2 space-y-1 font-mono text-[9.5px] rounded">
                            {activeCalc.periodoOriginalQI && (
                              <div className="flex justify-between items-center text-slate-700 gap-2">
                                <span className="text-slate-500 font-sans uppercase font-bold text-[8.5px]">
                                  Vigência no QI:
                                </span>
                                <span className="font-bold text-[#18375B] bg-white px-1.5 py-0.5 rounded border border-blue-200">
                                  {activeCalc.periodoOriginalQI}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between items-center text-slate-800 gap-2">
                              <span className="text-slate-500 font-sans uppercase font-bold text-[8.5px]">
                                Base de Cálculo (Mês):
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-slate-900">
                                  {activeCalc.periodoBase}
                                </span>
                                <span className="bg-amber-100 text-amber-900 font-bold px-1.5 py-0.5 rounded text-[8.5px] border border-amber-300">
                                  {activeCalc.diasTrabalhados}{' '}
                                  {activeCalc.diasTrabalhados === 1 ? 'dia' : 'dias'}
                                </span>
                              </div>
                            </div>
                            {activeCalc.explicacaoPeriodo && (
                              <p className="text-[8.5px] text-slate-600 font-sans italic pt-1 border-t border-blue-200/70 leading-tight">
                                {activeCalc.explicacaoPeriodo}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Bloco 1: Dados do Contrato SRE */}
                        <div className="bg-white border-2 border-black p-3.5 space-y-3.5 shadow-xs">
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-700 border-b border-black/10 pb-1 flex items-center justify-between">
                            <span>1. Dados do Contrato SRE</span>
                            <span title="Configuração de enquadramento funcional e cargo de liquidação.">
                              <HelpCircle className="w-3 h-3 text-slate-400" />
                            </span>
                          </p>

                          {/* Tipo de Contrato */}
                          <div className="space-y-1.5">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase">
                              Escolher tipo de contrato:
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              {(['Administrativo', 'Magistério'] as const).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => {
                                    setCalcContractType((p) => ({
                                      ...p,
                                      [activeEntry.key]: t,
                                    }));
                                    setCalcCargo((p) => ({
                                      ...p,
                                      [activeEntry.key]:
                                        t === 'Magistério' ? 'PEBD 1A' : 'ASB 1A',
                                    }));
                                  }}
                                  className={`p-2 border font-mono font-bold text-[10px] uppercase text-center cursor-pointer transition-all ${
                                    activeCalc.contractType === t
                                      ? 'bg-[#141414] text-white border-black'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {t}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Cargo de Trabalho */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase">
                              Cargo de Trabalho:
                            </label>
                            <select
                              value={activeCalc.cargo}
                              onChange={(e) =>
                                setCalcCargo((p) => ({
                                  ...p,
                                  [activeEntry.key]: e.target.value,
                                }))
                              }
                              className="w-full bg-white border border-slate-300 p-1.5 font-mono text-xs focus:outline-none focus:border-black text-[#141414]"
                            >
                              {activeCalc.contractType === 'Administrativo'
                                ? (['ASB 1A', 'ATB 1A', 'AEB D1'] as const).map((code) => {
                                    const ref =
                                      taxasGlobais.cargos[code] || VALORES_REFERENCIA_SRE[code];
                                    return (
                                      <option key={code} value={code}>
                                        {code} (Ref: {formatCurrency(ref.vencimentoIntegral)} | Dia:{' '}
                                        {formatCurrency(ref.valorDiaAula)})
                                      </option>
                                    );
                                  })
                                : (['PEBD 1A', 'PEBS 1A', 'EEB D1'] as const).map((code) => {
                                    const ref =
                                      taxasGlobais.cargos[code] || VALORES_REFERENCIA_SRE[code];
                                    return (
                                      <option key={code} value={code}>
                                        {code} (Ref: {formatCurrency(ref.vencimentoIntegral)} |
                                        Dia/Aula: {formatCurrency(ref.valorDiaAula)})
                                      </option>
                                    );
                                  })}
                            </select>
                          </div>

                          {/* Período de Apuração no Mês */}
                          <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-sm space-y-2 font-mono">
                            <div className="flex justify-between items-center gap-2">
                              <label className="text-[9.5px] font-bold text-slate-800 uppercase font-sans">
                                Período de Apuração no Mês:
                              </label>
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const info = calcularPeriodoMesQI(activeEntry.srv);
                                    setCalcDataInicio((p) => ({
                                      ...p,
                                      [activeEntry.key]: info.periodoBaseInicio,
                                    }));
                                    setCalcDataTermino((p) => ({
                                      ...p,
                                      [activeEntry.key]: info.periodoBaseTermino,
                                    }));
                                    setCalcPeriodoBase((p) => ({
                                      ...p,
                                      [activeEntry.key]: info.periodoBaseFormatado,
                                    }));
                                    setCalcDiasTrabalhados((p) => ({
                                      ...p,
                                      [activeEntry.key]: info.diasTrabalhados,
                                    }));
                                    setCalcExplicacaoPeriodo((p) => ({
                                      ...p,
                                      [activeEntry.key]: info.explicacao,
                                    }));
                                  }}
                                  className="text-[8.5px] bg-blue-100 hover:bg-blue-200 text-[#18375B] font-bold px-1.5 py-0.5 rounded cursor-pointer border border-blue-300 flex items-center gap-0.5"
                                >
                                  <RefreshCw className="w-2.5 h-2.5" /> QI
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCalcDiasTrabalhados((p) => ({
                                      ...p,
                                      [activeEntry.key]: 30,
                                    }));
                                    setCalcPeriodoBase((p) => ({
                                      ...p,
                                      [activeEntry.key]: 'Mês Integral (30 dias)',
                                    }));
                                    setCalcExplicacaoPeriodo((p) => ({
                                      ...p,
                                      [activeEntry.key]: 'Mês comercial integral fixado em 30 dias.',
                                    }));
                                  }}
                                  className="text-[8.5px] bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold px-1.5 py-0.5 rounded cursor-pointer border border-emerald-300"
                                >
                                  30 dias
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[8px] font-bold text-slate-500 uppercase font-sans mb-0.5">
                                  Data Início Base
                                </label>
                                <input
                                  type="text"
                                  value={activeCalc.dataInicioBase}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const d = calcularDiasBase30(val, activeCalc.dataTerminoBase);
                                    setCalcDataInicio((p) => ({ ...p, [activeEntry.key]: val }));
                                    setCalcDiasTrabalhados((p) => ({ ...p, [activeEntry.key]: d }));
                                    setCalcPeriodoBase((p) => ({
                                      ...p,
                                      [activeEntry.key]: `${val} a ${activeCalc.dataTerminoBase}`,
                                    }));
                                  }}
                                  placeholder="DD/MM/AAAA"
                                  className="w-full bg-white border border-slate-300 p-1 text-[11px] font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[8px] font-bold text-slate-500 uppercase font-sans mb-0.5">
                                  Data Fim Base
                                </label>
                                <input
                                  type="text"
                                  value={activeCalc.dataTerminoBase}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const d = calcularDiasBase30(activeCalc.dataInicioBase, val);
                                    setCalcDataTermino((p) => ({ ...p, [activeEntry.key]: val }));
                                    setCalcDiasTrabalhados((p) => ({ ...p, [activeEntry.key]: d }));
                                    setCalcPeriodoBase((p) => ({
                                      ...p,
                                      [activeEntry.key]: `${activeCalc.dataInicioBase} a ${val}`,
                                    }));
                                  }}
                                  placeholder="DD/MM/AAAA"
                                  className="w-full bg-white border border-slate-300 p-1 text-[11px] font-mono"
                                />
                              </div>
                            </div>
                          </div>

                          {/* Magistério vs Administrativo */}
                          {activeCalc.contractType === 'Magistério' ? (
                            <div className="space-y-2.5 bg-cyan-50/60 p-2.5 border border-cyan-300 rounded-sm">
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[9px] font-bold text-cyan-950 uppercase mb-0.5">
                                    Aulas Semanais (RB)
                                  </label>
                                  <select
                                    value={activeCalc.aulasSemanais}
                                    onChange={(e) => {
                                      const sem = parseInt(e.target.value, 10) || 16;
                                      const men = getAulasMensaisMagisterio(sem);
                                      setCalcAulasSemanais((p) => ({
                                        ...p,
                                        [activeEntry.key]: sem,
                                      }));
                                      setCalcAulasMensais((p) => ({
                                        ...p,
                                        [activeEntry.key]: men,
                                      }));
                                    }}
                                    className="w-full bg-white border border-cyan-300 p-1 text-xs font-mono font-bold"
                                  >
                                    {TABELA_CARGA_HORARIA_MAGISTERIO_LIST.map((item) => (
                                      <option key={item.aulasSemanais} value={item.aulasSemanais}>
                                        {item.aulasSemanais} h/a → {item.aulasMensais} mensais
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[9px] font-bold text-cyan-950 uppercase mb-0.5">
                                    Dias no Período (1–30)
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={activeCalc.diasTrabalhados}
                                    onChange={(e) => {
                                      const d = Math.max(
                                        1,
                                        Math.min(30, parseInt(e.target.value, 10) || 30),
                                      );
                                      setCalcDiasTrabalhados((p) => ({
                                        ...p,
                                        [activeEntry.key]: d,
                                      }));
                                    }}
                                    className="w-full bg-white border border-cyan-300 p-1 text-xs font-mono font-bold text-center"
                                  />
                                </div>
                              </div>

                              {activeCalc.cargaHorariaOrigem && (
                                <div className="flex items-center justify-between text-[9px] text-cyan-950 bg-cyan-100/70 px-2 py-1 rounded border border-cyan-200">
                                  <span>
                                    QI: <strong className="font-mono">{activeCalc.cargaHorariaOrigem}</strong>
                                  </span>
                                  <span className="font-bold">
                                    RB {activeCalc.aulasSemanais} → {activeCalc.aulasMensais} h/mês
                                  </span>
                                </div>
                              )}

                              <div className="bg-white p-2.5 border border-cyan-300 rounded text-[9.5px] text-cyan-950 space-y-1.5 font-mono">
                                <div className="flex justify-between items-center">
                                  <span className="text-slate-600 font-sans text-[9px]">
                                    Aulas a Pagar no Período:
                                  </span>
                                  <span className="font-extrabold text-cyan-950 bg-cyan-100 px-2 py-0.5 rounded border border-cyan-300 text-xs">
                                    {activeCalc.aulasPagasNoPeriodo} h/a
                                  </span>
                                </div>
                                <div className="text-[8.5px] text-slate-700 font-sans leading-tight border-t border-cyan-100 pt-1 space-y-1">
                                  {activeCalc.diasTrabalhados === 30 ? (
                                    <p className="text-emerald-800 font-semibold">
                                      Mês integral de 30 dias: {activeCalc.aulasMensais} aulas
                                      mensais integrais.
                                    </p>
                                  ) : (
                                    <>
                                      <p>
                                        ({activeCalc.aulasMensais} ÷ 30) ×{' '}
                                        {activeCalc.diasTrabalhados} dias ={' '}
                                        <strong>
                                          {activeCalc.aulasInfoMagisterio.aulasExatas.toFixed(2)}{' '}
                                          h/a
                                        </strong>
                                      </p>
                                      <p className="text-cyan-950 bg-cyan-50 p-1 rounded border border-cyan-200">
                                        <strong>Arredondamento SRE:</strong> Fração (
                                        {activeCalc.aulasInfoMagisterio.fracao
                                          .toFixed(2)
                                          .replace('.', ',')}
                                        ){' '}
                                        {activeCalc.aulasInfoMagisterio.arredondouParaCima
                                          ? '≥ 0,5 → arredondado para cima'
                                          : '< 0,5 → arredondado para baixo'}
                                        : {activeCalc.aulasPagasNoPeriodo} h/a.
                                      </p>
                                    </>
                                  )}
                                </div>
                                <div className="flex justify-between items-center font-bold text-cyan-950 pt-1 border-t border-cyan-200 text-[10.5px]">
                                  <span className="text-[9px] font-sans">Valor Principal:</span>
                                  <span>
                                    {activeCalc.aulasPagasNoPeriodo} ×{' '}
                                    {formatCurrency(activeCalc.cargoRef.valorDiaAula)} ={' '}
                                    {formatCurrency(activeCalc.valorContratoPrincipal)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1 bg-amber-50/60 p-2.5 border border-amber-200 rounded-sm">
                              <div className="flex justify-between items-center">
                                <label className="text-[10px] font-bold text-amber-900 uppercase">
                                  Dias Trabalhados (1 a 30):
                                </label>
                                <span className="text-[10px] font-bold bg-amber-100 px-1.5 py-0.5 rounded text-amber-900 font-mono">
                                  {activeCalc.diasTrabalhados} dias
                                </span>
                              </div>
                              <input
                                type="range"
                                min={1}
                                max={30}
                                value={activeCalc.diasTrabalhados}
                                onChange={(e) => {
                                  const v = Math.max(
                                    1,
                                    Math.min(30, parseInt(e.target.value, 10) || 30),
                                  );
                                  setCalcDiasTrabalhados((p) => ({
                                    ...p,
                                    [activeEntry.key]: v,
                                  }));
                                }}
                                className="w-full h-1.5 accent-[#141414] cursor-pointer mt-1"
                              />
                              <p className="text-[8.5px] text-amber-900 leading-tight font-sans">
                                {activeCalc.diasTrabalhados === 30
                                  ? `Mês integral (30 dias): Vencimento Integral (${formatCurrency(activeCalc.cargoRef.vencimentoIntegral)})`
                                  : `Proporcional: ${activeCalc.diasTrabalhados} dias × ${formatCurrency(activeCalc.cargoRef.valorDiaAula)} = ${formatCurrency(activeCalc.valorContratoPrincipal)}`}
                              </p>
                            </div>
                          )}

                          {/* Bloco 2: Verbas e Deduções Opcionais */}
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-700 pt-1 border-b border-black/10 pb-1">
                            2. Verbas e Deduções Opcionais
                          </p>

                          {/* IPSEMG */}
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={activeCalc.adesaoIpsemg}
                              onChange={(e) =>
                                setCalcAdesaoIpsemg((p) => ({
                                  ...p,
                                  [activeEntry.key]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 mt-0.5 accent-[#141414]"
                            />
                            <div>
                              <span className="block text-[10px] font-mono font-bold text-slate-800 uppercase">
                                Adesão ao IPSEMG
                              </span>
                              <span className="text-[8.5px] text-slate-500 leading-tight block">
                                Aplica{' '}
                                {Number(taxasGlobais.aliquotaIpsemg)
                                  .toFixed(1)
                                  .replace('.', ',')}
                                % sobre o total de créditos (principal + adicionais).
                              </span>
                            </div>
                          </label>

                          {/* AEC */}
                          <div className="space-y-1.5">
                            <label className="flex items-start gap-2.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={activeCalc.adicionalExigencia}
                                onChange={(e) =>
                                  setCalcAdicionalExigencia((p) => ({
                                    ...p,
                                    [activeEntry.key]: e.target.checked,
                                  }))
                                }
                                className="w-4 h-4 mt-0.5 accent-[#141414]"
                              />
                              <div>
                                <span className="block text-[10px] font-mono font-bold text-slate-800 uppercase">
                                  Adicional Exigência Curricular (AEC)
                                </span>
                                <span className="text-[8.5px] text-slate-500 leading-tight block">
                                  Aulas semanais AEC convertidas pela Tabela SEE-MG.
                                </span>
                              </div>
                            </label>

                            {activeCalc.adicionalExigencia && (
                              <div className="ml-6 p-2 bg-amber-50 border-l-2 border-amber-500 rounded-r space-y-1.5">
                                <select
                                  value={activeCalc.aulasAdicionais}
                                  onChange={(e) =>
                                    setCalcAulasAdicional((p) => ({
                                      ...p,
                                      [activeEntry.key]: parseInt(e.target.value, 10) || 0,
                                    }))
                                  }
                                  className="w-full bg-white border border-slate-300 p-1 text-xs font-mono font-bold"
                                >
                                  {Array.from({ length: 17 }, (_, i) => (
                                    <option key={i} value={i}>
                                      {i === 0
                                        ? '0 h/a (Sem adicional)'
                                        : `${i} h/a semanal (${getAulasMensaisMagisterio(i)} mensais)`}
                                    </option>
                                  ))}
                                </select>
                                <div className="text-[9.5px] font-mono font-bold text-amber-950 flex justify-between">
                                  <span>
                                    AEC ({activeCalc.infoAEC.aulasPagas} h/a no período)
                                  </span>
                                  <span>{formatCurrency(activeCalc.valorAdicionalCurricular)}</span>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* 2ª Admissão */}
                          <div className="space-y-1.5">
                            <label className="flex items-start gap-2.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={activeCalc.segundaAdmissao}
                                onChange={(e) =>
                                  setCalcSegundaAdmissao((p) => ({
                                    ...p,
                                    [activeEntry.key]: e.target.checked,
                                  }))
                                }
                                className="w-4 h-4 mt-0.5 accent-[#141414]"
                              />
                              <div>
                                <span className="block text-[10px] font-mono font-bold text-slate-800 uppercase">
                                  Possui 2ª Admissão?
                                </span>
                                <span className="text-[8.5px] text-slate-500 leading-tight block">
                                  Soma créditos/débitos de vínculo simultâneo.
                                </span>
                              </div>
                            </label>

                            {activeCalc.segundaAdmissao && (
                              <div className="ml-6 grid grid-cols-2 gap-2 bg-slate-50 border-l-2 border-purple-600 p-2 rounded-r">
                                <div>
                                  <label className="block text-[8.5px] font-bold text-slate-600 uppercase">
                                    Val. Recebido (Créd.)
                                  </label>
                                  <CurrencyInput
                                    value={activeCalc.segundaRecebido}
                                    onChangeValue={(val) =>
                                      setCalcSegundaRecebido((p) => ({
                                        ...p,
                                        [activeEntry.key]: val,
                                      }))
                                    }
                                    className="w-full bg-white border border-slate-300 p-1 font-mono text-[11px]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[8.5px] font-bold text-slate-600 uppercase">
                                    Val. Descontado (Déb.)
                                  </label>
                                  <CurrencyInput
                                    value={activeCalc.segundaDescontado}
                                    onChangeValue={(val) =>
                                      setCalcSegundaDescontado((p) => ({
                                        ...p,
                                        [activeEntry.key]: val,
                                      }))
                                    }
                                    className="w-full bg-white border border-slate-300 p-1 font-mono text-[11px]"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* FICHA/ARTE DE SERVIDOR (Layout Papel Recibo Original) */}
                        <div className="bg-[#FAF9F5] border-2 border-black p-4 space-y-3 shadow-xs text-[#141414]">
                          <div className="border-b-2 border-black pb-2 text-center">
                            <span className="text-[9.5px] font-black uppercase tracking-widest text-[#141414]">
                              FICHA / ARTE DE SERVIDOR
                            </span>
                            <span className="block text-[8px] text-slate-500 font-bold uppercase tracking-wider mt-0.5">
                              Mapeamento de Folha SRE • SEE-MG
                            </span>
                          </div>

                          <div className="space-y-2">
                            <div>
                              <label className="block text-[8px] font-bold uppercase tracking-wide text-slate-500">
                                Nome do Servidor:
                              </label>
                              <input
                                type="text"
                                value={activeCalc.nomeRecibo}
                                onChange={(e) =>
                                  setCalcNome((p) => ({
                                    ...p,
                                    [activeEntry.key]: e.target.value,
                                  }))
                                }
                                className="w-full bg-white border border-slate-300 p-1.5 font-mono font-bold text-xs uppercase text-slate-900"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[8px] font-bold uppercase tracking-wide text-slate-500">
                                  MASP ID:
                                </label>
                                <input
                                  type="text"
                                  value={activeCalc.maspRecibo}
                                  onChange={(e) =>
                                    setCalcMasp((p) => ({
                                      ...p,
                                      [activeEntry.key]: e.target.value,
                                    }))
                                  }
                                  className="w-full bg-white border border-slate-300 p-1 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[8px] font-bold uppercase tracking-wide text-slate-500">
                                  ADM:
                                </label>
                                <input
                                  type="text"
                                  value={activeCalc.admRecibo}
                                  onChange={(e) =>
                                    setCalcAdm((p) => ({
                                      ...p,
                                      [activeEntry.key]: e.target.value,
                                    }))
                                  }
                                  className="w-full bg-white border border-slate-300 p-1 font-mono text-xs text-center"
                                />
                              </div>
                            </div>
                            <div className="p-1.5 bg-white border border-slate-200 flex justify-between items-center text-[10px] font-mono">
                              <span className="text-slate-500 uppercase font-bold text-[8.5px]">
                                Cargo Liquidação:
                              </span>
                              <span className="font-extrabold text-slate-900 bg-slate-100 px-2 py-0.5 text-[9px] border border-slate-300">
                                {activeCalc.cargo}
                              </span>
                            </div>
                            <div className="p-1.5 bg-white border border-slate-200 space-y-0.5 text-[9px] font-mono">
                              {activeCalc.periodoOriginalQI && (
                                <div className="flex justify-between">
                                  <span className="text-slate-400 uppercase text-[8px]">
                                    Período QI:
                                  </span>
                                  <span className="font-bold text-slate-700">
                                    {activeCalc.periodoOriginalQI}
                                  </span>
                                </div>
                              )}
                              <div className="flex justify-between">
                                <span className="text-slate-400 uppercase text-[8px]">
                                  Base Cálculo:
                                </span>
                                <span className="font-bold text-slate-900">
                                  {activeCalc.periodoBase} ({activeCalc.diasTrabalhados}d)
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Observação pautada */}
                          <div>
                            <label className="block text-[8px] font-bold uppercase tracking-wide text-slate-500 mb-0.5">
                              Observação:
                            </label>
                            <textarea
                              value={activeCalc.observacaoRecibo}
                              onChange={(e) =>
                                setCalcObservacao((p) => ({
                                  ...p,
                                  [activeEntry.key]: e.target.value,
                                }))
                              }
                              rows={3}
                              placeholder="Observações adicionais ou amparo legal aplicado..."
                              className="w-full bg-[#fdfaf2] p-2.5 border border-slate-300 text-[11px] leading-5 text-slate-800 font-semibold resize-none"
                            />
                          </div>

                          {/* Créditos / Débitos / Líquido */}
                          <div className="pt-2 border-t border-black space-y-3">
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <p className="text-[9.5px] font-black text-emerald-800 uppercase tracking-widest">
                                  Créditos e Verbas:
                                </p>
                                {isTaxadorOrAdmin && (
                                  <button
                                    type="button"
                                    disabled={savingVerbas}
                                    onClick={handleSaveCodigosVerba}
                                    className="no-print text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 cursor-pointer disabled:opacity-60"
                                  >
                                    {savingVerbas ? 'Salvando...' : 'Salvar Códigos'}
                                  </button>
                                )}
                              </div>
                              {verbasFeedback && (
                                <p
                                  className={`no-print text-[9.5px] font-semibold mb-1.5 px-2 py-1 rounded border ${
                                    verbasFeedback.type === 'success'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-red-50 text-red-800 border-red-200'
                                  }`}
                                >
                                  {verbasFeedback.text}
                                </p>
                              )}
                              {(() => {
                                const renderVerbaRow = ({
                                  kind,
                                  fallbackLabel,
                                  valor,
                                  codigo,
                                  onChange,
                                  placeholder,
                                }: {
                                  kind: 'credit' | 'debit';
                                  fallbackLabel: string;
                                  valor: number;
                                  codigo: string;
                                  onChange: (val: string) => void;
                                  placeholder: string;
                                }) => {
                                  const trimmed = codigo.trim();
                                  const info = trimmed ? lookupVerbaSisap(trimmed) : null;
                                  const isMismatch =
                                    (kind === 'credit' && info?.tipo === 'DESCONTO') ||
                                    (kind === 'debit' && info?.tipo === 'VANTAGEM');
                                  const badgeClass =
                                    info?.tipo === 'VANTAGEM'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                      : info?.tipo === 'DESCONTO'
                                        ? 'bg-red-100 text-red-900 border-red-400'
                                        : info?.tipo === 'PATRONAL'
                                          ? 'bg-sky-50 text-sky-800 border-sky-300'
                                          : 'bg-slate-100 text-slate-700 border-slate-300';
                                  const focusBorder =
                                    kind === 'debit'
                                      ? 'border-red-200 focus:border-red-600'
                                      : 'border-slate-300 focus:border-emerald-700';

                                  return (
                                    <div className="space-y-0.5">
                                      <div className="flex items-start justify-between gap-2">
                                        {info ? (
                                          <div className="flex items-start gap-1.5 flex-wrap leading-tight min-w-0 flex-1 font-sans">
                                            <span
                                              className={`shrink-0 px-1 py-0.5 rounded border text-[8px] font-bold uppercase tracking-wide ${badgeClass}`}
                                            >
                                              {info.tipo}
                                            </span>
                                            <span
                                              className={`text-[9.5px] font-semibold break-words min-w-0 flex-1 ${
                                                isMismatch
                                                  ? 'text-red-900'
                                                  : kind === 'debit'
                                                    ? 'text-red-900'
                                                    : 'text-slate-800'
                                              }`}
                                            >
                                              <span className="hidden print:inline font-mono text-[8.5px] mr-1">
                                                [{trimmed}]
                                              </span>
                                              {info.descricao}
                                            </span>
                                          </div>
                                        ) : (
                                          <span
                                            className={
                                              kind === 'debit' ? 'text-red-800' : 'text-slate-600'
                                            }
                                          >
                                            {fallbackLabel}
                                            {trimmed && (
                                              <span className="hidden print:inline font-mono text-[8.5px] ml-1">
                                                [Cód. {trimmed}]
                                              </span>
                                            )}
                                          </span>
                                        )}
                                        <span className="font-bold shrink-0">
                                          {formatCurrency(valor)}
                                        </span>
                                      </div>
                                      <input
                                        type="text"
                                        maxLength={40}
                                        value={codigo}
                                        onChange={(e) => {
                                          setVerbasFeedback(null);
                                          onChange(e.target.value);
                                        }}
                                        placeholder={placeholder}
                                        className={`no-print w-full bg-white border rounded px-1.5 py-0.5 text-[9.5px] font-mono text-slate-700 focus:outline-none ${
                                          isMismatch
                                            ? 'border-red-500 bg-red-50/40 focus:border-red-600'
                                            : focusBorder
                                        }`}
                                      />
                                      {isMismatch && info && (
                                        <p className="no-print flex items-center gap-1 font-sans text-[8.5px] font-bold text-red-700 leading-tight">
                                          <AlertTriangle className="w-3 h-3 shrink-0" />
                                          {kind === 'credit'
                                            ? 'Atenção: código de DESCONTO informado em um campo de crédito.'
                                            : 'Atenção: código de VANTAGEM informado em um campo de débito.'}
                                        </p>
                                      )}
                                      {trimmed && !info && (
                                        <p className="no-print font-sans text-[8.5px] text-slate-500 italic leading-tight">
                                          Código não localizado na tabela SISAP 2026 (mantido como
                                          texto livre).
                                        </p>
                                      )}
                                    </div>
                                  );
                                };

                                return (
                                  <>
                                    <div className="space-y-2 pl-1 text-[10.5px] font-mono tabular-nums">
                                      {renderVerbaRow({
                                        kind: 'credit',
                                        fallbackLabel: `Contrato Principal (${
                                          activeCalc.contractType === 'Magistério'
                                            ? `${activeCalc.aulasPagasNoPeriodo} h/a • ${activeCalc.diasTrabalhados}d`
                                            : `${activeCalc.diasTrabalhados}d`
                                        })`,
                                        valor: activeCalc.valorContratoPrincipal,
                                        codigo: activeCalc.codVerbaPrincipal,
                                        onChange: (val) =>
                                          setCalcCodVerbaPrincipal((p) => ({
                                            ...p,
                                            [activeEntry.key]: val,
                                          })),
                                        placeholder: 'Cód. verba (opcional, ex: 7 ou 400)',
                                      })}

                                      {renderVerbaRow({
                                        kind: 'credit',
                                        fallbackLabel: 'Adicional Exigência (AEC)',
                                        valor: activeCalc.valorAdicionalCurricular,
                                        codigo: activeCalc.codVerbaAec,
                                        onChange: (val) =>
                                          setCalcCodVerbaAec((p) => ({
                                            ...p,
                                            [activeEntry.key]: val,
                                          })),
                                        placeholder: 'Cód. verba (opcional, ex: 381)',
                                      })}

                                      {renderVerbaRow({
                                        kind: 'credit',
                                        fallbackLabel: 'Contrato 2ª Admissão',
                                        valor: activeCalc.valorSegundaAdmissao,
                                        codigo: activeCalc.codVerbaSegunda,
                                        onChange: (val) =>
                                          setCalcCodVerbaSegunda((p) => ({
                                            ...p,
                                            [activeEntry.key]: val,
                                          })),
                                        placeholder: 'Cód. verba (opcional)',
                                      })}

                                      <div className="flex justify-between border-t border-dashed border-black/30 pt-1 font-extrabold text-slate-900">
                                        <span>TOTAL CRÉDITOS:</span>
                                        <span>{formatCurrency(activeCalc.totalCreditos)}</span>
                                      </div>
                                    </div>

                                    <div className="pt-3">
                                      <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <p className="text-[9.5px] font-black text-red-800 uppercase tracking-widest">
                                          Débitos e Descontos:
                                        </p>
                                        {isTaxadorOrAdmin && (
                                          <button
                                            type="button"
                                            disabled={savingVerbas}
                                            onClick={handleSaveCodigosVerba}
                                            className="no-print text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 text-red-900 border border-red-300 cursor-pointer disabled:opacity-60"
                                          >
                                            {savingVerbas ? 'Salvando...' : 'Salvar Códigos'}
                                          </button>
                                        )}
                                      </div>
                                      <div className="space-y-2 pl-1 text-[10.5px] font-mono tabular-nums text-red-800">
                                        {renderVerbaRow({
                                          kind: 'debit',
                                          fallbackLabel: 'INSS (Progressivo)',
                                          valor: activeCalc.descontoINSS,
                                          codigo: activeCalc.codVerbaInss,
                                          onChange: (val) =>
                                            setCalcCodVerbaInss((p) => ({
                                              ...p,
                                              [activeEntry.key]: val,
                                            })),
                                          placeholder: 'Cód. verba desconto (opcional, ex: 5811)',
                                        })}

                                        {renderVerbaRow({
                                          kind: 'debit',
                                          fallbackLabel: `IPSEMG (${Number(
                                            taxasGlobais.aliquotaIpsemg,
                                          )
                                            .toFixed(1)
                                            .replace('.', ',')}%)`,
                                          valor: activeCalc.descontoIpsemg,
                                          codigo: activeCalc.codVerbaIpsemg,
                                          onChange: (val) =>
                                            setCalcCodVerbaIpsemg((p) => ({
                                              ...p,
                                              [activeEntry.key]: val,
                                            })),
                                          placeholder: 'Cód. verba desconto (opcional, ex: 5632)',
                                        })}

                                        {renderVerbaRow({
                                          kind: 'debit',
                                          fallbackLabel: 'Débito 2ª Admissão',
                                          valor: activeCalc.debitoSegundaAdmissao,
                                          codigo: activeCalc.codVerbaDebitoSegunda,
                                          onChange: (val) =>
                                            setCalcCodVerbaDebitoSegunda((p) => ({
                                              ...p,
                                              [activeEntry.key]: val,
                                            })),
                                          placeholder: 'Cód. verba desconto (opcional)',
                                        })}

                                        <div className="flex justify-between border-t border-dashed border-red-900/30 pt-1 font-extrabold text-red-950">
                                          <span>TOTAL DÉBITOS:</span>
                                          <span>{formatCurrency(activeCalc.totalDebitos)}</span>
                                        </div>
                                      </div>
                                    </div>
                                  </>
                                );
                              })()}
                            </div>

                            <div className="bg-emerald-800 text-white p-3 text-center border-2 border-black rounded shadow-sm flex flex-col justify-center items-center">
                              <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase tracking-widest leading-none">
                                VALOR LÍQUIDO A RECEBER:
                              </span>
                              <span className="text-xl font-black font-mono tabular-nums tracking-tight text-white mt-1 leading-none">
                                {formatCurrency(activeCalc.valorLiquido)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Botões Operacionais da Calculadora */}
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const fmtLinhaVerba = (
                                fallback: string,
                                codigo: string,
                                valor: number,
                              ) => {
                                const c = codigo.trim();
                                const info = c ? lookupVerbaSisap(c) : null;
                                if (info) return `  [${c}] ${info.descricao}: ${formatCurrency(valor)}`;
                                if (c) return `  ${fallback} [Cód. ${c}]: ${formatCurrency(valor)}`;
                                return `  ${fallback}: ${formatCurrency(valor)}`;
                              };
                              const cargaDet =
                                activeCalc.contractType === 'Magistério'
                                  ? `Carga Horária: ${activeCalc.aulasSemanais} h/a sem. (RB ${activeCalc.aulasSemanais}) | ${activeCalc.aulasMensais} h/a mensais | Apurado: ${activeCalc.aulasPagasNoPeriodo} h/a\n`
                                  : `Dias Apurados: ${activeCalc.diasTrabalhados} dias no mês base 30\n`;
                              const docu = `-----------------------------------------
      FICHA DE SERVIDOR (TAXADOR SRE)
-----------------------------------------
Nome Servidor: ${activeCalc.nomeRecibo.toUpperCase()}
MASP / ADM: ${activeCalc.maspRecibo} / ADM: ${activeCalc.admRecibo}
Cargo: ${activeCalc.cargo} | Contrato: ${activeCalc.contractType}
${cargaDet}${activeCalc.periodoOriginalQI ? `Período no QI: ${activeCalc.periodoOriginalQI}\n` : ''}Base de Cálculo: ${activeCalc.periodoBase} (${activeCalc.diasTrabalhados}d)
-----------------------------------------
CRÉDITOS:
${fmtLinhaVerba('Contrato Principal', activeCalc.codVerbaPrincipal, activeCalc.valorContratoPrincipal)}
${fmtLinhaVerba('Adicional Exigência (AEC)', activeCalc.codVerbaAec, activeCalc.valorAdicionalCurricular)}
${fmtLinhaVerba('2ª Admissão', activeCalc.codVerbaSegunda, activeCalc.valorSegundaAdmissao)}
  TOTAL CRÉDITOS: ${formatCurrency(activeCalc.totalCreditos)}

DÉBITOS:
${fmtLinhaVerba('INSS (Progressivo)', activeCalc.codVerbaInss, activeCalc.descontoINSS)}
${fmtLinhaVerba(`IPSEMG (${Number(taxasGlobais.aliquotaIpsemg).toFixed(1).replace('.', ',')}%)`, activeCalc.codVerbaIpsemg, activeCalc.descontoIpsemg)}
${fmtLinhaVerba('Débito 2ª Admissão', activeCalc.codVerbaDebitoSegunda, activeCalc.debitoSegundaAdmissao)}
  TOTAL DÉBITOS: ${formatCurrency(activeCalc.totalDebitos)}

VALOR LÍQUIDO A RECEBER: ${formatCurrency(activeCalc.valorLiquido)}
-----------------------------------------
Observação: ${activeCalc.observacaoRecibo || 'Nenhuma ocorrência registrada.'}
-----------------------------------------`;
                              try {
                                await navigator.clipboard.writeText(docu);
                                setCopiedKey(activeEntry.key);
                                setTimeout(() => setCopiedKey(''), 2500);
                              } catch {
                                // clipboard bloqueado
                              }
                            }}
                            className="w-full bg-[#141414] hover:bg-black text-white p-2 text-[10px] uppercase font-bold tracking-wider rounded-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            {copiedKey === activeEntry.key ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" /> Ficha Copiada
                                para o SISAP!
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Exportar Ficha do Servidor
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="w-full bg-white hover:bg-slate-100 text-slate-900 border border-black p-2 text-[10px] uppercase font-bold tracking-wider rounded-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <Printer className="w-3.5 h-3.5" /> Imprimir Guia / Ficha
                          </button>

                          <button
                            type="button"
                            onClick={() => initServerCalc(activeEntry.srv, activeEntry.key, true)}
                            className="w-full text-center text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 p-1.5 text-[9.5px] uppercase font-bold tracking-wider rounded-sm cursor-pointer"
                          >
                            Restaurar Período e Dados do QI
                          </button>
                        </div>
                      </>
                    )}

                    {/* Resumo Consolidado quando múltiplos servidores estão selecionados */}
                    {totalConsolidado && (
                      <div className="bg-[#18375B] text-white p-3.5 rounded-lg border border-black space-y-1.5 font-mono text-[10.5px]">
                        <p className="text-[9px] font-bold uppercase tracking-widest text-blue-200">
                          Consolidado ({selectedServersEntries.length} servidores selecionados)
                        </p>
                        <div className="flex justify-between">
                          <span className="text-blue-100">Total Créditos:</span>
                          <span className="font-bold">
                            {formatCurrency(totalConsolidado.totalCred)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-blue-100">Total Débitos:</span>
                          <span className="font-bold text-red-200">
                            {formatCurrency(totalConsolidado.totalDeb)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-1.5 border-t border-white/20 text-xs font-extrabold">
                          <span>Líquido Total:</span>
                          <span className="text-emerald-300">
                            {formatCurrency(totalConsolidado.totalLiq)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* Modal Tabela Carga Horária Magistério */}
      {showCargaTableModal && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-xl border border-slate-300 w-full max-w-md overflow-hidden shadow-2xl">
            <div className="bg-[#18375B] text-white px-4 py-3 flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider">
                Tabela de Carga Horária Magistério (SEE-MG)
              </h4>
              <button
                type="button"
                onClick={() => setShowCargaTableModal(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-4">
              <table className="w-full text-xs border-collapse font-mono">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300">
                    <th className="py-1.5 px-2 text-left">Semanal</th>
                    <th className="py-1.5 px-2 text-left">Horas</th>
                    <th className="py-1.5 px-2 text-right">Mensal</th>
                  </tr>
                </thead>
                <tbody>
                  {TABELA_CARGA_HORARIA_MAGISTERIO_LIST.map((item) => (
                    <tr key={item.aulasSemanais} className="border-b border-slate-100">
                      <td className="py-1.5 px-2 font-bold">{item.aulasSemanais} h/a</td>
                      <td className="py-1.5 px-2 text-slate-600">{item.horasSemanais}</td>
                      <td className="py-1.5 px-2 text-right font-bold text-[#18375B]">
                        {item.aulasMensais} h/a
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
