'use client'

/* ─── Blocos do fluxo: criação e configuração ──────────────────────────────────
 *
 * O fluxo em blocos (@nxt/workflow-core/blocos) é a fonte da autoria: o desenho BPMN é
 * uma projeção dele. Aqui ficam a criação de itens novos (`novoItem`), os nomes das
 * atividades para gravar (`comNomes`) e a gaveta de uma escolha / "ao mesmo tempo"
 * selecionada no desenho (`GavetaDoBloco`). O trilho "Montar"
 * que morava aqui saiu com o desenho BPMN (27/10/2026).
 */

import { createContext, useContext, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  GitBranch,
  HelpCircle,
  Info,
  Tag,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import {
  acharItem,
  adicionarCaminho,
  atualizarCaminho,
  atualizarItem,
  blocosParaGrafo,
  destinosDeVolta,
  modoDaEscolha,
  moverCaminho,
  senaoParaCaminho,
  temSenaoAntigo,
  type BlocoEscolha,
  type ModoEscolha,
  type BlocoParalelo,
  type CaminhoCondicional,
  type FimCaminho,
  type FluxoBlocos,
  type ItemAtividade,
  type ItemFluxo,
  type ProblemaAtivacao,
} from '@nxt/workflow-core'
import type { EdgeConditionSpec, StepFormSchema } from '@nxt/types'
import {
  camposDaEscolha,
  decidirSaidas,
  montarVarsSimulacao,
  type CampoDisponivel,
} from '@/lib/flow-conditions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { useScreens } from '@/hooks/use-screens'
import { FloatingMenu } from '@/components/ui/floating-menu'
import { CondBuilder } from './condition-builder'
import { GavetaLateral } from './desenho-bpmn/gaveta'
import {
  BotaoAcrescentar,
  CAMPO,
  CampoEscolha,
  CORPO_DA_GAVETA,
  FraseDoResumo,
  Pergunta,
  ROTULO,
  RodapePadrao,
  TOM_DO_TIPO,
  useEscCancela,
} from './desenho-bpmn/gaveta-padrao'
import { resumoDaEscolha, resumoDoParalelo } from '@/lib/editor-bizagi/resumos'
import { GatewayGlyph } from './flow-shared'
import { cn } from '@/lib/utils'

/* ─── modelo ─────────────────────────────────────────────────────────────────── */

const novoId = (prefixo: string) => `${prefixo}_${Math.random().toString(36).slice(2, 9)}`
/** Id de um caminho novo de escolha ("+ outra condição"). */
export const novoIdDeCaminho = () => novoId('Caminho')

export type NovoItem = 'userTask' | 'serviceTask' | 'escolha' | 'paralelo'

/** Item recém-criado. A escolha nasce com um caminho condicional + o caso contrário; o
 *  "ao mesmo tempo", com dois caminhos — um bloco com menos não faria sentido. */
export function novoItem(tipo: NovoItem): ItemFluxo {
  if (tipo === 'escolha') {
    /* nasce "todos os que servirem" e sem Senão (vazio = segue adiante) — PO, 04/10/2026 */
    return {
      kind: 'escolha',
      id: novoId('Escolha'),
      pergunta: '',
      modo: 'todos',
      caminhos: [{ id: novoId('Caminho'), itens: [], fim: { tipo: 'segue' } }],
      casoContrario: { id: novoId('Caminho'), itens: [], fim: { tipo: 'segue' } },
    }
  }
  if (tipo === 'paralelo') {
    return {
      kind: 'paralelo',
      id: novoId('Paralelo'),
      nome: '',
      caminhos: [
        { id: novoId('Caminho'), itens: [] },
        { id: novoId('Caminho'), itens: [] },
      ],
    }
  }
  return { kind: 'atividade', id: novoId('Node'), tipo }
}

/** Cópia do fluxo com o nome de cada atividade tirado do passo, onde a pessoa o edita. */
export function comNomes(f: FluxoBlocos, steps: Record<string, StepFormSchema>): FluxoBlocos {
  const mapa = (itens: ItemFluxo[]): ItemFluxo[] =>
    itens.map((it) => {
      if (it.kind === 'atividade') return { ...it, nome: steps[it.id]?.stepName || undefined }
      if (it.kind === 'escolha') {
        return {
          ...it,
          caminhos: it.caminhos.map((c) => ({ ...c, itens: mapa(c.itens) })),
          casoContrario: { ...it.casoContrario, itens: mapa(it.casoContrario.itens) },
        }
      }
      return { ...it, caminhos: it.caminhos.map((c) => ({ ...c, itens: mapa(c.itens) })) }
    })
  return { ...f, itens: mapa(f.itens) }
}

/** Atividades de uma lista de itens, inclusive as de blocos aninhados nela. */
function atividadesDentro(itens: ItemFluxo[]): ItemAtividade[] {
  return itens.flatMap((it) =>
    it.kind === 'atividade'
      ? [it]
      : it.kind === 'escolha'
        ? [...it.caminhos, it.casoContrario].flatMap((c) => atividadesDentro(c.itens))
        : it.caminhos.flatMap((c) => atividadesDentro(c.itens)),
  )
}

function resumoItens(itens: ItemFluxo[], nomeDe: (id: string) => string): string {
  if (!itens.length) return 'nenhuma atividade'
  return itens
    .map((it) =>
      it.kind === 'atividade'
        ? nomeDe(it.id)
        : it.kind === 'escolha'
          ? `escolha “${it.pergunta?.trim() || 'sem pergunta'}”`
          : `ao mesmo tempo “${it.nome?.trim() || 'sem nome'}”`,
    )
    .join(' → ')
}
function textoFim(fim: FimCaminho, nomeDe: (id: string) => string): string {
  if (fim.tipo === 'encerra') return 'encerra o processo'
  if (fim.tipo === 'volta') return `volta para ${nomeDe(fim.alvoId)}`
  if (fim.tipo === 'termina') return 'esta linha acaba'
  return 'segue'
}

/* ─── contexto da configuração do bloco ─────────────────────────────────────── */

export type MetaAtividade = { kind: 'exec' | 'entidade' | 'prazo'; text: string }
/** "Testar": quais caminhos da escolha serviriam com os valores de exemplo (vários no "todos"). */
export type Simulacao = { blocoId: string; caminhoIds: string[] }
type Screens = ReturnType<typeof useScreens>['screens']

interface BlocoProps {
  fluxo: FluxoBlocos
  steps: Record<string, StepFormSchema>
  simulacao: Simulacao | null
  onRemover: (id: string) => void
  /** remove um caminho / frente (e as etapas dele), promovendo cópias vinculadas — a mesma
   *  função do editor (`removerCaminhoComVinculos`) */
  onRemoverCaminho: (blocoId: string, caminhoId: string) => void
  onFluxo: (fn: (f: FluxoBlocos) => FluxoBlocos) => void
  /** telas — de onde saem os campos que o filtro de cada caminho pode usar */
  screens: Screens
  onSimulacao: (s: Simulacao | null) => void
  /** abre a configuração de uma atividade (o conserto de "caminho sem campos") */
  onConfigurarAtividade?: (atividadeId: string) => void
  /** pendências de ativação por nó (as mesmas da pílula de saúde) — a marca no cabeçalho */
  problemas?: Map<string, ProblemaAtivacao[]>
}
interface BlocoCtx extends BlocoProps {
  problemas: Map<string, ProblemaAtivacao[]>
  nomeDe: (id: string) => string
}
const Ctx = createContext<BlocoCtx | null>(null)
function useTrilho(): BlocoCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useTrilho fora da ConfiguracaoDoBloco')
  return c
}

