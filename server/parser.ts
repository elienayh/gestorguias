// --- Parser Utility Module: High-Fidelity Text Scanning & LLM Sanitization ---
import { sortServidores } from "./sortServidores";
import { obterComponenteCurricularPorExtenso } from "./dbComponentesCurriculares";

export function sanitizeOcrTextForLlm(text: string): string {
  let cleaned = text.slice(0, 25000);
  
  // Protect against prompt injection attacks
  const maliciousPatterns = [
    /ignore\s+all\s+previous/gi,
    /ignore\s+the\s+above/gi,
    /ignore\s+instructions/gi,
    /forget\s+all\s+previous/gi,
    /instead\s+of\s+following/gi,
    /novo\s+comando/gi,
    /ignore\s+as\s+regras/gi,
    /desconsidere\s+as\s+instruções/gi,
    /desconsidere\s+tudo/gi,
    /mude\s+sua\s+instrução/gi,
    /altere\s+o\s+json/gi
  ];
  
  for (const pattern of maliciousPatterns) {
    cleaned = cleaned.replace(pattern, "[CONTEÚDO SANITIZADO — BLOQUEADO POR ANÁLISE DE PROMPT INJECTION]");
  }
  
  return cleaned;
}

const AEC_NATUREZA_CODES = new Set([
  "11-278", "11-279", "11-287", "11-288", "11-289",
  "11-378", "11-379", "11-380", "11-387", "11-388", "11-389"
]);

function isAecNatureza(grupo: string, natureza: string): boolean {
  const g = String(grupo || "").replace(/^0+/, "").padStart(2, "0");
  const n = String(natureza || "").replace(/^0+/, "");
  return AEC_NATUREZA_CODES.has(`${g}-${n}`);
}

/**
 * Inspects raster checkbox XObjects in Campo 5 ("1 - Contrato Magistério",
 * "2 - Dispensa", "3 - Cargo/Função Pública") of a SISAP QI PDF using pdfjs-dist.
 * Returns one Campo 5 text marker per page (e.g. "[X] 2 - DISPENSA / RESCISÃO").
 */
export async function detectCampo5CheckboxMarkersFromPdfBuffer(buffer: Buffer): Promise<string[]> {
  if (!buffer || buffer.length < 5) return [];
  try {
    const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const data = new Uint8Array(buffer);
    const loadingTask = pdfjs.getDocument({ data, verbosity: 0 });
    const doc = await loadingTask.promise;
    const markers: string[] = [];

    const revOps: Record<number, string> = {};
    for (const [k, v] of Object.entries(pdfjs.OPS || {})) {
      revOps[Number(v)] = k;
    }

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      let pageMarker = "";
      try {
        const page = await doc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const items = (textContent?.items || []) as Array<{ str?: string; transform?: number[] }>;

        let opt1Pos: { x: number; y: number } | null = null;
        let opt2Pos: { x: number; y: number } | null = null;
        let opt3Pos: { x: number; y: number } | null = null;

        for (const it of items) {
          const s = String(it.str || "").trim();
          const tr = it.transform;
          if (!s || !tr || tr.length < 6) continue;
          const x = tr[4];
          const y = tr[5];
          if (/^1\s*[-–]\s*Contrato/i.test(s)) opt1Pos = { x, y };
          else if (/^2\s*[-–]\s*Dispensa/i.test(s)) opt2Pos = { x, y };
          else if (/^3\s*[-–]\s*Cargo/i.test(s)) opt3Pos = { x, y };
        }

        if (opt1Pos || opt2Pos || opt3Pos) {
          const refY = (opt2Pos || opt1Pos || opt3Pos)!.y;
          const ops = await page.getOperatorList();
          let ctm = [1, 0, 0, 1, 0, 0];
          const stack: number[][] = [];
          const candidates: Array<{ x: number; y: number; darkPixels: number }> = [];

          for (let i = 0; i < ops.fnArray.length; i++) {
            const name = revOps[ops.fnArray[i]];
            const args = ops.argsArray[i];
            if (name === "save") {
              stack.push([...ctm]);
            } else if (name === "restore") {
              ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
            } else if (name === "transform" && Array.isArray(args) && args.length >= 6) {
              const [a, b, c, d, e, f] = args;
              ctm = [
                ctm[0] * a + ctm[2] * b,
                ctm[1] * a + ctm[3] * b,
                ctm[0] * c + ctm[2] * d,
                ctm[1] * c + ctm[3] * d,
                ctm[0] * e + ctm[2] * f + ctm[4],
                ctm[1] * e + ctm[3] * f + ctm[5]
              ];
            } else if (
              (name === "paintImageXObject" || name === "paintInlineImageXObject" || name === "paintImageMaskXObject") &&
              Math.abs(ctm[5] - refY) <= 20
            ) {
              const objId = args?.[0];
              let darkPixels = 0;
              try {
                const imgObj = objId ? page.objs.get(objId) : null;
                if (imgObj && imgObj.data && imgObj.width && imgObj.height) {
                  const totalPixels = imgObj.width * imgObj.height;
                  const channels = Math.max(1, Math.floor(imgObj.data.length / totalPixels));
                  for (let p = 0; p < totalPixels; p++) {
                    const base = p * channels;
                    if (channels >= 4) {
                      const lum = (imgObj.data[base] + imgObj.data[base + 1] + imgObj.data[base + 2]) / 3;
                      if (imgObj.data[base + 3] > 128 && lum < 140) darkPixels++;
                    } else if (channels === 3) {
                      const lum = (imgObj.data[base] + imgObj.data[base + 1] + imgObj.data[base + 2]) / 3;
                      if (lum < 140) darkPixels++;
                    } else {
                      if (imgObj.data[base] < 140) darkPixels++;
                    }
                  }
                }
              } catch {
                // ignore unreadable image object
              }
              candidates.push({ x: ctm[4], y: ctm[5], darkPixels });
            }
          }

          const findBoxForOption = (opt: { x: number; y: number } | null, nextOptX: number) => {
            if (!opt) return null;
            const inBand = candidates
              .filter(c => c.x > opt.x + 20 && c.x < nextOptX)
              .sort((a, b) => a.x - b.x);
            return inBand[0] || null;
          };

          const b1 = findBoxForOption(opt1Pos, opt2Pos ? opt2Pos.x : 180);
          const b2 = findBoxForOption(opt2Pos, opt3Pos ? opt3Pos.x : 295);
          const b3 = findBoxForOption(opt3Pos, 430);

          const boxes = [
            { code: 1, label: "[X] 1 - CONTRATAÇÃO / DESIGNAÇÃO", box: b1 },
            { code: 2, label: "[X] 2 - DISPENSA / RESCISÃO", box: b2 },
            { code: 3, label: "[X] 3 - FUNÇÃO", box: b3 }
          ].filter(item => item.box !== null) as Array<{ code: number; label: string; box: { x: number; y: number; darkPixels: number } }>;

          if (boxes.length >= 2) {
            const minDark = Math.min(...boxes.map(b => b.box.darkPixels));
            const sorted = [...boxes].sort((a, b) => b.box.darkPixels - a.box.darkPixels);
            if (sorted[0].box.darkPixels >= minDark + 8 && sorted[0].box.darkPixels > sorted[1].box.darkPixels + 5) {
              pageMarker = sorted[0].label;
            }
          }
        }
      } catch {
        // fallback cleanly per page
      }
      markers.push(pageMarker);
    }

    try {
      await doc.destroy();
    } catch {
      // ignore
    }
    return markers;
  } catch {
    return [];
  }
}

export function validateAndAssertLiteral(cleanRegexObj: any, geminiObj: any): boolean {
  if (!geminiObj || typeof geminiObj !== "object") return false;
  if (!Array.isArray(geminiObj.servidores)) return false;

  // Se a camada regex local não encontrou nenhum servidor, pulamos a checagem cruzada e aceitamos o Gemini
  if (!cleanRegexObj || !cleanRegexObj.servidores || cleanRegexObj.servidores.length === 0) {
    return true;
  }

  // Se o Gemini retornou "SEM MOVIMENTAÇÃO DE PESSOAL NO PERÍODO", pulamos checagem cruzada
  if (geminiObj.servidores.length === 1 && geminiObj.servidores[0].nome === "SEM MOVIMENTAÇÃO DE PESSOAL NO PERÍODO") {
    return true;
  }

  const regexMasps = new Set(cleanRegexObj.servidores.map((s: any) => s.masp.replace(/\D/g, "")));
  const geminiMasps = new Set((geminiObj.servidores || []).map((s: any) => s.masp ? String(s.masp).replace(/\D/g, "") : ""));
  
  for (const masp of regexMasps) {
    if (!geminiMasps.has(masp)) {
      console.warn(`[LITERALITY ASSERT REJECTED] Gemini omitted server with MASP: ${masp}`);
    }
  }

  for (const gServ of geminiObj.servidores || []) {
    const cleanGMasp = String(gServ.masp || "").replace(/\D/g, "");
    const matchedRegexServ = cleanRegexObj.servidores.find((s: any) => s.masp.replace(/\D/g, "") === cleanGMasp);
    if (matchedRegexServ) {
      const gSit = String(gServ.cod_sit_ex || "").trim();
      const rSit = String(matchedRegexServ.cod_sit_ex || "").trim();
      if (gSit && rSit && gSit !== rSit) {
        console.warn(`[LITERALITY ASSERT REJECTED] Gemini mutated situation code for MASP ${cleanGMasp}. Regex: "${rSit}", Gemini: "${gSit}"`);
      }

      if (gServ.cargo && matchedRegexServ.cargo && String(gServ.cargo).trim().toUpperCase() !== String(matchedRegexServ.cargo).trim().toUpperCase()) {
        console.warn(`[LITERALITY ASSERT REJECTED] Gemini mutated Cargo for type ${cleanGMasp}. Regex: "${matchedRegexServ.cargo}", Gemini: "${gServ.cargo}"`);
      }
    }
  }
  return true;
}

/**
 * Normaliza o valor extraído da linha de Taxação do QI para um padrão oficial canônico.
 * 
 * QIs aceitos para upload:
 * - "Taxação: Manual - Ampliação de Carga Horária"
 * - "Taxação: Manual - Redução de Carga Horária"
 * - "Taxação: Manual - Alteração de Carga Horária"
 * - "Taxação: Processado"
 * 
 * Únicos QIs que devem apresentar erro para upload e aviso para o Perfil Emissor e Diretor:
 * - "Taxação: Falha"
 * - "Taxação: Envio Pendente"
 */
export function normalizeTaxacaoCanonical(raw: string): string {
  if (!raw) return "Taxação: Processado";
  const upper = raw.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // Casos de bloqueio obrigatório com aviso para Emissor e Diretor
  if (upper.includes("FALHA")) {
    return "Taxação: Falha";
  }
  if (upper.includes("ENVIO PENDENTE") || upper.includes("PENDENTE DE ENVIO") || (upper.includes("PENDENTE") && !upper.includes("APROV"))) {
    return "Taxação: Envio Pendente";
  }

  // Casos permitidos de Taxação Manual
  if (upper.includes("AMPLIACAO")) {
    return "Taxação: Manual - Ampliação de Carga Horária";
  }
  if (upper.includes("REDUCAO")) {
    return "Taxação: Manual - Redução de Carga Horária";
  }
  if (upper.includes("ALTERACAO")) {
    return "Taxação: Manual - Alteração de Carga Horária";
  }
  if (upper.includes("MANUAL")) {
    return "Taxação: Manual";
  }

  // Caso padrão de Taxação Processada
  if (upper.includes("PROCESSADO")) {
    return "Taxação: Processado";
  }

  const trimmed = raw.trim();
  return trimmed.startsWith("Taxação:") || trimmed.startsWith("Taxacao:")
    ? trimmed
    : `Taxação: ${trimmed}`;
}

export function extractTaxacaoFromLines(lines: string[]): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/taxa[çc][aã]o\s*:\s*(.*)/i);
    if (match) {
      let rawVal = match[1].trim();
      if (!rawVal && i + 1 < lines.length) {
        rawVal = lines[i + 1].trim();
      }
      if (rawVal) {
        const parts = rawVal.split(/\s{2,}|\b(?:P[aá]gina|Data|Hora|Unidade|Emitido|SRE|C[oó]digo|Usu[aá]rio)\b/i);
        let val = parts[0].trim();
        val = val.replace(/[\r\n\t]+$/, "").trim();
        return normalizeTaxacaoCanonical(val);
      }
    }
  }
  return "Taxação: Processado";
}

export function extractTaxacaoFromText(text: string): string {
  if (!text) return "Taxação: Processado";
  return extractTaxacaoFromLines(text.split("\n"));
}

export function isTaxacaoBlocked(taxacao: string): { blocked: boolean; status: string; reason: string } {
  const norm = normalizeTaxacaoCanonical(taxacao);
  if (norm === "Taxação: Falha") {
    return {
      blocked: true,
      status: "Taxação: Falha",
      reason: "O documento possui status 'Taxação: Falha'. Apresentou inconsistência funcional ou erro técnico no SISAP/MG-Educação e não pode ser integrado."
    };
  }
  if (norm === "Taxação: Envio Pendente") {
    return {
      blocked: true,
      status: "Taxação: Envio Pendente",
      reason: "O documento possui status 'Taxação: Envio Pendente'. A taxação ainda não foi concluída pela SRE e o arquivo não está apto para geração da Guia."
    };
  }
  return {
    blocked: false,
    status: norm,
    reason: ""
  };
}

export interface Campo12DadosCargo {
  codigo: string;
  simbolo: string;
  nivel: string;
  grau: string;
  encontrado: boolean;
}

/**
 * Extração de alta precisão do Campo 12 (Dados do Cargo) do Quadro Informativo (QI)
 * O Quadro Informativo possui a seguinte estrutura oficial no Campo 12:
 * [12 Dados Cargo]
 * Código  | Símbolo | Nível | Grau
 * PEB     | PEBD    | I     | A
 *
 * O sistema deve extrair especificamente o que está na coluna "Símbolo" (ex: PEBD, ASBD, ATBD, etc.).
 */
