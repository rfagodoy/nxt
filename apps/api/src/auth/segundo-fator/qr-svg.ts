/* QR Code em SVG, sem dependência (S-08).
 *
 * Por que não a biblioteca `qrcode`: ela traz `yargs` e companhia para o runtime da API,
 * e o Nxt só precisa codificar UMA coisa curta (a URI otpauth, ~130 bytes). Este
 * codificador cobre exatamente isso: modo byte, correção de erro nível M, versões 1 a 10
 * (até 213 bytes). O teste ao lado compara a matriz, módulo a módulo, com a gerada pela
 * biblioteca `qrcode` para as oito máscaras — é a garantia de que o celular lê.
 *
 * Referência: ISO/IEC 18004 e a implementação de domínio público de Project Nayuki. */

interface Versao {
  /** palavras de correção por bloco */
  ec: number
  /** [quantidade de blocos, palavras de dados por bloco] por grupo */
  grupos: Array<[number, number]>
  alinhamento: number[]
}

// Nível M, versões 1 a 10 (tabela 9 da norma).
const VERSOES: Versao[] = [
  { ec: 10, grupos: [[1, 16]], alinhamento: [] },
  { ec: 16, grupos: [[1, 28]], alinhamento: [6, 18] },
  { ec: 26, grupos: [[1, 44]], alinhamento: [6, 22] },
  { ec: 18, grupos: [[2, 32]], alinhamento: [6, 26] },
  { ec: 24, grupos: [[2, 43]], alinhamento: [6, 30] },
  { ec: 16, grupos: [[4, 27]], alinhamento: [6, 34] },
  { ec: 18, grupos: [[4, 31]], alinhamento: [6, 22, 38] },
  {
    ec: 22,
    grupos: [
      [2, 38],
      [2, 39],
    ],
    alinhamento: [6, 24, 42],
  },
  {
    ec: 22,
    grupos: [
      [3, 36],
      [2, 37],
    ],
    alinhamento: [6, 26, 46],
  },
  {
    ec: 26,
    grupos: [
      [4, 43],
      [1, 44],
    ],
    alinhamento: [6, 28, 50],
  },
]

const BITS_DO_NIVEL_M = 0 // L=01, M=00, Q=11, H=10

const dadosDaVersao = (v: Versao) => v.grupos.reduce((s, [n, d]) => s + n * d, 0)

// ── Reed-Solomon em GF(256), polinômio 0x11D ─────────────────────────────────
function multiplicar(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function divisor(grau: number): number[] {
  const r = new Array<number>(grau).fill(0)
  r[grau - 1] = 1
  let raiz = 1
  for (let i = 0; i < grau; i++) {
    for (let j = 0; j < grau; j++) {
      r[j] = multiplicar(r[j], raiz)
      if (j + 1 < grau) r[j] ^= r[j + 1]
    }
    raiz = multiplicar(raiz, 0x02)
  }
  return r
}

function correcao(dados: number[], div: number[]): number[] {
  const r = new Array<number>(div.length).fill(0)
  for (const b of dados) {
    const fator = b ^ (r.shift() as number)
    r.push(0)
    for (let i = 0; i < div.length; i++) r[i] ^= multiplicar(div[i], fator)
  }
  return r
}

// ── Palavras de código ───────────────────────────────────────────────────────
function palavrasDeDados(bytes: Buffer, numeroDaVersao: number, capacidade: number): number[] {
  const bits: number[] = []
  const por = (valor: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1)
  }
  por(0b0100, 4) // modo byte
  por(bytes.length, numeroDaVersao <= 9 ? 8 : 16)
  for (const b of bytes) por(b, 8)
  const total = capacidade * 8
  por(0, Math.min(4, total - bits.length)) // terminador
  while (bits.length % 8) bits.push(0)
  const palavras: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    palavras.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  }
  for (let p = 0xec; palavras.length < capacidade; p ^= 0xec ^ 0x11) palavras.push(p)
  return palavras
}

