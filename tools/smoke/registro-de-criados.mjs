/* Registro do que um roteiro criou (T-05).
 *
 * Antes, os roteiros limpavam "por marca": tudo cujo título começasse com DEMO, todo
 * parceiro com o CNPJ X. Numa base em que alguém cadastrou "DEMO Engenharia" de
 * verdade, o roteiro apagava o cadastro dessa pessoa. Agora cada roteiro anota o id
 * de tudo que cria e apaga SÓ esses ids; e, antes de criar, confere que a marca está
 * livre — se já existe algo com ela que não é dele, para e avisa.
 *
 * O registro também vai para disco (.nxt-roteiros/<nome>.json) para o `--limpar` de
 * um roteiro rodado antes, em outro processo.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PASTA_PADRAO = join(RAIZ, '.nxt-roteiros')
/* O SQL Server aceita ~2100 parâmetros por comando; 1000 deixa folga. */
const FATIA = 1000

export function novoRegistro(nome, { pasta = PASTA_PADRAO } = {}) {
  const arquivo = join(pasta, `${nome}.json`)
  const porModelo = new Map()
  return {
    nome,
    arquivo,
    anotar(modelo, ids) {
      const atual = porModelo.get(modelo) ?? new Set()
      for (const id of ids) if (id) atual.add(id)
      porModelo.set(modelo, atual)
    },
    ids: (modelo) => [...(porModelo.get(modelo) ?? [])],
    modelos: () => [...porModelo.keys()].filter((m) => porModelo.get(m).size > 0),
    esquecer: (modelo) => porModelo.delete(modelo),
    vazio: () => [...porModelo.values()].every((s) => s.size === 0),
    salvar() {
      mkdirSync(pasta, { recursive: true })
      const dados = Object.fromEntries([...porModelo].map(([m, s]) => [m, [...s]]))
      writeFileSync(
        arquivo,
        JSON.stringify({ nome, gravadoEm: new Date().toISOString(), ids: dados }, null, 2),
      )
    },
    apagarArquivo: () => rmSync(arquivo, { force: true }),
  }
}

/** Registro gravado por uma execução anterior, ou `null` se não houver. */
export function carregarRegistro(nome, opcoes = {}) {
  const r = novoRegistro(nome, opcoes)
  if (!existsSync(r.arquivo)) return null
  const { ids } = JSON.parse(readFileSync(r.arquivo, 'utf8'))
  for (const [modelo, lista] of Object.entries(ids ?? {})) r.anotar(modelo, lista)
  return r
}

/** Apaga pelo id, modelo a modelo na `ordem` dada (dependentes antes). Um modelo
 *  anotado que não esteja na ordem é erro: melhor parar do que adivinhar a ordem e
 *  esbarrar numa chave estrangeira no meio da limpeza. */
export async function apagarCriados(prisma, registro, ordem) {
  const fora = registro.modelos().filter((m) => !ordem.includes(m))
  if (fora.length)
    throw new Error(`registro tem ${fora.join(', ')}, que não está na ordem de limpeza`)
  const apagados = {}
  for (const modelo of ordem) {
    const ids = registro.ids(modelo)
    if (!ids.length) continue
    let total = 0
    for (let i = 0; i < ids.length; i += FATIA) {
      const r = await prisma[modelo].deleteMany({ where: { id: { in: ids.slice(i, i + FATIA) } } })
      total += r.count
    }
    apagados[modelo] = total
    registro.esquecer(modelo)
  }
  return apagados
}

/** `contagens`: { 'descrição legível': quantidade }. Qualquer uma > 0 aborta. */
export function exigirMarcaLivre(contagens, comoLimpar = '') {
  const ocupadas = Object.entries(contagens).filter(([, n]) => n > 0)
  if (!ocupadas.length) return
  const lista = ocupadas.map(([d, n]) => `${n} ${d}`).join(', ')
  throw new Error(
    `Já existe no banco: ${lista}. O roteiro não sabe se isso é dado de alguém e não vai apagar nem misturar.` +
      (comoLimpar ? ` ${comoLimpar}` : ' Remova à mão ou use outro banco de teste.'),
  )
}
