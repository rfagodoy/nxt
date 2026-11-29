import { describe, expect, it } from 'vitest'
import { detectarTipoDoArquivo } from './tipo-do-arquivo'

const b = (...partes: Array<string | number[]>) =>
  Buffer.concat(
    partes.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  )

const PDF = b('%PDF-1.7\n%âãÏÓ\n1 0 obj')
const PNG = b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13])
const JPEG = b([0xff, 0xd8, 0xff, 0xe0], 'JFIF')
const GIF = b('GIF89a', [1, 0, 1, 0])
const WEBP = b('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ')
const ZIP = b([0x50, 0x4b, 0x03, 0x04], [20, 0, 0, 0])
const OLE = b([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], [0, 0])

describe('detectarTipoDoArquivo (S-39)', () => {
  it.each([
    [PDF, 'contrato.pdf', 'application/pdf'],
    [PNG, 'logo.png', 'image/png'],
    [JPEG, 'foto.jpg', 'image/jpeg'],
    [GIF, 'anim.gif', 'image/gif'],
    [WEBP, 'img.webp', 'image/webp'],
    [ZIP, 'planilha.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    [ZIP, 'texto.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    [
      ZIP,
      'slides.pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
    [ZIP, 'pacote.zip', 'application/zip'],
    [ZIP, 'texto.odt', 'application/vnd.oasis.opendocument.text'],
    [OLE, 'antigo.doc', 'application/msword'],
    [OLE, 'antigo.xls', 'application/vnd.ms-excel'],
    [OLE, 'mensagem.msg', 'application/vnd.ms-outlook'],
    [b('Linha 1\r\nLinha 2 com acentuação\n'), 'notas.txt', 'text/plain'],
    [b('nome;valor\nA;1\n'), 'dados.csv', 'text/csv'],
  ])('%#: %s → %s', (bytes, nome, tipo) => {
    expect(detectarTipoDoArquivo(bytes, nome)).toBe(tipo)
  })

  it('o tipo vem dos bytes, não da extensão: PDF chamado .png é PDF', () => {
    expect(detectarTipoDoArquivo(PDF, 'falso.png')).toBe('application/pdf')
  })

  it.each([
    [b('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'logo.svg'],
    [b('<svg onload="alert(1)"/>'), 'logo.txt'],
    [b('<!DOCTYPE html><html><script>alert(1)</script>'), 'pagina.html'],
    [b('<html><body>oi</body></html>'), 'contrato.pdf'],
    [b('  \n<?xml version="1.0"?><x/>'), 'dados.csv'],
    [b([0xef, 0xbb, 0xbf], '<script>alert(1)</script>'), 'notas.txt'],
    [b('texto puro'), 'script.js'],
    [b('texto puro'), 'sem-extensao'],
    [b('MZ', [0x90, 0, 3, 0]), 'programa.exe'],
    [b('MZ', [0x90, 0, 3, 0]), 'disfarcado.pdf'],
    [b('Linha', [0], 'binário'), 'notas.txt'],
    [ZIP, 'aplicativo.apk'],
    [b(''), 'vazio.txt'],
  ])('%#: recusa %s', (bytes, nome) => {
    expect(detectarTipoDoArquivo(bytes, nome)).toBeNull()
  })
})
