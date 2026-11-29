/* Limites do BFF antes de ler o corpo (S-35).
 *
 * O BFF bufferiza o corpo para poder repetir a chamada depois de um refresh. Sem limite,
 * qualquer um — até sem sessão — mandava um corpo de centenas de MB e o Next o guardava
 * inteiro na memória antes de a API recusar. Agora: sem cookie nenhum, 401 sem ler;
 * `content-length` acima do teto, 413 sem ler; e, mesmo com o cabeçalho mentindo (ou
 * ausente, no envio em pedaços), a leitura para assim que passa do teto. */

const MB = 1024 * 1024

/** Corpo comum (JSON de formulário). */
export const TETO_COMUM = 1 * MB
/** Anexo: 25 MB do arquivo (limite da API) + folga para o envelope do multipart. */
export const TETO_UPLOAD = 25 * MB + 512 * 1024
/** Importação de planilha, enviada como JSON (a API aceita 12 MB nesta rota). */
export const TETO_IMPORTACAO = 12 * MB

export function tetoDoCorpo(metodo: string, caminho: string[]): number {
  const rota = caminho.join('/')
  if (metodo === 'POST' && rota === 'api/files') return TETO_UPLOAD
  if (rota === 'api/import' || rota.startsWith('api/import/')) return TETO_IMPORTACAO
  return TETO_COMUM
}

/** O `content-length` declarado já passa do teto? Ausente ou inválido = não dá para
 *  saber aqui; a leitura com teto é que garante. */
export function excedeTeto(contentLength: string | null, teto: number): boolean {
  if (!contentLength || !/^\d+$/.test(contentLength.trim())) return false
  return Number(contentLength) > teto
}

/** Sem cookie de sessão nem de refresh, não há como esta requisição ser atendida. */
export function semSessao(sessao: string | undefined, refresh: string | undefined): boolean {
  return !sessao && !refresh
}

/** Lê o corpo até o teto. Passou → 'grande' (e a leitura é cancelada). */
export async function lerCorpoComTeto(req: Request, teto: number): Promise<ArrayBuffer | 'grande'> {
  if (!req.body) return new ArrayBuffer(0)
  const leitor = req.body.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > teto) {
      await leitor.cancel().catch(() => undefined)
      return 'grande'
    }
    partes.push(value)
  }
  const saida = new Uint8Array(total)
  let pos = 0
  for (const p of partes) {
    saida.set(p, pos)
    pos += p.byteLength
  }
  return saida.buffer
}
