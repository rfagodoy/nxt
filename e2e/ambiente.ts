/* Endereço e usuário do teste vêm do ambiente — nunca senha no código (T-06).
   Faltou a senha, o teste para com a explicação em vez de tentar um padrão. */
export const URL_BASE = process.env.NXT_E2E_URL ?? 'http://localhost:3000'
export const USUARIO = process.env.NXT_E2E_USUARIO ?? 'admin@nxt.local'

export function senha(): string {
  const s = process.env.NXT_E2E_SENHA
  if (!s) {
    throw new Error(
      'Defina NXT_E2E_SENHA com a senha do usuário de teste (e NXT_E2E_USUARIO, se não for o admin). ' +
        'Banco novo? Troque a senha provisória antes com tools/smoke/preparar-admin.mjs.',
    )
  }
  return s
}

/** Marca única por execução: o que um spec cria não colide com outro nem com dado real. */
export const marca = (prefixo: string) => `E2E-${prefixo}-${Date.now().toString(36).toUpperCase()}`

/** CNPJ com dígito verificador válido (o cadastro confere), diferente a cada chamada. */
export function cnpjValido(): string {
  const base = String(40000000 + Math.floor(Math.random() * 50_000_000)).slice(0, 8) + '0001'
  const dv = (nums: number[], pesos: number[]) => {
    const r = nums.reduce((a, n, k) => a + n * pesos[k], 0) % 11
    return r < 2 ? 0 : 11 - r
  }
  const d = base.split('').map(Number)
  const d1 = dv(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  return base + d1 + dv([...d, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
}
