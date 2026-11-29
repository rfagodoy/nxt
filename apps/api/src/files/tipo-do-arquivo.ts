/* Tipo do anexo pelo CONTEÚDO (S-39, S-39d).
 *
 * O `mimetype` do upload é o que o navegador declarou — ou o que um script quiser
 * declarar. Gravá-lo era confiar no cliente: um HTML chamado `contrato.pdf`, ou um SVG
 * com <script>, ficava guardado como se fosse documento. O download já mitigava
 * (lista de tipos + attachment + nosniff); aqui a porta de entrada fecha também.
 *
 * Lista FECHADA, conferida pelos primeiros bytes:
 *  - PDF, PNG, JPEG, GIF, WEBP pela assinatura;
 *  - pacote ZIP (docx/xlsx/pptx/odt/ods/odp/zip) e OLE (doc/xls/ppt/msg): a assinatura
 *    diz a família, a extensão escolhe o tipo dentro dela;
 *  - txt/csv não têm assinatura: valem só com a extensão certa, sem byte nulo e sem
 *    começar por marcação (`<svg`, `<html`, `<?xml`, `<script`…).
 * SVG, HTML e XML são recusados sempre: são documentos que o navegador EXECUTA. */

const OOXML: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  zip: 'application/zip',
}

const OLE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  msg: 'application/vnd.ms-outlook',
}

const TEXTO: Record<string, string> = { txt: 'text/plain', csv: 'text/csv' }

/** Tipos aceitos, para a frase de recusa e para a lista do download. */
export const TIPOS_ACEITOS =
  'PDF, imagem (PNG, JPEG, GIF, WEBP), documento do Office, TXT, CSV ou ZIP'

const comeca = (b: Buffer, assinatura: number[], desde = 0) =>
  b.length >= desde + assinatura.length && assinatura.every((x, i) => b[desde + i] === x)

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function extensao(nome: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(nome.trim())
  return m ? m[1].toLowerCase() : ''
}

/** Texto que começa por marcação (depois de BOM e espaços) é HTML/SVG/XML disfarçado. */
function pareceMarcacao(b: Buffer): boolean {
  let inicio = comeca(b, [0xef, 0xbb, 0xbf]) ? 3 : 0
  while (
    inicio < b.length &&
    (b[inicio] === 0x20 || b[inicio] === 0x09 || b[inicio] === 0x0a || b[inicio] === 0x0d)
  )
    inicio++
  const cabeca = b
    .subarray(inicio, inicio + 64)
    .toString('latin1')
    .toLowerCase()
  return /^<(\?xml|svg|!doctype|html|script|head|body|iframe|object|embed|\?php|%)/.test(cabeca)
}

function ehTexto(b: Buffer): boolean {
  if (b.length === 0) return false
  // Byte nulo nos primeiros 8 KB = binário (o mesmo critério do git).
  if (b.subarray(0, 8192).includes(0)) return false
  return !pareceMarcacao(b)
}

export function detectarTipoDoArquivo(bytes: Buffer, nome: string): string | null {
  const ext = extensao(nome)

  if (comeca(bytes, ascii('%PDF-'))) return 'application/pdf'
  if (comeca(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (comeca(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (comeca(bytes, ascii('GIF87a')) || comeca(bytes, ascii('GIF89a'))) return 'image/gif'
  if (comeca(bytes, ascii('RIFF')) && comeca(bytes, ascii('WEBP'), 8)) return 'image/webp'

  if (comeca(bytes, [0x50, 0x4b, 0x03, 0x04])) return OOXML[ext] ?? null
  if (comeca(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return OLE[ext] ?? null

  if (TEXTO[ext] && ehTexto(bytes)) return TEXTO[ext]
  return null
}