function BotaoIcone({
  title,
  onClick,
  perigo,
  disabled,
  children,
}: {
  title: string
  onClick: () => void
  perigo?: boolean
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={cn(
        'h-6 w-6 rounded flex items-center justify-center text-muted-foreground transition-colors disabled:pointer-events-none disabled:opacity-30',
        perigo
          ? 'hover:bg-destructive/10 hover:text-destructive'
          : 'hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

/* ─── Escolha em FRASES (opção A do PO, 04/10/2026) ─────────────────────────────
   Sem modal: a escolha se configura no próprio trilho e lê como português —
   "Se [condição] então [atividades] e depois [segue]". A condição abre num balão
   ancorado nela mesma; a pergunta, o modo e o "se nenhum servir" estão no bloco. */

/** Campos que o filtro de um caminho pode usar: os da TELA das atividades dele e os das
 *  atividades anteriores à escolha. Caminho SEM atividade ("nenhum parecer → segue", PO
 *  11/10/2026) testa o mesmo que os irmãos — é o "nenhum dos outros" —, então usa também as
 *  telas das atividades dos outros caminhos. */
function useCamposDoCaminho() {
  const t = useTrilho()
  const setas = useMemo(() => blocosParaGrafo(t.fluxo).edges, [t.fluxo])
  return (c: { id?: string; itens: ItemFluxo[] }, bloco?: BlocoEscolha) => {
    const proprias = atividadesDentro(c.itens)
    const fonte =
      proprias.length || !bloco
        ? proprias
        : bloco.caminhos.filter((x) => x.id !== c.id).flatMap((x) => atividadesDentro(x.itens))
    return camposDaEscolha(
      fonte.map((a) => t.steps[a.id]).filter((s): s is StepFormSchema => !!s),
      t.steps,
      setas,
      bloco?.id ?? '',
      t.screens,
    )
  }
}

/** Por que ESTE caminho não tem campo para filtrar — e o conserto a um clique. */
function SemCampos({ caminho }: { caminho: CaminhoCondicional }) {
  const t = useTrilho()
  const tarefas = atividadesDentro(caminho.itens).filter((a) => a.tipo === 'userTask')
  const semTela = tarefas.filter((a) => !t.steps[a.id]?.screenRef)
  return (
    <div
      role="status"
      className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11.5px] leading-snug text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <p className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {tarefas.length === 0 ? (
            <>
              Nem as atividades <span className="font-semibold">anteriores a esta escolha</span> nem
              as dos <span className="font-semibold">outros caminhos</span> têm tela de contrato.
              Insira uma atividade com tela de contrato, pelo{' '}
              <span className="font-semibold">+</span>.
            </>
          ) : semTela.length > 0 ? (
            <>
              Nenhuma atividade anterior a esta escolha tem tela de contrato, e{' '}
              {semTela.length === 1
                ? 'a atividade deste caminho está'
                : 'as atividades deste caminho estão'}{' '}
              <span className="font-semibold">sem tela</span>.
            </>
          ) : (
            <>
              Nem as atividades anteriores nem as deste caminho usam tela de{' '}
              <span className="font-semibold">contrato</span> — o filtro só testa campos do
              contrato.
            </>
          )}
        </span>
      </p>
      {semTela.length > 0 && t.onConfigurarAtividade && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          {semTela.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => t.onConfigurarAtividade?.(a.id)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-400/70 bg-card px-2 py-1 text-[11.5px] font-semibold text-foreground hover:bg-muted"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Escolher a tela de “{t.nomeDe(a.id)}”
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** "Editar" de um caminho: abre o construtor da condição ancorado no botão — o mesmo
 *  editor de sempre (filtro, ordem de teste no "primeiro que servir", rótulo no desenho). */
function EditarCondicao({
  bloco,
  caminho,
  indice,
}: {
  bloco: BlocoEscolha
  caminho: CaminhoCondicional
  indice: number
}) {
  const t = useTrilho()
  const camposDe = useCamposDoCaminho()
  const ancora = useRef<HTMLButtonElement>(null)
  const [aberto, setAberto] = useState(false)
  const ordemConta = modoDaEscolha(bloco) === 'primeiro' && bloco.caminhos.length > 1
  return (
    <>
      <button
        ref={ancora}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setAberto((v) => !v)
        }}
        title="Editar a condição deste caminho"
        aria-label={`Editar a condição do ${indice + 1}º caminho`}
        aria-expanded={aberto}
        className={cn(
          ACAO_CARTAO,
          'text-muted-foreground hover:bg-muted hover:text-foreground',
          aberto && 'bg-muted text-foreground',
        )}
      >
        <Pencil className="h-3 w-3" />
        Editar
      </button>
      {aberto && (
        <FloatingMenu
          anchor={ancora}
          onClose={() => setAberto(false)}
          data-trilho-menu
          role="dialog"
          aria-label={`Condição do ${indice + 1}º caminho`}
          className="w-[min(640px,94vw)] overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start gap-3 border-b bg-violet-500/[0.06] px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                Condição do {indice + 1}º caminho
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold">
                Quando seguir para: {resumoItens(caminho.itens, t.nomeDe)}
              </p>
            </div>
            {ordemConta && (
              /* no "primeiro que servir" a ORDEM decide: vence o primeiro verdadeiro */
              <div
                className="flex shrink-0 items-center gap-0.5 rounded-lg border bg-card p-0.5"
                title="Ordem de teste: vence o primeiro caminho verdadeiro"
              >
                <button
                  type="button"
                  aria-label="Testar este caminho antes do anterior"
                  title="Testar antes do anterior"
                  disabled={indice === 0}
                  onClick={() => t.onFluxo((f) => moverCaminho(f, bloco.id, caminho.id, -1))}
                  className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Testar este caminho depois do seguinte"
                  title="Testar depois do seguinte"
                  disabled={indice === bloco.caminhos.length - 1}
                  onClick={() => t.onFluxo((f) => moverCaminho(f, bloco.id, caminho.id, 1))}
                  className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setAberto(false)}
              aria-label="Fechar"
              title="Fechar"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 px-4 py-4">
            <CondBuilder
              edge={{
                condition: caminho.condition,
                conditionSpec: caminho.conditionSpec as EdgeConditionSpec | undefined,
                label: caminho.rotulo,
              }}
              campos={camposDe(caminho, bloco)}
              semCampos={<SemCampos caminho={caminho} />}
              onSet={(p) =>
                t.onFluxo((f) =>
                  atualizarCaminho(f, caminho.id, {
                    ...('condition' in p ? { condition: p.condition } : {}),
                    ...('conditionSpec' in p ? { conditionSpec: p.conditionSpec } : {}),
                    ...('label' in p ? { rotulo: p.label } : {}),
                  }),
                )
              }
            />
            <div className="space-y-1 border-t pt-3">
              <label htmlFor={`rotulo-${caminho.id}`} className="block text-xs font-medium">
                Como este caminho aparece no desenho
              </label>
              <Input
                id={`rotulo-${caminho.id}`}
                className="h-9 text-sm"
                value={caminho.rotulo ?? ''}
                placeholder="Ex.: Precisa do Patrimônio"
                onChange={(e) => {
                  const rotulo = e.target.value
                  t.onFluxo((f) => atualizarCaminho(f, caminho.id, { rotulo }))
                }}
              />
              <p className="text-[11px] text-muted-foreground">
                Preenchido sozinho a partir das regras. Troque por um nome curto, se preferir.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t bg-muted/30 px-4 py-2.5">
            <Button size="sm" onClick={() => setAberto(false)}>
              Pronto
            </Button>
          </div>
        </FloatingMenu>
      )}
    </>
  )
}

/** "Testar com valores": os caminhos que serviriam acendem no próprio trilho. */
function TestarEscolha({ bloco }: { bloco: BlocoEscolha }) {
  const t = useTrilho()
  const camposDe = useCamposDoCaminho()
  const ancora = useRef<HTMLButtonElement>(null)
  const [aberto, setAberto] = useState(false)
  const [valores, setValores] = useState<Record<string, string>>({})
  const campos = useMemo(() => {
    const usados = new Set(
      bloco.caminhos.flatMap((c) =>
        (c.conditionSpec?.rules ?? []).map((r) => r.campo).filter(Boolean),
      ),
    )
    const m = new Map<string, CampoDisponivel>()
    for (const c of bloco.caminhos)
      for (const cp of camposDe(c, bloco))
        if (usados.has(cp.key) && !m.has(cp.key)) m.set(cp.key, cp)
    return [...m.values()]
  }, [bloco]) // eslint-disable-line react-hooks/exhaustive-deps
  const todos = modoDaEscolha(bloco) === 'todos'
  const vencedores = useMemo(() => {
    if (!aberto) return null
    const saidas = [
      ...bloco.caminhos.map((c) => ({ id: c.id, condition: c.condition })),
      ...(temSenaoAntigo(bloco) ? [{ id: bloco.casoContrario.id, isDefault: true }] : []),
    ]
    return decidirSaidas(
      saidas,
      montarVarsSimulacao(valores, (k) => campos.find((c) => c.key === k)?.tipo ?? 'texto'),
      todos,
    )
  }, [aberto, valores, bloco, campos, todos])
  useEffect(() => {
    t.onSimulacao(
      aberto && vencedores && campos.length ? { blocoId: bloco.id, caminhoIds: vencedores } : null,
    )
  }, [aberto, vencedores]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => t.onSimulacao(null), []) // eslint-disable-line react-hooks/exhaustive-deps
  const frase = !vencedores
    ? ''
    : vencedores.length === 0 || vencedores.includes(bloco.casoContrario.id)
      ? 'nenhum filtro serviu → o processo PARA e avisa quem está executando'
      : `segue por: ${vencedores.map((id) => `${bloco.caminhos.findIndex((c) => c.id === id) + 1}º`).join(' e ')} caminho${vencedores.length > 1 ? 's, ao mesmo tempo' : ''}`
  return (
    <>
      <Button
        ref={ancora}
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={aberto}
        title="Preencha valores de exemplo e veja por onde o processo seguiria"
        onClick={(e) => {
          e.stopPropagation()
          setAberto((v) => !v)
        }}
        className={cn('self-start', aberto && 'border-primary text-primary')}
      >
        <Play className="h-3.5 w-3.5" />
        Testar com um contrato
      </Button>
      {aberto && (
        <FloatingMenu
          anchor={ancora}
          onClose={() => setAberto(false)}
          data-trilho-menu
          className="w-[360px] space-y-2.5 rounded-xl border bg-card p-4 text-card-foreground shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-xs font-semibold">
            Testar com valores de um contrato{' '}
            <span className="font-normal text-muted-foreground">
              — o caminho que serve acende na lista
            </span>
          </p>
          {campos.length === 0 ? (
            <p className="text-[11px] leading-snug text-muted-foreground">
              Monte ao menos uma condição — os campos usados aparecem aqui.
            </p>
          ) : (
            campos.map((c) => (
              <div key={c.key} className="flex items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground"
                  title={c.label}
                >
                  {c.label}
                </span>
                {c.tipo === 'selecao' && c.options?.length ? (
                  <Select
                    value={valores[c.key] || undefined}
                    onValueChange={(v) => setValores((sv) => ({ ...sv, [c.key]: v }))}
                  >
                    <SelectTrigger className="h-7 w-[150px] shrink-0 text-xs">
                      <SelectValue placeholder="—" />
                    </SelectTrigger>
                    <SelectContent>
                      {c.options.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="text-xs">
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : c.tipo === 'booleano' ? (
                  <Select
                    value={valores[c.key] || undefined}
                    onValueChange={(v) => setValores((sv) => ({ ...sv, [c.key]: v }))}
                  >
                    <SelectTrigger className="h-7 w-[150px] shrink-0 text-xs">
                      <SelectValue placeholder="—" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="true" className="text-xs">
                        Sim
                      </SelectItem>
                      <SelectItem value="false" className="text-xs">
                        Não
                      </SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    className="h-7 w-[150px] shrink-0 text-xs"
                    type={c.tipo === 'data' ? 'date' : 'text'}
                    inputMode={c.tipo === 'numero' ? 'decimal' : undefined}
                    value={valores[c.key] ?? ''}
                    onChange={(ev) => setValores((sv) => ({ ...sv, [c.key]: ev.target.value }))}
                  />
                )}
              </div>
            ))
          )}
          {campos.length > 0 && frase && (
            <p className="text-xs font-semibold text-primary">→ {frase}</p>
          )}
        </FloatingMenu>
      )}
    </>
  )
}

const ACAO_CARTAO =
  'inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-30'

/** Pendências de ativação do bloco (as da pílula de saúde), ditas por extenso na gaveta. */
function PendenciasDoBloco({ id }: { id: string }) {
  const ps = useTrilho().problemas.get(id)
  if (!ps?.length) return null
  return (
    <ul className="flex flex-col gap-1.5">
      {ps.map((p, i) => {
        const impede = p.severidade !== 'aviso'
        return (
          <li
            key={i}
            className={cn(
              'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-snug',
              impede
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                : 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200',
            )}
          >
            {impede ? (
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            ) : (
              <Info className="mt-px h-3.5 w-3.5 shrink-0" />
            )}
            <span>{p.mensagem}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Um caminho da escolha em CARTÃO: a condição por extenso (sem cortar), para onde leva, e
 *  as ações — Editar (o construtor da condição), a ordem no "primeiro que servir", como
 *  termina e Remover. No "Testar", o caminho que serve acende. */
function CartaoDoCaminho({
  bloco,
  caminho: c,
  indice: i,
}: {
  bloco: BlocoEscolha
  caminho: CaminhoCondicional
  indice: number
}) {
  const t = useTrilho()
  const todos = modoDaEscolha(bloco) === 'todos'
  const ordemConta = !todos && bloco.caminhos.length > 1
  const sim = t.simulacao?.blocoId === bloco.id ? t.simulacao : null
  const acesa = !!sim && sim.caminhoIds.includes(c.id)
  const apagada = !!sim && !sim.caminhoIds.includes(c.id)
  const temCond = !!c.condition?.trim()
  const soSegue = todos
  return (
    <li
      className={cn(
        'flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card px-3 py-[var(--secao-pad)] transition-opacity',
        acesa && 'border-primary bg-primary/[0.06] ring-1 ring-primary',
        apagada && 'opacity-45',
      )}
    >
      <div className="flex items-start gap-2">
        <span
          className="mt-px flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-violet-500/10 px-1 font-mono text-[10.5px] font-bold text-violet-700 dark:bg-violet-400/10 dark:text-violet-300"
          aria-label={`${i + 1}º caminho`}
        >
          {i + 1}
        </span>
        <div className="min-w-0 flex-1">
          {temCond ? (
            <p className="break-words text-[length:var(--campo-fonte)] font-semibold leading-snug">
              {c.rotulo?.trim() || c.condition}
            </p>
          ) : (
            <p className="flex items-center gap-1 text-[length:var(--campo-fonte)] font-semibold leading-snug text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Falta escolher a condição
            </p>
          )}
          <p className="mt-0.5 break-words text-[11.5px] leading-snug text-muted-foreground">
            → {c.itens.length ? resumoItens(c.itens, t.nomeDe) : 'nenhuma etapa: segue adiante'}
            {c.fim.tipo !== 'segue' && <> · depois {textoFim(c.fim, t.nomeDe)}</>}
          </p>
        </div>
        {acesa && <span className="shrink-0 text-[11px] font-bold text-primary">✓ por aqui</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1 pl-7">
        {/* em "todos" um caminho com filtro só segue: o seletor só aparece para trocar um
            fim que não vale mais */}
        {(!soSegue || c.fim.tipo !== 'segue') && (
          <FimSelect
            fluxo={t.fluxo}
            escolhaId={bloco.id}
            caminhoId={c.id}
            fim={c.fim}
            nomeDe={t.nomeDe}
            onFluxo={t.onFluxo}
            soSegue={soSegue}
          />
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <EditarCondicao bloco={bloco} caminho={c} indice={i} />
          {ordemConta && (
            <>
              {/* no "primeiro que servir" a ORDEM decide: vence o primeiro verdadeiro */}
              <BotaoIcone
                title="Testar este caminho antes do anterior"
                disabled={i === 0}
                onClick={() => t.onFluxo((f) => moverCaminho(f, bloco.id, c.id, -1))}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </BotaoIcone>
              <BotaoIcone
                title="Testar este caminho depois do seguinte"
                disabled={i === bloco.caminhos.length - 1}
                onClick={() => t.onFluxo((f) => moverCaminho(f, bloco.id, c.id, 1))}
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </BotaoIcone>
            </>
          )}
          {bloco.caminhos.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                t.onRemoverCaminho(bloco.id, c.id)
              }}
              title="Remover este caminho e as etapas dele"
              aria-label={`Remover o ${i + 1}º caminho`}
              className={cn(
                ACAO_CARTAO,
                'text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
              )}
            >
              <Trash2 className="h-3 w-3" />
              Remover
            </button>
          )}
        </span>
      </div>
    </li>
  )
}

/** A escolha (e o inclusivo) na gaveta, no padrão das seções (gaveta-padrao). */
function PerguntasDaEscolha({ bloco }: { bloco: BlocoEscolha }) {
  const t = useTrilho()
  const todos = modoDaEscolha(bloco) === 'todos'
  const senao = bloco.casoContrario
  const senaoAntigo = temSenaoAntigo(bloco)
  const semCondicao = bloco.caminhos.filter((c) => !c.condition?.trim()).length
  const okPergunta = !!bloco.pergunta?.trim()
  const okCaminhos = semCondicao === 0 && !senaoAntigo
  return (
    <div className={CORPO_DA_GAVETA}>
      <PendenciasDoBloco id={bloco.id} />

      <Pergunta
        id="escolha-pergunta"
        titulo="Pergunta"
        ok={okPergunta}
        icone={<HelpCircle />}
        valor={bloco.pergunta}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="escolha-pergunta-campo" className={ROTULO}>
            Qual é a pergunta
          </label>
          <Input
            id="escolha-pergunta-campo"
            className={CAMPO}
            value={bloco.pergunta ?? ''}
            placeholder="Ex.: Quais pareceres são necessários?"
            onChange={(e) => {
              const pergunta = e.target.value
              t.onFluxo((f) => atualizarItem(f, bloco.id, { pergunta }))
            }}
          />
          <p className="text-[11px] leading-snug text-muted-foreground">
            Aparece no losango e ajuda quem lê o desenho a entender a decisão.
          </p>
        </div>
        <CampoEscolha
          rotulo="Quando mais de um caminho servir"
          valor={todos ? 'todos' : 'primeiro'}
          onMudar={(modo) =>
            t.onFluxo((f) => atualizarItem(f, bloco.id, { modo: modo as ModoEscolha }))
          }
          opcoes={[
            {
              v: 'primeiro',
              titulo: 'O primeiro que servir',
              descricao: 'Testa de cima para baixo e segue só pelo primeiro.',
            },
            {
              v: 'todos',
              titulo: 'Todos os que servirem',
              descricao: 'Os caminhos que servirem acontecem juntos.',
            },
          ]}
        />
      </Pergunta>

      <Pergunta
        id="escolha-caminhos"
        titulo="Caminhos"
        ok={okCaminhos}
        icone={<GitBranch />}
        valor={`${bloco.caminhos.length} caminho${bloco.caminhos.length === 1 ? '' : 's'}`}
        ajuda="Cada caminho tem uma condição. As etapas de cada um ficam no desenho."
      >
        <ul className="flex flex-col gap-2">
          {bloco.caminhos.map((c, i) => (
            <CartaoDoCaminho key={c.id} bloco={bloco} caminho={c} indice={i} />
          ))}
          {senaoAntigo && (
            /* "Se nenhum servir" foi EXCLUÍDO (PO, 04/10/2026). Um Senão desenhado antes não
               some em silêncio: fica marcado, com o conserto a um clique, e a ativação recusa. */
            <li
              role="status"
              className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-[var(--secao-pad)] text-xs leading-snug text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <p className="flex items-start gap-2">
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                <span>
                  <span className="font-semibold">Caso contrário (descontinuado)</span> →{' '}
                  {resumoItens(senao.itens, t.nomeDe)} · {textoFim(senao.fim, t.nomeDe)}. Quando
                  nenhum caminho servir, o processo agora para e avisa.
                </span>
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  const id = novoId('Caminho')
                  t.onFluxo((f) => senaoParaCaminho(f, bloco.id, id))
                }}
                className="inline-flex items-center gap-1 self-start rounded-md border border-amber-400/70 bg-card px-2 py-1 font-semibold text-foreground hover:bg-muted"
              >
                <CornerDownRight className="h-3 w-3" />
                Transformar em caminho com condição
              </button>
            </li>
          )}
        </ul>
        <BotaoAcrescentar
          onClick={() => {
            const id = novoId('Caminho')
            t.onFluxo((f) => adicionarCaminho(f, bloco.id, id))
          }}
        >
          <Plus className="h-3 w-3" />
          Caminho
        </BotaoAcrescentar>
        <TestarEscolha bloco={bloco} />
      </Pergunta>
    </div>
  )
}

/** O "ao mesmo tempo" na gaveta: o nome e as frentes, no padrão das seções (gaveta-padrao). */
function PerguntasDoParalelo({ bloco }: { bloco: BlocoParalelo }) {
  const t = useTrilho()
  return (
    <div className={CORPO_DA_GAVETA}>
      <PendenciasDoBloco id={bloco.id} />

      <Pergunta
        id="paralelo-nome"
        titulo="Identificação"
        ok
        icone={<Tag />}
        valor={bloco.nome?.trim() || 'Sem nome'}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="paralelo-nome-campo" className={ROTULO}>
            Nome (opcional)
          </label>
          <Input
            id="paralelo-nome-campo"
            className={CAMPO}
            value={bloco.nome ?? ''}
            placeholder="Ex.: Pareceres"
            onChange={(e) => {
              const nome = e.target.value
              t.onFluxo((f) => atualizarItem(f, bloco.id, { nome }))
            }}
          />
          <p className="text-[11px] leading-snug text-muted-foreground">Aparece no losango.</p>
        </div>
      </Pergunta>

      <Pergunta
        id="paralelo-frentes"
        titulo="Frentes"
        ok={bloco.caminhos.length >= 2}
        icone={<GitBranch />}
        valor={`${bloco.caminhos.length} frente${bloco.caminhos.length === 1 ? '' : 's'}`}
        ajuda="Cada frente anda sozinha. As etapas de cada uma ficam no desenho."
      >
        <ul className="flex flex-col gap-2">
          {bloco.caminhos.map((c, i) => {
            const primeira = c.itens[0]
            return (
              <li
                key={c.id}
                className="flex min-w-0 items-start gap-2 rounded-lg border bg-card px-3 py-[var(--secao-pad)]"
              >
                <span
                  className="mt-px flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-500/10 px-1 font-mono text-[10.5px] font-bold text-rose-700 dark:bg-rose-400/10 dark:text-rose-300"
                  aria-label={`Frente ${i + 1}`}
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-[length:var(--campo-fonte)] font-semibold leading-snug">
                    {primeira ? (
                      resumoItens([primeira], t.nomeDe)
                    ) : (
                      <span className="text-muted-foreground">Frente sem etapas</span>
                    )}
                  </p>
                  {c.itens.length > 1 && (
                    <p className="mt-0.5 break-words text-[11.5px] leading-snug text-muted-foreground">
                      → {resumoItens(c.itens.slice(1), t.nomeDe)}
                    </p>
                  )}
                </div>
                {bloco.caminhos.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      t.onRemoverCaminho(bloco.id, c.id)
                    }}
                    title="Remover esta frente e as etapas dela"
                    aria-label={`Remover a frente ${i + 1}`}
                    className={cn(
                      ACAO_CARTAO,
                      'shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
                    )}
                  >
                    <Trash2 className="h-3 w-3" />
                    Remover
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        <BotaoAcrescentar
          onClick={() => {
            const id = novoId('Caminho')
            t.onFluxo((f) => adicionarCaminho(f, bloco.id, id))
          }}
        >
          <Plus className="h-3 w-3" />
          Frente
        </BotaoAcrescentar>
      </Pergunta>
    </div>
  )
}

/** Como um caminho da escolha termina. "Voltar" só lista atividades que vêm ANTES da
 *  escolha e, dentro de um "ao mesmo tempo", só as da mesma frente — as outras travariam
 *  o motor. */
export function FimSelect({
  fluxo,
  escolhaId,
  caminhoId,
  fim,
  nomeDe,
  onFluxo,
  soSegue,
}: {
  fluxo: FluxoBlocos
  escolhaId: string
  caminhoId: string
  fim: FimCaminho
  nomeDe: (id: string) => string
  onFluxo: (fn: (f: FluxoBlocos) => FluxoBlocos) => void
  /** só "segue" é válido aqui; o valor atual (inválido) aparece para poder ser trocado */
  soSegue?: boolean
}) {
  const destinos = useMemo(() => destinosDeVolta(fluxo, escolhaId), [fluxo, escolhaId])
  const valor = fim.tipo === 'volta' ? `volta:${fim.alvoId}` : fim.tipo
  const alvoInvalido =
    fim.tipo === 'volta' && !destinos.some((d) => d.id === fim.alvoId) ? fim.alvoId : null
  const mudar = (v: string) => {
    const novo: FimCaminho =
      v === 'segue'
        ? { tipo: 'segue' }
        : v === 'encerra'
          ? { tipo: 'encerra' }
          : v === 'termina'
            ? { tipo: 'termina' }
            : { tipo: 'volta', alvoId: v.slice('volta:'.length) }
    onFluxo((f) => atualizarCaminho(f, caminhoId, { fim: novo }))
  }
  return (
    <Select value={valor} onValueChange={mudar}>
      <SelectTrigger
        className="h-7 w-[180px] text-[11px]"
        aria-label="Ao terminar este caminho"
        onClick={(e) => e.stopPropagation()}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="segue" className="text-xs">
          Ao terminar: segue
        </SelectItem>
        {/* a linha paralela nasce no desenho, de uma atividade sem seta: aqui só aparece para ser trocada */}
        {fim.tipo === 'termina' && (
          <SelectItem value="termina" className="text-xs">
            Ao terminar: esta linha acaba
          </SelectItem>
        )}
        <SelectItem value="encerra" disabled={soSegue} className="text-xs">
          Encerra o processo{soSegue ? ' (não vale aqui)' : ''}
        </SelectItem>
        {!soSegue &&
          destinos.map((d) => (
            <SelectItem key={d.id} value={`volta:${d.id}`} className="text-xs">
              Volta para: {nomeDe(d.id)}
            </SelectItem>
          ))}
        {alvoInvalido && (
          <SelectItem value={valor} className="text-xs">
            Volta para: {nomeDe(alvoInvalido)} (não vale mais)
          </SelectItem>
        )}
      </SelectContent>
    </Select>
  )
}

/* ─── A gaveta do bloco (desenho BPMN) ───────────────────────────────────────────
   Escolha e "ao mesmo tempo" selecionados abrem aqui, no padrão das seções (gaveta-padrao):
   chip do tipo, o resumo no cabeçalho, seções em sanfona e o rodapé. O que se muda
   vale AO VIVO no desenho; Cancelar, o X e o Esc voltam ao retrato da abertura (a página o
   guarda); Aplicar — ou clicar noutra coisa — mantém. As etapas dos caminhos ficam no desenho. */

/** O que a escolha ainda não responde: a pergunta e a condição de cada caminho. */
function respostasDaEscolha(bloco: BlocoEscolha) {
  const semCondicao = bloco.caminhos.filter((c) => !c.condition?.trim()).length
  const okPergunta = !!bloco.pergunta?.trim()
  const okCaminhos = semCondicao === 0 && !temSenaoAntigo(bloco)
  return {
    semCondicao,
    okPergunta,
    okCaminhos,
    pendentes: (okPergunta ? 0 : 1) + (okCaminhos ? 0 : 1),
  }
}

export function GavetaDoBloco({
  blocoId,
  anteriores,
  focarAoAbrir,
  onCancelar,
  onAplicar,
  ...props
}: BlocoProps & {
  blocoId: string
  /** nomes do que chega ao losango (a frase "Depois de …") */
  anteriores: string[]
  focarAoAbrir?: boolean
  onCancelar: () => void
  onAplicar: () => void
}): JSX.Element | null {
  const vazio = useMemo(() => new Map<string, ProblemaAtivacao[]>(), [])
  useEscCancela(onCancelar)
  const problemas = props.problemas ?? vazio
  const nomeDe = (id: string) => props.steps[id]?.stepName?.trim() || 'Atividade sem nome'
  const b = acharItem(props.fluxo, blocoId)
  if (!b || b.kind === 'atividade') return null
  const ctx = { ...props, problemas, nomeDe }
  if (b.kind === 'escolha') {
    const { pendentes, semCondicao, okPergunta, okCaminhos } = respostasDaEscolha(b)
    const faltam = [...(okPergunta ? [] : ['pergunta']), ...(okCaminhos ? [] : ['caminhos'])]
    return (
      <GavetaLateral
        rotulo="Escolha"
        rotuloTom={TOM_DO_TIPO.escolha}
        rotuloIcone={<GatewayGlyph kind="exclusive" className="h-3 w-3" />}
        titulo={b.pergunta?.trim() || 'Escolha sem pergunta'}
        rotuloFechar="Fechar sem aplicar"
        onFechar={onCancelar}
        focarAoAbrir={focarAoAbrir}
        resumo={
          <FraseDoResumo
            trechos={resumoDaEscolha({
              anteriores,
              pergunta: b.pergunta,
              modo: modoDaEscolha(b) === 'todos' ? 'todos' : 'primeiro',
              semCondicao,
            })}
          />
        }
        rodape={
          <RodapePadrao
            pendentes={pendentes}
            faltam={faltam}
            onCancelar={onCancelar}
            onAplicar={onAplicar}
            remover={{
              rotulo: 'Remover',
              nomeAcessivel: 'Remover a escolha e o que há dentro dela',
              aoRemover: () => props.onRemover(b.id),
            }}
          />
        }
      >
        <Ctx.Provider value={ctx}>
          <PerguntasDaEscolha bloco={b} />
        </Ctx.Provider>
      </GavetaLateral>
    )
  }
  return (
    <GavetaLateral
      rotulo="Ao mesmo tempo"
      rotuloTom={TOM_DO_TIPO.paralelo}
      rotuloIcone={<GatewayGlyph kind="parallel" className="h-3 w-3" />}
      titulo={b.nome?.trim() || 'Ao mesmo tempo sem nome'}
      rotuloFechar="Fechar sem aplicar"
      onFechar={onCancelar}
      focarAoAbrir={focarAoAbrir}
      resumo={<FraseDoResumo trechos={resumoDoParalelo(b.caminhos.length)} />}
      rodape={
        <RodapePadrao
          pendentes={b.caminhos.length >= 2 ? 0 : 1}
          faltam={['frentes']}
          onCancelar={onCancelar}
          onAplicar={onAplicar}
          remover={{
            rotulo: 'Remover',
            nomeAcessivel: 'Remover o bloco e o que há dentro dele',
            aoRemover: () => props.onRemover(b.id),
          }}
        />
      }
    >
      <Ctx.Provider value={ctx}>
        <PerguntasDoParalelo bloco={b} />
      </Ctx.Provider>
    </GavetaLateral>
  )
}
