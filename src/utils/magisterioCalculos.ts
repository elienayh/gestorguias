import { obterComponenteCurricularPorExtenso } from './componentesCurricularesLookup';

export const TABELA_CARGA_HORARIA_MAGISTERIO: Record<number, number> = {
  1: 7,
  2: 14,
  3: 20,
  4: 27,
  5: 34,
  6: 41,
  7: 47,
  8: 54,
  9: 61,
  10: 68,
  11: 74,
  12: 81,
  13: 88,
  14: 95,
  15: 101,
  16: 108,
};

export interface CargaHorariaItem {
  aulasSemanais: number;
  horasSemanais: string;
  aulasMensais: number;
}

export const TABELA_CARGA_HORARIA_MAGISTERIO_LIST: CargaHorariaItem[] = [
  { aulasSemanais: 1, horasSemanais: '1h30min', aulasMensais: 7 },
  { aulasSemanais: 2, horasSemanais: '3h00min', aulasMensais: 14 },
  { aulasSemanais: 3, horasSemanais: '4h30min', aulasMensais: 20 },
  { aulasSemanais: 4, horasSemanais: '6h00min', aulasMensais: 27 },
  { aulasSemanais: 5, horasSemanais: '7h30min', aulasMensais: 34 },
  { aulasSemanais: 6, horasSemanais: '9h00min', aulasMensais: 41 },
  { aulasSemanais: 7, horasSemanais: '10h30min', aulasMensais: 47 },
  { aulasSemanais: 8, horasSemanais: '12h00min', aulasMensais: 54 },
  { aulasSemanais: 9, horasSemanais: '13h30min', aulasMensais: 61 },
  { aulasSemanais: 10, horasSemanais: '15h00min', aulasMensais: 68 },
  { aulasSemanais: 11, horasSemanais: '16h30min', aulasMensais: 74 },
  { aulasSemanais: 12, horasSemanais: '18h00min', aulasMensais: 81 },
  { aulasSemanais: 13, horasSemanais: '19h30min', aulasMensais: 88 },
  { aulasSemanais: 14, horasSemanais: '21h00min', aulasMensais: 95 },
  { aulasSemanais: 15, horasSemanais: '22h30min', aulasMensais: 101 },
  { aulasSemanais: 16, horasSemanais: '24h00min (Padrão Integral)', aulasMensais: 108 },
];

export const VALORES_REFERENCIA_SRE: Record<
  string,
  { vencimentoIntegral: number; valorDiaAula: number }
> = {
  'PEBD 1A': { vencimentoIntegral: 2920.79, valorDiaAula: 27.04 },
  'PEBS 1A': { vencimentoIntegral: 2774.76, valorDiaAula: 25.69 },
  'EEB D1': { vencimentoIntegral: 2920.79, valorDiaAula: 97.35 },
  'ATB 1A': { vencimentoIntegral: 2017.95, valorDiaAula: 67.26 },
  'ASB 1A': { vencimentoIntegral: 1621.0, valorDiaAula: 54.04 },
  'AEB D1': { vencimentoIntegral: 3650.97, valorDiaAula: 121.6 },
};

export const DEFAULT_TAXAS_GLOBAIS = {
  anoVigencia: 2026,
  salarioMinimo: 1621.0,
  aliquotaIpsemg: 3.2,
  tetoInss: 8475.55,
  cargos: VALORES_REFERENCIA_SRE,
};

