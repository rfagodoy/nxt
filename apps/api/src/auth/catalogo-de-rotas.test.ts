import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { AppModule } from '../app.module'
import { rotasDaApi, type RotaDaApi } from './rotas-da-api'
import { acessoEmPortugues, catalogoEmMarkdown } from './catalogo-de-rotas'

const ARQUIVO = join(__dirname, '..', '..', '..', '..', 'docs', 'rotas-e-permissoes.md')

describe('catálogo de rotas e permissões (C-08)', () => {
  it('descreve cada tipo de acesso em português', () => {
    expect(acessoEmPortugues({ tipo: 'publica' })).toBe('Pública (sem sessão)')
    expect(acessoEmPortugues({ tipo: 'autenticado' })).toBe('Qualquer usuário autenticado')
    expect(acessoEmPortugues({ tipo: 'papeis', papeis: ['admin'] })).toBe('Só administrador')
    expect(acessoEmPortugues({ tipo: 'papeis', papeis: ['admin', 'user'] })).toBe(
      'Papéis: administrador, usuário',
    )
    expect(acessoEmPortugues(null)).toContain('SEM DECLARAÇÃO')
  })

  it('agrupa por controlador, uma linha por rota', () => {
    const rotas: RotaDaApi[] = [
      {
        controlador: 'B',
        metodo: 'x',
        verbo: 'GET',
        caminho: '/api/b',
        acesso: { tipo: 'autenticado' },
        senhaProvisoria: false,
        semSegundoFator: true,
      },
      {
        controlador: 'A',
        metodo: 'y',
        verbo: 'POST',
        caminho: '/api/a',
        acesso: { tipo: 'publica' },
        senhaProvisoria: false,
        semSegundoFator: false,
      },
      {
        controlador: 'A',
        metodo: 'z',
        verbo: 'DELETE',
        caminho: '/api/a/:id',
        acesso: { tipo: 'papeis', papeis: ['admin'] },
        senhaProvisoria: false,
        semSegundoFator: false,
      },
    ]
    const md = catalogoEmMarkdown(rotas)
    expect(md.indexOf('## A')).toBeLessThan(md.indexOf('## B'))
    expect(md).toContain('| POST | `/api/a` | Pública (sem sessão) | sim | sim |')
    expect(md).toContain('| DELETE | `/api/a/:id` | Só administrador | não | não |')
    expect(md).toContain('| GET | `/api/b` | Qualquer usuário autenticado | não | sim |')
    expect(md).toContain('Total: 3 rotas.')
  })

  it('docs/rotas-e-permissoes.md está em dia com os controllers', () => {
    const gerado = catalogoEmMarkdown(rotasDaApi(AppModule))
    if (process.env.NXT_GERAR_ROTAS === '1') {
      writeFileSync(ARQUIVO, gerado, 'utf8')
      return
    }
    expect(existsSync(ARQUIVO), 'rode: node tools/rotas-e-permissoes.mjs --gerar').toBe(true)
    const atual = readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n')
    expect(
      atual === gerado,
      'catálogo desatualizado — rode: node tools/rotas-e-permissoes.mjs --gerar',
    ).toBe(true)
  })
})
