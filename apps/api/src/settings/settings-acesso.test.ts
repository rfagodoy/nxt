import { describe, expect, it, vi } from 'vitest'
import { ForbiddenException } from '@nestjs/common'
import { SettingsController } from './settings.controller'
import type { SettingsService } from './settings.service'
import type { CurrentUserData } from '../auth/current-user.decorator'

function montar() {
  const service = {
    get: vi.fn(async (_o: string, key: string) => ({ key, value: 'v' })),
    getMany: vi.fn(async (_o: string, keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, 'v'])),
    ),
    put: vi.fn(async (_o: string, key: string, value: unknown) => ({ key, value })),
  }
  const controller = new SettingsController(service as unknown as SettingsService)
  return { service, controller }
}

const comum = { sub: 'u1', roles: ['user'] } as unknown as CurrentUserData
const admin = { sub: 'a1', roles: ['admin'] } as unknown as CurrentUserData

describe('/settings conferindo a regra da chave', () => {
  it('usuário comum não lê a configuração de e-mail', () => {
    const { controller, service } = montar()
    expect(() => controller.get('nxt:settings:smtp', 'org', comum)).toThrow(ForbiddenException)
    expect(service.get).not.toHaveBeenCalled()
  })

  it('nem admin lê a configuração de e-mail por aqui', () => {
    const { controller } = montar()
    expect(() => controller.get('nxt:settings:smtp', 'org', admin)).toThrow(ForbiddenException)
  })

  it('usuário comum não grava chave inventada', () => {
    const { controller, service } = montar()
    expect(() => controller.put('nxt:qualquer:coisa', { value: 1 }, 'org', comum)).toThrow(
      ForbiddenException,
    )
    expect(service.put).not.toHaveBeenCalled()
  })

  it('usuário comum não grava configuração da organização', () => {
    const { controller } = montar()
    expect(() =>
      controller.put('nxt:settings:contratos:tipos', { value: [] }, 'org', comum),
    ).toThrow(ForbiddenException)
  })

  it('usuário comum continua gravando o layout das colunas e a preferência pessoal', async () => {
    const { controller, service } = montar()
    await controller.put('nxt:columns:contratos', { value: ['a'] }, 'org', comum)
    await controller.put('nxt:me:densidade', { value: 'compacta' }, 'org', comum)
    expect(service.put).toHaveBeenCalledTimes(2)
    expect(service.put).toHaveBeenLastCalledWith('org', 'nxt:me:densidade', 'compacta', 'u1')
  })

  it('usuário comum lê a tabela auxiliar', async () => {
    const { controller } = montar()
    expect(await controller.get('nxt:settings:contratos:tipos', 'org', comum)).toEqual({
      key: 'nxt:settings:contratos:tipos',
      value: 'v',
    })
  })

  it('leitura em lote devolve null na chave fechada, sem derrubar as outras', async () => {
    const { controller, service } = montar()
    const r = await controller.getMany('org', 'nxt:settings:smtp,nxt:columns:contratos', comum)
    expect(r).toEqual({ 'nxt:settings:smtp': null, 'nxt:columns:contratos': 'v' })
    expect(service.getMany).toHaveBeenCalledWith('org', ['nxt:columns:contratos'], '')
  })
})
