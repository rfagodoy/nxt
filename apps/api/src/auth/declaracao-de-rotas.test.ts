/* Varredura de TODAS as rotas da API (S-18, S-19).
 *
 * Lê os controllers a partir dos metadados do AppModule — o mesmo grafo que o Nest
 * monta ao subir —, então um controller novo entra aqui sozinho. Reprova qualquer rota
 * sem declaração de acesso (@Public, @Autenticado ou @Roles): em produção ela seria
 * recusada pelo RolesGuard, e este teste avisa antes. */
import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { AppModule } from '../app.module'
import { controladoresDoModulo, rotasDaApi } from './rotas-da-api'

const rotas = rotasDaApi(AppModule)
const chave = (r: { verbo: string; caminho: string }) => `${r.verbo} ${r.caminho}`

describe('declaração de acesso em todas as rotas', () => {
  it('enxerga os controllers e as rotas (a varredura não está vazia por engano)', () => {
    expect(controladoresDoModulo(AppModule).length).toBeGreaterThanOrEqual(24)
    expect(rotas.length).toBeGreaterThan(100)
  })

  it('nenhuma rota fica sem declaração', () => {
    const sem = rotas
      .filter((r) => r.acesso === null)
      .map((r) => `${chave(r)} (${r.controlador}.${r.metodo})`)
    expect(sem, `rotas sem @Public/@Autenticado/@Roles:\n${sem.join('\n')}`).toEqual([])
  })

  it('as públicas são só as de entrar (com a etapa do segundo fator), sair, recuperar senha e saúde', () => {
    expect(
      rotas
        .filter((r) => r.acesso?.tipo === 'publica')
        .map(chave)
        .sort(),
    ).toEqual([
      'GET /api/health',
      'GET /api/health/ready',
      'POST /api/auth/forgot-password',
      'POST /api/auth/login',
      'POST /api/auth/login/segundo-fator',
      'POST /api/auth/logout',
      'POST /api/auth/refresh',
      'POST /api/auth/reset-password',
    ])
  })

  it('com senha provisória só passam o /auth/me e a troca da própria senha', () => {
    expect(
      rotas
        .filter((r) => r.senhaProvisoria)
        .map(chave)
        .sort(),
    ).toEqual(['GET /api/auth/me', 'POST /api/auth/change-password'])
  })

  it('admin sem segundo fator só usa o /auth/me, a troca de senha e o cadastro (S-08)', () => {
    expect(
      rotas
        .filter((r) => r.semSegundoFator)
        .map(chave)
        .sort(),
    ).toEqual([
      'GET /api/auth/me',
      'GET /api/auth/segundo-fator',
      'POST /api/auth/change-password',
      'POST /api/auth/segundo-fator/cadastro',
      'POST /api/auth/segundo-fator/confirmar',
    ])
  })

  it('redefinir o segundo fator de outra pessoa é só de admin (S-08)', () => {
    const r = rotas.find((x) => chave(x) === 'POST /api/users/:id/segundo-fator/redefinir')
    expect(r?.acesso).toEqual({ tipo: 'papeis', papeis: ['admin'] })
  })

  it('arquivar e restaurar contrato e parceiro é só de admin, e não há rota de excluir (decisão do PO)', () => {
    for (const c of [
      'POST /api/contracts/:id/arquivar',
      'POST /api/contracts/:id/restaurar',
      'POST /api/partners/:id/arquivar',
      'POST /api/partners/:id/restaurar',
    ]) {
      const r = rotas.find((x) => chave(x) === c)
      expect(r, c).toBeDefined()
      expect(r!.acesso).toEqual({ tipo: 'papeis', papeis: ['admin'] })
    }
    for (const c of ['DELETE /api/contracts/:id', 'DELETE /api/partners/:id']) {
      expect(
        rotas.find((x) => chave(x) === c),
        c,
      ).toBeUndefined()
    }
  })

  it('a gestão de usuários continua só de admin, exceto o seletor de pessoas', () => {
    for (const r of rotas.filter((x) => x.caminho.startsWith('/api/users'))) {
      if (r.caminho === '/api/users/selectable') continue
      expect(r.acesso, chave(r)).toEqual({ tipo: 'papeis', papeis: ['admin'] })
    }
  })
})
