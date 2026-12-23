// --- Sort Servidores Utility: Alphabetical Order & Sequential Tie-Breaking ---

export function parseDateToTimestamp(dateStr?: string | null): number {
  if (!dateStr || typeof dateStr !== "string") return Infinity;
  const cleaned = dateStr.trim();
  if (!cleaned) return Infinity;

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const brMatch = cleaned.match(/\b(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})\b/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, "0");
    const month = brMatch[2].padStart(2, "0");
    const year = brMatch[3];
    const ts = new Date(`${year}-${month}-${day}T00:00:00Z`).getTime();
    if (!isNaN(ts)) return ts;
  }

  // YYYY-MM-DD
  const isoMatch = cleaned.match(/\b(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})\b/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, "0");
    const day = isoMatch[3].padStart(2, "0");
    const ts = new Date(`${year}-${month}-${day}T00:00:00Z`).getTime();
    if (!isNaN(ts)) return ts;
  }

  // MM/YYYY or MM_YYYY
  const myMatch = cleaned.match(/\b(\d{1,2})[\/\._-](\d{4})\b/);
  if (myMatch) {
    const month = myMatch[1].padStart(2, "0");
    const year = myMatch[2];
    const ts = new Date(`${year}-${month}-01T00:00:00Z`).getTime();
    if (!isNaN(ts)) return ts;
  }

  return Infinity;
}

export function normalizeName(name?: string | null): string {
  if (!name || typeof name !== "string") return "";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // remove accents & diacritics
    .replace(/[^a-zA-Z0-9\s]/g, "") // remove special characters
    .trim()
    .toUpperCase();
}

export function getAdmissionDateTimestamp(srv: any): number {
  if (!srv) return Infinity;

  // 1. Direct property
  const directDate = srv.data_admissao || srv.admissao || srv.dt_admissao || srv.dataAdmissao || srv.data_admissao_servidor;
  if (directDate) {
    const ts = parseDateToTimestamp(String(directDate));
    if (ts !== Infinity) return ts;
  }

  // 2. Extract from informacoes or observacao text
  const info = String(srv.informacoes || srv.observacao || srv.info || "");
  if (info) {
    const match = info.match(/(?:ADMISSÃO|ADMISSAO|ADMITIDO|EXERCÍCIO A PARTIR DE|EXERCICIO A PARTIR DE|DT\.?\s*ADM):\s*(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i) ||
                  info.match(/(?:ADMISSÃO|ADMISSAO)\s+EM\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i) ||
                  info.match(/EXERCÍCIO\s+A\s+PARTIR\s+DE\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i) ||
                  info.match(/EXERCICIO\s+A\s+PARTIR\s+DE\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i);
    if (match && match[1]) {
      const ts = parseDateToTimestamp(match[1]);
      if (ts !== Infinity) return ts;
    }
  }

  return Infinity;
}

export function getPeriodStartDateTimestamp(srv: any, docContext?: any): number {
  if (srv) {
    // 1. Direct property on srv
    const directDate = srv.data_inicio || srv.inicio || srv.data_periodo || srv.periodo_inicio || srv.periodo;
    if (directDate) {
      const ts = parseDateToTimestamp(String(directDate));
      if (ts !== Infinity) return ts;
    }

    // 2. Extract from informacoes or observacao text
    const info = String(srv.informacoes || srv.observacao || srv.info || "");
    if (info) {
      const matchContratacao = info.match(/(?:CONTRATAÇÃO|CONTRATACAO|PERÍODO|PERIODO|DE)\s+DE?\s*(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})\s+A\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i) ||
                               info.match(/DE\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})\s+A\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/i) ||
                               info.match(/(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})\s+A\s+(\d{2}[\/\.-]\d{2}[\/\.-]\d{4})/);
      if (matchContratacao && matchContratacao[1]) {
        const ts = parseDateToTimestamp(matchContratacao[1]);
        if (ts !== Infinity) return ts;
      }
    }
  }

  // 3. Fallback to document level context
  if (docContext) {
    const docDate = docContext.data_inicio || docContext.inicio || docContext.periodo_inicio || docContext.mes_referencia || docContext.periodo;
    if (docDate) {
      const ts = parseDateToTimestamp(String(docDate));
      if (ts !== Infinity) return ts;
    }
  }

  return Infinity;
}

