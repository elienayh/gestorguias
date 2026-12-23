import dicionarioComponentes from "../data/tabela_componentes_curriculares.json";

/**
 * SERVIÇO DE LOOKUP DE COMPONENTES CURRICULARES (CAMPO 18)
 * Converte o código extraído do PDF em sua Descrição por Extenso.
 * Se o código não for localizado na base SQLite/JSON, mantém o código original como contingência (fallback).
 */
export function obterComponenteCurricularPorExtenso(codigo: string | number): string {
  if (!codigo) return "";

  const codigoLimpo = String(codigo).trim();
  if (!codigoLimpo) return "";

  const mapa: Record<string, string> = dicionarioComponentes as Record<string, string>;

  // 1. Busca por Chave Exata (Ex: "11-102" ou "99901")
  if (mapa[codigoLimpo]) {
    return mapa[codigoLimpo];
  }

  // 2. Busca Flexível por Prefixo / Sufixo Numérico
  const apenasNumeros = codigoLimpo.replace(/\D/g, "");
  if (apenasNumeros) {
    const chaveEncontrada = Object.keys(mapa).find(key => {
      const keyNumerica = key.replace(/\D/g, "");
      return keyNumerica === apenasNumeros || key.endsWith(`-${apenasNumeros}`);
    });
    if (chaveEncontrada && mapa[chaveEncontrada]) {
      return mapa[chaveEncontrada];
    }
  }

  // 3. Fallback de Contingência
  return codigoLimpo;
}

// Alias de retrocompatibilidade
export const obterMateriaPorExtenso = obterComponenteCurricularPorExtenso;
