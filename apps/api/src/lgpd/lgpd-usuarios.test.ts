import { describe, it, expect } from 'vitest'
import { NotFoundException } from '@nestjs/common'
import { LgpdUsuariosService } from './lgpd-usuarios.service'
import { RegistroLgpdService } from './registro-lgpd.service'

type Usuario = {
  id: string
  organizationId: string
  name: string
  role: string
  podeVerDadosPessoais: boolean
}

function bancoFalso(usuarios: Usuario[]) {
  const registros: Array<Record<string, unknown>> = []
  const db = {
    user: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string } }) => {
        const u = usuarios.find(
          (x) => x.id === where.id && x.organizationId === where.organizationId,
        )
        return u ? { ...u } : null
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Usuario> }) => {
        const u = usuarios.find((x) => x.id === where.id)!
        Object.assign(u, data)
        return u
      },
    },
    registroLgpd: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        registros.push(data)
        return data
      },
    },
  }
  const prisma = { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) }
  return { prisma, registros, usuarios }
}

const autor = { id: 'adm', nome: 'Admin Teste' }

function montar() {
  const banco = bancoFalso([
    { id: 'u1', organizationId: 'o1', name: 'Comum', role: 'user', podeVerDadosPessoais: false },
    {
      id: 'u9',
      organizationId: 'outra',
      name: 'De fora',
      role: 'user',
      podeVerDadosPessoais: false,
    },
  ])
  const s = new LgpdUsuariosService(
    banco.prisma as never,
    new RegistroLgpdService(banco.prisma as never),
  )
  return { s, ...banco }
}

describe('LgpdUsuariosService.definirPermissao', () => {
  it('conceder grava a marca e registra quem concedeu', async () => {
    const { s, usuarios, registros } = montar()
    const r = await s.definirPermissao('o1', 'u1', true, autor)
    expect(r).toEqual({ id: 'u1', podeVerDadosPessoais: true })
    expect(usuarios[0].podeVerDadosPessoais).toBe(true)
    expect(registros).toHaveLength(1)
    expect(registros[0]).toMatchObject({
      organizationId: 'o1',
      tipo: 'PERMISSAO_CONCEDIDA',
      autorId: 'adm',
      autorNome: 'Admin Teste',
      alvoTipo: 'USUARIO',
      alvoId: 'u1',
    })
    expect(JSON.parse(String(registros[0].detalhe))).toEqual({
      usuario: 'Comum',
      antes: false,
      depois: true,
    })
  })

  it('retirar registra PERMISSAO_RETIRADA', async () => {
    const { s, registros } = montar()
    await s.definirPermissao('o1', 'u1', true, autor)
    await s.definirPermissao('o1', 'u1', false, autor)
    expect(registros.map((r) => r.tipo)).toEqual(['PERMISSAO_CONCEDIDA', 'PERMISSAO_RETIRADA'])
  })

  it('repetir o mesmo valor não grava nem registra', async () => {
    const { s, registros } = montar()
    await s.definirPermissao('o1', 'u1', false, autor)
    expect(registros).toHaveLength(0)
  })

  it('usuário de outra organização: não encontrado, nada muda', async () => {
    const { s, usuarios, registros } = montar()
    await expect(s.definirPermissao('o1', 'u9', true, autor)).rejects.toBeInstanceOf(
      NotFoundException,
    )
    expect(usuarios[1].podeVerDadosPessoais).toBe(false)
    expect(registros).toHaveLength(0)
  })
})
