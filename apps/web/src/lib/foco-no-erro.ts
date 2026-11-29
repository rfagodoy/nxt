/* Foco no primeiro campo com erro (aderência F-02, 29/11/2026).
 *
 * Quem salva com obrigatório faltando via o aviso e a seção aberta, mas o foco ficava no
 * botão: no teclado ou no leitor de tela, achar o campo era trabalho da pessoa. Agora o
 * formulário marca o campo (`aria-invalid="true"` no controle; `data-invalido` no bloco
 * do campo, para os controles compostos) e chama `focarPrimeiroErro` depois de abrir a
 * seção. Funções sem React, para teste sem navegador. */

/** Campo marcado com erro: o controle, ou o bloco do campo quando o controle é composto. */
export const SELETOR_DE_ERRO = '[aria-invalid="true"], [data-invalido="true"]'
const CONTROLE =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface AlvoDeFoco {
  scrollIntoView(opcoes?: ScrollIntoViewOptions): void
  focus(opcoes?: FocusOptions): void
  getAttribute?(nome: string): string | null
  querySelector?(seletor: string): AlvoDeFoco | null
}

/** Rola até o primeiro campo com erro dentro de `raiz` e põe o foco nele. Devolve se achou. */
export function focarPrimeiroErro(
  raiz: { querySelector(seletor: string): AlvoDeFoco | null } | null | undefined,
): boolean {
  const achado = raiz?.querySelector(SELETOR_DE_ERRO)
  if (!achado) return false
  const bloco = achado.getAttribute?.('data-invalido') === 'true'
  const alvo = (bloco && achado.querySelector?.(CONTROLE)) || achado
  achado.scrollIntoView({ behavior: 'smooth', block: 'center' })
  alvo.focus({ preventScroll: true })
  return true
}

/** Rótulos dos campos que faltam — o `Field` se marca quando o seu rótulo está aqui. */
export function camposComErro(itens: ReadonlyArray<{ campo: string }>): ReadonlySet<string> {
  return new Set(itens.map((i) => i.campo))
}

interface ControleDoCampo {
  id: string
  setAttribute(nome: string, valor: string): void
  removeAttribute(nome: string): void
}

/** Liga o controle ao rótulo do `Field` (F-04) e marca o erro (F-02). Controle sem id
 *  recebe o id que o `<label htmlFor>` aponta; com id próprio, ganha `aria-labelledby`. */
export function ligarCampo(
  controle: ControleDoCampo,
  { campoId, rotuloId, invalido }: { campoId: string; rotuloId: string; invalido: boolean },
) {
  if (!controle.id) controle.id = campoId
  else if (controle.id !== campoId) controle.setAttribute('aria-labelledby', rotuloId)
  if (invalido) controle.setAttribute('aria-invalid', 'true')
  else controle.removeAttribute('aria-invalid')
}

/** Foca depois de o React desenhar a seção que acabou de abrir: dois quadros, porque no
 *  primeiro a seção ainda está fechada (o estado mudou, o DOM não). */
export function focarDepoisDeAbrir(raiz: () => Parameters<typeof focarPrimeiroErro>[0]): void {
  if (typeof requestAnimationFrame !== 'function') return
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      focarPrimeiroErro(raiz())
    }),
  )
}
