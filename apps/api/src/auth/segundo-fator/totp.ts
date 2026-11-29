import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/* TOTP da RFC 6238 (S-08, decisão do PO de 29/11/2026), só com o núcleo do Node:
 * HMAC-SHA1, 6 dígitos, passo de 30 s. É o que todo aplicativo autenticador (Google
 * Authenticator, Microsoft Authenticator, Authy, 1Password…) entende sem configuração.
 * Funções puras: o relógio entra por parâmetro, e quem guarda o último passo aceito é
 * o serviço (no banco). */

export const PASSO_SEGUNDOS = 30
export const DIGITOS = 6
/** Passos aceitos para trás e para frente: o relógio do celular nem sempre está certo. */
export const TOLERANCIA_PASSOS = 1
/** 20 bytes = 160 bits, o tamanho da saída do SHA-1 (recomendação da RFC 4226). */
export const BYTES_DO_SEGREDO = 20
export const EMISSOR = 'Nxt'

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Base32 da RFC 4648, sem `=` (o formato que os aplicativos esperam na URI). */
export function base32Codificar(bytes: Buffer): string {
  let bits = 0
  let valor = 0
  let saida = ''
  for (const b of bytes) {
    valor = (valor << 8) | b
    bits += 8
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31]
  return saida
}

/** Aceita minúsculas, espaços e `=` (quem digita o segredo à mão costuma separá-lo). */
export function base32Decodificar(texto: string): Buffer {
  const limpo = texto.replace(/[\s=]/g, '').toUpperCase()
  const bytes: number[] = []
  let bits = 0
  let valor = 0
  for (const c of limpo) {
    const i = ALFABETO.indexOf(c)
    if (i < 0) throw new Error('segredo fora do alfabeto base32')
    valor = ((valor << 5) | i) & 0xffff
    bits += 5
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** Segredo novo, aleatório, já em base32. */
export function gerarSegredo(): string {
  return base32Codificar(randomBytes(BYTES_DO_SEGREDO))
}

/** Número do passo de 30 s em que o instante cai (o "T" da RFC). */
export function passoDoInstante(agora: Date): number {
  return Math.floor(agora.getTime() / 1000 / PASSO_SEGUNDOS)
}

/** HOTP (RFC 4226) do passo: HMAC-SHA1 do contador de 8 bytes e truncamento dinâmico. */
export function codigoTotp(segredo: Buffer, passo: number, digitos: number = DIGITOS): string {
  const contador = Buffer.alloc(8)
  contador.writeBigUInt64BE(BigInt(passo))
  const hmac = createHmac('sha1', segredo).update(contador).digest()
  const deslocamento = hmac[hmac.length - 1] & 0x0f
  const numero =
    ((hmac[deslocamento] & 0x7f) << 24) |
    (hmac[deslocamento + 1] << 16) |
    (hmac[deslocamento + 2] << 8) |
    hmac[deslocamento + 3]
  return String(numero % 10 ** digitos).padStart(digitos, '0')
}

/** O que a pessoa digitou, sem espaço nem hífen ("123 456" vale). */
export function normalizarCodigo(codigo: string): string {
  return codigo.replace(/[\s-]/g, '')
}

/**
 * Confere o código e devolve o PASSO em que ele vale, ou `null`. `ultimoPasso` é o
 * último aceito para esta conta: passo igual ou anterior é recusado, para que um código
 * visto por cima do ombro (ou repetido numa segunda requisição) não sirva de novo dentro
 * dos 90 s em que ainda seria válido. Quem chama grava o passo devolvido.
 */
export function conferirCodigo(
  segredoBase32: string,
  codigo: string,
  agora: Date,
  ultimoPasso: number | null,
): number | null {
  const digitado = normalizarCodigo(codigo)
  if (!new RegExp(`^\\d{${DIGITOS}}$`).test(digitado)) return null
  let segredo: Buffer
  try {
    segredo = base32Decodificar(segredoBase32)
  } catch {
    return null
  }
  if (segredo.length === 0) return null
  const atual = passoDoInstante(agora)
  let aceito: number | null = null
  // Confere os três passos sempre, sem parar no primeiro: o tempo não diz qual bateu.
  for (let d = -TOLERANCIA_PASSOS; d <= TOLERANCIA_PASSOS; d++) {
    const passo = atual + d
    const igual = timingSafeEqual(Buffer.from(codigoTotp(segredo, passo)), Buffer.from(digitado))
    if (igual && (ultimoPasso === null || passo > ultimoPasso) && aceito === null) aceito = passo
  }
  return aceito
}

/** URI que o QR carrega (formato "Key Uri" dos aplicativos autenticadores). */
export function uriOtpauth(email: string, segredoBase32: string): string {
  const rotulo = `${EMISSOR}:${encodeURIComponent(email)}`
  return (
    `otpauth://totp/${rotulo}?secret=${segredoBase32}&issuer=${EMISSOR}` +
    `&algorithm=SHA1&digits=${DIGITOS}&period=${PASSO_SEGUNDOS}`
  )
}
