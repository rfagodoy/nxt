import { ConflictException } from '@nestjs/common'

/* Número de contrato e documento de parceiro repetidos (B-03).
 *
 * O banco é quem garante a unicidade (índices únicos filtrados ux_contracts_org_numero e
 * ux_partners_org_documento): a conferência na aplicação sozinha perde a corrida de duas
 * gravações simultâneas. Quando o índice recusa, o Prisma devolve P2002 com o nome do
 * índice em `meta.target` — aqui ele vira 409 com uma frase que diz o que fazer. */

const INDICES = {
  ux_contracts_org_numero: (v: string) =>
    `Já existe um contrato com o número ${v} nesta organização. Use outro número.`,
  ux_partners_org_documento: (v: string) =>
    `Já existe um parceiro com o CNPJ/CPF ${v} nesta organização. Abra o cadastro existente em vez de criar outro.`,
} as const

export function conflitoDeDuplicado(
  e: unknown,
  valor: string | null | undefined,
): ConflictException | null {
  const erro = e as { code?: string; meta?: { target?: unknown } } | null
  if (erro?.code !== 'P2002') return null
  const alvo = Array.isArray(erro.meta?.target)
    ? erro.meta?.target.join(',')
    : String(erro.meta?.target ?? '')
  for (const [indice, frase] of Object.entries(INDICES))
    if (alvo.includes(indice))
      return new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'DUPLICADO',
        message: frase(valor || '(sem valor)'),
      })
  return null
}

/** Roda a gravação e traduz o duplicado; qualquer outro erro segue como veio. */
export async function semDuplicado<T>(
  gravar: () => Promise<T>,
  valor: string | null | undefined,
): Promise<T> {
  try {
    return await gravar()
  } catch (e) {
    throw conflitoDeDuplicado(e, valor) ?? e
  }
}
