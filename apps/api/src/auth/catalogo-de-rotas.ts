import type { DeclaracaoDeAcesso } from './declaracao-de-acesso'
import type { RotaDaApi } from './rotas-da-api'

/* Catálogo rota × permissão (C-08), gerado dos mesmos metadados que o guard lê em
 * tempo de execução. `docs/rotas-e-permissoes.md` sai daqui; o teste ao lado reprova
 * quando o arquivo fica desatualizado. Para regravar: `node tools/rotas-e-permissoes.mjs --gerar`. */

const NOME_DO_PAPEL: Record<string, string> = { admin: 'administrador', user: 'usuário' }

export function acessoEmPortugues(acesso: DeclaracaoDeAcesso | null): string {
  if (!acesso) return '**SEM DECLARAÇÃO (recusada)**'
  if (acesso.tipo === 'publica') return 'Pública (sem sessão)'
  if (acesso.tipo === 'autenticado') return 'Qualquer usuário autenticado'
  const nomes = acesso.papeis.map((p) => NOME_DO_PAPEL[p] ?? p)
  if (nomes.length === 1 && acesso.papeis[0] === 'admin') return 'Só administrador'
  return `Papéis: ${nomes.join(', ')}`
}

export function catalogoEmMarkdown(rotas: RotaDaApi[]): string {
  const porControlador = new Map<string, RotaDaApi[]>()
  for (const r of rotas) {
    const lista = porControlador.get(r.controlador) ?? []
    lista.push(r)
    porControlador.set(r.controlador, lista)
  }
  const linhas: string[] = [
    '# Rotas e permissões da API',
    '',
    '> Arquivo **gerado** a partir dos decorators dos controllers (`@Public`, `@Autenticado`, `@Roles`).',
    '> Não edite à mão: rode `node tools/rotas-e-permissoes.mjs --gerar`. O teste',
    '> `apps/api/src/auth/catalogo-de-rotas.test.ts` reprova quando este arquivo fica desatualizado.',
    '',
    'Regras gerais:',
    '',
    '- Toda rota declara o acesso. A que não declara é recusada pelo servidor (403).',
    '- Toda rota não pública exige sessão válida, conferida no banco a cada requisição.',
    '- Com senha provisória, só as rotas marcadas com "sim" na coluna "Com senha provisória" funcionam; as demais respondem 403 com `codigo: TROCA_DE_SENHA_OBRIGATORIA`.',
    '- Administrador que ainda não cadastrou o segundo fator (com `AUTH_MFA_ADMIN_OBRIGATORIO` ligada) só usa as rotas marcadas com "sim" na coluna "Admin sem segundo fator"; as demais respondem 403 com `codigo: SEGUNDO_FATOR_OBRIGATORIO`.',
    '- A organização sai sempre da sessão, nunca do pedido.',
    '',
    `Total: ${rotas.length} rotas.`,
  ]
  const simOuNao = (v: boolean) => (v ? 'sim' : 'não')
  for (const controlador of [...porControlador.keys()].sort()) {
    linhas.push(
      '',
      `## ${controlador}`,
      '',
      '| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |',
      '|---|---|---|---|---|',
    )
    for (const r of porControlador.get(controlador)!) {
      const publica = r.acesso?.tipo === 'publica'
      linhas.push(
        `| ${r.verbo} | \`${r.caminho}\` | ${acessoEmPortugues(r.acesso)} | ${simOuNao(r.senhaProvisoria || publica)} | ${simOuNao(r.semSegundoFator || publica)} |`,
      )
    }
  }
  return linhas.join('\n') + '\n'
}