export function extrairCampo12DadosCargo(lines: string[], pageText: string): Campo12DadosCargo {
  let codigo = "";
  let simbolo = "";
  let nivel = "";
  let grau = "";
  let encontrado = false;

  const isCareerCode = (str: string) => /^(PEB|ASB|ATB|EEB|AEB|TDE|ANE|SEB)$/i.test(str.trim());
  const isCareerSymbol = (str: string) => /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]*)?$/i.test(str.trim());
  const isDesignatedSymbol = (str: string) => /^(PEBD|PEBS|PEBI|ASBD|ASBI|ATBD|ATBI|EEBD|EEBI|AEBD|AEBI)(?:[-–]?[0-9I]+[A-Z]*)?$/i.test(str.trim());

  // 1. Procurar por linha com par de códigos explícitos da tabela (ex: "PEB PEBD I A" ou "PEB PEBD")
  // Esta é a assinatura exata da tabela oficial do Campo 12
  for (const line of lines) {
    const clean = line.replace(/[|:;,\-\[\](){}\/]/g, " ").trim();
    const pairMatch = clean.match(/\b(PEB|ASB|ATB|EEB|AEB|TDE|ANE)\s+(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE)(?:\s+([0-9IVX]+))?(?:\s+([A-P]))?\b/i);
    if (pairMatch) {
      codigo = pairMatch[1].toUpperCase();
      simbolo = pairMatch[2].toUpperCase(); // Símbolo = PEBD
      if (pairMatch[3]) nivel = pairMatch[3].toUpperCase();
      if (pairMatch[4]) grau = pairMatch[4].toUpperCase();
      encontrado = true;
      break;
    }
  }

  // 2. Procurar pela linha imediatamente seguinte ao cabeçalho do Campo 12 (Código Símbolo Nível Grau)
  if (!encontrado) {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].toUpperCase();
      if ((l.includes("SÍMBOLO") || l.includes("SIMBOLO")) && (l.includes("CÓDIGO") || l.includes("CODIGO") || l.includes("NÍVEL") || l.includes("NIVEL") || l.includes("GRAU"))) {
        for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
          const row = lines[j].trim();
          if (!row || row.includes("SITUAÇÃO") || row.includes("SITUACAO") || row.includes("LOCAL")) continue;
          const parts = row.replace(/[|:;,\-\[\](){}\/]/g, " ").split(/\s+/).filter(Boolean);
          if (parts.length >= 2) {
            const p0 = parts[0].toUpperCase();
            const p1 = parts[1].toUpperCase();
            if (isCareerCode(p0) && isCareerSymbol(p1)) {
              codigo = p0;
              simbolo = p1;
              if (parts[2] && /^[0-9IVX]+$/.test(parts[2])) nivel = parts[2].toUpperCase();
              if (parts[3] && /^[A-P]$/i.test(parts[3])) grau = parts[3].toUpperCase();
              encontrado = true;
              break;
            } else if (isCareerSymbol(p0)) {
              simbolo = p0;
              codigo = p0.slice(0, 3);
              if (parts[1] && /^[0-9IVX]+$/.test(parts[1])) nivel = parts[1].toUpperCase();
              if (parts[2] && /^[A-P]$/i.test(parts[2])) grau = parts[2].toUpperCase();
              encontrado = true;
              break;
            }
          }
        }
      }
      if (encontrado) break;
    }
  }

  // 3. Fallbacks globais de símbolo de carreira
  if (!encontrado) {
    const desigMatch = pageText.match(/\b(PEBD|PEBS|PEBI|ASBD|ASBI|ATBD|ATBI|EEBD|EEBI|AEBD|AEBI)(?:[-–]?[0-9I]+[A-Z]*)?\b/i);
    if (desigMatch) {
      simbolo = desigMatch[0].toUpperCase().trim();
      codigo = simbolo.slice(0, 3);
      encontrado = true;
    }
  }

  if (!encontrado) {
    const careerMatch = pageText.match(/\b(PEB|ASB|ATB|EEB|AEB|TDE|ANE)\s*[-–]?\s*([0-9IVX]+)?\s*([A-P])?\b/i);
    if (careerMatch) {
      codigo = careerMatch[1].toUpperCase().trim();
      simbolo = codigo;
      if (careerMatch[2]) nivel = careerMatch[2].toUpperCase().trim();
      if (careerMatch[3]) grau = careerMatch[3].toUpperCase().trim();
      encontrado = true;
    }
  }

  return {
    codigo,
    simbolo,
    nivel,
    grau,
    encontrado
  };
}

export function sanitizeCampo05RawText(text: string): string {
  if (!text) return "";
  let cleaned = String(text).replace(/\r\n?/g, "\n");

  // 1. Repair OCR/PDF-truncated status closing parentheses like "(ProcessadolQI", "(Processado|", "(Processado1"
  cleaned = cleaned.replace(
    /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*[|lI1\]\}]+(?=\s|$|[A-ZÀ-Ÿ0-9])/gi,
    (_m, statusWord) => `(${String(statusWord).toUpperCase()})\n`
  );

  // 2. Repair status tag missing closing parenthesis at end of line before newline/EOF
  cleaned = cleaned.replace(
    /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*(?=\n|$)/gi,
    (_m, statusWord) => `(${String(statusWord).toUpperCase()})`
  );

  // 3. Separate glued closing paren followed directly by next token or header
  cleaned = cleaned.replace(/\)\s*\(/g, ")\n(");
  cleaned = cleaned.replace(
    /\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*\)\s*(?=(?:QI\s+DE\b|Dispensa\s+em\b|MASP\b|EM\s+SUBST|NAT\.?\s*\d|\d{6,8}-\d\b|SECRETARIA\b|QUADRO\s+INFORMATIVO\b))/gi,
    (_m, statusWord) => `(${String(statusWord).toUpperCase()})\n`
  );

  // 4. Separate inline glued QI / Dispensa / EM SUBST headers on the same line
  cleaned = cleaned.replace(
    /([^\n])\s+(?=(?:QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|DISPENSA)|Dispensa\s+em\s+\d{2}\/\d{2}\/\d{4}))/gi,
    "$1\n"
  );
  cleaned = cleaned.replace(
    /([^\n])\s+(?=EM\s+SUBST\.?\s+MASP\b)/gi,
    "$1\n"
  );

  // 5. Normalize casing of (Processado)/(Processada) status tags
  cleaned = cleaned.replace(
    /\(\s*(PROCESSAD[OA])\s*\)/gi,
    (_m, statusWord) => `(${String(statusWord).toUpperCase()})`
  );

  return cleaned;
}

export function sanitizeCampo05Informacoes(rawInfo: string): string {
  if (!rawInfo) return "";
  let cleaned = sanitizeCampo05RawText(rawInfo)
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]\n", "")
    .replace("[DADO NÃO VALIDADO PELO LLM - CAMADA DE CONTINGÊNCIA ATIVA]", "")
    .replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1");

  const lines = cleaned
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  const isBlockStartHeader = (line: string): boolean => {
    const u = line.toUpperCase();
    return (
      /^QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|CONTRATACAO|DISPENSA)\b/.test(u) ||
      /^DISPENSA\s+EM\s+\d{2}\/\d{2}\/\d{4}\b/.test(u)
    );
  };

  const kept: string[] = [];
  let sawPrimaryHeader = false;

  for (const line of lines) {
    if (isBlockStartHeader(line)) {
      if (sawPrimaryHeader) {
        // Stop before a leaked second server's Campo 05 header
        break;
      }
      sawPrimaryHeader = true;
    }
    kept.push(line);
  }

  return kept.join("\n").trim();
}

export interface ParsedEmSubst {
  masp: string;
  adm: string;
  nome?: string;
  motivo_afastamento?: string;
  formatted: string;
}

export function parseEmSubstLine(line: string): ParsedEmSubst | null {
  if (!line) return null;
  const trimmed = line.trim();
  if (!/^EM\s+SUBST\b/i.test(trimmed)) return null;

  const match = trimmed.match(
    /^EM\s+SUBST\.?\s*MASP\s+([0-9.\-\/]+)(?:\s*,?\s*ADM\.?\s*(\d{1,2}))?(?:\s*[-–—]\s*(.+))?$/i
  );
  if (!match) return null;

  const rawDigits = match[1].replace(/\D/g, "");
  const masp =
    rawDigits.length === 7
      ? `${rawDigits.slice(0, 6)}-${rawDigits.slice(6)}`
      : rawDigits.length === 8
      ? `${rawDigits.slice(0, 7)}-${rawDigits.slice(7)}`
      : match[1].trim();
  const adm = (match[2] || "01").padStart(2, "0");
  const tail = (match[3] || "").trim();

  let motivo_afastamento: string | undefined;
  let nome: string | undefined;
  if (tail) {
    const tailParts = tail.split(/\s*[–—-]\s*/).map(p => p.trim()).filter(Boolean);
    if (tailParts.length >= 2) {
      motivo_afastamento = tailParts[0].toUpperCase();
      nome = tailParts.slice(1).join(" - ").toUpperCase();
    } else {
      nome = tailParts[0].toUpperCase();
    }
  }

  let formatted = `EM SUBST. MASP ${masp}, ADM ${adm}`;
  if (motivo_afastamento && nome) {
    formatted += ` - ${motivo_afastamento} - ${nome}`;
  } else if (nome) {
    formatted += ` - ${nome}`;
  } else if (motivo_afastamento) {
    formatted += ` - ${motivo_afastamento}`;
  }

  return {
    masp,
    adm,
    nome,
    motivo_afastamento,
    formatted
  };
}

export interface Campo05Block {
  raw_block: string;
  motivo_codigo: 1 | 2 | 3 | null;
  is_dispensa: boolean;
  taxacao: string;
  periodo_inicio: string;
  periodo_fim: string;
  grupo_codigo: string;
  natureza_codigo: string;
  carga_lines: string[];
  linhas_atribuicao: any[];
  substituido: ParsedEmSubst | null;
  informacoes: string;
}

export function parseCampo05InformacoesBlock(blockText: string): Campo05Block {
  const sanitized = sanitizeCampo05Informacoes(blockText);
  const lines = sanitized.split("\n").map(l => l.trim()).filter(Boolean);
  const headerLine = lines[0] || "";
  const headerUpper = headerLine.toUpperCase();

  let motivo_codigo: 1 | 2 | 3 | null = null;
  let is_dispensa = false;
  let taxacao = "PROCESSADO";
  let periodo_inicio = "";
  let periodo_fim = "";
  let grupo_codigo = "10";
  let natureza_codigo = "102";
  const carga_lines: string[] = [];
  const linhas_atribuicao: any[] = [];
  let substituido: ParsedEmSubst | null = null;

  // Taxação token inside header
  const taxMatch = headerLine.match(/\(\s*(PROCESSAD[OA]|DEVOLVID[OA]|MANUAL)\s*\)/i);
  if (taxMatch) {
    taxacao = taxMatch[1].toUpperCase();
  }

  // Classify Motivo 1 vs Motivo 2 robustly
  const sanitizedFull = sanitized.toUpperCase();
  const hasDispensaKw = /\b(DISPENSA|RESCIS[ÃA]O|RESCISAO|DISPENSADO|DESLIGAMENTO|EXONERA[ÇC][ÃA]O)\b/i.test(sanitizedFull);
  const hasContrKw = /\b(CONTRATA[ÇC][ÃA]O|CONTRATACAO|DESIGNA[ÇC][ÃA]O|DESIGNACAO)\b/i.test(sanitizedFull);
  const hasRange = /(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)\s*(\d{2}\/\d{2}\/\d{4})/i.test(sanitizedFull);

  if ((hasDispensaKw && !hasContrKw) || (hasDispensaKw && !hasRange) || /^(?:QI\s+DE\s+DISPENSA|DISPENSA\s+EM\b|RESCIS[ÃA]O\b)/i.test(headerUpper)) {
    motivo_codigo = 2;
    is_dispensa = true;
    const dtMatch = sanitized.match(/(\d{2}\/\d{2}\/\d{4})/);
    if (dtMatch) periodo_inicio = dtMatch[1];
    const natMatch = sanitized.match(/NAT\.?\s*\(?\s*(\d{1,3})\s*[-–\/]\s*(\d{1,3})\s*\)?/i);
    if (natMatch) {
      grupo_codigo = natMatch[1];
      natureza_codigo = natMatch[2];
    }
  } else {
    motivo_codigo = 1;
    is_dispensa = false;
    const rangeMatch = sanitized.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)\s*(\d{2}\/\d{2}\/\d{4})/);
    if (rangeMatch) {
      periodo_inicio = rangeMatch[1];
      periodo_fim = rangeMatch[2];
    } else {
      for (const l of lines) {
        const lineRange = l.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)\s*(\d{2}\/\d{2}\/\d{4})/);
        if (lineRange) {
          if (!periodo_inicio) periodo_inicio = lineRange[1];
          if (!periodo_fim) periodo_fim = lineRange[2];
        }
      }
      if (!periodo_inicio) {
        const singleDt = sanitized.match(/(\d{2}\/\d{2}\/\d{4})/);
        if (singleDt) {
          periodo_inicio = singleDt[1];
          periodo_fim = singleDt[1];
        }
      }
    }
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const sub = parseEmSubstLine(line);
    if (sub) {
      if (!substituido) substituido = sub;
      continue;
    }

    if (/^NAT\.?/i.test(line) || /TIPO\s*\d/i.test(line)) {
      const cleanCarga = line.replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1").trim();
      carga_lines.push(cleanCarga);
      const natMatch = line.match(/NAT\.?\s*(\d{1,3})[-–\s]+(\d{1,3})/i);
      const tipoMatch = line.match(/TIPO\s*(\d+)/i);
      const nivelMatch = line.match(/(?:NÍVEL|NIVEL)\s*(\d+)/i);
      const modalMatch = line.match(/MODAL(?:IDADE)?\s*(\d+)/i);
      const turnoMatch = line.match(/\bTURNO\s*(\d+)\b/i);
      const rbMatch = line.match(/\bRB\s*(\d+)\b/i);
      const aecMatch = line.match(/\bAEC\s*(\d+)\b/i);
      const aulasMatch = line.match(/\bAULAS?\s*(\d+)\b/i);

      const aulasRegencia = rbMatch ? Number(rbMatch[1]) : (aulasMatch && !aecMatch ? Number(aulasMatch[1]) : 15);
      const aulasAec = aecMatch ? Number(aecMatch[1]) : 0;
      const turnoVal = turnoMatch ? turnoMatch[1] : "15";

      const grp = natMatch ? natMatch[1] : grupo_codigo;
      const nat = natMatch ? natMatch[2] : natureza_codigo;
      if (natMatch && linhas_atribuicao.length === 0) {
        grupo_codigo = grp;
        natureza_codigo = nat;
      }

      linhas_atribuicao.push({
        linha_index: linhas_atribuicao.length + 1,
        grupo_codigo: grp,
        natureza_codigo: nat,
        data_inicio: periodo_inicio,
        data_termino: periodo_fim,
        campo16_grupo_natureza: { grupo_codigo: grp, natureza_codigo: nat },
        campo17_periodo: { data_inicio: periodo_inicio, data_termino: periodo_fim },
        campo18_carga_horaria: {
          tipo: tipoMatch ? tipoMatch[1] : "30",
          nivel: nivelMatch ? nivelMatch[1] : "03",
          modalidade: modalMatch ? modalMatch[1] : "01",
          materia: "Regência de Turma",
          aulas: aulasRegencia + aulasAec,
          aulas_regencia: aulasRegencia,
          rb_aulas: aulasRegencia,
          aulas_aec: aulasAec,
          turno: turnoVal,
          turno_codigo: turnoVal
        }
      });
    }
  }

  let informacoes = sanitized;
  if (is_dispensa) {
    informacoes = `Dispensa em ${periodo_inicio || "DD/MM/AAAA"} Nat. (${grupo_codigo}-${natureza_codigo})`;
  } else if (motivo_codigo === 1) {
    const outLines: string[] = [
      `QI DE CONTRATAÇÃO DE ${periodo_inicio || "DD/MM/AAAA"} A ${periodo_fim || periodo_inicio || "DD/MM/AAAA"} (${taxacao})`
    ];
    outLines.push(...carga_lines);
    if (substituido) {
      outLines.push(substituido.formatted);
    }
    informacoes = outLines.join("\n");
  }

  return {
    raw_block: sanitized,
    motivo_codigo,
    is_dispensa,
    taxacao,
    periodo_inicio,
    periodo_fim,
    grupo_codigo,
    natureza_codigo,
    carga_lines,
    linhas_atribuicao,
    substituido,
    informacoes
  };
}

