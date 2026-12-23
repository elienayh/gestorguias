import { arredondarAulasMagisterio } from './magisterioCalculos';

export type BucketDesconto = 'AEC_AEJ' | 'AEJ' | 'AEC' | 'RB';

export type TipoFaltaId =
  | 'exercicio_regente_aulas'
  | 'exercicio_regente_turma'
  | 'greve_com_desconto'
  | 'licenca_negada_indeferida'
  | 'faltas_modulo'
  | 'eleicao_tre'
  | 'folga_compensativa_ferias';

export type ModoCalculoFalta =
  | 'AULAS_NO_DIA'
  | 'PROPORCIONAL_30'
  | 'DURACAO_MODULO'
  | 'DIAS_INTEIROS';

export type ModoDescontoFalta = 'CASCATA' | 'SEPARADO' | 'DIAS';

export interface RegraFaltaConfig {
  id: TipoFaltaId;
  titulo: string;
  motivoLegado: string;
  codigoTipo: number;
  tipoLabel: string;
  unidade: 'h/a' | 'dias';
  modoCalculo: ModoCalculoFalta;
  descricaoCalculo: string;
  modoDesconto: ModoDescontoFalta;
  ordemDesconto: BucketDesconto[];
  exigeMg?: boolean;
  exigeDiasRestantes?: boolean;
  alerta?: string;
  templateTexto: string;
}

export const REGRAS_GERAIS_FALTAS = {
  informarNaturezaFalta: false,
  observacaoGeral: 'Não é necessário informar a natureza da falta na guia.',
  alertaViradaAnoFerias:
    'Não deixar virar folga compensativa de férias regulamentares de um ano para o outro.',
} as const;

export const BUCKET_LABELS: Record<BucketDesconto, string> = {
  AEC_AEJ: 'AEC do AEJ',
  AEJ: 'AEJ',
  AEC: 'AEC',
  RB: 'RB',
};