function sanitizeCampo05InfoString(rawInfo: string): string {
  if (!rawInfo) return "";
  let cleaned = String(rawInfo)
    .replace(/\r\n?/g, "\n")
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]\n", "")
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]", "")
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*[|lI1\]\}]+(?=\s|$|[A-ZÀ-Ÿ0-9])/gi,
      (_m, s) => `(${String(s).toUpperCase()})\n`
    )
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*(?=\n|$)/gi,
      (_m, s) => `(${String(s).toUpperCase()})`
    )
    .replace(/\)\s*\(/g, ")\n(")
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*\)\s*(?=(?:QI\s+DE\b|Dispensa\s+em\b|MASP\b|EM\s+SUBST|NAT\.?\s*\d))/gi,
      (_m, s) => `(${String(s).toUpperCase()})\n`
    )
    .replace(
      /([^\n])\s+(?=(?:QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|DISPENSA)|Dispensa\s+em\s+\d{2}\/\d{2}\/\d{4}|EM\s+SUBST\.?\s+MASP\b))/gi,
      "$1\n"
    )
    .replace(/\(\s*(PROCESSAD[OA])\s*\)/gi, (_m, s) => `(${String(s).toUpperCase()})`)
    .replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1");

  const lines = cleaned.split("\n").map(l => l.trim()).filter(Boolean);
  const kept: string[] = [];
  let sawHeader = false;
  for (const line of lines) {
    const u = line.toUpperCase();
    const isHeader =
      /^QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|CONTRATACAO|DISPENSA)\b/.test(u) ||
      /^DISPENSA\s+EM\s+\d{2}\/\d{2}\/\d{4}\b/.test(u);
    if (isHeader) {
      if (sawHeader) break;
      sawHeader = true;
    }
    kept.push(line);
  }
  return kept.join("\n").trim();
}

