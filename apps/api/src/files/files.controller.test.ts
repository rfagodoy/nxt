import { describe, expect, it } from 'vitest'
import { BadRequestException, ForbiddenException } from '@nestjs/common'
import { conferirChave, tipoParaEntrega, FilesController } from './files.controller'

describe('conferirChave (isolamento e caminho)', () => {
  it('aceita a chave da própria organização', () => {
    expect(() =>
      conferirChave('org1__2b1f0c4e-9f7a-4c1e-8d2a-1b2c3d4e5f60__a.pdf', 'org1'),
    ).not.toThrow()
  })
  it.each([
    ['org2__uuid__a.pdf'],
    ['org1__../../etc/passwd'],
    ['org1__x/y.pdf'],
    ['org1__x' + String.fromCharCode(92) + 'y.pdf'],
    ['org1'],
  ])('recusa %s', (chave) => {
    expect(() => conferirChave(chave, 'org1')).toThrow(ForbiddenException)
  })
})

describe('tipoParaEntrega (download)', () => {
  it.each([
    ['application/pdf', 'application/pdf'],
    ['image/png', 'image/png'],
    ['image/svg+xml', 'application/octet-stream'],
    ['text/html', 'application/octet-stream'],
    ['application/xml', 'application/octet-stream'],
    ['', 'application/octet-stream'],
  ])('%s → %s', (mime, entregue) => {
    expect(tipoParaEntrega(mime)).toBe(entregue)
  })
})

describe('FilesController.upload', () => {
  function montar() {
    const salvos: Array<{ key: string; meta: { mimeType: string } }> = []
    const storage = {
      save: async (key: string, _b: Buffer, meta: { mimeType: string }) => {
        salvos.push({ key, meta })
      },
    }
    return { ctrl: new FilesController(storage as never), salvos }
  }

  it('grava o tipo DETECTADO, não o declarado pelo navegador', async () => {
    const { ctrl, salvos } = montar()
    const meta = await ctrl.upload(
      {
        originalname: 'contrato.pdf',
        buffer: Buffer.from('%PDF-1.4 ...'),
        size: 12,
        mimetype: 'text/html',
      },
      'org1',
    )
    expect(meta.mimeType).toBe('application/pdf')
    expect(salvos[0].meta.mimeType).toBe('application/pdf')
    expect(salvos[0].key.startsWith('org1__')).toBe(true)
  })

  it('recusa SVG e não grava', async () => {
    const { ctrl, salvos } = montar()
    await expect(
      ctrl.upload(
        {
          originalname: 'logo.svg',
          buffer: Buffer.from('<svg onload="alert(1)"/>'),
          size: 24,
          mimetype: 'image/svg+xml',
        },
        'org1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(salvos).toEqual([])
  })

  it('sem arquivo → 400 em português', async () => {
    const { ctrl } = montar()
    await expect(ctrl.upload(undefined as never, 'org1')).rejects.toThrow(/arquivo/i)
  })
})
