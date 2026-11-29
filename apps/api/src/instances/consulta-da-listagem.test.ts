import { describe, it, expect } from 'vitest'
import { consultaDaListagem, LIMITE_DA_LISTA_DE_INSTANCIAS } from './consulta-da-listagem'

describe('consultaDaListagem (E-01: lista de instâncias com teto e ordem estável)', () => {
  it('por padrão traz no máximo o teto, mais recentes primeiro, desempate por id', () => {
    const q = consultaDaListagem('org1', {})
    expect(q.where).toEqual({ processDefinition: { organizationId: 'org1' } })
    expect(q.orderBy).toEqual([{ updatedAt: 'desc' }, { id: 'desc' }])
    expect(q.take).toBe(LIMITE_DA_LISTA_DE_INSTANCIAS)
    expect(LIMITE_DA_LISTA_DE_INSTANCIAS).toBe(1000)
  })
  it('filtra por situação e por id, sempre dentro da organização', () => {
    expect(consultaDaListagem('org1', { status: 'ERROR', id: 'i1' }).where).toEqual({
      processDefinition: { organizationId: 'org1' },
      status: 'ERROR',
      id: 'i1',
    })
  })
  it('limite nulo traz tudo (o painel conta todas as instâncias)', () => {
    expect(consultaDaListagem('org1', { limite: null }).take).toBeUndefined()
  })
  it('limite pedido é respeitado até o teto', () => {
    expect(consultaDaListagem('org1', { limite: 50 }).take).toBe(50)
    expect(consultaDaListagem('org1', { limite: 50000 }).take).toBe(1000)
  })
})
