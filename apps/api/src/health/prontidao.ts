/** Prontidão (L-14): o processo está vivo E o banco responde. Usado pelo instalador e
 *  pelo monitoramento para saber se a API pode receber tráfego. Sem detalhe na resposta —
 *  é rota aberta, e o texto do erro do banco diz o endereço do servidor. */
export interface Prontidao {
  status: 200 | 503
  corpo: { status: 'ok' | 'indisponivel' }
}

export async function prontidao(
  consultar: () => Promise<unknown>,
  limiteMs = 3000,
): Promise<Prontidao> {
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([
      consultar(),
      new Promise((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(new Error('tempo esgotado')), limiteMs)
      }),
    ])
    return { status: 200, corpo: { status: 'ok' } }
  } catch {
    return { status: 503, corpo: { status: 'indisponivel' } }
  } finally {
    if (timer) clearTimeout(timer)
  }
}
