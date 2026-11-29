import { BadRequestException } from '@nestjs/common'
import { senhaFraca } from './senhas-fracas'

export const MIN_PASSWORD_LENGTH = 10

// Senhas comuns de vazamentos e variações óbvias: ver senhas-fracas.ts (S-09).

/** Valida a força da senha; lança BadRequest com mensagem clara se fraca. */
export function assertStrongPassword(password: string, email?: string): void {
  const pw = password ?? ''
  if (pw.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestException(`A senha deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`)
  }
  if (senhaFraca(pw)) {
    throw new BadRequestException('Essa senha é muito comum. Escolha outra.')
  }
  if (email) {
    const local = email.split('@')[0]?.toLowerCase()
    if (local && local.length >= 3 && pw.toLowerCase().includes(local)) {
      throw new BadRequestException('A senha não pode conter o seu e-mail.')
    }
  }
}