export const REGRAS_FALTAS: RegraFaltaConfig[] = [
  {
    id: 'exercicio_regente_aulas',
    titulo: 'Exercício – Tipo 1 (Regente de Aulas)',
    motivoLegado: 'Exercício - Tipo 1 (Regente de Aulas)',
    codigoTipo: 1,
    tipoLabel: 'Falta Tipo 1',
    unidade: 'h/a',
    modoCalculo: 'AULAS_NO_DIA',
    descricaoCalculo:
      'Considera-se a quantidade de aulas no dia da falta. Desconto em cascata: AEC do AEJ → AEJ → AEC → RB.',
    modoDesconto: 'CASCATA',
    ordemDesconto: ['AEC_AEJ', 'AEJ', 'AEC', 'RB'],
    templateTexto: '{resumo_desconto} de falta exercício referente ao dia {data_falta} – Falta Tipo 1',
  },
  {
    id: 'exercicio_regente_turma',
    titulo: 'Exercício – Tipo 1 (Regente de Turma)',
    motivoLegado: 'Exercício - Tipo 1 (Regente de Turma)',
    codigoTipo: 1,
    tipoLabel: 'Falta Tipo 1',
    unidade: 'h/a',
    modoCalculo: 'PROPORCIONAL_30',
    descricaoCalculo:
      'Cadastro mensal (RB e AEC) dividido por 30 × nº de dias de falta. Desconto em cascata: AEC → RB.',
    modoDesconto: 'CASCATA',
    ordemDesconto: ['AEC', 'RB'],
    templateTexto: '{resumo_desconto} de falta exercício referente ao dia {data_falta} – Falta Tipo 1',
  },
  {
    id: 'greve_com_desconto',
    titulo: 'Greve com Desconto – Tipo 2',
    motivoLegado: 'Greve com Desconto – Tipo 2',
    codigoTipo: 2,
    tipoLabel: 'Falta Tipo 2',
    unidade: 'h/a',
    modoCalculo: 'PROPORCIONAL_30',
    descricaoCalculo:
      'Cadastro mensal ÷ 30 × nº de dias de falta, descontando separadamente em RB, AEC e AEJ.',
    modoDesconto: 'SEPARADO',
    ordemDesconto: ['RB', 'AEC', 'AEJ'],
    templateTexto: '{resumo_desconto}, referente à Greve feita no dia {data_falta} – Falta Tipo 2',
  },
  {
    id: 'licenca_negada_indeferida',
    titulo: 'Licença Negada / Indeferida – Tipo 1',
    motivoLegado: 'Licença Negada/indeferida - Tipo 1',
    codigoTipo: 1,
    tipoLabel: 'Falta Tipo 1',
    unidade: 'h/a',
    modoCalculo: 'PROPORCIONAL_30',
    descricaoCalculo:
      'Cadastro mensal ÷ 30 × dias da LS Negada/Indeferida, descontando separadamente em RB, AEC e AEJ.',
    modoDesconto: 'SEPARADO',
    ordemDesconto: ['RB', 'AEC', 'AEJ'],
    exigeMg: true,
    templateTexto:
      '{resumo_desconto} referente à licença em {data_falta}, negada conf. o MG: {mg_data}, Pág. {mg_pagina}, Cl {mg_coluna} – Falta Tipo 1.',
  },
  {
    id: 'faltas_modulo',
    titulo: 'Faltas de Módulo – Tipo 1',
    motivoLegado: 'Faltas de Módulo - Falta Tipo 1',
    codigoTipo: 1,
    tipoLabel: 'Falta Tipo 1',
    unidade: 'h/a',
    modoCalculo: 'DURACAO_MODULO',
    descricaoCalculo:
      'Considera-se a duração do módulo em horas/aulas. Desconto em cascata: AEJ → AEC → RB.',
    modoDesconto: 'CASCATA',
    ordemDesconto: ['AEJ', 'AEC', 'RB'],
    templateTexto:
      '{resumo_desconto} de Falta exercício referente ao dia {data_falta} – Falta Tipo 1 (reunião de módulo)',
  },
  {
    id: 'eleicao_tre',
    titulo: 'Eleição (TRE) – Tipo 27',
    motivoLegado: 'Eleição (TRE) – Falta Tipo 27',
    codigoTipo: 27,
    tipoLabel: 'Falta Tipo 27',
    unidade: 'h/a',
    modoCalculo: 'PROPORCIONAL_30',
    descricaoCalculo:
      'Cadastro mensal ÷ 30 × dias de Folga Compensativa do TRE, descontando separadamente em RB, AEC e AEJ.',
    modoDesconto: 'SEPARADO',
    ordemDesconto: ['RB', 'AEC', 'AEJ'],
    templateTexto:
      '{resumo_desconto} referente a Folga Compensativa do TRE usufruída em {data_falta}, Faltas Tipo 27',
  },
  {
    id: 'folga_compensativa_ferias',
    titulo: 'Folga Compensativa / Férias Regulamentares – Tipo 9',
    motivoLegado: 'Falta folga compensativa/férias regulamentares – Falta Tipo 9',
    codigoTipo: 9,
    tipoLabel: 'Falta Tipo 9',
    unidade: 'dias',
    modoCalculo: 'DIAS_INTEIROS',
    descricaoCalculo: 'Informado em dias usufruídos, com controle obrigatório do saldo restante.',
    modoDesconto: 'DIAS',
    ordemDesconto: [],
    exigeDiasRestantes: true,
    alerta: REGRAS_GERAIS_FALTAS.alertaViradaAnoFerias,
    templateTexto:
      '{dias_falta} dia(s) de falta referente ao dia {data_falta}, usufruída como Folga Compensativa relativa ao retorno antecipado de férias regulamentares, restando-lhe ainda {dias_restantes} dias – Falta Tipo 9',
  },
];

export const REGRA_RETORNO_ANTECIPADO_FERIAS = {
  id: 'retorno_antecipado_ferias',
  titulo: 'Retorno Antecipado de Férias Regulamentares (ATB / Secretário)',
  alerta: REGRAS_GERAIS_FALTAS.alertaViradaAnoFerias,
  templateTexto:
    'Férias regulamentares de {ferias_inicio} a {ferias_fim}, servidor retornou no dia {data_retorno}, devido à demanda de serviço, restando {dias_uteis_restantes} dias úteis a serem usufruídos posteriormente.',
} as const;

export function getRegraFaltaById(id?: string): RegraFaltaConfig {
  return REGRAS_FALTAS.find((r) => r.id === id) || REGRAS_FALTAS[0];
}

