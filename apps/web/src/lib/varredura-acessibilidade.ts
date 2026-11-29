/* Varredura de acessibilidade do código das telas (aderência F-04, 29/11/2026).
 *
 * Botão só com ícone não tem nome para o leitor de tela: ele anuncia "botão" e mais nada.
 * Esta função acha, no texto de um .tsx, os `<button>`/`<Button>` cujo conteúdo é só um
 * ícone (ou um ícone condicional `{a ? <A/> : <B/>}`) e que não têm `aria-label`, `title`
 * nem `aria-labelledby`. É usada pelo teste que varre `src/` — não roda no navegador. */

export interface BotaoSemNome {
  linha: number
  conteudo: string
}

const SO_ICONE = /^(\{[^{}]*\?\s*)?<[A-Z]\w*(\s[^<>]*)?\/>(\s*:\s*<[A-Z]\w*(\s[^<>]*)?\/>\s*\})?$/
const TEM_NOME = /aria-label|aria-labelledby|\btitle=/

/** Fim da tag de abertura a partir de `i`, respeitando `{…}` e aspas dos atributos. */
function fimDaTag(fonte: string, i: number): number {
  let profundidade = 0
  let aspas: string | null = null
  for (; i < fonte.length; i++) {
    const c = fonte[i]
    if (aspas) {
      if (c === aspas) aspas = null
      continue
    }
    if (profundidade === 0 && (c === '"' || c === "'")) {
      aspas = c
      continue
    }
    if (c === '{') profundidade++
    else if (c === '}') profundidade--
    else if (c === '>' && profundidade === 0) return i
  }
  return -1
}

export function botoesSoIconeSemNome(fonte: string): BotaoSemNome[] {
  const achados: BotaoSemNome[] = []
  const abertura = /<(button|Button)\b/g
  let m: RegExpExecArray | null
  while ((m = abertura.exec(fonte))) {
    const fim = fimDaTag(fonte, m.index + m[0].length)
    if (fim < 0) continue
    const atributos = fonte.slice(m.index, fim + 1)
    if (atributos.endsWith('/>')) continue
    const fecha = fonte.indexOf(`</${m[1]}>`, fim)
    if (fecha < 0) continue
    const conteudo = fonte.slice(fim + 1, fecha).trim()
    if (!SO_ICONE.test(conteudo) || TEM_NOME.test(atributos)) continue
    achados.push({
      linha: fonte.slice(0, m.index).split('\n').length,
      conteudo: conteudo.replace(/\s+/g, ' ').slice(0, 80),
    })
  }
  return achados
}
