export interface Campo05ComplianceResult {
  compliant: boolean;
  issues: string[];
}

export interface SanitizedGuiaResult {
  data: any;
  autoFixedCount: number;
  complianceIssues: Array<{
    index: number;
    nome: string;
    masp: string;
    issues: string[];
  }>;
}

/**
 * Sanitiza o texto bruto do Campo 05 (Informações Adicionais / Bloco de RH) no frontend,
 * corrigindo tokens truncados/colados (ex: "(ProcessadolQI", "(PROCESSADO)QI") e
 * descartando vazamentos de registros subsequentes.
 */
export function sanitizeCampo05ClientText(rawText?: string | null): string {
  if (!rawText) return "";

  let cleaned = String(rawText)
    .replace(/\r\n?/g, "\n")
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]\n", "")
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]", "")
    // Corrige parêntese de fechamento corrompido por OCR/PDF: "(ProcessadolQI" -> "(PROCESSADO)\nQI"
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*[|lI1\]\}]+(?=\s|$|[A-ZÀ-Ÿ0-9])/gi,
      (_m, statusWord) => `(${String(statusWord).toUpperCase()})\n`
    )
    // Corrige parêntese ausente em fim de linha
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*(?=\n|$)/gi,
      (_m, statusWord) => `(${String(statusWord).toUpperCase()})`
    )
    // Separa parênteses colados
    .replace(/\)\s*\(/g, ")\n(")
    // Separa status colado ao cabeçalho do próximo bloco
    .replace(
      /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*\)\s*(?=(?:QI\s+DE\b|Dispensa\s+em\b|MASP\b|EM\s+SUBST|NAT\.?\s*\d))/gi,
      (_m, statusWord) => `(${String(statusWord).toUpperCase()})\n`
    )
    // Separa blocos QI DE CONTRATAÇÃO / DISPENSA / EM SUBST colados na mesma linha
    .replace(
      /([^\n])\s+(?=(?:QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|DISPENSA)|Dispensa\s+em\s+\d{2}\/\d{2}\/\d{4}|EM\s+SUBST\.?\s+MASP\b))/gi,
      "$1\n"
    )
    .replace(/\(\s*(PROCESSAD[OA])\s*\)/gi, (_m, statusWord) => `(${String(statusWord).toUpperCase()})`)
    .replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1");

  const lines = cleaned
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  const isHeaderStart = (line: string): boolean => {
    const u = line.toUpperCase();
    return (
      /^QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|CONTRATACAO|DISPENSA)\b/.test(u) ||
      /^DISPENSA\s+EM\s+\d{2}\/\d{2}\/\d{4}\b/.test(u)
    );
  };

  const kept: string[] = [];
  let sawHeader = false;

  for (const line of lines) {
    if (isHeaderStart(line)) {
      if (sawHeader) {
        // Descarta cabeçalho vazado de outro servidor/registro
        break;
      }
      sawHeader = true;
    }
    kept.push(line);
  }

  return kept.join("\n").trim();
}

/**
 * Recalcula metadados estruturados (Motivo 1 vs 2, vigência, natureza e EM SUBST.)
 * após sanitização ou edição manual do Campo 05 pelo usuário.
 */
export function recalculateServidorFromCampo05Edit(srv: any, editedInformacoes: string): any {
  if (!srv || typeof srv !== "object") return srv;
  const rawOriginal = String(editedInformacoes || "");
  const sanitized = sanitizeCampo05ClientText(rawOriginal);
  const lines = sanitized.split("\n").map(l => l.trim()).filter(Boolean);
  const firstLineUpper = (lines[0] || "").toUpperCase();
  const fullUpper = sanitized.toUpperCase();

  const isCaso1Error =
    fullUpper.includes("ERRO NA LEITURA DO MOTIVO") ||
    fullUpper.includes("CAMPO 5 EM BRANCO") ||
    (srv.is_caso1_error === true && !srv.motivo_manual_selected && !firstLineUpper.startsWith("QI DE ") && !firstLineUpper.startsWith("DISPENSA EM"));

  if (isCaso1Error) {
    return {
      ...srv,
      motivo_codigo: null,
      is_dispensa: false,
      is_caso1_error: true,
      informacoes: sanitized,
      informacoes_adicionais: sanitized
    };
  }

  let motivo_codigo: number = Number(srv.motivo_codigo) || 1;
  let is_dispensa = Boolean(srv.is_dispensa || motivo_codigo === 2);

  if (/^(?:QI\s+DE\s+DISPENSA|DISPENSA\s+EM\b|RESCIS[ÃA]O\b)/i.test(firstLineUpper)) {
    motivo_codigo = 2;
    is_dispensa = true;
  } else if (/^QI\s+DE\s+CONTRATA[ÇC][ÃA]O\b|^QI\s+DE\s+CONTRATACAO\b/i.test(firstLineUpper)) {
    motivo_codigo = motivo_codigo === 3 ? 3 : 1;
    is_dispensa = false;
  }

  let periodo_inicio = srv.periodo_inicio || srv.data_inicio || "";
  let periodo_fim = srv.periodo_fim || srv.data_fim || "";

  if (is_dispensa) {
    const dtDisp = sanitized.match(/(\d{2}\/\d{2}\/\d{4})/);
    if (dtDisp) periodo_inicio = dtDisp[1];
    periodo_fim = "";
  } else {
    const rangeMatch = (lines[0] || sanitized).match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)\s*(\d{2}\/\d{2}\/\d{4})/);
    if (rangeMatch) {
      periodo_inicio = rangeMatch[1];
      periodo_fim = rangeMatch[2];
    } else {
      const singleDt = (lines[0] || sanitized).match(/(\d{2}\/\d{2}\/\d{4})/);
      if (singleDt) {
        periodo_inicio = singleDt[1];
        if (!periodo_fim) periodo_fim = singleDt[1];
      }
    }
  }

  let grupo_codigo = srv.grupo_codigo || "10";
  let natureza_codigo = srv.natureza_codigo || "102";
  const natMatch = sanitized.match(/NAT\.?\s*\(?(\d{1,3})[-–\s]+(\d{1,3})\)?/i);
  if (natMatch) {
    grupo_codigo = natMatch[1];
    natureza_codigo = natMatch[2];
  }

  let campo19_dados_substituido = srv.campo19_dados_substituido;
  const subLine = lines.find(l => /^EM\s+SUBST\b/i.test(l));
  if (subLine) {
    const subMatch = subLine.match(/^EM\s+SUBST\.?\s*MASP\s+([0-9.\-\/]+)(?:\s*,?\s*ADM\.?\s*(\d{1,2}))?(?:\s*[-–—]\s*(.+))?$/i);
    if (subMatch) {
      const tailParts = (subMatch[3] || "").split(/\s*[–—-]\s*/).map(p => p.trim()).filter(Boolean);
      campo19_dados_substituido = {
        masp: subMatch[1].trim(),
        adm: (subMatch[2] || "01").padStart(2, "0"),
        ...(tailParts.length >= 2
          ? { motivo_afastamento: tailParts[0].toUpperCase(), nome: tailParts.slice(1).join(" - ").toUpperCase() }
          : tailParts.length === 1
          ? { nome: tailParts[0].toUpperCase() }
          : {})
      };
    }
  }

  return {
    ...srv,
    motivo_codigo,
    is_dispensa,
    is_caso1_error: false,
    periodo_inicio,
    periodo_fim,
    grupo_codigo,
    natureza_codigo,
    campo19_dados_substituido,
    informacoes: sanitized,
    informacoes_adicionais: sanitized
  };
}