export function inferTipoFaltaFromMotivo(motivo?: string): TipoFaltaId {
  const m = (motivo || '').toLowerCase();
  if (m.includes('regente de turma')) return 'exercicio_regente_turma';
  if (m.includes('regente de aulas') || m.includes('exercício - tipo 1')) {
    return 'exercicio_regente_aulas';
  }
  if (m.includes('greve')) return 'greve_com_desconto';
  if (m.includes('licença') && (m.includes('negada') || m.includes('indeferida'))) {
    return 'licenca_negada_indeferida';
  }
  if (m.includes('módulo') || m.includes('modulo')) return 'faltas_modulo';
  if (m.includes('tre') || m.includes('eleição') || m.includes('eleicao')) return 'eleicao_tre';
  if (m.includes('folga compensativa') || m.includes('tipo 9')) return 'folga_compensativa_ferias';
  return 'exercicio_regente_aulas';
}

export function formatDataBrCompleta(dateStr?: string): string {
  if (!dateStr) return '__/__/____';
  const trimmed = dateStr.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return trimmed;
}

export function formatPeriodoFalta(inicio?: string, fim?: string): string {
  const ini = inicio?.trim() || '';
  const f = fim?.trim() || '';
  if (ini && f && f !== ini) {
    return `${formatDataBrCompleta(ini)} a ${formatDataBrCompleta(f)}`;
  }
  if (ini) return formatDataBrCompleta(ini);
  if (f) return formatDataBrCompleta(f);
  return '__/__/____';
}

export function formatHa(qtd: number): string {
  const n = Math.max(0, Math.round(qtd));
  return `${String(n).padStart(2, '0')}h/a`;
}

export interface FaltaCalcInput {
  tipoId: TipoFaltaId;
  dataInicio: string;
  dataFim: string;
  diasFalta: number;
  qtdAulasDia?: number;
  qtdHorasModulo?: number;
  cadastrosMensais: Partial<Record<BucketDesconto, number>>;
  saldosCascata: Partial<Record<BucketDesconto, number>>;
  mgData?: string;
  mgPagina?: string;
  mgColuna?: string;
  diasRestantes?: number;
}

export interface DetalheCalculoBucket {
  bucket: BucketDesconto;
  label: string;
  base: number;
  exato: number;
  desconto: number;
  arredondouParaCima: boolean;
  houveArredondamento: boolean;
}

export interface FaltaCalcResult {
  regra: RegraFaltaConfig;
  totalAulasExatas: number;
  totalAulasDesconto: number;
  arredondouParaCima: boolean;
  houveArredondamento: boolean;
  detalhes: DetalheCalculoBucket[];
  naoAlocado: number;
  saldosVazios: boolean;
  resumoDesconto: string;
  textoGerado: string;
  alertaViradaAno: boolean;
  mensagemViradaAno: string | null;
}

/**
 * Avalia se há risco de folga compensativa ou saldo de férias virar de um ano para o outro.
 */
export function verificarRiscoViradaAno(
  dataRef?: string,
  diasRestantes?: number,
): { risco: boolean; mensagem: string | null } {
  const saldo = Math.max(0, Math.floor(Number(diasRestantes) || 0));
  if (!dataRef || saldo <= 0) {
    return { risco: false, mensagem: null };
  }
  const match = dataRef.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return { risco: false, mensagem: null };
  const ano = Number(match[1]);
  const mes = Number(match[2]) - 1;
  const dia = Number(match[3]);
  const dt = new Date(ano, mes, dia);
  if (isNaN(dt.getTime())) return { risco: false, mensagem: null };

  const fimAno = new Date(ano, 11, 31);
  const diasAteFimAno = Math.floor((fimAno.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24));

  // Considera risco real se saldo ultrapassa os dias restantes no ano ou se dias úteis aproximados viram o ano
  const diasCorridosAprox = Math.ceil((saldo / 5) * 7);
  if (saldo > diasAteFimAno || diasCorridosAprox > diasAteFimAno) {
    return {
      risco: true,
      mensagem: `Atenção: restando ${saldo} dia(s) a partir de ${formatDataBrCompleta(
        dataRef,
      )}, há risco de virar para ${ano + 1}. ${REGRAS_GERAIS_FALTAS.alertaViradaAnoFerias}`,
    };
  }
  if (mes >= 10) {
    return {
      risco: true,
      mensagem: `Atenção (final de ano): restando ${saldo} dia(s) em ${ano}. ${REGRAS_GERAIS_FALTAS.alertaViradaAnoFerias}`,
    };
  }
  return { risco: false, mensagem: null };
}