export function mergeTaxasGlobais(raw?: Partial<typeof DEFAULT_TAXAS_GLOBAIS> | null) {
  const cargos: Record<string, { vencimentoIntegral: number; valorDiaAula: number }> = {};
  for (const [key, def] of Object.entries(VALORES_REFERENCIA_SRE)) {
    const incoming = raw?.cargos?.[key];
    cargos[key] = {
      vencimentoIntegral:
        typeof incoming?.vencimentoIntegral === 'number' && Number.isFinite(incoming.vencimentoIntegral)
          ? incoming.vencimentoIntegral
          : def.vencimentoIntegral,
      valorDiaAula:
        typeof incoming?.valorDiaAula === 'number' && Number.isFinite(incoming.valorDiaAula)
          ? incoming.valorDiaAula
          : def.valorDiaAula,
    };
  }
  if (raw?.cargos) {
    for (const [key, val] of Object.entries(raw.cargos)) {
      if (!cargos[key] && val && typeof val.vencimentoIntegral === 'number') {
        cargos[key] = {
          vencimentoIntegral: val.vencimentoIntegral,
          valorDiaAula: typeof val.valorDiaAula === 'number' ? val.valorDiaAula : 0,
        };
      }
    }
  }
  return {
    anoVigencia:
      typeof raw?.anoVigencia === 'number' && Number.isFinite(raw.anoVigencia)
        ? Math.round(raw.anoVigencia)
        : DEFAULT_TAXAS_GLOBAIS.anoVigencia,
    salarioMinimo:
      typeof raw?.salarioMinimo === 'number' && Number.isFinite(raw.salarioMinimo)
        ? raw.salarioMinimo
        : DEFAULT_TAXAS_GLOBAIS.salarioMinimo,
    aliquotaIpsemg:
      typeof raw?.aliquotaIpsemg === 'number' && Number.isFinite(raw.aliquotaIpsemg)
        ? raw.aliquotaIpsemg
        : DEFAULT_TAXAS_GLOBAIS.aliquotaIpsemg,
    tetoInss:
      typeof raw?.tetoInss === 'number' && Number.isFinite(raw.tetoInss)
        ? raw.tetoInss
        : DEFAULT_TAXAS_GLOBAIS.tetoInss,
    cargos,
  };
}

export function getAulasMensaisMagisterio(semanais: number): number {
  if (semanais <= 0) return 0;
  if (TABELA_CARGA_HORARIA_MAGISTERIO[semanais]) {
    return TABELA_CARGA_HORARIA_MAGISTERIO[semanais];
  }
  return Math.round(semanais * 6.75);
}

export function getAulasSemanaisFromMensais(mensais: number): number {
  if (mensais <= 0) return 0;
  for (const [semStr, men] of Object.entries(TABELA_CARGA_HORARIA_MAGISTERIO)) {
    if (men === mensais) return parseInt(semStr, 10);
  }
  return Math.max(1, Math.round(mensais / 6.75));
}

export function arredondarAulasMagisterio(valor: number): {
  aulasExatas: number;
  aulasArredondadas: number;
  fracao: number;
  arredondouParaCima: boolean;
} {
  if (valor <= 0) {
    return { aulasExatas: 0, aulasArredondadas: 0, fracao: 0, arredondouParaCima: false };
  }
  const inteiro = Math.floor(valor);
  const fracao = Number((valor - inteiro).toFixed(4));
  const arredondouParaCima = fracao >= 0.5;
  const aulasArredondadas = arredondouParaCima ? Math.ceil(valor) : inteiro;
  return {
    aulasExatas: valor,
    aulasArredondadas,
    fracao,
    arredondouParaCima,
  };
}

export function calcularAdicionalExigenciaCurricular(
  aulasSemanaisAEC: number,
  diasTrabalhados: number,
  valorHoraAula: number,
) {
  if (aulasSemanaisAEC <= 0) {
    return {
      aulasSemanais: 0,
      aulasMensais: 0,
      aulasPagas: 0,
      aulasExatas: 0,
      fracao: 0,
      arredondouParaCima: false,
      houveArredondamento: false,
      valorTotal: 0,
    };
  }
  const aulasMensais = getAulasMensaisMagisterio(aulasSemanaisAEC);
  if (diasTrabalhados === 30) {
    const valor = Number((aulasMensais * valorHoraAula).toFixed(2));
    return {
      aulasSemanais: aulasSemanaisAEC,
      aulasMensais,
      aulasPagas: aulasMensais,
      aulasExatas: aulasMensais,
      fracao: 0,
      arredondouParaCima: false,
      houveArredondamento: false,
      valorTotal: valor,
    };
  }
  const calcBruto = (aulasMensais / 30) * diasTrabalhados;
  const resArred = arredondarAulasMagisterio(calcBruto);
  const aulasPagas = resArred.aulasArredondadas;
  const valorTotal = Number((aulasPagas * valorHoraAula).toFixed(2));
  return {
    aulasSemanais: aulasSemanaisAEC,
    aulasMensais,
    aulasPagas,
    aulasExatas: resArred.aulasExatas,
    fracao: resArred.fracao,
    arredondouParaCima: resArred.arredondouParaCima,
    houveArredondamento: resArred.aulasArredondadas !== Number(resArred.aulasExatas.toFixed(2)),
    valorTotal,
  };
}

