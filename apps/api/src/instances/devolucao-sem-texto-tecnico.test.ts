import { describe, expect, it } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { InstancesService } from './instances.service'

/* S-43: o texto cru de uma exceção não pode ir para a tela. Erro do motor (WfError) é
   esperado e vira frase fixa; qualquer outro é defeito e sobe para o filtro global
   (500 genérico com referência). */
function montar(carregado: unknown) {
  const svc = new InstancesService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  )
  ;(svc as unknown as { loadActionableTask: () => Promise<unknown> }).loadActionableTask =
    async () => carregado
  return svc
}

describe('returnTargetsFor', () => {
  it('token que não está mais ativo → 400 com frase fixa, sem o id técnico', async () => {
    const svc = montar({
      task: { tokenId: 'tok-9' },
      graph: { nodes: [], edges: [] },
      state: { tokens: [] },
    })
    const erro = await svc.returnTargetsFor('t1', 'org').catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(BadRequestException)
    expect((erro as BadRequestException).message).not.toContain('tok-9')
    expect((erro as BadRequestException).message).toMatch(/Atualize a tela/)
  })

  it('erro que não é do motor sobe como está (o filtro responde 500 genérico)', async () => {
    const svc = montar({ task: { tokenId: 'tok-1' }, graph: { nodes: [], edges: [] }, state: null })
    const erro = await svc.returnTargetsFor('t1', 'org').catch((e: unknown) => e)
    expect(erro).toBeInstanceOf(TypeError)
  })
})
