import { describe, expect, it, vi } from 'vitest'
import { ProcessesService } from './processes.service'

/* B-10/L-05: mudança no workflow e trilha (auditoria + retrato da versão) vão na mesma
   transação, e a falha da trilha NÃO é engolida — a mudança volta junto. */
function prisma(falha: 'auditoria' | 'retrato' | null) {
  const tx = {
    processDefinition: {
      update: vi.fn(async ({ data }: { data: object }) => ({
        id: 'w1',
        version: 1,
        status: 'INACTIVE',
        formSchema: {},
        bpmnXml: '',
        ...data,
      })),
    },
    processAuditLog: {
      create: vi.fn(async () => {
        if (falha === 'auditoria') throw new Error('trilha falhou')
      }),
    },
    processDefinitionVersion: {
      create: vi.fn(async () => {
        if (falha === 'retrato') throw new Error('retrato falhou')
      }),
    },
  }
  const fora = {
    processDefinition: {
      findFirst: vi.fn(async () => ({
        id: 'w1',
        status: 'ACTIVE',
        arquivadoEm: null,
        version: 1,
        formSchema: {},
        bpmnXml: '',
      })),
    },
    processDefinitionVersion: {
      findFirst: vi.fn(async () => ({
        id: 'v1',
        bpmnXml: 'x',
        formSchema: {},
        atividades: 0,
        version: 1,
        createdAt: new Date(),
      })),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  }
  return { fora, tx }
}

describe('trilha do workflow na mesma transação', () => {
  it('inativar com a auditoria falhando rejeita', async () => {
    const { fora, tx } = prisma('auditoria')
    await expect(
      new ProcessesService(fora as never, {} as never).inactivate('w1', 'org', {
        name: 'Ana',
        sub: 'u1',
      }),
    ).rejects.toThrow('trilha falhou')
    expect(tx.processDefinition.update).toHaveBeenCalled() // dentro do tx: o banco desfaz
  })
  it('restaurar versão com o retrato falhando rejeita (antes era engolido)', async () => {
    const { fora } = prisma('retrato')
    await expect(
      new ProcessesService(fora as never, {} as never).restoreVersion('w1', 'v1', 'org', {
        name: 'Ana',
        sub: 'u1',
      }),
    ).rejects.toThrow('retrato falhou')
  })
})
