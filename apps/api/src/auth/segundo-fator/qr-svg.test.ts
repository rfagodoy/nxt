import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { codificarQr, qrEmSvg } from './qr-svg'

/* Referência: matrizes geradas pela biblioteca `qrcode` 1.5.4 (modo byte, nível M, cada
   máscara forçada), guardadas como os 16 primeiros hex do SHA-256 das linhas em "0/1".
   Se o codificador próprio divergir em UM módulo, o hash muda e o teste acusa. */
const REFERENCIA: Array<{ texto: string; versao: number; hashes: string[] }> = [
  {
    texto: 'Nxt',
    versao: 1,
    hashes: [
      '84b5f1a909aa04bf',
      '976ee8cfbd0f1c68',
      '537b7a5f9ceb955c',
      'd2d23ff8268a8428',
      'a14d80de6d2dff7d',
      'd1ffc21b260b2740',
      '6614099eb4edb252',
      '592c20e5caafe484',
    ],
  },
  {
    // a URI real tem este tamanho: versão 8, com dois grupos de blocos e a informação de versão
    texto:
      'otpauth://totp/Nxt:ana%40exemplo.com.br?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Nxt&algorithm=SHA1&digits=6&period=30',
    versao: 8,
    hashes: [
      '4a3c39acf4f7b0d4',
      '5eaf504c4dfef60e',
      '21a861b520dd6543',
      '3d28b3a8545f6ebb',
      '1c92eea25738464c',
      'b5e724eca4312c92',
      'd8f0d5725bda69ac',
      'ccc3ef65aa7634e3',
    ],
  },
  {
    texto: 'x'.repeat(200),
    versao: 10,
    hashes: [
      '70e7918bb216c23f',
      'fbc6e94a6fd9beb2',
      '52ac7e575eaaf110',
      '28571d30c6b62ad1',
      '3d07442aeb84d327',
      'fd658ae56f1833d6',
      '1ffd8da257baec86',
      'e59ec3c996692233',
    ],
  },
]

const hashDaMatriz = (m: boolean[][]) =>
  createHash('sha256')
    .update(m.map((l) => l.map((b) => (b ? '1' : '0')).join('') + '\n').join(''))
    .digest('hex')
    .slice(0, 16)

describe('QR Code (codificador próprio)', () => {
  for (const ref of REFERENCIA) {
    it(`"${ref.texto.slice(0, 20)}…" bate com a biblioteca de referência nas 8 máscaras`, () => {
      for (let mascara = 0; mascara < 8; mascara++) {
        const qr = codificarQr(ref.texto, { mascara })
        expect(qr.versao).toBe(ref.versao)
        expect(qr.modulos.length).toBe(17 + 4 * ref.versao)
        expect(hashDaMatriz(qr.modulos), `máscara ${mascara}`).toBe(ref.hashes[mascara])
      }
    })
  }

  it('sem máscara forçada, escolhe uma das oito', () => {
    const qr = codificarQr('Nxt')
    expect(qr.mascara).toBeGreaterThanOrEqual(0)
    expect(qr.mascara).toBeLessThan(8)
  })

  it('texto longo demais para a versão 10 é recusado', () => {
    expect(() => codificarQr('x'.repeat(214))).toThrow()
  })

  it('o SVG tem margem, fundo branco e nenhum texto', () => {
    const svg = qrEmSvg('otpauth://totp/Nxt:ana%40exemplo.com.br?secret=ABC')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg).toContain('fill="#fff"')
    expect(svg).not.toContain('<text')
    expect(svg).not.toContain('ana')
  })
})
