/* Exportação do recorte inteiro com o teto de página do servidor (aderência E-01,
   29/11/2026). Antes a tela pedia uma página de 10.000 linhas; agora a API corta a página
   em TETO_DA_PAGINA e a exportação busca página a página, até o total ou o máximo. */

/** Mesmo teto da API (apps/api/src/contracts/list-query.ts). */
export const TETO_DA_PAGINA = 1000

/** Busca as páginas 1, 2, 3… e junta as linhas. Qualquer falha devolve `null` — a
 *  planilha não sai pela metade. Página vazia antes do total encerra (o recorte mudou). */
export async function buscarTodasAsPaginas<T>(
  buscar: (pagina: number, tamanho: number) => Promise<{ rows: T[]; total: number } | null>,
  tamanho: number,
  maximo = 10000,
): Promise<T[] | null> {
  const linhas: T[] = []
  for (let pagina = 1; ; pagina++) {
    const resposta = await buscar(pagina, tamanho)
    if (!resposta) return null
    linhas.push(...resposta.rows)
    if (!resposta.rows.length || linhas.length >= Math.min(resposta.total, maximo)) break
  }
  return linhas.slice(0, maximo)
}