function intercalar(dados: number[], v: Versao): number[] {
  const blocos: number[][] = []
  let k = 0
  for (const [n, d] of v.grupos) {
    for (let i = 0; i < n; i++) {
      blocos.push(dados.slice(k, k + d))
      k += d
    }
  }
  const div = divisor(v.ec)
  const ecs = blocos.map((b) => correcao(b, div))
  const saida: number[] = []
  const maior = Math.max(...blocos.map((b) => b.length))
  for (let i = 0; i < maior; i++) for (const b of blocos) if (i < b.length) saida.push(b[i])
  for (let i = 0; i < v.ec; i++) for (const e of ecs) saida.push(e[i])
  return saida
}

// ── Matriz ───────────────────────────────────────────────────────────────────
type Mascara = (x: number, y: number) => boolean
const MASCARAS: Mascara[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

class Matriz {
  readonly modulos: boolean[][]
  readonly funcao: boolean[][]
  constructor(readonly tamanho: number) {
    this.modulos = Array.from({ length: tamanho }, () => new Array<boolean>(tamanho).fill(false))
    this.funcao = Array.from({ length: tamanho }, () => new Array<boolean>(tamanho).fill(false))
  }
  fixo(x: number, y: number, escuro: boolean) {
    this.modulos[y][x] = escuro
    this.funcao[y][x] = true
  }
}

function desenharPadroes(m: Matriz, numeroDaVersao: number, v: Versao) {
  const n = m.tamanho
  for (let i = 0; i < n; i++) {
    m.fixo(6, i, i % 2 === 0)
    m.fixo(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [
    [3, 3],
    [n - 4, 3],
    [3, n - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx
        const y = cy + dy
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        if (x >= 0 && x < n && y >= 0 && y < n) m.fixo(x, y, d !== 2 && d !== 4)
      }
    }
  }
  const pos = v.alinhamento
  const ultimo = pos.length - 1
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === ultimo) || (i === ultimo && j === 0)) continue
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          m.fixo(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
        }
      }
    }
  }
  desenharFormato(m, 0) // reserva o lugar; o definitivo entra depois da máscara
  if (numeroDaVersao >= 7) {
    let resto = numeroDaVersao
    for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25)
    const bits = (numeroDaVersao << 12) | resto
    for (let i = 0; i < 18; i++) {
      const escuro = ((bits >>> i) & 1) !== 0
      const a = n - 11 + (i % 3)
      const b = Math.floor(i / 3)
      m.fixo(a, b, escuro)
      m.fixo(b, a, escuro)
    }
  }
}

function desenharFormato(m: Matriz, mascara: number) {
  const n = m.tamanho
  const dados = (BITS_DO_NIVEL_M << 3) | mascara
  let resto = dados
  for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537)
  const bits = ((dados << 10) | resto) ^ 0x5412
  const bit = (i: number) => ((bits >>> i) & 1) !== 0
  for (let i = 0; i <= 5; i++) m.fixo(8, i, bit(i))
  m.fixo(8, 7, bit(6))
  m.fixo(8, 8, bit(7))
  m.fixo(7, 8, bit(8))
  for (let i = 9; i < 15; i++) m.fixo(14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) m.fixo(n - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) m.fixo(8, n - 15 + i, bit(i))
  m.fixo(8, n - 8, true) // módulo escuro fixo
}