/**
 * Valida a conformidade do Campo 05 para um registro de servidor.
 */
export function validateServidorCampo05Compliance(srv: any): Campo05ComplianceResult {
  const issues: string[] = [];
  if (!srv) {
    return { compliant: false, issues: ["Registro de servidor inválido."] };
  }

  const infoText = String(srv.informacoes || srv.informacoes_adicionais || "");
  const infoUpper = infoText.toUpperCase();

  if (srv.is_caso1_error || srv.motivo_codigo === null || srv.motivo_codigo === undefined || infoUpper.includes("ERRO NA LEITURA DO MOTIVO")) {
    issues.push("Motivo do Campo 5 (Contratação ou Dispensa) pendente de seleção manual.");
  }

  if (/\(PROCESSAD[OA][|lI1\]\}]/i.test(infoText) || /\)(?:QI\s+DE|DISPENSA\s+EM)/i.test(infoText)) {
    issues.push("Texto do Campo 05 contém registros colados ou truncados.");
  }

  const isDispensa = srv.motivo_codigo === 2 || srv.is_dispensa === true || /^DISPENSA\s+EM/i.test(infoUpper.trim());
  const inicio = String(srv.periodo_inicio || srv.data_inicio || "").trim();
  const fim = String(srv.periodo_fim || srv.data_fim || "").trim();

  if (isDispensa) {
    const hasValidDate = /\d{2}\/\d{2}\/\d{4}/.test(inicio) || /\d{2}\/\d{2}\/\d{4}/.test(infoText);
    if (!hasValidDate || infoUpper.includes("DD/MM/AAAA")) {
      issues.push("Data da dispensa (Campo 17) não identificada.");
    }
  } else if (!srv.is_caso1_error) {
    const hasRangeInText = /\d{2}\/\d{2}\/\d{4}\s*(?:a|A|-|à|À)\s*\d{2}\/\d{2}\/\d{4}/.test(infoText);
    if ((!inicio || !fim) && !hasRangeInText) {
      issues.push("Vigência de contratação incompleta (início e término obrigatórios).");
    }
  }

  return {
    compliant: issues.length === 0,
    issues
  };
}

/**
 * Aplica sanitização preventiva e validação de conformidade em todo o lote de servidores da Guia.
 */
export function sanitizeGuiaDataCampo05(guiaData: any): SanitizedGuiaResult {
  if (!guiaData || typeof guiaData !== "object") {
    return { data: guiaData, autoFixedCount: 0, complianceIssues: [] };
  }

  const servidores = Array.isArray(guiaData.servidores) ? guiaData.servidores : [];
  let autoFixedCount = 0;
  const complianceIssues: SanitizedGuiaResult["complianceIssues"] = [];

  const sanitizedServidores = servidores.map((srv: any, index: number) => {
    const rawInfo = String(srv?.informacoes || srv?.informacoes_adicionais || "");
    const updatedSrv = recalculateServidorFromCampo05Edit(srv, rawInfo);
    if (updatedSrv.informacoes !== rawInfo.trim()) {
      autoFixedCount++;
    }

    const compliance = validateServidorCampo05Compliance(updatedSrv);
    if (!compliance.compliant) {
      complianceIssues.push({
        index,
        nome: String(updatedSrv?.nome || `Servidor #${index + 1}`),
        masp: String(updatedSrv?.masp || "-"),
        issues: compliance.issues
      });
    }

    return updatedSrv;
  });

  return {
    data: {
      ...guiaData,
      servidores: sanitizedServidores
    },
    autoFixedCount,
    complianceIssues
  };
}