export function cleanInformacoes(txt?: string): string {
  if (!txt) return '';
  return String(txt)
    .replace('[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]\n', '')
    .replace('[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]', '')
    .trim();
}

export function formatDateBR(dateStr?: string): string {
  if (!dateStr || typeof dateStr !== 'string') return '--/--/----';
  const trimmed = dateStr.trim();
  if (!trimmed) return '--/--/----';
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length === 3) {
      const d = parts[0].padStart(2, '0');
      const m = parts[1].padStart(2, '0');
      let y = parts[2];
      if (y.length === 2) y = `20${y}`;
      return `${d}/${m}/${y}`;
    }
    if (parts.length === 2) {
      return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}`;
    }
    return trimmed;
  }
  if (trimmed.includes('-')) {
    const dateOnly = trimmed.split('T')[0];
    const parts = dateOnly.split('-');
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
      }
      if (parts[2].length === 4) {
        return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
      }
    }
  }
  return trimmed;
}

export function resolveCargoSimbolo(srv: any): string {
  const c = String(srv?.cargo || '').trim().toUpperCase();
  if (/^(PEB|ASB|ATB|EEB|AEB)[A-Z0-9]?$/.test(c) || (c.length >= 3 && !/^\d+$/.test(c) && c !== 'GRAU')) {
    return c;
  }
  const info = String(srv?.informacoes || srv?.informacoes_adicionais || '').toUpperCase();
  if (info.includes('74-325') || info.includes('74/325') || info.includes('ASB')) {
    return info.includes('ASBD') ? 'ASBD' : 'ASB';
  }
  if (
    info.includes('07-185') ||
    info.includes('11-378') ||
    info.includes('11-379') ||
    info.includes('11-380') ||
    info.includes('11-180') ||
    info.includes('PEB')
  ) {
    return 'PEBD';
  }
  if (info.includes('72-') || info.includes('ATB')) return info.includes('ATBD') ? 'ATBD' : 'ATB';
  if (info.includes('73-') || info.includes('EEB')) return info.includes('EEBD') ? 'EEBD' : 'EEB';
  if (info.includes('71-') || info.includes('AEB')) return info.includes('AEBD') ? 'AEBD' : 'AEB';
  return c || 'PEBD';
}

export function formatarInformacoesAdicionaisPorTipo(servidor: any): string {
  if (!servidor) return '';

  const motivoCod = servidor.motivo_codigo;
  const rawInfo = String(servidor.informacoes || servidor.informacoes_adicionais || '').trim();
  const isDispensa =
    Number(motivoCod) === 2 ||
    servidor.is_dispensa === true ||
    /^QI\s+DE\s+DISPENSA\b|^DISPENSA\s+EM\b/i.test(rawInfo);

  if (isDispensa) {
    if (/^Dispensa\s+em\s+\d{2}\/\d{2}\/\d{4}/i.test(rawInfo)) {
      return cleanInformacoes(rawInfo);
    }
    const dt = formatDateBR(servidor.periodo_inicio || servidor.data_dispensa || '');
    const grp = servidor.grupo_codigo || servidor.grupo || '10';
    const nat = servidor.natureza_codigo || servidor.natureza || '102';
    return `Dispensa em ${dt} Nat. (${grp}-${nat})`;
  }

  const dtIni = formatDateBR(servidor.periodo_inicio || servidor.data_inicio || '');
  const dtFim = formatDateBR(servidor.periodo_fim || servidor.data_fim || '');
  const taxacao = String(servidor.taxacao || 'PROCESSADO').toUpperCase();
  const linhaVigencia = `QI DE CONTRATAÇÃO DE ${dtIni} A ${dtFim} (${taxacao})`;

  const rawLinhas = Array.isArray(servidor.linhas_atribuicao) ? servidor.linhas_atribuicao : [];
  if (rawLinhas.length === 0) {
    if (rawInfo) return cleanInformacoes(rawInfo);
    const natFull =
      servidor.grupo_codigo && servidor.natureza_codigo
        ? `${servidor.grupo_codigo}-${servidor.natureza_codigo}`
        : '';
    return natFull ? `${linhaVigencia}\nNAT. ${natFull}` : linhaVigencia;
  }

  const linhasFormatadas: string[] = [linhaVigencia];
  const aecCodes = new Set([
    '11-278',
    '11-279',
    '11-287',
    '11-288',
    '11-289',
    '11-378',
    '11-379',
    '11-380',
    '11-387',
    '11-388',
    '11-389',
  ]);

  for (const item of rawLinhas) {
    const ch = item.campo18_carga_horaria || item.carga_horaria || item;
    const gnat = item.campo16_grupo_natureza || {};
    const grp = gnat.grupo_codigo || item.grupo_codigo || servidor.grupo_codigo || '';
    const nat = gnat.natureza_codigo || item.natureza_codigo || servidor.natureza_codigo || '';
    const natFull = grp && nat ? `${grp}-${nat}` : nat || '';
    const tipo = ch.tipo || '1';
    const nivel = ch.nivel || '3';
    const modal = ch.modalidade || '3';
    const componenteBruto = ch.materia || ch.componente || '';
    const componenteExtenso = obterComponenteCurricularPorExtenso(componenteBruto);
    const aulas = ch.aulas || ch.quantidade || 0;
    const turno = ch.turno || '';

    const isAEC =
      aecCodes.has(natFull) ||
      ['278', '279', '287', '288', '289', '378', '379', '380', '387', '388', '389'].includes(nat) ||
      String(componenteBruto).toUpperCase().includes('AEC') ||
      String(componenteExtenso).toUpperCase().includes('AEC');

    const sigla = isAEC ? 'AEC' : 'RB';
    const parteComponente = componenteExtenso ? `${componenteExtenso} – ` : '';
    const cleanTurno = String(turno).replace(/\s*(horas?|h)\b/gi, '').trim();
    const turnoStr = cleanTurno ? ` – TURNO ${cleanTurno}` : '';
    linhasFormatadas.push(
      `NAT. ${natFull} – TIPO ${tipo} – NÍVEL ${nivel} – MODAL ${modal} – ${parteComponente}${sigla} ${aulas}${turnoStr}`,
    );
  }

  return linhasFormatadas.join('\n');
}

export interface CargaHorariaExtracao {
  aulasSemanais: number;
  aulasMensais: number;
  origemTexto: string;
  rbAulas: number;
  aecAulas: number;
  detalhes: string;
}

export function extrairCargaHorariaMagisterioQI(srv: any): CargaHorariaExtracao {
  if (!srv) {
    return {
      aulasSemanais: 16,
      aulasMensais: 108,
      origemTexto: 'RB 16 (16 h/a)',
      rbAulas: 16,
      aecAulas: 0,
      detalhes: 'Carga horária padrão integral (16 h/a semanais = 108 mensais).',
    };
  }

  let rbTotal = 0;
  let aecTotal = 0;
  let found = false;

  if (Array.isArray(srv.linhas_atribuicao) && srv.linhas_atribuicao.length > 0) {
    for (const l of srv.linhas_atribuicao) {
      const ch = l.campo18_carga_horaria || l.carga_horaria || l;
      const gnat = l.campo16_grupo_natureza || {};
      const nat = String(gnat.natureza_codigo || l.natureza_codigo || srv.natureza_codigo || '');
      const grp = String(gnat.grupo_codigo || l.grupo_codigo || srv.grupo_codigo || '');
      const comp = String(ch.materia || ch.componente || l.componente || '');
      const sigla = String(l.sigla || ch.sigla || '').toUpperCase();
      const qtd = Number(ch.aulas || ch.quantidade || 0);

      const isAEC =
        nat === '378' ||
        nat === '379' ||
        nat === '380' ||
        grp === '11' ||
        comp.toUpperCase().includes('AEC') ||
        sigla === 'AEC';

      if (qtd > 0) {
        if (isAEC) aecTotal += qtd;
        else rbTotal += qtd;
        found = true;
      }
    }
  }

  const formattedInfo = formatarInformacoesAdicionaisPorTipo(srv);
  const combinedText = `${srv.informacoes || ''}\n${srv.informacoes_adicionais || ''}\n${formattedInfo}`;

  if (!found || (rbTotal === 0 && aecTotal === 0)) {
    for (const line of combinedText.split('\n')) {
      const uLine = line.toUpperCase();
      const aecMatch = uLine.match(/\bAEC\s*[:=-]?\s*(\d+)/i);
      if (aecMatch) aecTotal += parseInt(aecMatch[1], 10);
      const rbMatch = uLine.match(/\bRB\s*[:=-]?\s*(\d+)/i);
      if (rbMatch) rbTotal += parseInt(rbMatch[1], 10);
    }
  }

  if (rbTotal === 0 && aecTotal === 0 && Number(srv.aulas_mensais) > 0) {
    const sem = getAulasSemanaisFromMensais(Number(srv.aulas_mensais));
    rbTotal = sem;
  }
  if (rbTotal === 0 && aecTotal === 0) rbTotal = 16;
  if (rbTotal === 0 && aecTotal > 0) rbTotal = 16;

  rbTotal = Math.max(1, Math.min(16, rbTotal));
  aecTotal = Math.max(0, Math.min(16, aecTotal));

  const aulasSemanais = rbTotal;
  const aulasMensais = Number(srv.aulas_mensais) > 0 ? Number(srv.aulas_mensais) : getAulasMensaisMagisterio(rbTotal);
  const origemTexto =
    aecTotal > 0
      ? `RB ${rbTotal} + AEC ${aecTotal} (${rbTotal} h/a RB + ${aecTotal} h/a AEC)`
      : `RB ${rbTotal} (${rbTotal} h/a semanais)`;

  return {
    aulasSemanais,
    aulasMensais,
    origemTexto,
    rbAulas: rbTotal,
    aecAulas: aecTotal,
    detalhes: `Extraído do QI: ${origemTexto} → ${aulasMensais} aulas mensais base (Tabela SEE-MG).`,
  };
}

function parseDataBr(dtStr: string): { dia: number; mes: number; ano: number; formatted: string } | null {
  if (!dtStr || typeof dtStr !== 'string') return null;
  const s = dtStr.trim();
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const ano = parseInt(isoMatch[1], 10);
    const mes = parseInt(isoMatch[2], 10);
    const dia = parseInt(isoMatch[3], 10);
    return {
      dia,
      mes,
      ano,
      formatted: `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`,
    };
  }
  const brMatch = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (brMatch) {
    const dia = parseInt(brMatch[1], 10);
    const mes = parseInt(brMatch[2], 10);
    const ano = parseInt(brMatch[3], 10);
    return {
      dia,
      mes,
      ano,
      formatted: `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`,
    };
  }
  return null;
}

export interface PeriodoCalculoResultado {
  dataInicioQI: string;
  dataTerminoQI: string;
  periodoOriginalFormatado: string;
  periodoBaseInicio: string;
  periodoBaseTermino: string;
  periodoBaseFormatado: string;
  diasTrabalhados: number;
  mesCompetencia: string;
  mesNome: string;
  isDispensa: boolean;
  explicacao: string;
}

function getNomeMesCompetencia(m: number): string {
  const meses = [
    '',
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  return meses[m] || '';
}

export function calcularPeriodoMesQI(servidor: any): PeriodoCalculoResultado {
  if (!servidor) {
    return {
      dataInicioQI: '',
      dataTerminoQI: '',
      periodoOriginalFormatado: '',
      periodoBaseInicio: '01/08/2026',
      periodoBaseTermino: '30/08/2026',
      periodoBaseFormatado: '01/08/2026 a 30/08/2026',
      diasTrabalhados: 30,
      mesCompetencia: '08/2026',
      mesNome: 'Agosto/2026',
      isDispensa: false,
      explicacao: 'Cálculo padrão de mês comercial integral (30 dias).',
    };
  }

  const rawInfo = String(servidor.informacoes || servidor.informacoes_adicionais || '').trim();
  const isDispensa =
    Number(servidor.motivo_codigo) === 2 ||
    servidor.is_dispensa === true ||
    rawInfo.toUpperCase().includes('DISPENSA EM') ||
    rawInfo.toUpperCase().includes('QI DE DISPENSA');

  let dtInicio = servidor.periodo_inicio || servidor.data_inicio || '';
  let dtFim = servidor.periodo_fim || servidor.data_fim || '';

  if (!dtInicio || (!dtFim && !isDispensa)) {
    const rangeMatch = rawInfo.match(
      /(\d{1,2}[/-]\d{1,2}[/-]\d{4})\s*(?:a|A|à|À|até|ATÉ|-|ao dia)\s*(\d{1,2}[/-]\d{1,2}[/-]\d{4})/,
    );
    if (rangeMatch) {
      if (!dtInicio) dtInicio = rangeMatch[1];
      if (!dtFim) dtFim = rangeMatch[2];
    }
  }

  if (isDispensa) {
    const parsedDisp = parseDataBr(servidor.data_dispensa || dtInicio || dtFim);
    if (parsedDisp) {
      const diaDisp = Math.max(1, Math.min(30, parsedDisp.dia));
      const mesStr = String(parsedDisp.mes).padStart(2, '0');
      const anoStr = String(parsedDisp.ano);
      return {
        dataInicioQI: `01/${mesStr}/${anoStr}`,
        dataTerminoQI: parsedDisp.formatted,
        periodoOriginalFormatado: `Dispensa em ${parsedDisp.formatted}`,
        periodoBaseInicio: `01/${mesStr}/${anoStr}`,
        periodoBaseTermino: `${String(diaDisp).padStart(2, '0')}/${mesStr}/${anoStr}`,
        periodoBaseFormatado: `01/${mesStr}/${anoStr} a ${String(diaDisp).padStart(2, '0')}/${mesStr}/${anoStr}`,
        diasTrabalhados: diaDisp,
        mesCompetencia: `${mesStr}/${anoStr}`,
        mesNome: `${getNomeMesCompetencia(parsedDisp.mes)}/${anoStr}`,
        isDispensa: true,
        explicacao: `QI de Dispensa: apurado de 01/${mesStr}/${anoStr} a ${parsedDisp.formatted} (${diaDisp} dias no mês base 30).`,
      };
    }
  }

  const parsedIni = parseDataBr(dtInicio);
  if (parsedIni) {
    const mesStr = String(parsedIni.mes).padStart(2, '0');
    const anoStr = String(parsedIni.ano);
    let diaFimCalculo = 30;
    const parsedFim = parseDataBr(dtFim);
    if (parsedFim && parsedFim.mes === parsedIni.mes && parsedFim.ano === parsedIni.ano) {
      diaFimCalculo = Math.min(parsedFim.dia, 30);
    }
    const diaIniEfetivo = Math.min(parsedIni.dia, 30);
    const dias =
      Number(servidor.dias) > 0
        ? Math.min(30, Number(servidor.dias))
        : Math.max(1, Math.min(30, diaFimCalculo - diaIniEfetivo + 1));

    const baseIni = `${String(parsedIni.dia).padStart(2, '0')}/${mesStr}/${anoStr}`;
    const baseFim = `${String(diaFimCalculo).padStart(2, '0')}/${mesStr}/${anoStr}`;
    return {
      dataInicioQI: parsedIni.formatted,
      dataTerminoQI: parsedFim ? parsedFim.formatted : '',
      periodoOriginalFormatado: parsedFim
        ? `${parsedIni.formatted} a ${parsedFim.formatted}`
        : parsedIni.formatted,
      periodoBaseInicio: baseIni,
      periodoBaseTermino: baseFim,
      periodoBaseFormatado: `${baseIni} a ${baseFim}`,
      diasTrabalhados: dias,
      mesCompetencia: `${mesStr}/${anoStr}`,
      mesNome: `${getNomeMesCompetencia(parsedIni.mes)}/${anoStr}`,
      isDispensa: false,
      explicacao: `Base no mês ${mesStr}/${anoStr}: ${dias} dia(s) apurados.`,
    };
  }

  return {
    dataInicioQI: '',
    dataTerminoQI: '',
    periodoOriginalFormatado: 'Mês Completo',
    periodoBaseInicio: '01/08/2026',
    periodoBaseTermino: '30/08/2026',
    periodoBaseFormatado: '01/08/2026 a 30/08/2026',
    diasTrabalhados: Number(servidor.dias) || 30,
    mesCompetencia: '08/2026',
    mesNome: 'Agosto/2026',
    isDispensa: false,
    explicacao: 'Cálculo com mês comercial de 30 dias.',
  };
}

export interface GroupedServerRow {
  rowKey: string;
  isFirstInGroup: boolean;
  groupTotalRows: number;
  masp: string;
  adm: string;
  nome: string;
  cargo: string;
  cod_sit_ex: string;
  cod_sit_af: string;
  infoAdicional: string;
  isAfastamentoRow: boolean;
  afSeq?: number;
  startFormatted?: string;
  endFormatted?: string;
  motivoText?: string;
  rawSrv: any;
}

export function buildGroupedServerRows(servidores: any[]): GroupedServerRow[] {
  if (!Array.isArray(servidores) || servidores.length === 0) return [];
  const mapGroup = new Map<string, any[]>();
  const maspOrder: string[] = [];

  for (const srv of servidores) {
    const rawMasp = String(srv?.masp || '').trim();
    const key = rawMasp || `UNASSIGNED_${Math.random()}`;
    if (!mapGroup.has(key)) {
      mapGroup.set(key, []);
      maspOrder.push(key);
    }
    mapGroup.get(key)!.push(srv);
  }

  const rows: GroupedServerRow[] = [];
  for (const maspKey of maspOrder) {
    const srvList = mapGroup.get(maspKey)!;
    let groupTotalRows = 0;
    for (const srv of srvList) {
      groupTotalRows += 1;
      if (Array.isArray(srv.historico_afastamentos)) {
        groupTotalRows += srv.historico_afastamentos.length;
      }
    }

    let isFirstInGroup = true;
    let afCounter = 1;
    for (let sIdx = 0; sIdx < srvList.length; sIdx++) {
      const srv = srvList[sIdx];
      rows.push({
        rowKey: `main-${maspKey}-${sIdx}-${srv.adm || ''}`,
        isFirstInGroup,
        groupTotalRows,
        masp: srv.masp || '',
        adm: srv.adm || '01',
        nome: srv.nome || '',
        cargo: resolveCargoSimbolo(srv),
        cod_sit_ex: srv.cod_sit_ex || '-',
        cod_sit_af: srv.cod_sit_af || '-',
        infoAdicional: formatarInformacoesAdicionaisPorTipo(srv),
        isAfastamentoRow: false,
        rawSrv: srv,
      });
      isFirstInGroup = false;

      if (Array.isArray(srv.historico_afastamentos)) {
        for (let aIdx = 0; aIdx < srv.historico_afastamentos.length; aIdx++) {
          const af = srv.historico_afastamentos[aIdx];
          const afCode = af.cod_sit_af?.trim() || `A${afCounter}`;
          const startFormatted = formatDateBR(af.inicio);
          const endFormatted = formatDateBR(af.fim);
          const motivoText =
            af.observacao?.trim() || af.motivo?.trim() || af.descricao?.trim() || 'Não informado';
          rows.push({
            rowKey: `af-${maspKey}-${sIdx}-${aIdx}`,
            isFirstInGroup: false,
            groupTotalRows,
            masp: srv.masp || '',
            adm: srv.adm || '01',
            nome: srv.nome || '',
            cargo: resolveCargoSimbolo(srv),
            cod_sit_ex: '-',
            cod_sit_af: afCode,
            infoAdicional: `Afastamento ${afCounter}: ${startFormatted} a ${endFormatted} | Motivo: ${motivoText}`,
            isAfastamentoRow: true,
            afSeq: afCounter,
            startFormatted,
            endFormatted,
            motivoText,
            rawSrv: srv,
          });
          afCounter += 1;
        }
      }
    }
  }
  return rows;
}
