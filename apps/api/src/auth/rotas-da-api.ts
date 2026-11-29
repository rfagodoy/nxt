import 'reflect-metadata'
import { RequestMethod } from '@nestjs/common'
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants'
import {
  declaracaoDeAcesso,
  permiteSemSegundoFator,
  permiteSenhaProvisoria,
  type DeclaracaoDeAcesso,
} from './declaracao-de-acesso'

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-function-type */

export interface RotaDaApi {
  controlador: string
  metodo: string
  verbo: string
  /** caminho completo, com o prefixo global `/api` */
  caminho: string
  acesso: DeclaracaoDeAcesso | null
  senhaProvisoria: boolean
  /** liberada para o admin que ainda não cadastrou o segundo fator (S-08) */
  semSegundoFator: boolean
}

/** Módulo importado pode vir como classe, como módulo dinâmico (`forRoot`) ou como
 *  `forwardRef`. Devolve a classe do módulo e, no dinâmico, os controllers extras. */
function abrir(item: any): { modulo: Function | null; extras: Function[]; imports: any[] } {
  if (!item) return { modulo: null, extras: [], imports: [] }
  if (typeof item === 'function') return { modulo: item, extras: [], imports: [] }
  if (typeof item.forwardRef === 'function') return abrir(item.forwardRef())
  if (typeof item.module === 'function') {
    return { modulo: item.module, extras: item.controllers ?? [], imports: item.imports ?? [] }
  }
  return { modulo: null, extras: [], imports: [] }
}

/** Todos os controllers alcançáveis a partir do módulo raiz, sem repetição. A lista sai
 *  dos METADADOS dos módulos (o mesmo que o Nest lê ao subir), não de uma lista escrita
 *  à mão: controller novo entra sozinho na conferência. */
export function controladoresDoModulo(raiz: Function): Function[] {
  const vistos = new Set<Function>()
  const controladores = new Set<Function>()
  const fila: any[] = [raiz]
  while (fila.length) {
    const { modulo, extras, imports } = abrir(fila.shift())
    extras.forEach((c) => controladores.add(c))
    fila.push(...imports)
    if (!modulo || vistos.has(modulo)) continue
    vistos.add(modulo)
    for (const c of (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, modulo) as
      Function[] | undefined) ?? []) {
      controladores.add(c)
    }
    fila.push(
      ...((Reflect.getMetadata(MODULE_METADATA.IMPORTS, modulo) as any[] | undefined) ?? []),
    )
  }
  return [...controladores]
}

function juntar(...partes: string[]): string {
  const limpo = partes
    .flatMap((p) => p.split('/'))
    .filter(Boolean)
    .join('/')
  return '/' + limpo
}

function caminhos(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String)
  return [typeof valor === 'string' ? valor : '/']
}

/** Todas as rotas HTTP da API com a declaração de acesso de cada uma. */
export function rotasDaApi(raiz: Function, prefixo = 'api'): RotaDaApi[] {
  const rotas: RotaDaApi[] = []
  for (const classe of controladoresDoModulo(raiz)) {
    const base = caminhos(Reflect.getMetadata(PATH_METADATA, classe))
    const proto = (classe as any).prototype
    for (const nome of Object.getOwnPropertyNames(proto)) {
      if (nome === 'constructor') continue
      const handler = Object.getOwnPropertyDescriptor(proto, nome)?.value
      if (typeof handler !== 'function') continue
      const verboNum = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined
      const sub = Reflect.getMetadata(PATH_METADATA, handler)
      if (verboNum === undefined || sub === undefined) continue // método auxiliar, não é rota
      for (const b of base) {
        for (const s of caminhos(sub)) {
          rotas.push({
            controlador: classe.name,
            metodo: nome,
            verbo: RequestMethod[verboNum],
            caminho: juntar(prefixo, b, s),
            acesso: declaracaoDeAcesso(handler, classe),
            senhaProvisoria: permiteSenhaProvisoria(handler, classe),
            semSegundoFator: permiteSemSegundoFator(handler, classe),
          })
        }
      }
    }
  }
  return rotas.sort((a, b) => a.caminho.localeCompare(b.caminho) || a.verbo.localeCompare(b.verbo))
}
