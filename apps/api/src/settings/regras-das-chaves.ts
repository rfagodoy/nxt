/**
 * Quem lê e quem grava cada chave do `/settings`.
 *
 * O `/settings` é um armazém chave-valor genérico: sem esta regra, qualquer usuário
 * lia `nxt:settings:smtp` (servidor de e-mail) e gravava chaves inventadas que outras
 * partes do sistema leem direto do banco (ex.: `workflow.businessCalendar`). Agora é
 * lista branca: chave que não está aqui não é lida nem gravada por este caminho.
 *
 * Prefixos que a web usa hoje (levantados em 29/11/2026 em `pushSetting`,
 * `pullSetting`, `lerSetting` e `hydrateSetting`):
 * - `nxt:settings:` — configuração da organização: tabelas auxiliares (tipos, papéis,
 *   índices, moedas, países…), numeração de contrato, parâmetros de notificação,
 *   catálogos. Todos leem (as telas de contrato usam), só admin grava.
 * - `nxt:me:` — preferência pessoal (densidade, tema, filtro por coluna); gravada no
 *   escopo do usuário do token.
 * - `nxt:sections:`, `nxt:fields:` — definição de campos e seções das listas e fichas de
 *   contrato e parceiro, que vale para a organização inteira: todos leem, só admin grava
 *   (decisão do PO de 29/11/2026, item S-45).
 * - `nxt:columns:`, `nxt:views:` — colunas e visões salvas das listas; qualquer usuário grava.
 *
 * Fechadas mesmo para admin, porque têm caminho próprio que confere e esconde o que
 * precisa: `nxt:settings:smtp` (Notificações → e-mail, nunca devolve a senha) e
 * `nxt:secret-box:`.
 */
export type Quem = 'todos' | 'admin' | 'ninguem'
export interface RegraDaChave {
  leitura: Quem
  gravacao: Quem
}

const FECHADA: RegraDaChave = { leitura: 'ninguem', gravacao: 'ninguem' }
const DA_ORGANIZACAO: RegraDaChave = { leitura: 'todos', gravacao: 'admin' }
const DE_TODOS: RegraDaChave = { leitura: 'todos', gravacao: 'todos' }

const CHAVES_FECHADAS = ['nxt:settings:smtp']
const PREFIXOS_FECHADOS = ['nxt:settings:smtp:', 'nxt:secret-box:']
const PREFIXO_DA_ORGANIZACAO = 'nxt:settings:'
const PREFIXOS_DE_ADMIN = ['nxt:sections:', 'nxt:fields:']
const PREFIXOS_DE_TODOS = ['nxt:me:', 'nxt:columns:', 'nxt:views:']

export function regraDaChave(chave: string): RegraDaChave {
  if (CHAVES_FECHADAS.includes(chave)) return FECHADA
  if (PREFIXOS_FECHADOS.some((p) => chave.startsWith(p))) return FECHADA
  if (chave.startsWith(PREFIXO_DA_ORGANIZACAO) && chave.length > PREFIXO_DA_ORGANIZACAO.length)
    return DA_ORGANIZACAO
  if (PREFIXOS_DE_ADMIN.some((p) => chave.startsWith(p) && chave.length > p.length))
    return DA_ORGANIZACAO
  if (PREFIXOS_DE_TODOS.some((p) => chave.startsWith(p) && chave.length > p.length)) return DE_TODOS
  return FECHADA
}

export function pode(quem: Quem, papeis: string[]): boolean {
  if (quem === 'todos') return true
  if (quem === 'admin') return papeis.includes('admin')
  return false
}