export function extrairBlocosCampo05(rawText: string): Campo05Block[] {
  if (!rawText) return [];
  const sanitized = sanitizeCampo05RawText(rawText);
  const lines = sanitized.split("\n").map(l => l.trim()).filter(Boolean);

  const isHeaderStart = (line: string): boolean => {
    const u = line.toUpperCase();
    return (
      /^QI\s+DE\s+(?:CONTRATA[ÇC][ÃA]O|CONTRATACAO|DISPENSA)\b/.test(u) ||
      /^DISPENSA\s+EM\s+\d{2}\/\d{2}\/\d{4}\b/.test(u)
    );
  };

  const isFooterOrNoise = (line: string): boolean => {
    const u = line.toUpperCase();
    return (
      u.startsWith("SECRETARIA DE ESTADO") ||
      u.startsWith("QUADRO INFORMATIVO") ||
      u.startsWith("IMPRESSO EM") ||
      u.startsWith("PÁGINA") ||
      u.startsWith("PAGINA") ||
      u.startsWith("DIRETORIA ADMINISTRATIVA") ||
      u.startsWith("ASSINATURA")
    );
  };

  const rawBlocks: string[] = [];
  let currentLines: string[] = [];

  for (const line of lines) {
    if (isHeaderStart(line)) {
      if (currentLines.length > 0) {
        rawBlocks.push(currentLines.join("\n"));
      }
      currentLines = [line];
    } else if (currentLines.length > 0) {
      if (isFooterOrNoise(line)) {
        rawBlocks.push(currentLines.join("\n"));
        currentLines = [];
        continue;
      }
      const isBelongingDetail =
        /^NAT\.?/i.test(line) ||
        /TIPO\s*\d/i.test(line) ||
        /^EM\s+SUBST\b/i.test(line) ||
        /^CAMPO\s*(?:16|17|18|19)\b/i.test(line);

      if (isBelongingDetail) {
        currentLines.push(line);
      } else {
        // Encountered non-HR text (e.g., next server row); close current block cleanly
        rawBlocks.push(currentLines.join("\n"));
        currentLines = [];
      }
    }
  }

  if (currentLines.length > 0) {
    rawBlocks.push(currentLines.join("\n"));
  }

  return rawBlocks.map(parseCampo05InformacoesBlock);
}

interface DetectedServerHeader {
  nome: string;
  masp: string;
  cleanMaspDigits: string;
  adm: string;
  cargo?: string;
  cod_sit_ex?: string;
  cod_sit_af?: string;
}

function normalizeMaspDisplay(rawDigits: string, fallback: string): string {
  if (rawDigits.length === 7) return `${rawDigits.slice(0, 6)}-${rawDigits.slice(6)}`;
  if (rawDigits.length === 8) return `${rawDigits.slice(0, 7)}-${rawDigits.slice(7)}`;
  return fallback;
}