export function normalizeDispensaInformacoesItem(srv: any): any {
  if (!srv || typeof srv !== "object") return srv;
  const rawInfo = sanitizeCampo05InfoString(String(srv.informacoes || srv.informacoes_adicionais || ""));
  const infoLines = rawInfo.split("\n").map(l => l.trim()).filter(Boolean);
  const firstLineUpper = (infoLines[0] || "").toUpperCase();
  const infoUpper = rawInfo.toUpperCase();
  
  // 1. Determine Motivo Code (Campo 5)
  const motivoCode = srv.motivo_codigo ?? srv.motivo_qi ?? srv.motivo;
  
  // Check if explicitly marked as error or illegible
  const isCaso1Error = 
    srv.is_caso1_error === true || 
    infoUpper.includes("ERRO NA LEITURA DO MOTIVO") ||
    infoUpper.includes("CAMPO 5 EM BRANCO");

  // CASO 1: Explicit Error
  if (isCaso1Error && !srv.motivo_manual_selected) {
    const errorMsg = "Erro na leitura do Motivo (Campo 5). Por favor, selecione manualmente se este documento é um Contrato ou uma Dispensa para prosseguir.";
    return {
      ...srv,
      motivo_codigo: null,
      is_dispensa: false,
      is_caso1_error: true,
      taxacao: "ERRO_LEITURA",
      informacoes: errorMsg,
      informacoes_adicionais: errorMsg
    };
  }

  const numericMotivo = Number(motivoCode);
  const isExplicitContratoHeader = /^QI\s+DE\s+CONTRATA[ÇC][ÃA]O\b|^QI\s+DE\s+CONTRATACAO\b/.test(firstLineUpper);
  const isExplicitDispensaHeader = /^(?:QI\s+DE\s+DISPENSA|DISPENSA\s+EM\b|RESCIS[ÃA]O\b)/.test(firstLineUpper);

  const isExplicitDispensa = !isExplicitContratoHeader && (
    numericMotivo === 2 || 
    srv.is_dispensa === true || 
    isExplicitDispensaHeader ||
    (!numericMotivo && (firstLineUpper.includes("DISPENSA") || firstLineUpper.includes("RESCISÃO") || firstLineUpper.includes("RESCISAO")))
  );

  // CASO 3: Dispensa (Motivo 2)
  if (isExplicitDispensa) {
    let dataDispensa = srv.periodo_inicio || srv.data_inicio || srv.inicio || srv.data_dispensa || srv.data_desligamento || srv.campo17_inicio || "";
    
    if (dataDispensa && dataDispensa.includes("-") && dataDispensa.length === 10) {
      const parts = dataDispensa.split("-");
      if (parts.length === 3 && parts[0].length === 4) {
        dataDispensa = `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
    }

    if (!dataDispensa) {
      const dateMatches = rawInfo.match(/(\d{2}\/\d{2}\/\d{4})/g);
      if (dateMatches && dateMatches.length > 0) {
        dataDispensa = dateMatches[0];
      }
    }

    let group = srv.grupo_codigo || srv.grupo || "10";
    let nature = srv.natureza_codigo || srv.natureza || "102";
    const natMatch = rawInfo.match(/NAT\.?\s*\(?(\d{1,3})[-–\s]+(\d{1,3})\)?/i) || rawInfo.match(/NAT\.?\s*(\d{1,3})[-–\s]+(\d{1,3})/i);
    if (natMatch) {
      group = natMatch[1];
      nature = natMatch[2];
    }

    const taxacao = srv.taxacao || (infoUpper.includes("DEVOLVIDO") ? "DEVOLVIDO" : "PROCESSADO");
    const resultString = `Dispensa em ${dataDispensa || "DD/MM/AAAA"} Nat. (${group}-${nature})`;

    return {
      ...srv,
      motivo_codigo: 2,
      is_dispensa: true,
      is_caso1_error: false,
      periodo_inicio: dataDispensa,
      grupo_codigo: group,
      natureza_codigo: nature,
      taxacao: taxacao,
      informacoes: resultString,
      informacoes_adicionais: resultString
    };
  }

  // CASO 2: Contrato Magistério / Função Pública (Motivo 1 ou 3 ou Padrão)
  let inicio = srv.periodo_inicio || srv.data_inicio || srv.inicio || "";
  let fim = srv.periodo_fim || srv.data_fim || srv.fim || "";

  if (!inicio || !fim) {
    const dateMatches = rawInfo.match(/(\d{2}\/\d{2}\/\d{4})/g);
    if (dateMatches && dateMatches.length >= 2) {
      if (!inicio) inicio = dateMatches[0];
      if (!fim) fim = dateMatches[1];
    } else if (dateMatches && dateMatches.length === 1) {
      if (!inicio) inicio = dateMatches[0];
      if (!fim) fim = dateMatches[0];
    }
  }

  const group = srv.grupo_codigo || srv.grupo || "";
  const nature = srv.natureza_codigo || srv.natureza || "";
  
  let natSuffix = "";
  if (group && nature && !rawInfo.includes(`NAT. ${group}-${nature}`)) {
    natSuffix = ` - NAT. ${group}-${nature}`;
  }

  const taxacao = srv.taxacao || (infoUpper.includes("DEVOLVIDO") ? "DEVOLVIDO" : "PROCESSADO");
  let contractInfo = rawInfo;
  const headerLine = `QI DE CONTRATAÇÃO DE ${inicio || "DD/MM/AAAA"} A ${fim || "DD/MM/AAAA"}${natSuffix} (${taxacao})`;

  if (!rawInfo || rawInfo.includes("Erro na leitura") || rawInfo.includes("CAMPO 5 EM BRANCO")) {
    contractInfo = headerLine;
  } else if (rawInfo.startsWith("QI DE DISPENSA")) {
    const lines = rawInfo.split("\n");
    lines[0] = headerLine;
    contractInfo = lines.join("\n");
  } else if (!rawInfo.includes("QI DE CONTRATAÇÃO") && !rawInfo.includes("QI DE CONTRATACAO")) {
    contractInfo = `${headerLine}\n${rawInfo}`;
  }

  contractInfo = contractInfo
    .replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1")
    .replace(/\bTURNO\s*(\d+)\s*Horas\b/g, "TURNO $1")
    .replace(/\bTURNO\s*(\d+)\s*horas\b/g, "TURNO $1");

  return {
    ...srv,
    motivo_codigo: numericMotivo || 1,
    is_dispensa: false,
    is_caso1_error: false,
    periodo_inicio: inicio,
    periodo_fim: fim,
    taxacao: taxacao,
    informacoes: contractInfo,
    informacoes_adicionais: contractInfo
  };
}

export function normalizeDispensaInformacoes(servidores: any[]): any[] {
  if (!Array.isArray(servidores)) return servidores;
  return servidores.map(normalizeDispensaInformacoesItem);
}

export function sortServidores<T = any>(servidores: T[], docContext?: any): T[] {
  if (!Array.isArray(servidores)) {
    return servidores || [];
  }

  const normalized = servidores.map(normalizeDispensaInformacoesItem);

  if (normalized.length <= 1) {
    return normalized;
  }

  return [...normalized].sort((a: any, b: any) => {
    const rawNameA = String(a?.nome || a?.nome_completo || a?.name || "").trim();
    const rawNameB = String(b?.nome || b?.nome_completo || b?.name || "").trim();

    // Special placeholder "SEM MOVIMENTAÇÃO DE PESSOAL NO PERÍODO"
    if (rawNameA === "SEM MOVIMENTAÇÃO DE PESSOAL NO PERÍODO") return -1;
    if (rawNameB === "SEM MOVIMENTAÇÃO DE PESSOAL NO PERÍODO") return 1;

    const normA = normalizeName(rawNameA);
    const normB = normalizeName(rawNameB);

    // 1. Primary Rule: Alphabetical Order Ascending (A to Z), ignoring accents & special chars
    const nameComp = normA.localeCompare(normB, "pt-BR", { sensitivity: "base" });
    if (nameComp !== 0) {
      return nameComp;
    }

    // 2. First Tie-Breaker: Data de Admissão (da mais antiga para a mais recente)
    const admA = getAdmissionDateTimestamp(a);
    const admB = getAdmissionDateTimestamp(b);
    if (admA !== admB) {
      return admA - admB;
    }

    // 3. Second Tie-Breaker: Data do Período (Data de Início do período do QI, da mais antiga para a mais recente)
    const perA = getPeriodStartDateTimestamp(a, docContext);
    const perB = getPeriodStartDateTimestamp(b, docContext);
    if (perA !== perB) {
      return perA - perB;
    }

    // 4. Stable Fallback: MASP or ADM
    const maspA = String(a?.masp || "").replace(/\D/g, "");
    const maspB = String(b?.masp || "").replace(/\D/g, "");
    if (maspA !== maspB) {
      return maspA.localeCompare(maspB);
    }

    const admNumA = Number(a?.adm || 0);
    const admNumB = Number(b?.adm || 0);
    return admNumA - admNumB;
  });
}
