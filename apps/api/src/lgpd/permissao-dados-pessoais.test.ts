import { describe, it, expect } from 'vitest'
import { PermissaoDadosPessoaisService } from './permissao-dados-pessoais.service'

function servico(usuario: { role: string; podeVerDadosPessoais: boolean } | null) {
  const pedidos: unknown[] = []
  const prisma = {
    user: {
      findFirst: async (args: unknown) => {
        pedidos.push(args)
        return usuario
      },
    },
  }
  return { s: new PermissaoDadosPessoaisService(prisma as never), pedidos }
}

describe('PermissaoDadosPessoaisService.podeVer', () => {
  it('admin vê sempre, mesmo sem a marca', async () => {
    expect(
      await servico({ role: 'admin', podeVerDadosPessoais: false }).s.podeVer({ sub: 'u' }, 'o'),
    ).toBe(true)
  })
  it('usuário comum só com a marca', async () => {
    expect(
      await servico({ role: 'user', podeVerDadosPessoais: false }).s.podeVer({ sub: 'u' }, 'o'),
    ).toBe(false)
    expect(
      await servico({ role: 'user', podeVerDadosPessoais: true }).s.podeVer({ sub: 'u' }, 'o'),
    ).toBe(true)
  })
  it('usuário não encontrado (inativo ou de outra organização) não vê', async () => {
    const { s, pedidos } = servico(null)
    expect(await s.podeVer({ sub: 'u' }, 'o')).toBe(false)
    expect(pedidos[0]).toMatchObject({ where: { id: 'u', organizationId: 'o', status: 'ATIVO' } })
  })
})