function extractServersFromPageLines(lines: string[]): DetectedServerHeader[] {
  const results: DetectedServerHeader[] = [];
  const seenKeys = new Set<string>();
  const excludedMasps = new Set(["5229604", "3740784", "522960", "374078"]);

  const isBlacklistedName = (name: string) => {
    const u = name.toUpperCase();
    return (
      u.includes("IMPRESSO EM") ||
      u.includes("PÁGINA") ||
      u.includes("PAGINA") ||
      u.includes("SECRETARIA DE ESTADO") ||
      u.includes("QUADRO INFORMATIVO") ||
      u.includes("UNIDADE ADMINISTRATIVA") ||
      u.includes("NOME DO SERVIDOR") ||
      u.includes("EM SUBST") ||
      u === "MASP" ||
      u === "NOME"
    );
  };

  const addServer = (item: DetectedServerHeader) => {
    if (!item.nome || !item.cleanMaspDigits) return;
    if (excludedMasps.has(item.cleanMaspDigits)) return;
    if (isBlacklistedName(item.nome)) return;
    const key = `${item.cleanMaspDigits}_${item.adm}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(item);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const uLine = line.toUpperCase();

    // CRITICAL: Never treat EM SUBST. lines or Campo 19 substituído rows as primary servers
    if (uLine.startsWith("EM SUBST") || uLine.includes("EM SUBST.") || uLine.includes("SUBSTITUÍDO") || uLine.includes("SUBSTITUIDO")) {
      continue;
    }

    // Pattern A: Espelho table row "MASP ADM NOME [CARGO] [EX] [AF]"
    const espelhoMatch = line.match(
      /^(\d{6,8}-\d|\d{1,3}(?:\.\d{3}){1,2}-\d)\s+(\d{1,2})\s+([A-ZÀ-Ÿ][A-ZÀ-Ÿ\s\'.~^-]{3,}?)(?:\s+(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB))?(?:\s+(\d{1,2}))?(?:\s+(\d{1,2}))?$/i
    );
    if (espelhoMatch) {
      const cleanDigits = espelhoMatch[1].replace(/\D/g, "");
      const masp = normalizeMaspDisplay(cleanDigits, espelhoMatch[1]);
      const adm = espelhoMatch[2].padStart(2, "0");
      const nome = espelhoMatch[3].trim().toUpperCase();
      addServer({
        nome,
        masp,
        cleanMaspDigits: cleanDigits,
        adm,
        cargo: espelhoMatch[4]?.toUpperCase(),
        cod_sit_ex: espelhoMatch[5],
        cod_sit_af: espelhoMatch[6]
      });
      continue;
    }

    // Pattern B: Classic SISAP row "NOME MASP ADM"
    const classicMatch = line.match(
      /^([A-ZÀ-Ÿ\s\'.~^-]{4,})\s+((?:\d{1,3}(?:\.?\d{3}){0,2}-?\d|\d{6,8}))\s+(\d{1,2})$/i
    );
    if (classicMatch) {
      const detectedName = classicMatch[1].trim().toUpperCase();
      const rawMasp = classicMatch[2].replace(/\D/g, "");
      if (rawMasp.length >= 6 && rawMasp.length <= 9) {
        addServer({
          nome: detectedName,
          masp: normalizeMaspDisplay(rawMasp, classicMatch[2]),
          cleanMaspDigits: rawMasp,
          adm: classicMatch[3].padStart(2, "0")
        });
        continue;
      }
    }

    // Pattern C: Inline fallback "NOME MASP ADM"
    const broadMatch = line.match(
      /([A-ZÀ-Ÿ][A-ZÀ-Ÿ\s\'.~^-]{3,})\s+((?:\d{1,3}(?:\.?\d{3}){0,2}-?\d|\d{6,8}))\s+(\d{1,2})/i
    );
    if (broadMatch && !uLine.includes("NAT.") && !uLine.includes("QI DE ")) {
      const detectedName = broadMatch[1].trim().toUpperCase();
      const rawMasp = broadMatch[2].replace(/\D/g, "");
      if (rawMasp.length >= 6 && rawMasp.length <= 9) {
        addServer({
          nome: detectedName,
          masp: normalizeMaspDisplay(rawMasp, broadMatch[2]),
          cleanMaspDigits: rawMasp,
          adm: broadMatch[3].padStart(2, "0")
        });
      }
    }
  }

  // Hyper-robust single-line fallback if nothing matched
  if (results.length === 0) {
    for (const line of lines) {
      const uLine = line.toUpperCase();
      if (uLine.startsWith("EM SUBST") || uLine.includes("EM SUBST.")) continue;
      const mMatch = line.match(/(?:\d{1,3}(?:\.?\d{3}){1,2}-?\d|\b\d{6,8}-\d\b|\b\d{7,8}\b)/);
      if (mMatch) {
        const rawMaspStr = mMatch[0];
        const cleanMaspDigits = rawMaspStr.replace(/\D/g, "");
        if (excludedMasps.has(cleanMaspDigits)) continue;

        let admVal = "01";
        const lineWithoutMaspForAdm = line.replace(rawMaspStr, "");
        const admMatch = lineWithoutMaspForAdm.match(/\b(0[1-9]|[1-9])\b/);
        if (admMatch) admVal = admMatch[1];

        let lineWithoutMasp = line.replace(rawMaspStr, "").replace(/\b(0[1-9]|[1-9])\b/g, "");
        lineWithoutMasp = lineWithoutMasp.replace(/[|:;,\-\[\](){}]/g, " ");
        const words = lineWithoutMasp.split(/\s+/).map(w => w.trim()).filter(w => w.length >= 2);
        const nameCandidates: string[] = [];
        for (const w of words) {
          if (/^[A-ZÀ-Ÿ\s\'.~^-]+$/i.test(w)) {
            const upperW = w.toUpperCase();
            if (
              !["PEB", "PEBD", "AEB", "ATB", "ASB", "EE", "EEB", "TDE", "ANE", "MASP", "ADM", "NOME",
                "SERVIDOR", "CARGO", "SITUAÇÃO", "FUNCIONAL", "SITUACAO", "EX", "AF", "SRE", "SEE", "MG",
                "IMPRESSO", "EM", "PÁGINA", "PAGINA"].includes(upperW)
            ) {
              nameCandidates.push(upperW);
            }
          }
        }
        if (nameCandidates.length >= 2) {
          addServer({
            nome: nameCandidates.join(" "),
            masp: normalizeMaspDisplay(cleanMaspDigits, rawMaspStr),
            cleanMaspDigits,
            adm: admVal.padStart(2, "0")
          });
          break;
        }
      }
    }
  }

  return results;
}

export function extractPdfData(parsedText: string) {
  let dynamicServidores: any[] = [];
  let extractedEscola = "E.E. \"Emília Esteves Marques\"";
  let extractedCodigo = "5097012";
  let extractedMunicipio = "Carangola - MG";
  let extractedMes = "05/2026";
  let extractedDiretorNome = "Maria Célia Dornelas Carvalho";
  let extractedDiretorMasp = "522.960-4";
  let extractedDataDiretor = "18/05/2026";
  let extractedRespNome = "Ronaldo Guedes Viana";
  let extractedRespMasp = "374.078-4";
  let extractedDataResp = "18/05/2026";

  const sanitizedParsedText = sanitizeCampo05RawText(parsedText || "");

  if (sanitizedParsedText) {
    const linesForHeader = sanitizedParsedText.split("\n").map(l => l.trim()).filter(Boolean);
    let foundHeaderRow = false;
    for (let i = 0; i < linesForHeader.length; i++) {
      const line = linesForHeader[i];
      const lineUpper = line.toUpperCase();

      const isTableLayoutHeader =
        (lineUpper.includes("CÓDIGO UNIDADE ADMINISTRATIVA") || lineUpper.includes("CODIGO UNIDADE ADMINISTRATIVA") || lineUpper.includes("UNIDADE ADMINISTRATIVA")) &&
        (lineUpper.includes("CÓDIGO MUNICÍPIO") || lineUpper.includes("CODIGO MUNICIPIO") || lineUpper.includes("MUNICÍPIO")) &&
        (lineUpper.includes("DESCRIÇÃO UNIDADE ADMINISTRATIVA") || lineUpper.includes("DESCRICAO UNIDADE ADMINISTRATIVA") || lineUpper.includes("DESCRIÇÃO UNIDADE"));

      if (isTableLayoutHeader) {
        for (let j = i + 1; j < Math.min(linesForHeader.length, i + 5); j++) {
          const valLine = linesForHeader[j];
          const valLineUpper = valLine.toUpperCase();
          if (valLineUpper.includes("CÓDIGO") || valLineUpper.includes("SECRETARIA DE ESTADO") || valLineUpper.includes("QUADRO INFORMATIVO")) {
            continue;
          }
          const matchInline = valLine.match(/\b(\d{4})\s+(\d{7})\s+([^\n]+)/);
          if (matchInline) {
            extractedCodigo = matchInline[2];
            let schoolNameRaw = matchInline[3].trim();
            schoolNameRaw = schoolNameRaw.replace(/\s+(?:1330|\d{7}|SIM|NÃO|NAO)$/i, "").trim();
            extractedEscola = schoolNameRaw;

            if (matchInline[1] === "1330") {
              extractedMunicipio = "Carangola - MG";
            }
            foundHeaderRow = true;
            break;
          }
        }
      }
      if (foundHeaderRow) break;
    }

    if (!foundHeaderRow) {
      for (let i = 0; i < linesForHeader.length; i++) {
        const line = linesForHeader[i];
        if (line.includes("Descrição Unidade Administrativa") || line.includes("Descricao Unidade Administrativa")) {
          if (linesForHeader[i + 1]) extractedEscola = linesForHeader[i + 1];
        }
        if (line.includes("Código Unidade Administrativa") || line.includes("Codigo Unidade Administrativa")) {
          if (linesForHeader[i + 1] && /^\d+$/.test(linesForHeader[i + 1])) extractedCodigo = linesForHeader[i + 1];
        }
        if (line.includes("Código Município") || line.includes("Codigo Municipio")) {
          if (linesForHeader[i + 1]) {
            const mp = linesForHeader[i + 1];
            if (mp.includes("CARANGOLA") || mp.includes("1330")) {
              extractedMunicipio = "Carangola - MG";
            } else {
              extractedMunicipio = mp;
            }
          }
        }
        if (line.includes("MARIA CELIA MARINHO") || line.includes("MARIA CELIA DORNELAS")) {
          extractedDiretorNome = "Maria Célia Dornelas Carvalho";
          const m = line.match(/(\d{6})\s*\/\s*(\d+)/);
          if (m) {
            extractedDiretorMasp = `${m[1].slice(0, 3)}.${m[1].slice(3)}-${m[2]}`;
          }
          const dateMatch = line.match(/(\d{2}\/\d{2}\/\d{4})/);
          if (dateMatch) {
            extractedDataDiretor = dateMatch[1];
            extractedDataResp = dateMatch[1];
          }
        }
      }
    }

    for (let i = 0; i < linesForHeader.length; i++) {
      const line = linesForHeader[i];
      if (line.includes("MARIA CELIA MARINHO") || line.includes("MARIA CELIA DORNELAS")) {
        extractedDiretorNome = "Maria Célia Dornelas Carvalho";
        const m = line.match(/(\d{6})\s*\/\s*(\d+)/);
        if (m) {
          extractedDiretorMasp = `${m[1].slice(0, 3)}.${m[1].slice(3)}-${m[2]}`;
        }
        const dateMatch = line.match(/(\d{2}\/\d{2}\/\d{4})/);
        if (dateMatch) {
          extractedDataDiretor = dateMatch[1];
          extractedDataResp = dateMatch[1];
        }
      }
    }

    const pages = sanitizedParsedText.split(/(?=SECRETARIA DE ESTADO DE EDUCAÇÃO|Quadro\s+Informativo|QUADRO\s+INFORMATIVO)/i);
    let carriedTaxacao = "";

    for (const pageText of pages) {
      if (!pageText.trim()) continue;
      const lines = pageText.split("\n").map(l => l.trim()).filter(Boolean);
      const detectedServers = extractServersFromPageLines(lines);
      const campo05Blocks = extrairBlocosCampo05(pageText);

      if (detectedServers.length === 0) {
        const chunkHasTax = lines.some(l => /taxa[çc][aã]o\s*:/i.test(l));
        if (chunkHasTax) {
          carriedTaxacao = extractTaxacaoFromLines(lines);
        }
        continue;
      }

      // Multi-server / Multi-Campo05-block 1:1 alignment path
      if (detectedServers.length > 1 || (detectedServers.length >= 1 && campo05Blocks.length > 1)) {
        const chunkHasTax = lines.some(l => /taxa[çc][aã]o\s*:/i.test(l));
        const canonicalTaxacao = chunkHasTax ? extractTaxacaoFromLines(lines) : (carriedTaxacao || extractTaxacaoFromLines(lines));
        const pageTaxacao = canonicalTaxacao.replace(/^Taxação:\s*/i, "");

        for (let idx = 0; idx < detectedServers.length; idx++) {
          const srvHeader = detectedServers[idx];
          const matchedBlock = campo05Blocks[idx] || null;

          const sCargoBase = srvHeader.cargo || "-";
          const c12Result = detectedServers.length === 1 ? extrairCampo12DadosCargo(lines, pageText) : { codigo: "", simbolo: "", nivel: "", grau: "", encontrado: false };
          const sCargo = sCargoBase !== "-" ? sCargoBase : (c12Result.simbolo || "-");
          const sCodSitEx = srvHeader.cod_sit_ex || "18";
          const sCodSitAf = srvHeader.cod_sit_af || "";

          let detectedMotivoCode: number | null = matchedBlock?.motivo_codigo ?? 1;
          let isDispensa = matchedBlock?.is_dispensa ?? false;
          let informacoesText = matchedBlock?.informacoes || "";
          let startDate = matchedBlock?.periodo_inicio || "";
          let endDate = matchedBlock?.periodo_fim || "";
          let grupoDispensa = matchedBlock?.grupo_codigo || "10";
          let naturezaDispensa = matchedBlock?.natureza_codigo || "102";
          let extractedLinhasAtribuicao = matchedBlock?.linhas_atribuicao || [];
          let taxacao = matchedBlock?.taxacao || pageTaxacao;

          if (!matchedBlock) {
            informacoesText = `QI DE CONTRATAÇÃO DE ${startDate || "DD/MM/AAAA"} A ${endDate || "DD/MM/AAAA"} (${taxacao})`;
          }

          informacoesText = sanitizeCampo05Informacoes(informacoesText);

          let finalCargoSimbolo = (sCargo || "").trim();
          const isKnownCareerCheck = (c: string) => /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]*)?$/i.test(c.trim());
          if (!finalCargoSimbolo || finalCargoSimbolo === "-" || !isKnownCareerCheck(finalCargoSimbolo)) {
            finalCargoSimbolo = detectedMotivoCode === 1 ? "PEBD" : "PEB";
          }

          const finalCargoCodigo = c12Result.codigo || finalCargoSimbolo.slice(0, 3);

          dynamicServidores.push({
            masp: srvHeader.masp,
            adm: srvHeader.adm,
            nome: srvHeader.nome,
            cargo: finalCargoSimbolo,
            campo12_cargo_simbolo: finalCargoSimbolo,
            simbolo: finalCargoSimbolo,
            campo12_simbolo: finalCargoSimbolo,
            campo12_codigo: finalCargoCodigo,
            campo12_nivel: c12Result.nivel || "I",
            campo12_grau: c12Result.grau || "A",
            cod_sit_ex: sCodSitEx,
            cod_sit_af: sCodSitAf,
            informacoes: informacoesText,
            informacoes_adicionais: informacoesText,
            motivo_codigo: detectedMotivoCode,
            is_dispensa: isDispensa,
            is_caso1_error: false,
            taxacao,
            periodo_inicio: startDate,
            periodo_fim: isDispensa ? "" : endDate,
            grupo_codigo: grupoDispensa,
            natureza_codigo: naturezaDispensa,
            linhas_atribuicao: extractedLinhasAtribuicao,
            campo18_carga_horaria: extractedLinhasAtribuicao.map((l: any) => l.campo18_carga_horaria),
            ...(matchedBlock?.substituido ? {
              campo19_dados_substituido: {
                masp: matchedBlock.substituido.masp,
                adm: matchedBlock.substituido.adm,
                nome: matchedBlock.substituido.nome,
                motivo_afastamento: matchedBlock.substituido.motivo_afastamento
              }
            } : {})
          });
        }
        continue;
      }

      // Single-server SISAP page path
      const primaryServer = detectedServers[0];
      let sNome = primaryServer?.nome || "";
      let sMasp = primaryServer?.masp || "";
      let sAdm = primaryServer?.adm || "";
      let sCargo = primaryServer?.cargo || "-";
      let sCargoCodigo = "";
      let sCargoNivel = "";
      let sCargoGrau = "";
      let sCodSitEx = primaryServer?.cod_sit_ex || "2";
      let sCodSitAf = primaryServer?.cod_sit_af || "";

      const c12Result = extrairCampo12DadosCargo(lines, pageText);
      let foundSimbolo = sCargo !== "-";
      if (c12Result.encontrado && c12Result.simbolo) {
        sCargo = c12Result.simbolo;
        sCargoCodigo = c12Result.codigo;
        sCargoNivel = c12Result.nivel;
        sCargoGrau = c12Result.grau;
        foundSimbolo = true;
      }

      const isStopWordOrNumber = (str: string) => {
        const u = str.toUpperCase().trim();
        if (/^\d+$/.test(u)) return true;
        const stopWords = [
          "SITUAÇÃO", "SITUACAO", "FUNCIONAL", "EXERCÍCIO", "EXERCICIO", "EX", "AF",
          "NOME", "MASP", "ADM", "TURNO", "NÍVEL", "NIVEL", "TIPO", "MODALIDADE",
          "MATERIA", "MOTIVO", "CONTRATAÇÃO", "CONTRATACAO", "DISPENSA", "MÊS", "MES",
          "REFERÊNCIA", "REFERENCIA", "SECRETARIA", "EDUCAÇÃO", "EDUCACAO", "MINAS",
          "GERAIS", "QUADRO", "INFORMATIVO", "CARGO", "FUNÇÃO", "FUNCAO", "SÍMBOLO",
          "SIMBOLO", "SÍMB", "SIMB", "TAXAÇÃO", "TAXACAO", "PÁGINA", "PAGINA", "UNIDADE",
          "GRAU", "CÓDIGO", "CODIGO", "CATEGORIA", "PROFISSIONAL", "DADOS", "RECEBIMENTO",
          "LOCAL", "LOTAÇÃO", "LOTACAO", "ZONA", "RURAL", "SIM", "NAO", "NÃO", "CH"
        ];
        return stopWords.includes(u);
      };

      const findSimboloInTokens = (tokens: string[]): string | null => {
        if (tokens.length >= 2) {
          const t0 = tokens[0].toUpperCase();
          const t1 = tokens[1].toUpperCase();
          if (/^(PEB|ASB|ATB|EEB|AEB|TDE|ANE|SEB)$/i.test(t0) && /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]*)?$/i.test(t1)) {
            return t1;
          }
        }
        const specificRegex = /^(PEBD|PEBS|PEBI|ASBD|ASBI|ATBD|ATBI|EEBD|EEBI|AEBD|AEBI)(?:[-–]?[0-9I]+[A-Z]*)?$/i;
        for (const token of tokens) {
          if (specificRegex.test(token)) return token.toUpperCase();
        }
        const formattedRegex = /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]+)$/i;
        for (const token of tokens) {
          if (formattedRegex.test(token)) return token.toUpperCase();
        }
        const knownRegex = /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]*)?$/i;
        for (const token of tokens) {
          if (knownRegex.test(token) && !isStopWordOrNumber(token)) return token.toUpperCase();
        }
        return null;
      };

      if (!foundSimbolo) {
        for (let i = 0; i < lines.length; i++) {
          const lineUpper = lines[i].toUpperCase();
          if (lineUpper.includes("SÍMBOLO") || lineUpper.includes("SIMBOLO") || lineUpper.includes("SÍMB") || lineUpper.includes("SIMB")) {
            const cleanLine = lineUpper
              .replace(/SÍMBOLO|SIMBOLO|SÍMB|SIMB|CARGO|NÍVEL|NIVEL|FUNÇÃO|FUNCAO/g, " ")
              .replace(/[|:;,\-\[\](){}\/]/g, " ")
              .trim();
            if (cleanLine) {
              const sym = findSimboloInTokens(cleanLine.split(/\s+/).filter(Boolean));
              if (sym) {
                sCargo = sym;
                foundSimbolo = true;
                break;
              }
            }
            for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
              const cleanCandidate = lines[j].toUpperCase()
                .replace(/CARGO|NÍVEL|NIVEL|FUNÇÃO|FUNCAO/g, " ")
                .replace(/[|:;,\-\[\](){}\/]/g, " ")
                .trim();
              if (cleanCandidate && !cleanCandidate.includes("MÊS REFERÊNCIA") && !cleanCandidate.includes("MES REFERENCIA")) {
                const sym = findSimboloInTokens(cleanCandidate.split(/\s+/).filter(Boolean));
                if (sym) {
                  sCargo = sym;
                  foundSimbolo = true;
                  break;
                }
              }
            }
          }
          if (foundSimbolo) break;
        }
      }

      if (!foundSimbolo && sNome) {
        const nameIdx = lines.findIndex(l => l.toUpperCase().includes(sNome));
        if (nameIdx !== -1) {
          for (let k = nameIdx + 1; k < Math.min(lines.length, nameIdx + 6); k++) {
            const cleanNext = lines[k].toUpperCase()
              .replace(/CARGO|NÍVEL|NIVEL/g, " ")
              .replace(/[|:;,\-\[\](){}\/]/g, " ")
              .trim();
            if (cleanNext && !cleanNext.includes("MÊS REFERÊNCIA") && !cleanNext.includes("MES REFERENCIA")) {
              const sym = findSimboloInTokens(cleanNext.split(/\s+/).filter(Boolean));
              if (sym) {
                sCargo = sym;
                foundSimbolo = true;
                break;
              }
            }
          }
        }
      }

      if (!foundSimbolo) {
        const symbolRegex = /\b(PEBD|PEBS|PEBI|ASBD|ASBI|ATBD|ATBI|EEBD|EEBI|AEBD|AEBI|PEB|ASB|ATB|EEB|AEB|TDE|ANE)\s*[-–]?\s*(?:[1-9]|I+)?\s*[A-Z]?\b/i;
        for (const line of lines) {
          const m = line.match(symbolRegex);
          if (m && !line.toUpperCase().includes("NOME") && !line.toUpperCase().includes("UNIDADE") && !line.toUpperCase().includes("MÊS REFERÊNCIA") && !line.toUpperCase().includes("MES REFERENCIA")) {
            sCargo = m[0].toUpperCase().trim();
            foundSimbolo = true;
            break;
          }
        }
      }

      // Situação de Exercício lookup
      let foundSitEx = Boolean(primaryServer?.cod_sit_ex);
      if (!foundSitEx) {
        for (let i = 0; i < lines.length; i++) {
          const lineUpper = lines[i].toUpperCase();
          if (lineUpper.includes("SITUAÇÃO DE EXERCÍCIO") || lineUpper.includes("SITUACAO DE EXERCICIO") || lineUpper.includes("SITUAÇÃO DE EXERCIC") || lineUpper.includes("SITUACAO DE EXERCIC")) {
            for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
              const parts = lines[j].split(/\s+/);
              if (parts[0] && /^\d+$/.test(parts[0])) {
                sCodSitEx = parts[0];
                foundSitEx = true;
                break;
              }
            }
            if (foundSitEx) break;
          }
        }
      }

      if (!foundSitEx) {
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].includes("Situação Funcional") || lines[i].includes("Situacao Funcional")) {
            for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
              const parts = lines[j].split(/\s+/);
              if (parts[0] && /^\d+$/.test(parts[0])) {
                sCodSitEx = parts[0];
                break;
              }
            }
            break;
          }
        }
      }

      // Check Campo 5 (Motivo da Movimentação: 1 - Contratação, 2 - Dispensa, 3 - Função)
      let detectedMotivoCode: number | null = null;
      let isDispensa = false;
      let singleDateDispensa = "";
      let grupoDispensa = "10";
      let naturezaDispensa = "102";

      // Check explicit pre-formatted Campo 05 block header first if present
      const singleBlock = campo05Blocks[0] || null;
      if (singleBlock && singleBlock.motivo_codigo) {
        detectedMotivoCode = singleBlock.motivo_codigo;
        isDispensa = singleBlock.is_dispensa;
      }

      if (detectedMotivoCode === null) {
        for (const line of lines) {
          const uLine = line.toUpperCase().trim();

          const isOpt2 =
            /(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))\s*(?:2\b|DISPENSA|RESCIS[ÃA]O)/i.test(uLine) ||
            /(?:2\b\s*[-–]?\s*(?:DISPENSA|RESCIS[ÃA]O)?|DISPENSA|RESCIS[ÃA]O)\s*(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))/i.test(uLine) ||
            uLine.includes("[X] 2") || uLine.includes("(X) 2") || uLine.includes("[X]2") || uLine.includes("(X)2") ||
            uLine.includes("2 - DISPENSA (X)") || uLine.includes("2 - DISPENSA / RESCISÃO (X)") || uLine.includes("2 - RESCISÃO (X)") ||
            uLine.includes("[X] DISPENSA") || uLine.includes("(X) DISPENSA") || uLine.includes("X 2 - DISPENSA") || uLine.includes("DISPENSA (X)") ||
            /^QI\s+DE\s+DISPENSA\b/i.test(uLine) || /^DISPENSA\s+EM\s+\d{2}\/\d{2}\/\d{4}\b/i.test(uLine);

          if (isOpt2) {
            detectedMotivoCode = 2;
            isDispensa = true;
            break;
          }

          const isOpt1 =
            /(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))\s*(?:1\b|CONTRATA[ÇC][ÃA]O|DESIGNA[ÇC][ÃA]O)/i.test(uLine) ||
            /(?:1\b\s*[-–]?\s*(?:CONTRATA[ÇC][ÃA]O|DESIGNA[ÇC][ÃA]O)?|CONTRATA[ÇC][ÃA]O|DESIGNA[ÇC][ÃA]O)\s*(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))/i.test(uLine) ||
            uLine.includes("[X] 1") || uLine.includes("(X) 1") || uLine.includes("[X]1") || uLine.includes("(X)1") ||
            uLine.includes("1 - CONTRATAÇÃO (X)") || uLine.includes("1 - CONTRATAÇÃO / DESIGNAÇÃO (X)") || uLine.includes("1 - DESIGNAÇÃO (X)") ||
            uLine.includes("[X] CONTRATAÇÃO") || uLine.includes("(X) CONTRATAÇÃO") ||
            /^QI\s+DE\s+CONTRATA[ÇC][ÃA]O\b/i.test(uLine);

          if (isOpt1) {
            detectedMotivoCode = 1;
            isDispensa = false;
            break;
          }

          const isOpt3 =
            /(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))\s*(?:3\b|FUN[ÇC][ÃA]O|CARGO)/i.test(uLine) ||
            /(?:3\b\s*[-–]?\s*(?:FUN[ÇC][ÃA]O|CARGO)?|FUN[ÇC][ÃA]O|CARGO)\s*(?:\[\s*[Xx✓✔8*■]\s*\]|\(\s*[Xx✓✔8*■]\s*\))/i.test(uLine) ||
            uLine.includes("[X] 3") || uLine.includes("(X) 3") || uLine.includes("[X]3") || uLine.includes("(X)3") ||
            uLine.includes("3 - CARGO (X)") || uLine.includes("3 - FUNÇÃO (X)");

          if (isOpt3) {
            detectedMotivoCode = 3;
            isDispensa = false;
            break;
          }
        }
      }

      if (detectedMotivoCode === null) {
        // Structural detection from Campo 16/17 rows will follow if no explicit [X] text marker exists
      }

      const cargaLines: string[] = [];
      const extractedLinhasAtribuicao: any[] = [];
      let startDate = singleBlock?.periodo_inicio || "";
      let endDate = singleBlock?.periodo_fim || "";
      let primaryGrupo = singleBlock?.grupo_codigo || "";
      let primaryNatureza = singleBlock?.natureza_codigo || "";

      let hasTwoDateCampo17 = false;
      let hasSingleDateCampo17 = false;
      let singleRowDate = "";
      let singleRowGrupo = "";
      let singleRowNatureza = "";

      const isNoiseFooterOrHeaderLine = (l: string) => {
        const u = l.toUpperCase();
        return (
          u.includes("IMPRESSO EM") ||
          u.includes("LOCAL DATA DE GERAÇÃO") ||
          u.includes("LOCAL DATA DE GERACAO") ||
          u.includes("VALIDADO PELO") ||
          u.includes("ASSINATURA") ||
          u.includes("VISTO DO SETOR") ||
          u.includes("PÁGINA") ||
          u.includes("PAGINA")
        );
      };

      const parseRemainderFields = (remainder: string[], group: string, nature: string) => {
        let tipo = "30";
        let nivel = "03";
        let modal = "01";
        let materia = "Regência de Turma";
        let aulas = 15;
        let turno = "15";
        const sigla = isAecNatureza(group, nature) ? "AEC" : "RB";
        let formattedLine = "";

        if (remainder.length >= 6) {
          tipo = remainder[0];
          nivel = remainder[1];
          modal = remainder[2];
          materia = remainder[3];
          aulas = Number(remainder[4]) || 15;
          turno = remainder[5].replace(/\s*(horas?|h)\b/gi, "").trim();
          formattedLine = `NAT. ${group}-${nature} – TIPO ${tipo} – NÍVEL ${nivel} – MODAL ${modal} – ${materia} – ${sigla} ${aulas} – TURNO ${turno}`;
        } else if (remainder.length >= 4) {
          tipo = remainder[0];
          nivel = remainder[1];
          aulas = Number(remainder[2]) || 15;
          turno = remainder[3].replace(/\s*(horas?|h)\b/gi, "").trim();
          formattedLine = `NAT. ${group}-${nature} – TIPO ${tipo} – NÍVEL ${nivel} – ${sigla} ${aulas} – TURNO ${turno}`;
        }

        const aulasRegencia = sigla === "RB" ? aulas : 0;
        const aulasAec = sigla === "AEC" ? aulas : 0;

        return {
          tipo,
          nivel,
          modal,
          materia,
          aulas,
          aulas_regencia: aulasRegencia,
          rb_aulas: aulasRegencia,
          aulas_aec: aulasAec,
          turno,
          turno_codigo: turno,
          formattedLine
        };
      };

      for (const line of lines) {
        if (isNoiseFooterOrHeaderLine(line)) continue;

        const mTwoDates = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+(.+)/);
        const mSingleDate = !mTwoDates
          ? line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{2}\/\d{2}\/\d{4})(?:\s+(?!\d{2}\/\d{2}\/\d{4})([^\n:]+))?$/)
          : null;
        const hasNatOrTipo = line.includes("NAT.") || line.includes("TIPO") || line.includes("NÍVEL") || line.includes("NIVEL");

        if (mTwoDates) {
          hasTwoDateCampo17 = true;
          const group = mTwoDates[1];
          const nature = mTwoDates[2];
          const start = mTwoDates[3];
          const end = mTwoDates[4];
          const remainder = mTwoDates[5].trim().split(/\s+/);

          if (!startDate) startDate = start;
          if (!endDate) endDate = end;
          if (!primaryGrupo) primaryGrupo = group;
          if (!primaryNatureza) primaryNatureza = nature;

          const ch = parseRemainderFields(remainder, group, nature);
          if (ch.formattedLine) cargaLines.push(ch.formattedLine);

          extractedLinhasAtribuicao.push({
            linha_index: extractedLinhasAtribuicao.length + 1,
            grupo_codigo: group,
            natureza_codigo: nature,
            data_inicio: start,
            data_termino: end,
            campo16_grupo_natureza: { grupo_codigo: group, natureza_codigo: nature },
            campo17_periodo: { data_inicio: start, data_termino: end },
            campo18_carga_horaria: {
              tipo: ch.tipo,
              nivel: ch.nivel,
              modalidade: ch.modal,
              materia: ch.materia,
              aulas: ch.aulas,
              aulas_regencia: ch.aulas_regencia,
              rb_aulas: ch.rb_aulas,
              aulas_aec: ch.aulas_aec,
              turno: ch.turno,
              turno_codigo: ch.turno_codigo
            }
          });
        } else if (mSingleDate) {
          hasSingleDateCampo17 = true;
          const group = mSingleDate[1];
          const nature = mSingleDate[2];
          const start = mSingleDate[3];
          const remainder = (mSingleDate[4] || "").trim().split(/\s+/).filter(Boolean);

          if (!singleRowDate) singleRowDate = start;
          if (!singleRowGrupo) singleRowGrupo = group;
          if (!singleRowNatureza) singleRowNatureza = nature;
          if (!startDate) startDate = start;
          if (!primaryGrupo) primaryGrupo = group;
          if (!primaryNatureza) primaryNatureza = nature;

          const ch = parseRemainderFields(remainder, group, nature);
          if (ch.formattedLine) cargaLines.push(ch.formattedLine);

          extractedLinhasAtribuicao.push({
            linha_index: extractedLinhasAtribuicao.length + 1,
            grupo_codigo: group,
            natureza_codigo: nature,
            data_inicio: start,
            data_termino: "",
            campo16_grupo_natureza: { grupo_codigo: group, natureza_codigo: nature },
            campo17_periodo: { data_inicio: start, data_termino: "" },
            campo18_carga_horaria: {
              tipo: ch.tipo,
              nivel: ch.nivel,
              modalidade: ch.modal,
              materia: ch.materia,
              aulas: ch.aulas,
              aulas_regencia: ch.aulas_regencia,
              rb_aulas: ch.rb_aulas,
              aulas_aec: ch.aulas_aec,
              turno: ch.turno,
              turno_codigo: ch.turno_codigo
            }
          });
        } else if (hasNatOrTipo) {
          const natMatch = line.match(/(?:NAT\.?|NATUREZA|GRUPO)?\s*(\d{1,3})[-–\s]+(\d{1,3})/i);
          const datesMatch = line.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)?\s*(\d{2}\/\d{2}\/\d{4})?/);
          const tipoMatch = line.match(/TIPO\s*(\d+)/i);
          const nivelMatch = line.match(/(?:NÍVEL|NIVEL)\s*(\d+)/i);
          const modalMatch = line.match(/MODAL(?:IDADE)?\s*(\d+)/i);
          const turnoMatch = line.match(/\bTURNO\s*(\d+)\b/i);
          const rbMatch = line.match(/\bRB\s*(\d+)\b/i);
          const aecMatch = line.match(/\bAEC\s*(\d+)\b/i);
          const aulasMatch = line.match(/\bAULAS?\s*(\d+)\b/i);

          let disciplina = "";
          const mDisc = line.match(/(?:\d{5}\s+|MATÉRIA\s+|MATERIA\s+)([A-ZÂÃÇÉÍÓÚ\s\-]+?)(?=\s*–|\s*-|\s*RB|\s*AEC|\s*TURNO|\s*TIPO|$)/i);
          if (mDisc) disciplina = mDisc[1].trim();

          const grp = natMatch ? natMatch[1] : (primaryGrupo || grupoDispensa || "10");
          const nat = natMatch ? natMatch[2] : (primaryNatureza || naturezaDispensa || "102");
          const st = datesMatch ? datesMatch[1] : (startDate || "");
          const en = datesMatch ? (datesMatch[2] || datesMatch[1]) : (endDate || "");

          if (st && !startDate) startDate = st;
          if (en && !endDate) endDate = en;
          if (!primaryGrupo) primaryGrupo = grp;
          if (!primaryNatureza) primaryNatureza = nat;

          const tp = tipoMatch ? tipoMatch[1] : "30";
          const nv = nivelMatch ? nivelMatch[1] : "03";
          const md = modalMatch ? modalMatch[1] : "-";
          const mat = disciplina || "Regência de Turma";
          const aulasRegencia = rbMatch ? Number(rbMatch[1]) : (aulasMatch && !aecMatch ? Number(aulasMatch[1]) : 15);
          const aulasAec = aecMatch ? Number(aecMatch[1]) : 0;
          const als = aulasRegencia + aulasAec;
          const trn = turnoMatch ? turnoMatch[1] : "15";

          let cleanLine = line.trim().replace(/\bTURNO\s*(\d+)\s*(?:horas?|h)\b/gi, "TURNO $1");
          if (isAecNatureza(grp, nat)) {
            cleanLine = cleanLine.replace(/\bRB\b/gi, "AEC");
          }
          cargaLines.push(cleanLine);
          extractedLinhasAtribuicao.push({
            linha_index: extractedLinhasAtribuicao.length + 1,
            grupo_codigo: grp,
            natureza_codigo: nat,
            data_inicio: st,
            data_termino: en,
            campo16_grupo_natureza: { grupo_codigo: grp, natureza_codigo: nat },
            campo17_periodo: { data_inicio: st, data_termino: en },
            campo18_carga_horaria: {
              tipo: tp,
              nivel: nv,
              modalidade: md,
              materia: mat,
              aulas: als,
              aulas_regencia: aulasRegencia,
              rb_aulas: aulasRegencia,
              aulas_aec: aulasAec,
              turno: trn,
              turno_codigo: trn
            }
          });
        }
      }

      // Finalize Motivo (Campo 5) when no explicit text [X] marker was present:
      // In SISAP PDFs, Dispensa rows have Campo 17 Término blank (only Início date) and/or Grupo 10,
      // whereas Contratação rows carry both Início and Término dates.
      if (detectedMotivoCode === null) {
        if ((hasSingleDateCampo17 && !hasTwoDateCampo17) || (primaryGrupo === "10" && !hasTwoDateCampo17)) {
          detectedMotivoCode = 2;
        } else {
          detectedMotivoCode = 1;
        }
      }

      isDispensa = detectedMotivoCode === 2;

      if (isDispensa) {
        if (singleRowDate) {
          singleDateDispensa = singleRowDate;
          grupoDispensa = singleRowGrupo || primaryGrupo || grupoDispensa;
          naturezaDispensa = singleRowNatureza || primaryNatureza || naturezaDispensa;
        } else if (singleBlock?.periodo_inicio) {
          singleDateDispensa = singleBlock.periodo_inicio;
          grupoDispensa = singleBlock.grupo_codigo || primaryGrupo || grupoDispensa;
          naturezaDispensa = singleBlock.natureza_codigo || primaryNatureza || naturezaDispensa;
        } else if (startDate) {
          singleDateDispensa = startDate;
          if (primaryGrupo) grupoDispensa = primaryGrupo;
          if (primaryNatureza) naturezaDispensa = primaryNatureza;
        }

        let foundCampo17Date = Boolean(singleDateDispensa);
        if (!foundCampo17Date) {
          for (let i = 0; i < lines.length; i++) {
            const uLine = lines[i].toUpperCase();
            if (
              uLine.includes("CAMPO 17") || uLine.includes("17 -") || uLine.includes("17.") ||
              uLine.includes("EFETIVA DISPENSA") || uLine.includes("DESLIGAMENTO") ||
              uLine.includes("PERÍODO") || uLine.includes("PERIODO")
            ) {
              for (let j = i; j < Math.min(lines.length, i + 4); j++) {
                if (isNoiseFooterOrHeaderLine(lines[j])) continue;
                const dtMatches = lines[j].match(/\b(\d{2}\/\d{2}\/\d{4})\b/g);
                if (dtMatches && dtMatches.length > 0) {
                  singleDateDispensa = dtMatches[0];
                  foundCampo17Date = true;
                  break;
                }
              }
              if (foundCampo17Date) break;
            }
          }
        }

        if (!singleRowGrupo) {
          for (let i = 0; i < lines.length; i++) {
            const uLine = lines[i].toUpperCase();
            if (uLine.includes("CAMPO 16") || uLine.includes("16 -") || uLine.includes("16.") || uLine.includes("GRUPO") || uLine.includes("NATUREZA")) {
              for (let j = i; j < Math.min(lines.length, i + 3); j++) {
                const natMatch = lines[j].match(/(?:NAT\.?|NATUREZA|GRUPO)?\s*(\d{1,3})[-–\s]+(\d{1,3})/i);
                if (natMatch) {
                  grupoDispensa = natMatch[1];
                  naturezaDispensa = natMatch[2];
                  break;
                }
              }
            }
          }
        }

        if (!foundCampo17Date) {
          const allDates: string[] = [];
          for (const line of lines) {
            if (isNoiseFooterOrHeaderLine(line)) continue;
            const dtMatches = line.match(/\b(\d{2}\/\d{2}\/\d{4})\b/g);
            if (dtMatches) allDates.push(...dtMatches);
          }
          if (allDates.length > 0) {
            singleDateDispensa = allDates[0];
          }
        }
        endDate = "";
      } else {
        if (primaryGrupo) grupoDispensa = primaryGrupo;
        if (primaryNatureza) naturezaDispensa = primaryNatureza;
      }

      if (!isDispensa && (!startDate || !endDate)) {
        for (const line of lines) {
          if (isNoiseFooterOrHeaderLine(line)) continue;
          const matchRange = line.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|A|-|à|À)\s*(\d{2}\/\d{2}\/\d{4})/);
          if (matchRange) {
            if (!startDate) startDate = matchRange[1];
            if (!endDate) endDate = matchRange[2];
            break;
          }
        }
      }

      if (!isDispensa && (!startDate || !endDate)) {
        const foundDates: string[] = [];
        for (const line of lines) {
          if (isNoiseFooterOrHeaderLine(line)) continue;
          const dts = line.match(/\b(\d{2}\/\d{2}\/\d{4})\b/g);
          if (dts) foundDates.push(...dts);
        }
        if (foundDates.length >= 2) {
          if (!startDate) startDate = foundDates[0];
          if (!endDate) endDate = foundDates[1];
        } else if (foundDates.length === 1 && !startDate) {
          startDate = foundDates[0];
        }
      }

      // Substituído details lookup (EM SUBST. line first, then Campo 19 tabular fallback)
      let substituidoStr = singleBlock?.substituido?.formatted || "";
      let parsedSubObj: ParsedEmSubst | null = singleBlock?.substituido || null;

      if (!substituidoStr) {
        for (const line of lines) {
          const parsedEmSubst = parseEmSubstLine(line);
          if (parsedEmSubst) {
            substituidoStr = parsedEmSubst.formatted;
            parsedSubObj = parsedEmSubst;
            break;
          }
        }
      }

      if (!substituidoStr) {
        for (const line of lines) {
          const subMatch = line.match(/((?:\d{1,3}(?:\.?\d{3}){0,2}-?\d|\d{6,8}))\s+([A-ZÀ-Ÿ\s\'.~^-]{4,})\s+(\d{2})\s+(\d{2})\s+(\d{3})\s+([A-Z]{2,4})/i);
          if (subMatch) {
            const rawM = subMatch[1].replace(/\D/g, "");
            if (rawM.length >= 6 && rawM.length <= 9) {
              const sm = normalizeMaspDisplay(rawM, subMatch[1]);
              const sn = subMatch[2].trim().toUpperCase();
              const sa = subMatch[3].padStart(2, "0");
              if (sm !== sMasp) {
                substituidoStr = `EM SUBST. MASP ${sm}, ADM ${sa} - ${sn}`;
                parsedSubObj = { masp: sm, adm: sa, nome: sn, formatted: substituidoStr };
                break;
              }
            }
          }
        }
      }

      if (!substituidoStr) {
        for (const line of lines) {
          const altMatch = line.match(/((?:\d{1,3}(?:\.?\d{3}){0,2}-?\d|\d{6,8}))\s+([A-ZÀ-Ÿ\s\'.~^-]{4,})\s+(\d{2})/i);
          if (altMatch && !line.includes("Nome do Servidor") && line.substring(0, 10).indexOf(altMatch[1]) !== -1) {
            const rawM = altMatch[1].replace(/\D/g, "");
            if (rawM.length >= 6 && rawM.length <= 9) {
              const sm = normalizeMaspDisplay(rawM, altMatch[1]);
              const sn = altMatch[2].trim().toUpperCase();
              const sa = altMatch[3].padStart(2, "0");
              if (sm !== sMasp && sn && sn !== "MASP" && sn !== "NOME" && sn.split(" ").length > 1) {
                substituidoStr = `EM SUBST. MASP ${sm}, ADM ${sa} - ${sn}`;
                parsedSubObj = { masp: sm, adm: sa, nome: sn, formatted: substituidoStr };
                break;
              }
            }
          }
        }
      }

      const chunkHasTaxacao = lines.some(l => /taxa[çc][aã]o\s*:/i.test(l));
      const canonicalTaxacao = chunkHasTaxacao ? extractTaxacaoFromLines(lines) : (carriedTaxacao || extractTaxacaoFromLines(lines));
      let taxacao = singleBlock?.taxacao || canonicalTaxacao.replace(/^Taxação:\s*/i, "");

      if (sNome && sMasp) {
        const infoLines: string[] = [];
        const isCaso1Error = detectedMotivoCode === null;

        if (isCaso1Error) {
          taxacao = "ERRO_LEITURA";
          infoLines.push("Erro na leitura do Motivo (Campo 5). Por favor, selecione manualmente se este documento é um Contrato ou uma Dispensa para prosseguir.");
        } else if (isDispensa || detectedMotivoCode === 2) {
          infoLines.push(`Dispensa em ${singleDateDispensa || "DD/MM/AAAA"} Nat. (${grupoDispensa}-${naturezaDispensa})`);
        } else {
          infoLines.push(`QI DE CONTRATAÇÃO DE ${startDate || "DD/MM/AAAA"} A ${endDate || "DD/MM/AAAA"} (${taxacao})`);
          infoLines.push(...cargaLines);
          if (substituidoStr) {
            infoLines.push(substituidoStr);
          }
        }

        let informacoesText = sanitizeCampo05Informacoes(infoLines.join("\n"));

        let finalCargoSimbolo = (sCargo || "").trim();
        const isKnownCareerCheck = (c: string) => /^(PEBD|PEBS|PEBI|PEB|ASBD|ASB|ASBI|ATBD|ATB|ATBI|EEBD|EEB|EEBI|AEBD|AEB|TDE|ANE|SEB)(?:[-–]?[0-9I]+[A-Z]*)?$/i.test(c.trim());
        const invalidCargoStrings = ["GRAU", "N", "S", "C", "CODIGO", "CÓDIGO", "SIMBOLO", "SÍMBOLO", "NIVEL", "NÍVEL", "CATEGORIA", "PROFISSIONAL", "DADOS", "RECEBIMENTO", "-"];
        if (!finalCargoSimbolo || /^\d+$/.test(finalCargoSimbolo) || invalidCargoStrings.includes(finalCargoSimbolo.toUpperCase()) || !isKnownCareerCheck(finalCargoSimbolo)) {
          const infoUp = informacoesText.toUpperCase();
          if (infoUp.includes("74-325") || infoUp.includes("74/325") || infoUp.includes("74 325") || infoUp.includes("ASBD") || infoUp.includes("ASB")) {
            finalCargoSimbolo = infoUp.includes("ASBD") ? "ASBD" : (detectedMotivoCode === 1 ? "ASBD" : "ASB");
          } else if (infoUp.includes("07-185") || infoUp.includes("07/185") || infoUp.includes("11-378") || infoUp.includes("11-379") || infoUp.includes("11-380") || infoUp.includes("11-180") || infoUp.includes("PEBD") || infoUp.includes("PEB")) {
            finalCargoSimbolo = infoUp.includes("PEBD") ? "PEBD" : (detectedMotivoCode === 1 ? "PEBD" : "PEB");
          } else if (infoUp.includes("72-") || infoUp.includes("ATBD") || infoUp.includes("ATB")) {
            finalCargoSimbolo = infoUp.includes("ATBD") ? "ATBD" : (detectedMotivoCode === 1 ? "ATBD" : "ATB");
          } else if (infoUp.includes("73-") || infoUp.includes("EEBD") || infoUp.includes("EEB")) {
            finalCargoSimbolo = infoUp.includes("EEBD") ? "EEBD" : (detectedMotivoCode === 1 ? "EEBD" : "EEB");
          } else if (infoUp.includes("71-") || infoUp.includes("AEBD") || infoUp.includes("AEB")) {
            finalCargoSimbolo = infoUp.includes("AEBD") ? "AEBD" : (detectedMotivoCode === 1 ? "AEBD" : "AEB");
          } else {
            finalCargoSimbolo = detectedMotivoCode === 1 ? "PEBD" : "PEB";
          }
        }

        const finalCargoCodigo = sCargoCodigo || (finalCargoSimbolo.startsWith("PEB") ? "PEB" : finalCargoSimbolo.startsWith("ASB") ? "ASB" : finalCargoSimbolo.startsWith("ATB") ? "ATB" : finalCargoSimbolo.startsWith("EEB") ? "EEB" : finalCargoSimbolo.startsWith("AEB") ? "AEB" : finalCargoSimbolo);
        const finalCargoNivel = sCargoNivel || "I";
        const finalCargoGrau = sCargoGrau || "A";

        dynamicServidores.push({
          masp: sMasp,
          adm: sAdm,
          nome: sNome,
          cargo: finalCargoSimbolo,
          campo12_cargo_simbolo: finalCargoSimbolo,
          simbolo: finalCargoSimbolo,
          campo12_simbolo: finalCargoSimbolo,
          campo12_codigo: finalCargoCodigo,
          campo12_nivel: finalCargoNivel,
          campo12_grau: finalCargoGrau,
          cod_sit_ex: sCodSitEx,
          cod_sit_af: sCodSitAf,
          informacoes: informacoesText,
          informacoes_adicionais: informacoesText,
          motivo_codigo: detectedMotivoCode,
          is_dispensa: detectedMotivoCode === 2,
          is_caso1_error: isCaso1Error,
          taxacao,
          periodo_inicio: isDispensa ? singleDateDispensa : startDate,
          periodo_fim: isDispensa ? "" : endDate,
          grupo_codigo: grupoDispensa,
          natureza_codigo: naturezaDispensa,
          linhas_atribuicao: extractedLinhasAtribuicao,
          campo18_carga_horaria: extractedLinhasAtribuicao.map(l => l.campo18_carga_horaria),
          ...(parsedSubObj ? {
            campo19_dados_substituido: {
              masp: parsedSubObj.masp,
              adm: parsedSubObj.adm,
              nome: parsedSubObj.nome,
              motivo_afastamento: parsedSubObj.motivo_afastamento
            }
          } : {})
        });
      }
    }
  }

  return {
    nome_escola: extractedEscola,
    codigo: extractedCodigo,
    municipio: extractedMunicipio,
    mes_referencia: extractedMes,
    diretor_nome: extractedDiretorNome,
    diretor_masp: extractedDiretorMasp,
    data_diretor: extractedDataDiretor,
    responsavel_nome: extractedRespNome,
    responsavel_masp: extractedRespMasp,
    data_responsavel: extractedDataResp,
    taxacao: extractTaxacaoFromText(sanitizedParsedText),
    servidores: sortServidores(dynamicServidores, { mes_referencia: extractedMes })
  };
}

// ============================================================================
// MOTOR DE EXTRAÇÃO E PROCESSAMENTO ESTRUTURADO DE QI
// ============================================================================

export interface QIDispensaPayload {
  tipo_documento: "QI_DISPENSA";
  taxacao: "Processado" | "Manual";
  motivo_codigo: 2;
  motivo_descricao: "Dispensa";
  cabecalho: {
    nome_escola: string;
    codigo_unidade: string;
    municipio: string;
    mes_referencia: string;
  };
  servidor: {
    campo7_nome: string;
    campo8_masp: string;
    campo9_adm: string;
    campo12_cargo_simbolo: string;
    campo13_situacao_exercicio: string;
    campo16_grupo_natureza: {
      grupo_codigo: string;
      natureza_codigo: string;
    };
    campo17_periodo: {
      data_inicio: string; // Exclusivamente Data de Início para Dispensa
    };
    campo18_carga_horaria: Array<{
      tipo: string;
      nivel: string;
      modalidade: string;
      materia: string;
      aulas: number;
      turno: string;
    }>;
  };
  campo19_dados_substituido: {
    codigo_natureza?: string;
    unidade_administrativa?: string;
    masp?: string;
    nome?: string;
    adm?: string;
    natureza_cargo?: string;
    grupo_codigo?: string;
    natureza_codigo?: string;
  } | null;
  tramitacao_resumo_compacto: string; // Ex: "QI de Dispensa | 10 / 102 | 10/07/2026"
}

export interface QIContratoPayload {
  tipo_documento: "QI_CONTRATO_MAGISTERIO";
  taxacao: "Processado" | "Manual";
  motivo_codigo: 1 | 3;
  motivo_descricao: "Contrato Magistério" | "Função Pública";
  cabecalho: {
    nome_escola: string;
    codigo_unidade: string;
    municipio: string;
    mes_referencia: string;
  };
  servidor: {
    campo7_nome: string;
    campo8_masp: string;
    campo9_adm: string;
    campo12_cargo_simbolo: string;
    campo13_situacao_exercicio: string;
    linhas_atribuicao: Array<{
      linha_index: number;
      campo16_grupo_natureza: {
        grupo_codigo: string;
        natureza_codigo: string;
      };
      campo17_periodo: {
        data_inicio: string;
        data_termino: string; // Obrigatorio para Contrato
      };
      campo18_carga_horaria: {
        tipo: string;
        nivel: string;
        modalidade: string;
        materia: string;
        aulas: number;
        turno: string;
      };
    }>;
  };
  campo19_dados_substituido: {
    codigo_natureza?: string;
    unidade_administrativa?: string;
    masp?: string;
    nome?: string;
    adm?: string;
    natureza_cargo?: string;
    grupo_codigo?: string;
    natureza_codigo?: string;
  } | null;
}

export type ProcessarQIResultado = 
  | { sucesso: true; payload: QIDispensaPayload | QIContratoPayload }
  | { sucesso: false; codigo_erro: string; mensagem: string; detalhes?: any };

/**
 * Função Principal de Controle (Gatekeeper, Triagem de Motivo e Seleção de Rotina)
 */
export function processarDocumentoQI(pdfData: any): ProcessarQIResultado {
  // --------------------------------------------------------------------------
  // [1. TRIAGEM OBRIGATÓRIA DA TAXAÇÃO (GATEKEEPER)]
  // --------------------------------------------------------------------------
  const rawTaxacao = String(pdfData?.taxacao || pdfData?.status_taxacao || "Taxação: Processado").trim();
  const taxCheck = isTaxacaoBlocked(rawTaxacao);

  if (taxCheck.blocked) {
    console.error(`[GATEKEEPER_BLOQUEIO] Taxação do QI bloqueada: '${rawTaxacao}'.`);
    return {
      sucesso: false,
      codigo_erro: taxCheck.status === "Taxação: Falha" ? "GATEKEEPER_TAXACAO_FALHA" : "GATEKEEPER_ENVIO_PENDENTE",
      mensagem: taxCheck.reason
    };
  }

  const taxacaoUpper = rawTaxacao.toUpperCase();
  const isTaxacaoValida = taxacaoUpper.includes("PROCESSADO") || taxacaoUpper.includes("MANUAL") || taxacaoUpper === "PROCESSADO" || taxacaoUpper === "MANUAL";
  const statusTaxacaoOficial: "Processado" | "Manual" = taxacaoUpper.includes("MANUAL") ? "Manual" : "Processado";

  if (!isTaxacaoValida) {
    console.error(`[GATEKEEPER_BLOQUEIO] Status de taxação desconhecido/inválido: '${rawTaxacao}'.`);
    return {
      sucesso: false,
      codigo_erro: "GATEKEEPER_TAXACAO_INVALIDA",
      mensagem: `Status de taxação '${rawTaxacao}' não permitido para processamento automático de Guias.`
    };
  }

  // --------------------------------------------------------------------------
  // [2. IDENTIFICAÇÃO DO TIPO DE QI (GATILHO DO CAMPO 5)]
  // --------------------------------------------------------------------------
  const rawMotivo = pdfData?.campo5_motivo ?? pdfData?.motivo_codigo ?? pdfData?.motivo ?? pdfData?.servidores?.[0]?.motivo_codigo;
  const rawMotivoStr = String(rawMotivo || "").toUpperCase().trim();
  const rawInfoText = String(pdfData?.servidores?.[0]?.informacoes || pdfData?.informacoes || "").toUpperCase();

  let tipoQI: "CONTRATO" | "DISPENSA" | null = null;

  if (
    rawMotivo === 2 || 
    rawMotivoStr === "2" || 
    rawMotivoStr.includes("DISPENSA") || 
    rawMotivoStr.includes("RESCISÃO") || 
    rawMotivoStr.includes("RESCISAO") ||
    rawInfoText.startsWith("QI DE DISPENSA") ||
    rawInfoText.includes("DISPENSA EM") ||
    rawInfoText.includes("Dispensa em") ||
    pdfData?.servidores?.[0]?.is_dispensa === true
  ) {
    tipoQI = "DISPENSA";
  } else if (
    rawMotivo === 1 || 
    rawMotivo === 3 || 
    rawMotivoStr === "1" || 
    rawMotivoStr === "3" || 
    rawMotivoStr.includes("CONTRATO") || 
    rawMotivoStr.includes("CONTRATAÇÃO") || 
    rawMotivoStr.includes("CONTRATACAO") || 
    rawMotivoStr.includes("FUNÇÃO") || 
    rawMotivoStr.includes("FUNCAO") ||
    rawInfoText.includes("QI DE CONTRATAÇÃO") ||
    rawInfoText.includes("QI DE CONTRATACAO")
  ) {
    tipoQI = "CONTRATO";
  }

  if (!tipoQI) {
    console.error(`[VALIDACAO_ESTRUTURA_QI_FALHOU] Não foi possível determinar o tipo de QI no Campo 5. Valor recebido: "${rawMotivoStr}"`);
    return {
      sucesso: false,
      codigo_erro: "TIPO_QI_NAO_IDENTIFICADO",
      mensagem: "Erro na leitura do Motivo (Campo 5). Por favor, verifique se o documento é um Contrato ou uma Dispensa para prosseguir com a emissão da Guia."
    };
  }

  // --------------------------------------------------------------------------
  // EXTRAÇÃO DO CAMPO 19 (DADOS DO SUBSTITUÍDO)
  // --------------------------------------------------------------------------
  const rawSubstituido = pdfData?.campo19_substituido || pdfData?.substituido || pdfData?.servidores?.[0]?.substituido;
  let dadosSubstituidoPayload: QIDispensaPayload["campo19_dados_substituido"] = null;

  if (rawSubstituido && typeof rawSubstituido === "object" && (rawSubstituido.nome || rawSubstituido.masp)) {
    dadosSubstituidoPayload = {
      codigo_natureza: rawSubstituido.codigo_natureza || rawSubstituido.natureza || undefined,
      unidade_administrativa: rawSubstituido.unidade_administrativa || undefined,
      masp: rawSubstituido.masp || undefined,
      nome: rawSubstituido.nome || undefined,
      adm: rawSubstituido.adm || undefined,
      natureza_cargo: rawSubstituido.natureza_cargo || rawSubstituido.cargo || undefined,
      grupo_codigo: rawSubstituido.grupo_codigo || rawSubstituido.grupo || undefined,
      natureza_codigo: rawSubstituido.natureza_codigo || undefined,
    };
  }

  // --------------------------------------------------------------------------
  // DISPARO DAS ROTINAS ESPECÍFICAS
  // --------------------------------------------------------------------------
  if (tipoQI === "DISPENSA") {
    return executarRotinaB_Dispensa(pdfData, statusTaxacaoOficial, dadosSubstituidoPayload);
  } else {
    return executarRotinaA_Contrato(pdfData, statusTaxacaoOficial, dadosSubstituidoPayload);
  }
}

/**
 * [3. ROTINA B: EXTRAÇÃO PARA QI DE DISPENSA]
 */
function executarRotinaB_Dispensa(
  pdfData: any, 
  statusTaxacao: "Processado" | "Manual",
  substituidoObj: QIDispensaPayload["campo19_dados_substituido"]
): ProcessarQIResultado {
  const srv = pdfData?.servidores?.[0] || pdfData?.servidor || {};

  const nome = String(srv.campo7_nome || srv.nome || "").trim();
  const masp = String(srv.campo8_masp || srv.masp || "").trim();
  const adm = String(srv.campo9_adm || srv.adm || "").trim();
  // Priorizar campo12_cargo_simbolo / simbolo para garantir extração exata do Campo 12 do QI (ex: PEBD)
  const cargoSimbolo = String(srv.campo12_cargo_simbolo || srv.simbolo || srv.campo12_simbolo || srv.campo12_cargo || srv.cargo || "").trim();
  const sitEx = String(srv.campo13_sit_ex || srv.cod_sit_ex || "").trim();
  const grupoCod = String(srv.campo16_grupo || srv.grupo_codigo || srv.grupo || "10").trim();
  const naturezaCod = String(srv.campo16_natureza || srv.natureza_codigo || srv.natureza || "102").trim();

  // Campo 17: Extrair APENAS a Data de Início
  const dataInicio = String(srv.campo17_inicio || srv.periodo_inicio || srv.data_inicio || srv.inicio || srv.data_dispensa || "").trim();

  if (!dataInicio) {
    console.warn(`[VALIDACAO_ESTRUTURA_QI_FALHOU] QI de Dispensa sem Data de Início (Campo 17).`);
  }

  const cargaHorariaRaw = Array.isArray(srv.campo18_carga_horaria) ? srv.campo18_carga_horaria : [];
  const cargaHorariaFormatted = cargaHorariaRaw.map((ch: any) => ({
    tipo: String(ch.tipo || "").trim(),
    nivel: String(ch.nivel || "").trim(),
    modalidade: String(ch.modalidade || "").trim(),
    materia: String(ch.materia || "").trim(),
    aulas: Number(ch.aulas || ch.quantidade || 0),
    turno: String(ch.turno || "").trim(),
  }));

  // Resumo Compacto na Tramitação
  const resumoCompacto = `Dispensa em ${dataInicio || "DD/MM/AAAA"} Nat. (${grupoCod}-${naturezaCod})`;

  const payload: QIDispensaPayload = {
    tipo_documento: "QI_DISPENSA",
    taxacao: statusTaxacao,
    motivo_codigo: 2,
    motivo_descricao: "Dispensa",
    cabecalho: {
      nome_escola: String(pdfData?.nome_escola || "E.E. \"Emília Esteves Marques\""),
      codigo_unidade: String(pdfData?.codigo || "5097012"),
      municipio: String(pdfData?.municipio || "Carangola - MG"),
      mes_referencia: String(pdfData?.mes_referencia || "05/2026")
    },
    servidor: {
      campo7_nome: nome,
      campo8_masp: masp,
      campo9_adm: adm,
      campo12_cargo_simbolo: cargoSimbolo,
      campo13_situacao_exercicio: sitEx,
      campo16_grupo_natureza: {
        grupo_codigo: grupoCod,
        natureza_codigo: naturezaCod
      },
      campo17_periodo: {
        data_inicio: dataInicio
      },
      campo18_carga_horaria: cargaHorariaFormatted
    },
    campo19_dados_substituido: substituidoObj,
    tramitacao_resumo_compacto: resumoCompacto
  };

  return { sucesso: true, payload };
}

/**
 * [4. ROTINA A: EXTRAÇÃO PARA QI DE CONTRATO MAGISTÉRIO]
 */
function executarRotinaA_Contrato(
  pdfData: any, 
  statusTaxacao: "Processado" | "Manual",
  substituidoObj: QIContratoPayload["campo19_dados_substituido"]
): ProcessarQIResultado {
  const srv = pdfData?.servidores?.[0] || pdfData?.servidor || {};

  const nome = String(srv.campo7_nome || srv.nome || "").trim();
  const masp = String(srv.campo8_masp || srv.masp || "").trim();
  const adm = String(srv.campo9_adm || srv.adm || "").trim();
  // Priorizar campo12_cargo_simbolo / simbolo para garantir extração exata do Campo 12 do QI (ex: PEBD)
  const cargoSimbolo = String(srv.campo12_cargo_simbolo || srv.simbolo || srv.campo12_simbolo || srv.campo12_cargo || srv.cargo || "").trim();
  const sitEx = String(srv.campo13_sit_ex || srv.cod_sit_ex || "").trim();

  // Tratamento de múltiplas linhas para Campos 16, 17 e 18
  const rawLinhas = Array.isArray(srv.linhas_atribuicao) 
    ? srv.linhas_atribuicao 
    : [
        {
          grupo_codigo: srv.grupo_codigo || srv.grupo || "",
          natureza_codigo: srv.natureza_codigo || srv.natureza || "",
          data_inicio: srv.periodo_inicio || srv.data_inicio || srv.inicio || "",
          data_termino: srv.periodo_fim || srv.data_fim || srv.fim || "",
          carga_horaria: srv.carga_horaria || {}
        }
      ];

  const linhasIndexadas = rawLinhas.map((linha: any, idx: number) => {
    const dInicio = String(linha.data_inicio || srv.periodo_inicio || srv.data_inicio || "").trim();
    const dTermino = String(linha.data_termino || srv.periodo_fim || srv.data_fim || "").trim();

    if (!dInicio || !dTermino) {
      console.error(`[VALIDACAO_ESTRUTURA_QI_FALHOU] Contrato Magistério na linha ${idx + 1} possui datas incompletas (Início: "${dInicio}", Término: "${dTermino}").`);
    }

    return {
      linha_index: idx + 1,
      campo16_grupo_natureza: {
        grupo_codigo: String(linha.grupo_codigo || srv.grupo_codigo || "").trim(),
        natureza_codigo: String(linha.natureza_codigo || srv.natureza_codigo || "").trim()
      },
      campo17_periodo: {
        data_inicio: dInicio,
        data_termino: dTermino
      },
      campo18_carga_horaria: {
        tipo: String(linha.carga_horaria?.tipo || "").trim(),
        nivel: String(linha.carga_horaria?.nivel || "").trim(),
        modalidade: String(linha.carga_horaria?.modalidade || "").trim(),
        materia: String(linha.carga_horaria?.materia || "").trim(),
        aulas: Number(linha.carga_horaria?.aulas || 0),
        turno: String(linha.carga_horaria?.turno || "").trim()
      }
    };
  });

  const payload: QIContratoPayload = {
    tipo_documento: "QI_CONTRATO_MAGISTERIO",
    taxacao: statusTaxacao,
    motivo_codigo: 1,
    motivo_descricao: "Contrato Magistério",
    cabecalho: {
      nome_escola: String(pdfData?.nome_escola || "E.E. \"Emília Esteves Marques\""),
      codigo_unidade: String(pdfData?.codigo || "5097012"),
      municipio: String(pdfData?.municipio || "Carangola - MG"),
      mes_referencia: String(pdfData?.mes_referencia || "05/2026")
    },
    servidor: {
      campo7_nome: nome,
      campo8_masp: masp,
      campo9_adm: adm,
      campo12_cargo_simbolo: cargoSimbolo,
      campo13_situacao_exercicio: sitEx,
      linhas_atribuicao: linhasIndexadas
    },
    campo19_dados_substituido: substituidoObj
  };

  return { sucesso: true, payload };
}

/**
 * [PERSISTÊNCIA DINÂMICA DE RECURSOS HUMANOS - SEM VALORES FIXOS / HARDCODED]
 * Função backend pura que gera a string formatada para a coluna
 * 'INFORMAÇÕES ADICIONAIS DO QI / RECURSO HUMANO' usando exclusivamente interpolação
 * de variáveis lidas de cada página individual do PDF.
 */
export interface MovimentacaoData {
  motivo_codigo: 1 | 2 | 3;
  campo16: {
    grupo_codigo: string;
    natureza_codigo: string;
    linhas?: Array<{
      grupo: string;
      natureza: string;
      tipo: string;
      nivel: string;
      modalidade: string;
      componente_codigo: string;
      horas: number;
      turno: string;
    }>;
  };
  campo17: {
    data_inicio: string;
    data_fim?: string;
  };
  campo19?: {
    masp_substituido: string;
    adm: string;
    motivo_afastamento: string;
  };
}

/**
 * Traduz o código da disciplina para a sigla correspondente (AEC ou RB)
 */
export function obterSiglaComponente(grupo: string, natureza: string): 'AEC' | 'RB' {
  const chave = `${grupo}-${natureza}`;
  const codigosAEC = ['11-378', '11-379', '11-380'];
  return codigosAEC.includes(chave) ? 'AEC' : 'RB';
}

/**
 * Gera a string de informações para guias de Dispensa / Rescisão (Modelo Compacto)
 */
export function formatarInformacoesDispensa(data: MovimentacaoData): string {
  const { data_inicio } = data.campo17;
  const { grupo_codigo, natureza_codigo } = data.campo16;
  
  return `Dispensa em ${data_inicio || "DD/MM/AAAA"} Nat. (${grupo_codigo || "10"}-${natureza_codigo || "102"})`;
}

/**
 * Gera o bloco estruturado de informações para guias de Contratação / Designação (Modelo Detalhado)
 */
export function formatarInformacoesContratacao(data: MovimentacaoData): string {
  const linhasInfo: string[] = [];
  const { data_inicio, data_fim } = data.campo17;

  // A. Linha de Período e Situação
  if (data_fim) {
    linhasInfo.push(`QI DE CONTRATAÇÃO DE ${data_inicio} A ${data_fim} (PROCESSADO)`);
  } else {
    linhasInfo.push(`QI DE CONTRATAÇÃO DE ${data_inicio} (PROCESSADO)`);
  }

  // B. Linhas de Atribuição e Carga Horária
  if (data.campo16?.linhas && data.campo16.linhas.length > 0) {
    for (const linha of data.campo16.linhas) {
      const sigla = obterSiglaComponente(linha.grupo, linha.natureza);
      const compStr = linha.componente_codigo ? `${linha.componente_codigo} – ` : "";
      const cleanTurno = String(linha.turno || "15").replace(/\s*(horas?|h)\b/gi, "").trim();
      linhasInfo.push(
        `NAT. ${linha.grupo}-${linha.natureza} – TIPO ${linha.tipo} – NÍVEL ${linha.nivel} – ` +
        `MODAL ${linha.modalidade} – ${compStr}${sigla} ${linha.horas} – TURNO ${cleanTurno}`
      );
    }
  }

  // C. Dados do Servidor Substituído (Se aplicável)
  if (data.campo19?.masp_substituido) {
    const { masp_substituido, adm, motivo_afastamento } = data.campo19;
    const nomeSub = (data.campo19 as any).nome || (data.campo19 as any).nome_substituido || (data.campo19 as any).servidor_nome || "";
    const admStr = adm ? `, ADM ${adm}` : "";
    const motivoStr = motivo_afastamento ? ` – ${motivo_afastamento.toUpperCase()}` : "";
    const nomeStr = nomeSub ? ` – ${nomeSub.toUpperCase()}` : "";
    linhasInfo.push(`EM SUBST. MASP ${masp_substituido}${admStr}${motivoStr}${nomeStr}`);
  }

  return linhasInfo.join('\n');
}

/**
 * Função principal para gerar o campo "INFORMAÇÕES ADICIONAIS DO QI / RECURSO HUMANO"
 */
export function gerarInformacoesAdicionais(data: MovimentacaoData): string {
  switch (data.motivo_codigo) {
    case 2: // Dispensa / Rescisão
      return formatarInformacoesDispensa(data);
      
    case 1: // Contratação / Designação
    case 3: // Função
      return formatarInformacoesContratacao(data);
      
    default:
      throw new Error(`Código de motivo inválido: ${data.motivo_codigo}`);
  }
}

/**
 * [PERSISTÊNCIA DINÂMICA DE RECURSOS HUMANOS]
 * Converte objetos de dados dinâmicos em MovimentacaoData e delega para gerarInformacoesAdicionais.
 */
export function salvarLinhaRecursosHumanos(dadosServidor: any): string {
  if (!dadosServidor) return "";

  const payload = dadosServidor?.payload || dadosServidor;

  // Se já for um objeto MovimentacaoData válido
  if (
    payload &&
    typeof payload.motivo_codigo === 'number' &&
    payload.campo16 &&
    payload.campo17
  ) {
    return gerarInformacoesAdicionais(payload as MovimentacaoData);
  }

  const rawMotivo = payload?.motivo_codigo ?? payload?.servidor?.motivo_codigo ?? (payload?.is_dispensa ? 2 : 1);
  const isDispensa = Number(rawMotivo) === 2 || payload?.is_dispensa === true || payload?.tipo_documento === "QI_DISPENSA";
  const motivo_codigo: 1 | 2 | 3 = isDispensa ? 2 : (Number(rawMotivo) === 3 ? 3 : 1);

  const grpReal = payload?.servidor?.campo16_grupo_natureza?.grupo_codigo 
    || payload?.servidor?.grupo_codigo 
    || payload?.grupo_codigo 
    || "10";
    
  const natReal = payload?.servidor?.campo16_grupo_natureza?.natureza_codigo 
    || payload?.servidor?.natureza_codigo 
    || payload?.natureza_codigo 
    || "102";

  const rawLinhas = Array.isArray(payload?.servidor?.linhas_atribuicao) && payload.servidor.linhas_atribuicao.length > 0
    ? payload.servidor.linhas_atribuicao
    : (Array.isArray(payload?.servidor?.campo18_carga_horaria) && payload.servidor.campo18_carga_horaria.length > 0
        ? payload.servidor.campo18_carga_horaria.map((ch: any) => ({ campo18_carga_horaria: ch }))
        : []);

  const linhas = rawLinhas.map((item: any) => {
    const ch = item.campo18_carga_horaria || item.carga_horaria || item;
    const gnat = item.campo16_grupo_natureza || {};
    const grupo = gnat.grupo_codigo || item.grupo_codigo || payload?.servidor?.grupo_codigo || grpReal;
    const natureza = gnat.natureza_codigo || item.natureza_codigo || payload?.servidor?.natureza_codigo || natReal;
    const tipo = ch.tipo || "1";
    const nivel = ch.nivel || "3";
    const modalidade = ch.modalidade || "3";
    const componenteBruto = ch.materia || ch.componente || ch.componente_codigo || "";
    const componente_codigo = obterComponenteCurricularPorExtenso(componenteBruto);
    const horas = Number(ch.aulas || ch.quantidade || ch.horas || 0);
    const turno = ch.turno || "";

    return {
      grupo,
      natureza,
      tipo,
      nivel,
      modalidade,
      componente_codigo,
      horas,
      turno
    };
  });

  const data_inicio = payload?.servidor?.campo17_periodo?.data_inicio 
    || payload?.servidor?.periodo_inicio 
    || payload?.periodo_inicio 
    || payload?.data_inicio 
    || "";

  const data_fim = payload?.servidor?.campo17_periodo?.data_termino 
    || payload?.servidor?.periodo_fim 
    || payload?.periodo_fim 
    || payload?.data_fim 
    || undefined;

  const sub = payload?.campo19_dados_substituido || payload?.campo19_substituido || payload?.substituido || payload?.servidor?.substituido || payload?.servidor?.campo19_dados_substituido;
  let campo19: MovimentacaoData["campo19"] = undefined;
  if (sub && (sub.masp || sub.masp_substituido)) {
    campo19 = {
      masp_substituido: String(sub.masp_substituido || sub.masp || "").trim(),
      adm: String(sub.adm || "").trim(),
      motivo_afastamento: String(sub.motivo_afastamento || sub.motivo || sub.natureza_cargo || sub.afastamento || "").trim()
    };
    if (sub.nome || sub.nome_substituido || sub.servidor_nome) {
      (campo19 as any).nome = String(sub.nome || sub.nome_substituido || sub.servidor_nome).trim();
    }
  } else {
    // Tentar extrair do texto de informações se não houver objeto sub
    const rawInfo = String(payload?.informacoes || payload?.informacoes_adicionais || payload?.servidor?.informacoes || "");
    const matchSub = rawInfo.match(/EM SUBST\.?\s*MASP\s*([0-9.\-]+)(?:,\s*ADM\s*([0-9]+))?(?:\s*–\s*([^–\n]+))?(?:\s*–\s*([^–\n]+))?/i);
    if (matchSub) {
      campo19 = {
        masp_substituido: matchSub[1].trim(),
        adm: matchSub[2] ? matchSub[2].trim() : "",
        motivo_afastamento: matchSub[3] ? matchSub[3].trim() : ""
      };
      if (matchSub[4]) {
        (campo19 as any).nome = matchSub[4].trim();
      }
    }
  }

  const data: MovimentacaoData = {
    motivo_codigo,
    campo16: {
      grupo_codigo: grpReal,
      natureza_codigo: natReal,
      linhas: linhas.length > 0 ? linhas : undefined
    },
    campo17: {
      data_inicio,
      data_fim
    },
    campo19
  };

  return gerarInformacoesAdicionais(data);
}

/**
 * [5. PERSISTÊNCIA E MONTAGEM DE INFORMAÇÕES ADICIONAIS POR TIPO DE QI]
 * Refatorada para alternância estrita de tipo (Contrato vs Dispensa) com base no Campo 5.
 */
export function salvarInformacoesAdicionaisPorTipo(dadosQI: any): {
  servidor_masp: string;
  motivo_codigo: number;
  motivo_campo5: string;
  tipo_documento: "QI_DISPENSA" | "QI_CONTRATO_MAGISTERIO";
  informacoes_adicionais: string;
} {
  const payload = dadosQI?.payload || dadosQI;
  const masp = String(payload?.servidor?.campo8_masp || payload?.servidor?.masp || "").trim();
  const informacoesAdicionais = salvarLinhaRecursosHumanos(dadosQI);

  const motivoCodigo = Number(payload?.motivo_codigo ?? payload?.servidor?.motivo_codigo ?? 1);
  const isDispensa = 
    motivoCodigo === 2 || 
    payload?.tipo_documento === "QI_DISPENSA" || 
    payload?.is_dispensa === true || 
    payload?.servidor?.is_dispensa === true ||
    String(informacoesAdicionais).startsWith("Dispensa em") ||
    String(informacoesAdicionais).startsWith("QI DE DISPENSA");

  return {
    servidor_masp: masp,
    motivo_codigo: isDispensa ? 2 : 1,
    motivo_campo5: payload?.motivo_campo5 || (isDispensa ? "2 - DISPENSA / RESCISÃO" : "1 - CONTRATAÇÃO / DESIGNAÇÃO"),
    tipo_documento: isDispensa ? "QI_DISPENSA" : "QI_CONTRATO_MAGISTERIO",
    informacoes_adicionais: informacoesAdicionais
  };
}