function buildResumoDesconto(
  detalhes: DetalheCalculoBucket[],
  incluirPalavraFalta: boolean,
): string {
  const ativos = detalhes.filter((d) => d.desconto > 0);
  if (ativos.length === 0) return '00h/a';
  return ativos
    .map((d) => {
      const ha = formatHa(d.desconto);
      if (incluirPalavraFalta) {
        const termo = d.desconto === 1 ? 'de falta' : 'de faltas';
        return `${ha} ${termo} no ${d.label}`;
      }
      return `${ha} no ${d.label}`;
    })
    .join(' + ');
}

export function calcularFaltaSeeMg(input: FaltaCalcInput): FaltaCalcResult {
  const regra = getRegraFaltaById(input.tipoId);
  const dias = Math.max(0, Number(input.diasFalta) || 0);
  const dataLabel = formatPeriodoFalta(input.dataInicio, input.dataFim);
  const isPeriodo = Boolean(input.dataInicio && input.dataFim && input.dataFim !== input.dataInicio);

  let totalAulasExatas = 0;
  let totalAulasDesconto = 0;
  let arredondouParaCima = false;
  let houveArredondamento = false;
  let naoAlocado = 0;
  let saldosVazios = false;
  const detalhes: DetalheCalculoBucket[] = [];

  if (regra.modoCalculo === 'AULAS_NO_DIA' || regra.modoCalculo === 'DURACAO_MODULO') {
    const bruto =
      regra.modoCalculo === 'AULAS_NO_DIA'
        ? Math.max(0, Number(input.qtdAulasDia) || 0)
        : Math.max(0, Number(input.qtdHorasModulo) || 0);
    const arred = arredondarAulasMagisterio(bruto);
    totalAulasExatas = arred.aulasExatas;
    totalAulasDesconto = arred.aulasArredondadas;
    arredondouParaCima = arred.arredondouParaCima;
    houveArredondamento = arred.aulasArredondadas !== Number(arred.aulasExatas.toFixed(2));

    const totalSaldo = regra.ordemDesconto.reduce(
      (acc, b) => acc + Math.max(0, Number(input.saldosCascata[b]) || 0),
      0,
    );
    saldosVazios = totalAulasDesconto > 0 && totalSaldo === 0;

    let restante = totalAulasDesconto;
    for (const bucket of regra.ordemDesconto) {
      const disp = Math.max(0, Math.round(Number(input.saldosCascata[bucket]) || 0));
      const desc = Math.min(restante, disp);
      restante -= desc;
      detalhes.push({
        bucket,
        label: BUCKET_LABELS[bucket],
        base: disp,
        exato: desc,
        desconto: desc,
        arredondouParaCima: false,
        houveArredondamento: false,
      });
    }
    naoAlocado = restante;
  } else if (regra.modoCalculo === 'PROPORCIONAL_30' && regra.modoDesconto === 'CASCATA') {
    // Exercício Regente de Turma: (RB + AEC) ÷ 30 × dias, cascata AEC → RB
    const rbMensal = Math.max(0, Number(input.cadastrosMensais.RB) || 0);
    const aecMensal = Math.max(0, Number(input.cadastrosMensais.AEC) || 0);
    const totalMensal = rbMensal + aecMensal;
    const bruto = (totalMensal / 30) * dias;
    const arred = arredondarAulasMagisterio(bruto);
    totalAulasExatas = arred.aulasExatas;
    totalAulasDesconto = arred.aulasArredondadas;
    arredondouParaCima = arred.arredondouParaCima;
    houveArredondamento = arred.aulasArredondadas !== Number(arred.aulasExatas.toFixed(2));
    saldosVazios = totalAulasDesconto > 0 && totalMensal === 0;

    let restante = totalAulasDesconto;
    for (const bucket of regra.ordemDesconto) {
      const base = bucket === 'AEC' ? aecMensal : rbMensal;
      const desc = Math.min(restante, Math.round(base));
      restante -= desc;
      detalhes.push({
        bucket,
        label: BUCKET_LABELS[bucket],
        base,
        exato: desc,
        desconto: desc,
        arredondouParaCima: false,
        houveArredondamento: false,
      });
    }
    naoAlocado = restante;
  } else if (regra.modoCalculo === 'PROPORCIONAL_30' && regra.modoDesconto === 'SEPARADO') {
    // Greve / Licença Negada / TRE: calcula separadamente em RB, AEC e AEJ
    for (const bucket of regra.ordemDesconto) {
      const base = Math.max(0, Number(input.cadastrosMensais[bucket]) || 0);
      const bruto = (base / 30) * dias;
      const arred = arredondarAulasMagisterio(bruto);
      totalAulasExatas += arred.aulasExatas;
      totalAulasDesconto += arred.aulasArredondadas;
      if (arred.arredondouParaCima) arredondouParaCima = true;
      if (arred.aulasArredondadas !== Number(arred.aulasExatas.toFixed(2))) {
        houveArredondamento = true;
      }
      detalhes.push({
        bucket,
        label: BUCKET_LABELS[bucket],
        base,
        exato: arred.aulasExatas,
        desconto: arred.aulasArredondadas,
        arredondouParaCima: arred.arredondouParaCima,
        houveArredondamento: arred.aulasArredondadas !== Number(arred.aulasExatas.toFixed(2)),
      });
    }
    saldosVazios =
      dias > 0 &&
      regra.ordemDesconto.every((b) => (Number(input.cadastrosMensais[b]) || 0) <= 0);
  }

  let resumoDesconto = '';
  let textoGerado = '';

  if (regra.id === 'folga_compensativa_ferias') {
    const diasFmt = String(Math.max(0, Math.round(dias))).padStart(2, '0');
    const restFmt =
      input.diasRestantes !== undefined && !Number.isNaN(Number(input.diasRestantes))
        ? String(Math.max(0, Math.round(Number(input.diasRestantes))))
        : '___';
    resumoDesconto = `${diasFmt} dia(s)`;
    textoGerado = regra.templateTexto
      .replace('{dias_falta}', diasFmt)
      .replace('{data_falta}', dataLabel)
      .replace('{dias_restantes}', restFmt);
  } else {
    const incluirPalavraFalta = regra.modoDesconto === 'SEPARADO';
    resumoDesconto = buildResumoDesconto(detalhes, incluirPalavraFalta);
    const dataPrefix = isPeriodo ? `aos dias ${dataLabel}` : `ao dia ${dataLabel}`;
    textoGerado = regra.templateTexto
      .replace('{resumo_desconto}', resumoDesconto)
      .replace('ao dia {data_falta}', dataPrefix)
      .replace('no dia {data_falta}', isPeriodo ? `nos dias ${dataLabel}` : `no dia ${dataLabel}`)
      .replace('em {data_falta}', isPeriodo ? `no período de ${dataLabel}` : `em ${dataLabel}`)
      .replace('{data_falta}', dataLabel)
      .replace('{mg_data}', input.mgData?.trim() ? formatDataBrCompleta(input.mgData) : '__/__/____')
      .replace('{mg_pagina}', input.mgPagina?.trim() || '__')
      .replace('{mg_coluna}', input.mgColuna?.trim() || '__');
  }

  // Garante que nenhuma menção à natureza da falta seja incluída na guia
  textoGerado = textoGerado.replace(/\s*\(?\s*natureza\s+da\s+falta[^)]*\)?/gi, '').trim();

  const virada =
    regra.id === 'folga_compensativa_ferias'
      ? verificarRiscoViradaAno(input.dataFim || input.dataInicio, input.diasRestantes)
      : { risco: false, mensagem: null };

  return {
    regra,
    totalAulasExatas: Number(totalAulasExatas.toFixed(4)),
    totalAulasDesconto,
    arredondouParaCima,
    houveArredondamento,
    detalhes,
    naoAlocado,
    saldosVazios,
    resumoDesconto,
    textoGerado,
    alertaViradaAno: virada.risco,
    mensagemViradaAno: virada.mensagem,
  };
}

export function gerarTextoRetornoAntecipadoFerias(params: {
  feriasInicio?: string;
  feriasFim?: string;
  dataRetorno?: string;
  diasUteisRestantes?: number | string;
}): string {
  const ini = params.feriasInicio?.trim() ? formatDataBrCompleta(params.feriasInicio) : '__/__/____';
  const fim = params.feriasFim?.trim() ? formatDataBrCompleta(params.feriasFim) : '__/__/____';
  const ret = params.dataRetorno?.trim() ? formatDataBrCompleta(params.dataRetorno) : '__/__/____';
  const restStr =
    params.diasUteisRestantes !== undefined && String(params.diasUteisRestantes).trim() !== ''
      ? String(Math.max(0, Math.round(Number(params.diasUteisRestantes) || 0)))
      : '___';

  return REGRA_RETORNO_ANTECIPADO_FERIAS.templateTexto
    .replace('{ferias_inicio}', ini)
    .replace('{ferias_fim}', fim)
    .replace('{data_retorno}', ret)
    .replace('{dias_uteis_restantes}', restStr);
}
