import { describe, it, expect, vi } from 'vitest'
import { motivoDeRecusa, passouDoTeto, type EstadoDaSessao } from './sessao'
import { CacheDeSessao } from './cache-de-sessao'

const estado: EstadoDaSessao = {
  versao: 3,
  status: 'ATIVO',
  papel: 'user',
  organizationId: 'org_a',
  trocarSenha: false,
  segundoFatorAtivo: false,
}
const claims = { sv: 3, role: 'user', org_id: 'org_a' }
const agora = new Date('2026-11-30T12:00:00Z')

describe('motivoDeRecusa', () => {
  it('token em dia → vale', () => {
    expect(motivoDeRecusa(claims, estado, agora, 12)).toBeNull()
  })
  it('usuário apagado, inativo, versão nova, papel ou organização diferente → recusa', () => {
    expect(motivoDeRecusa(claims, null, agora, 12)).toBe('usuario-inexistente')
    expect(motivoDeRecusa(claims, { ...estado, status: 'INATIVO' }, agora, 12)).toBe('inativo')
    expect(motivoDeRecusa(claims, { ...estado, versao: 4 }, agora, 12)).toBe('versao')
    expect(motivoDeRecusa({ ...claims, role: 'admin' }, estado, agora, 12)).toBe('papel')
    expect(motivoDeRecusa({ ...claims, org_id: 'org_b' }, estado, agora, 12)).toBe('organizacao')
  })
  it('token antigo, sem versão → recusa (o navegador renova pelo refresh)', () => {
    expect(motivoDeRecusa({ role: 'user', org_id: 'org_a' }, estado, agora, 12)).toBe('versao')
  })
  it('login há mais que o teto → recusa', () => {
    const treze = Math.floor((agora.getTime() - 13 * 3_600_000) / 1000)
    const uma = Math.floor((agora.getTime() - 3_600_000) / 1000)
    expect(motivoDeRecusa({ ...claims, auth_time: treze }, estado, agora, 12)).toBe('teto')
    expect(motivoDeRecusa({ ...claims, auth_time: uma }, estado, agora, 12)).toBeNull()
  })
})

describe('passouDoTeto', () => {
  it('compara com o teto em horas', () => {
    expect(passouDoTeto(new Date(agora.getTime() - 12 * 3_600_000 - 1), agora, 12)).toBe(true)
    expect(passouDoTeto(new Date(agora.getTime() - 11 * 3_600_000), agora, 12)).toBe(false)
  })
})

describe('CacheDeSessao', () => {
  it('dentro do TTL não consulta de novo; depois do TTL consulta', async () => {
    let t = 1000
    const cache = new CacheDeSessao(5000, () => t)
    const carregar = vi.fn(async () => estado)
    await cache.obter('u1', carregar)
    await cache.obter('u1', carregar)
    expect(carregar).toHaveBeenCalledTimes(1)
    t += 5001
    await cache.obter('u1', carregar)
    expect(carregar).toHaveBeenCalledTimes(2)
  })
  it('esquecer força a próxima leitura no banco', async () => {
    const cache = new CacheDeSessao(60_000)
    const carregar = vi.fn(async () => estado)
    await cache.obter('u1', carregar)
    cache.esquecer('u1')
    await cache.obter('u1', carregar)
    expect(carregar).toHaveBeenCalledTimes(2)
  })
  it('TTL zero desliga o cache', async () => {
    const cache = new CacheDeSessao(0)
    const carregar = vi.fn(async () => estado)
    await cache.obter('u1', carregar)
    await cache.obter('u1', carregar)
    expect(carregar).toHaveBeenCalledTimes(2)
  })
})
