/* Teto da planilha de importação ANTES de abrir (S-39c).
 *
 * O .xlsx é um ZIP: o ExcelJS o descompacta inteiro na memória do navegador. Sem teto,
 * um arquivo pequeno e muito comprimido (ou só muito grande) trava a aba. 10 MB cobrem
 * com folga o limite de 5000 linhas da importação. */
export const TETO_PLANILHA = 10 * 1024 * 1024

export function avisoDeTamanho(bytes: number): string | null {
  return bytes > TETO_PLANILHA
    ? 'A planilha passa de 10 MB. Divida o arquivo em partes menores e importe uma de cada vez.'
    : null
}
