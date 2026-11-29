import 'reflect-metadata'
import { IS_PUBLIC_KEY } from './public.decorator'
import { ROLES_KEY } from './roles.decorator'
import { AUTENTICADO_KEY, SEM_SEGUNDO_FATOR_KEY, SENHA_PROVISORIA_KEY } from './acesso.decorators'

export type DeclaracaoDeAcesso =
  { tipo: 'publica' } | { tipo: 'autenticado' } | { tipo: 'papeis'; papeis: string[] }

/* eslint-disable-next-line @typescript-eslint/no-unsafe-function-type */
type Alvo = Function

function doAlvo(alvo: Alvo | undefined): DeclaracaoDeAcesso | null {
  if (!alvo) return null
  if (Reflect.getMetadata(IS_PUBLIC_KEY, alvo) === true) return { tipo: 'publica' }
  const papeis = Reflect.getMetadata(ROLES_KEY, alvo) as unknown
  if (Array.isArray(papeis) && papeis.length > 0)
    return { tipo: 'papeis', papeis: papeis as string[] }
  if (Reflect.getMetadata(AUTENTICADO_KEY, alvo) === true) return { tipo: 'autenticado' }
  return null
}

/**
 * A declaração de acesso que vale para um handler. Fonte ÚNICA: o guard global, o teste
 * de varredura e o catálogo de rotas leem por aqui, então os três nunca divergem.
 *
 * A do método vence a da classe (classe `@Autenticado()` + método `@Roles('admin')` = só
 * admin; classe `@Roles('admin')` + método `@Autenticado()` = qualquer autenticado). Num
 * mesmo nível, pública > papéis > autenticado. Sem nenhuma → `null`, e o guard nega.
 */
export function declaracaoDeAcesso(handler: Alvo, classe: Alvo): DeclaracaoDeAcesso | null {
  return doAlvo(handler) ?? doAlvo(classe)
}

/** A rota continua liberada para quem está com senha provisória? */
export function permiteSenhaProvisoria(handler: Alvo, classe: Alvo): boolean {
  return (
    Reflect.getMetadata(SENHA_PROVISORIA_KEY, handler) === true ||
    Reflect.getMetadata(SENHA_PROVISORIA_KEY, classe) === true
  )
}

/** A rota continua liberada para o admin que ainda não cadastrou o segundo fator? */
export function permiteSemSegundoFator(handler: Alvo, classe: Alvo): boolean {
  return (
    Reflect.getMetadata(SEM_SEGUNDO_FATOR_KEY, handler) === true ||
    Reflect.getMetadata(SEM_SEGUNDO_FATOR_KEY, classe) === true
  )
}
