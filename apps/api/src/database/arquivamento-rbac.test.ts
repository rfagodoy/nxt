import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { ROLES_KEY } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { ContractsController } from '../contracts/contracts.controller'
import { PartnersController } from '../partners/partners.controller'
import { ProcessesController } from '../processes/processes.controller'

/* Arquivar e restaurar são do administrador (decisão do PO de 29/11/2026), e "Excluir"
   deixou de existir: nenhum destes controllers expõe mais `remove`. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const CONTROLLERS: any[] = [ContractsController, PartnersController, ProcessesController]

describe('Arquivar/Restaurar só para admin', () => {
  for (const ctrl of CONTROLLERS) {
    for (const metodo of ['arquivar', 'restaurar']) {
      it(`${ctrl.name}.${metodo} exige admin (Roles + RolesGuard)`, () => {
        const fn = ctrl.prototype[metodo]
        expect(fn).toBeTypeOf('function')
        expect(Reflect.getMetadata(ROLES_KEY, fn)).toEqual(['admin'])
        expect(Reflect.getMetadata('__guards__', fn) ?? []).toContain(RolesGuard)
      })
    }
    it(`${ctrl.name} não tem mais exclusão física`, () => {
      expect(ctrl.prototype.remove).toBeUndefined()
    })
  }
})
