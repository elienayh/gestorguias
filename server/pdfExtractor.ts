import { createRequire } from 'module';
import multer from 'multer';
import {
  detectCampo5CheckboxMarkersFromPdfBuffer,
  extractPdfData,
  processarDocumentoQI,
} from './parser.ts';
import { sortServidores } from './sortServidores.ts';

let pdfParseModule: unknown = null;
try {
  const req = createRequire(import.meta.url);
  pdfParseModule = req('pdf-parse');
} catch (err) {
  console.warn('[PDF_EXTRACTOR] Falha ao carregar pdf-parse:', err);
}

export const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB por arquivo
    files: 10,
  },
});

export function isValidPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  const searchLimit = Math.min(buffer.length, 1024);
  const header = buffer.subarray(0, searchLimit).toString('latin1');
  return header.includes('%PDF-');
}

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<string> {
  if (!isValidPdfBuffer(buffer) || !pdfParseModule) return '';
  try {
    if (typeof pdfParseModule === 'function') {
      const fn = pdfParseModule as (b: Buffer) => Promise<{ text?: string }>;
      const parsed = await fn(buffer);
      return parsed?.text || '';
    }
    const mod = pdfParseModule as Record<string, unknown>;
    if (typeof mod.default === 'function') {
      const fn = mod.default as (b: Buffer) => Promise<{ text?: string }>;
      const parsed = await fn(buffer);
      return parsed?.text || '';
    }
    if (typeof mod.PDFParse === 'function') {
      const PDFParseClass = mod.PDFParse as new (opts: { data: Buffer }) => {
        getText: () => Promise<{ text?: string }>;
      };
      const parser = new PDFParseClass({ data: buffer });
      const parsed = await parser.getText();
      return parsed?.text || '';
    }
    return '';
  } catch (err) {
    console.warn('[PDF_EXTRACTOR] Aviso na leitura de PDF:', err);
    return '';
  }
}

export async function parseQiPdfBuffer(buffer: Buffer, fileName: string) {
  if (!isValidPdfBuffer(buffer)) {
    throw new Error(`O arquivo "${fileName}" não é um PDF válido.`);
  }

  const rawText = await extractTextFromPdfBuffer(buffer);
  if (!rawText || !rawText.trim()) {
    throw new Error(`Não foi possível extrair texto selecionável do PDF "${fileName}".`);
  }

  const extracted = extractPdfData(rawText);
  const checkboxMarkers = await detectCampo5CheckboxMarkersFromPdfBuffer(buffer).catch(() => []);
  const processed = processarDocumentoQI({
    ...extracted,
    checkboxMarkers,
    rawText,
  });

  const rawServidores = Array.isArray(extracted.servidores) ? extracted.servidores : [];
  const sortedServidores = sortServidores(
    rawServidores.map((s: Record<string, unknown>, idx: number) => ({
      id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      ...s,
      masp: String(s.masp || ''),
      adm: String(s.adm || '01'),
      nome: String(s.nome || ''),
      cargo: String(s.cargo || 'PEB'),
      cod_sit_ex: String(s.cod_sit_ex || '01'),
      cod_sit_af: String(s.cod_sit_af || ''),
      periodo_inicio: String(s.periodo_inicio || ''),
      periodo_fim: String(s.periodo_fim || ''),
      aulas_mensais: Number(s.aulas_mensais || 108),
      dias: Number(s.dias || 30),
      informacoes: String(s.informacoes || s.informacoes_adicionais || ''),
      origemTipo: 'PDF',
    })),
    extracted,
  );

  return {
    rawText: rawText.slice(0, 20000),
    extracted,
    processed,
    servidores: sortedServidores,
  };
}