function posicionar(m: Matriz, palavras: number[]) {
  const n = m.tamanho
  let i = 0
  for (let direita = n - 1; direita >= 1; direita -= 2) {
    if (direita === 6) direita = 5
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = direita - j
        const subindo = ((direita + 1) & 2) === 0
        const y = subindo ? n - 1 - vert : vert
        if (!m.funcao[y][x] && i < palavras.length * 8) {
          m.modulos[y][x] = ((palavras[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0
          i++
        }
      }
    }
  }
}

function aplicarMascara(m: Matriz, mascara: number) {
  const f = MASCARAS[mascara]
  for (let y = 0; y < m.tamanho; y++) {
    for (let x = 0; x < m.tamanho; x++) {
      if (!m.funcao[y][x] && f(x, y)) m.modulos[y][x] = !m.modulos[y][x]
    }
  }
}

/** Penalidade da norma (regras 1 a 4): escolhe a máscara mais fácil de ler. */
function penalidade(mod: boolean[][]): number {
  const n = mod.length
  let p = 0
  const linhas = (ler: (a: number, b: number) => boolean) => {
    for (let a = 0; a < n; a++) {
      let corrida = 1
      for (let b = 1; b <= n; b++) {
        if (b < n && ler(a, b) === ler(a, b - 1)) corrida++
        else {
          if (corrida >= 5) p += 3 + (corrida - 5)
          corrida = 1
        }
      }
      for (let b = 0; b + 11 <= n; b++) {
        const s = Array.from({ length: 11 }, (_, k) => (ler(a, b + k) ? '1' : '0')).join('')
        if (s === '10111010000' || s === '00001011101') p += 40
      }
    }
  }
  linhas((y, x) => mod[y][x])
  linhas((x, y) => mod[y][x])
  let escuros = 0
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (mod[y][x]) escuros++
      if (
        y + 1 < n &&
        x + 1 < n &&
        mod[y][x] === mod[y][x + 1] &&
        mod[y][x] === mod[y + 1][x] &&
        mod[y][x] === mod[y + 1][x + 1]
      )
        p += 3
    }
  }
  const total = n * n
  p += (Math.ceil(Math.abs(escuros * 20 - total * 10) / total) - 1) * 10
  return p
}

export interface CodigoQr {
  versao: number
  mascara: number
  /** [linha][coluna], `true` = módulo escuro */
  modulos: boolean[][]
}

/** Matriz do QR para o texto (UTF-8). `mascara` força uma máscara (só o teste usa). */
export function codificarQr(texto: string, opcoes: { mascara?: number } = {}): CodigoQr {
  const bytes = Buffer.from(texto, 'utf8')
  const indice = VERSOES.findIndex(
    (v, i) => 4 + (i + 1 <= 9 ? 8 : 16) + bytes.length * 8 <= dadosDaVersao(v) * 8,
  )
  if (indice < 0) throw new Error('texto longo demais para o QR (máximo da versão 10, nível M)')
  const numero = indice + 1
  const v = VERSOES[indice]
  const palavras = intercalar(palavrasDeDados(bytes, numero, dadosDaVersao(v)), v)

  const montar = (mascara: number) => {
    const m = new Matriz(17 + 4 * numero)
    desenharPadroes(m, numero, v)
    posicionar(m, palavras)
    aplicarMascara(m, mascara)
    desenharFormato(m, mascara)
    return m
  }

  if (opcoes.mascara !== undefined) {
    return { versao: numero, mascara: opcoes.mascara, modulos: montar(opcoes.mascara).modulos }
  }
  let melhor: CodigoQr | null = null
  let menor = Infinity
  for (let k = 0; k < 8; k++) {
    const m = montar(k)
    const pts = penalidade(m.modulos)
    if (pts < menor) {
      menor = pts
      melhor = { versao: numero, mascara: k, modulos: m.modulos }
    }
  }
  return melhor as CodigoQr
}

/** SVG do QR: preto no branco (o leitor precisa de contraste, em qualquer tema), com a
 *  margem de 4 módulos que a norma exige. Sem texto dentro — só retângulos. */
export function qrEmSvg(texto: string): string {
  const { modulos } = codificarQr(texto)
  const margem = 4
  const lado = modulos.length + margem * 2
  let caminho = ''
  modulos.forEach((linha, y) =>
    linha.forEach((escuro, x) => {
      if (escuro) caminho += `M${x + margem},${y + margem}h1v1h-1z`
    }),
  )
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges">` +
    `<rect width="${lado}" height="${lado}" fill="#fff"/>` +
    `<path d="${caminho}" fill="#000"/></svg>`
  )
}
