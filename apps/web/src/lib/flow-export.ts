/* ─── Exportação do desenho do workflow (Storyboard) ───────────────────────────
   Gera um DOCUMENTO com a identidade Nxt (símbolo + wordmark, título, tipo, data)
   e o desenho do fluxo, coerente com o TEMA (claro/escuro) do usuário.

   Plano B (à prova de extensão): o desenho é RASTERIZADO DIRETO num <canvas> 2D a
   partir do MODELO do grafo (nós + arestas já posicionados pelo layout) — SEM
   html-to-image. Isso elimina a dependência que travava intermitentemente no Chrome
   (extensão cently interferindo no carregamento interno de imagem da lib).
   Saída: JPG (toDataURL) ou PDF (jspdf, import dinâmico). CSP já cobre data:/blob:. */

import { comAlfa, corDoTema } from './cor-do-tema'
import { titleLineCount, LABEL_W, LANE_HEADER_W } from './flow-layout'
import { pontoDoRotuloNaPolilinha } from './desenho-bpmn'

export type FlowExportFormat = 'jpg' | 'pdf'

export type ExportNodeType =
  | 'start'
  | 'end'
  | 'userTask'
  | 'serviceTask'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'inclusiveGateway'
export interface ExportNode {
  id: string
  type: ExportNodeType
  x: number
  y: number
  w: number
  h: number
  name: string
  typeLabel?: string
  meta?: string[]
  isFork?: boolean
}
/** Âncoras + NORMAIS de saída/entrada (mesma geometria da tela: `edgeGeometry`), para o
 *  export desenhar a MESMA curva. `backward` = a curva ARQUEIA POR BAIXO — laço de
 *  retorno ou desvio de uma seta que passaria por trás de outro quadro. */
export interface ExportEdge {
  ax: number
  ay: number
  bx: number
  by: number
  adx: number
  ady: number
  bdx: number
  bdy: number
  backward?: boolean
  variant: 'exclusive' | 'parallel' | 'normal'
  label?: string
  /** Traçado em cantos retos (desenho BPMN), da alça de saída à de chegada. Presente, ele
   *  é a seta — as âncoras ficam só para a ponta; ausente, vale a curva das âncoras. */
  pontos?: Array<{ x: number; y: number }>
}
/** Banda de raia (swimlane), já posicionada pelo layout. */
export interface ExportLane {
  key: string
  label: string
  y: number
  h: number
}
export interface ExportModel {
  width: number
  height: number
  nodes: ExportNode[]
  edges: ExportEdge[]
  lanes?: ExportLane[]
}

const KIND_LABEL: Record<string, string> = {
  CONTRATO: 'Contrato',
  ADITIVO: 'Aditivo',
  PARCEIRO: 'Parceiro',
}
/* Logo e eventos seguem o TEMA (lidos na hora da exportação). No Nxt: #0C1410 / #18C07A / #C6F24E. */
const brand = () => ({
  tile: corDoTema('--forest', '#0C1410'),
  bar: corDoTema('--e-18C07A', '#18C07A'),
  chevron: corDoTema('--spark', '#C6F24E'),
})
// Cores fixas (Tailwind) — independem do tema, iguais às do editor.
const SKY = { bar: '#0ea5e9', chip: 'rgba(14,165,233,0.16)', text: '#0ea5e9' }
const AMBER = { bar: '#f59e0b', chip: 'rgba(245,158,11,0.16)', text: '#f59e0b' }
const emerald = () => {
  const c = corDoTema('--emerald-500', '#10b981')
  return { fill: comAlfa(c, 0.12), stroke: comAlfa(c, 0.35), text: c }
}
const VIOLET = {
  fill: 'rgba(124,58,237,0.12)',
  stroke: 'rgba(124,58,237,0.45)',
  text: '#8b5cf6',
  edge: '#7c3aed',
}
const ROSE = {
  fill: 'rgba(225,29,104,0.12)',
  stroke: 'rgba(225,29,104,0.45)',
  text: '#f43f5e',
  edge: '#e11d68',
}

const PAD = 44,
  SCALE = 2

/* ─── util ─────────────────────────────────────────────────────────────────── */

function fileSlug(name: string): string {
  const s = (name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
  return s || 'workflow'
}
function token(name: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return raw ? `hsl(${raw})` : fallback
}
/** Aplica opacidade a um token (`hsl(H S% L%)`) ou ao hex de fallback. */
function withAlpha(color: string, a: number): string {
  const hsl = color.match(/^hsl\(([^)]+)\)$/)
  if (hsl) return `hsl(${hsl[1]} / ${a})`
  const hex = color.match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
  }
  return color
}
function fontFamilies(): { sans: string; mono: string } {
  const sans = getComputedStyle(document.body).fontFamily || 'Manrope, sans-serif'
  const probe = document.createElement('span')
  probe.style.fontFamily = 'var(--font-mono)'
  document.body.appendChild(probe)
  const mono = getComputedStyle(probe).fontFamily || 'monospace'
  probe.remove()
  return { sans, mono }
}
function triggerDownload(dataUrl: string, filename: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t + '…'
}
/** Quebra `text` em até `maxLines` linhas dentro de `maxW`; devolve nº de linhas usadas. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur)
      cur = w
      if (lines.length === maxLines) break
    } else cur = test
  }
  if (lines.length < maxLines && cur) lines.push(cur)
  if (lines.length === maxLines)
    lines[maxLines - 1] = ellipsize(
      ctx,
      lines[maxLines - 1] + (cur && !lines.includes(cur) ? '…' : ''),
      maxW,
    )
  lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineH))
  return lines.length
}

/* ─── símbolo da marca ─────────────────────────────────────────────────────── */

function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const k = size / 120
  ctx.save()
  ctx.translate(x, y)
  const BRAND = brand()
  ctx.fillStyle = BRAND.tile
  roundRect(ctx, 0, 0, size, size, 28 * k)
  ctx.fill()
  ctx.fillStyle = BRAND.bar
  ctx.fillRect(37 * k, 36 * k, 10 * k, 48 * k)
  ctx.strokeStyle = BRAND.chevron
  ctx.lineWidth = 10 * k
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(58 * k, 38 * k)
  ctx.lineTo(84 * k, 60 * k)
  ctx.lineTo(58 * k, 82 * k)
  ctx.stroke()
  ctx.restore()
}

/* ─── desenho do fluxo (nós + arestas) ─────────────────────────────────────── */

/** Curva cúbica idêntica à da tela (`edgeBezier`): sai e entra perpendicular ao lado. */
function edgePath(ctx: CanvasRenderingContext2D, e: ExportEdge, offX: number, offY: number) {
  if (e.pontos?.length) {
    ctx.beginPath()
    e.pontos.forEach((p, i) =>
      i ? ctx.lineTo(offX + p.x, offY + p.y) : ctx.moveTo(offX + p.x, offY + p.y),
    )
    return
  }
  const ax = offX + e.ax,
    ay = offY + e.ay,
    bx = offX + e.bx,
    by = offY + e.by
  const k = Math.max(28, Math.hypot(e.bx - e.ax, e.by - e.ay) * 0.4)
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.bezierCurveTo(ax + e.adx * k, ay + e.ady * k, bx + e.bdx * k, by + e.bdy * k, bx, by)
}
/** Seta na ponta, ORIENTADA pela direção de chegada (−bDir) — senão aponta sempre p/ a
 *  direita e fica torta nas âncoras por cima/baixo (laço de retorno, junções). */
function arrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  color: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.atan2(dy, dx))
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(-8, -4.5)
  ctx.lineTo(-8, 4.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

interface Theme {
  bg: string
  fg: string
  muted: string
  primary: string
  border: string
  card: string
  sans: string
  mono: string
}

/** RAIAS — bandas atrás de tudo, com o papel na coluna da esquerda. Mesmas medidas da
 *  tela (vêm prontas do layout), senão o arquivo sai diferente do que o usuário desenhou. */
function drawLanes(
  ctx: CanvasRenderingContext2D,
  model: ExportModel,
  C: Theme,
  offX: number,
  offY: number,
) {
  const lanes = model.lanes
  if (!lanes?.length) return
  const total = LANE_HEADER_W + model.width // coluna do rótulo + desenho
  for (let i = 0; i < lanes.length; i++) {
    const b = lanes[i]
    const y = offY + b.y
    if (i % 2 === 1) {
      ctx.fillStyle = withAlpha(C.fg, 0.045)
      ctx.fillRect(offX, y, total, b.h)
    }
    ctx.fillStyle = withAlpha(C.fg, 0.075)
    ctx.fillRect(offX, y, LANE_HEADER_W, b.h)
    ctx.strokeStyle = withAlpha(C.fg, 0.16)
    ctx.lineWidth = 1
    if (i > 0) {
      ctx.beginPath()
      ctx.moveTo(offX, y)
      ctx.lineTo(offX + total, y)
      ctx.stroke()
    }
    ctx.strokeStyle = withAlpha(C.fg, 0.22)
    ctx.beginPath()
    ctx.moveTo(offX + LANE_HEADER_W, y)
    ctx.lineTo(offX + LANE_HEADER_W, y + b.h)
    ctx.stroke()
    // o nome NÃO é truncado: quebra em até 3 linhas dentro da coluna
    ctx.fillStyle = C.fg
    ctx.font = `600 11px ${C.sans}`
    ctx.textAlign = 'center'
    const linhas = quebrar(ctx, b.label, LANE_HEADER_W - 14, 3)
    ctx.textBaseline = 'middle'
    linhas.forEach((ln, k) =>
      ctx.fillText(ln, offX + LANE_HEADER_W / 2, y + b.h / 2 + (k - (linhas.length - 1) / 2) * 13),
    )
  }
  // contorno do "pool"
  const last = lanes[lanes.length - 1]
  ctx.strokeStyle = withAlpha(C.fg, 0.22)
  ctx.lineWidth = 1
  ctx.strokeRect(offX, offY + lanes[0].y, total, last.y + last.h - lanes[0].y)
}

/** Quebra em palavras, permitindo corte em "/" — nome de papel costuma ser composto
 *  ("Executor contratual/administrativo/jurídico") e sem isso vira uma palavra só. */
function quebrar(
  ctx: CanvasRenderingContext2D,
  texto: string,
  maxW: number,
  maxLinhas: number,
): string[] {
  const pedacos = texto.split(/(?<=\/)|\s+/).filter(Boolean)
  const linhas: string[] = []
  let cur = ''
  for (const p of pedacos) {
    const teste = cur ? (cur.endsWith('/') ? cur + p : `${cur} ${p}`) : p
    if (ctx.measureText(teste).width > maxW && cur) {
      linhas.push(cur)
      cur = p
    } else cur = teste
    if (linhas.length === maxLinhas) break
  }
  if (cur && linhas.length < maxLinhas) linhas.push(cur)
  return linhas.length ? linhas : [texto]
}

/** No ARQUIVO a coluna dos rótulos é desenhada junto do diagrama (não há rolagem nem
 *  zoom para justificar uma faixa fixa). Como o layout deixou de reservar esse espaço —
 *  na tela a coluna é chrome, não desenho —, o exportador desloca o diagrama para a
 *  direita e abre a coluna aqui. */
export const laneGutter = (model: ExportModel) => (model.lanes?.length ? LANE_HEADER_W : 0)

function drawDiagram(
  ctx: CanvasRenderingContext2D,
  model: ExportModel,
  C: Theme,
  offX: number,
  offY: number,
) {
  drawLanes(ctx, model, C, offX, offY)
  offX += laneGutter(model)
  // arestas (atrás dos nós)
  for (const e of model.edges) {
    // ⚠️ a aresta NORMAL não pode usar `--border`: some no fundo claro (mesmo motivo pelo
    // qual a tela já usa `--muted-foreground/0.5`). Sem isto, Início→atividade e
    // atividade→Fim saem INVISÍVEIS no arquivo exportado.
    const color =
      e.variant === 'exclusive'
        ? VIOLET.edge
        : e.variant === 'parallel'
          ? ROSE.edge
          : withAlpha(C.muted, 0.5)
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    edgePath(ctx, e, offX, offY)
    ctx.stroke()
    arrowHead(ctx, offX + e.bx, offY + e.by, -e.bdx, -e.bdy, color)
  }
  // nós
  for (const n of model.nodes) {
    const x = offX + n.x,
      y = offY + n.y,
      w = n.w,
      h = n.h
    if (n.type === 'start' || n.type === 'end') drawEvent(ctx, n, x, y, w, h, C)
    else if (
      n.type === 'exclusiveGateway' ||
      n.type === 'parallelGateway' ||
      n.type === 'inclusiveGateway'
    )
      drawGateway(ctx, n, x, y, w, h, C)
    else drawCard(ctx, n, x, y, w, h, C)
  }
  // rótulos das setas POR CIMA das formas, como na tela (antes eles sumiam atrás de um cartão)
  for (const e of model.edges) {
    if (!e.label) continue
    const k = Math.max(28, Math.hypot(e.bx - e.ax, e.by - e.ay) * 0.4)
    // no traçado reto, a pílula vai onde a tela a põe (logo depois da 1ª dobra)
    const perto = e.pontos ? pontoDoRotuloNaPolilinha(e.pontos) : null
    const mx = offX + (perto ? perto.x : (e.ax + e.bx) / 2)
    const my =
      offY + (perto ? perto.y : e.backward ? (e.ay + e.by) / 2 + 0.75 * k : (e.ay + e.by) / 2 - 16)
    ctx.font = `600 10px ${C.sans}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tw = ctx.measureText(e.label).width
    ctx.fillStyle = C.card
    roundRect(ctx, mx - tw / 2 - 6, my - 9, tw + 12, 18, 9)
    ctx.fill()
    ctx.strokeStyle = C.border
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = C.muted
    ctx.fillText(e.label, mx, my)
  }
}

/** Nome do evento/gateway EMBAIXO da forma, como no BPMN (a forma não comporta texto). */
function drawNodeLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  top: number,
  C: Theme,
) {
  if (!text) return
  ctx.fillStyle = C.fg
  ctx.font = `600 11px ${C.sans}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  wrapText(ctx, text, cx, top, LABEL_W, 13, 2)
}

/** BPMN: início = anel FINO, fim = anel GROSSO (mesmo diâmetro externo). */
function drawEvent(
  ctx: CanvasRenderingContext2D,
  n: ExportNode,
  x: number,
  y: number,
  w: number,
  h: number,
  C: Theme,
) {
  const cx = x + w / 2,
    cy = y + h / 2
  const sw = n.type === 'start' ? 2 : 4.5
  ctx.beginPath()
  ctx.arc(cx, cy, w / 2 - sw / 2, 0, Math.PI * 2)
  const EMERALD = emerald()
  ctx.fillStyle = EMERALD.fill
  ctx.fill()
  ctx.strokeStyle = EMERALD.text
  ctx.lineWidth = sw
  ctx.stroke()
  drawNodeLabel(ctx, n.name, cx, y + h + 4, C)
}

/** BPMN: losango com "X" = exclusivo (ou/ou); com "+" = paralelo (e/e). Fork e junção
 *  têm a MESMA forma — o que muda é só o rótulo (a junção não tem). */
function drawGateway(
  ctx: CanvasRenderingContext2D,
  n: ExportNode,
  x: number,
  y: number,
  w: number,
  h: number,
  C: Theme,
) {
  const pal = n.type === 'exclusiveGateway' || n.type === 'inclusiveGateway' ? VIOLET : ROSE
  const cx = x + w / 2,
    cy = y + h / 2,
    r = w / 2 - 1
  ctx.beginPath()
  ctx.moveTo(cx, cy - r)
  ctx.lineTo(cx + r, cy)
  ctx.lineTo(cx, cy + r)
  ctx.lineTo(cx - r, cy)
  ctx.closePath()
  ctx.fillStyle = pal.fill
  ctx.fill()
  ctx.strokeStyle = pal.text
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.stroke()
  const m = 9.5
  ctx.strokeStyle = pal.text
  ctx.lineWidth = 3.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  if (n.type === 'exclusiveGateway' || n.type === 'inclusiveGateway') {
    ctx.moveTo(cx - m, cy - m)
    ctx.lineTo(cx + m, cy + m)
    ctx.moveTo(cx + m, cy - m)
    ctx.lineTo(cx - m, cy + m)
  } else {
    ctx.moveTo(cx, cy - m * 1.35)
    ctx.lineTo(cx, cy + m * 1.35)
    ctx.moveTo(cx - m * 1.35, cy)
    ctx.lineTo(cx + m * 1.35, cy)
  }
  ctx.stroke()
  drawNodeLabel(ctx, n.name, cx, y + h + 4, C)
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  n: ExportNode,
  x: number,
  y: number,
  w: number,
  h: number,
  C: Theme,
) {
  const pal = n.type === 'serviceTask' ? AMBER : SKY
  // sombra + fundo
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.14)'
  ctx.shadowBlur = 9
  ctx.shadowOffsetY = 2
  roundRect(ctx, x, y, w, h, 12)
  ctx.fillStyle = C.card
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = C.border
  ctx.lineWidth = 1
  roundRect(ctx, x, y, w, h, 12)
  ctx.stroke()
  // faixa de acento no topo (recortada ao cantos)
  ctx.save()
  roundRect(ctx, x, y, w, h, 12)
  ctx.clip()
  ctx.fillStyle = pal.bar
  ctx.fillRect(x, y, w, 4)
  ctx.restore()
  const px = x + 12,
    top = y + 4 + 11
  // chip do ícone + rótulo do tipo
  ctx.fillStyle = pal.chip
  roundRect(ctx, px, top, 18, 18, 5)
  ctx.fill()
  ctx.fillStyle = pal.bar
  roundRect(ctx, px + 5, top + 5, 8, 8, 2.5)
  ctx.fill()
  ctx.fillStyle = C.muted
  ctx.font = `600 9px ${C.sans}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText((n.typeLabel ?? '').toUpperCase(), px + 24, top + 9)
  // título (nº de linhas dinâmico, casa com a altura do card)
  ctx.fillStyle = C.fg
  ctx.font = `700 13px ${C.sans}`
  ctx.textBaseline = 'top'
  wrapText(ctx, n.name, px, top + 24, w - 24, 16, titleLineCount(n.name))
  // meta (rodapé do card)
  const meta = n.meta ?? []
  if (meta.length) {
    ctx.font = `11px ${C.sans}`
    ctx.fillStyle = C.muted
    ctx.textBaseline = 'alphabetic'
    let my = y + h - 10 - (meta.length - 1) * 14
    for (const line of meta) {
      ctx.fillText(ellipsize(ctx, line, w - 24), px, my)
      my += 14
    }
  }
}

/* ─── export ───────────────────────────────────────────────────────────────── */

export async function exportFlow(
  model: ExportModel,
  { format, name, kind }: { format: FlowExportFormat; name: string; kind?: string | null },
): Promise<void> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      /* segue */
    }
  }

  const C: Theme = {
    bg: token('--background', '#ffffff'),
    fg: token('--foreground', '#0c1410'),
    muted: token('--muted-foreground', '#64748b'),
    primary: token('--primary', '#18c07a'),
    border: token('--border', '#e2e8f0'),
    card: token('--card', '#ffffff'),
    ...fontFamilies(),
  }
  const { sans, mono } = C

  // layout do documento (CSS px)
  // a coluna dos rótulos entra na largura do documento (na tela ela é chrome, aqui é desenho)
  const contentW = Math.max(model.width + laneGutter(model), 600)
  const docW = contentW + PAD * 2
  const yTitle = PAD + 64,
    ySub = PAD + 84,
    yDivider = PAD + 100,
    yDiagram = PAD + 126
  const yFootLine = yDiagram + model.height + 24,
    yFootText = yFootLine + 18
  const docH = yFootText + 8 + PAD

  const cv = document.createElement('canvas')
  cv.width = Math.round(docW * SCALE)
  cv.height = Math.round(docH * SCALE)
  const ctx = cv.getContext('2d')!
  ctx.scale(SCALE, SCALE)

  // fundo do tema
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, docW, docH)

  // cabeçalho
  drawMark(ctx, PAD, PAD, 34)
  const wmBaseline = PAD + 24
  let wx = PAD + 44
  ctx.font = `800 19px ${sans}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = C.fg
  ctx.fillText('N', wx, wmBaseline)
  wx += ctx.measureText('N').width
  ctx.fillStyle = C.primary
  ctx.fillText('x', wx, wmBaseline)
  wx += ctx.measureText('x').width
  ctx.fillStyle = C.fg
  ctx.fillText('t', wx, wmBaseline)

  ctx.textAlign = 'right'
  ctx.fillStyle = C.muted
  ctx.font = `10px ${mono}`
  if ('letterSpacing' in ctx)
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.2px'
  ctx.fillText('EXPORTADO EM', docW - PAD, PAD + 12)
  if ('letterSpacing' in ctx)
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px'
  ctx.fillStyle = C.fg
  ctx.font = `13px ${mono}`
  ctx.fillText(
    new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    docW - PAD,
    PAD + 30,
  )

  ctx.textAlign = 'left'
  ctx.fillStyle = C.fg
  ctx.font = `800 25px ${sans}`
  ctx.fillText(
    ellipsize(ctx, (name || '').trim() || 'Workflow sem nome', docW - PAD * 2 - 140),
    PAD,
    yTitle,
  )
  ctx.fillStyle = C.muted
  ctx.font = `600 12.5px ${sans}`
  const kindLabel = kind && KIND_LABEL[kind] ? KIND_LABEL[kind] : null
  ctx.fillText(kindLabel ? `${kindLabel} · Fluxo de trabalho` : 'Fluxo de trabalho', PAD, ySub)

  ctx.strokeStyle = C.primary
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(PAD, yDivider)
  ctx.lineTo(docW - PAD, yDivider)
  ctx.stroke()

  // desenho do fluxo (centralizado)
  drawDiagram(ctx, model, C, PAD + (contentW - model.width - laneGutter(model)) / 2, yDiagram)

  // rodapé
  ctx.strokeStyle = C.border
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(PAD, yFootLine)
  ctx.lineTo(docW - PAD, yFootLine)
  ctx.stroke()
  ctx.fillStyle = C.muted
  ctx.font = `10.5px ${mono}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillText('Nxt · Soluções inteligentes que evoluem com você', PAD, yFootText)
  ctx.textAlign = 'right'
  ctx.fillText('Documento gerado automaticamente', docW - PAD, yFootText)

  // saída
  const slug = fileSlug(name)
  const jpg = cv.toDataURL('image/jpeg', 0.95)
  if (format === 'jpg') {
    triggerDownload(jpg, `${slug}.jpg`)
    return
  }
  const { jsPDF } = await import('jspdf')
  const orientation = docW >= docH ? 'landscape' : 'portrait'
  const pdf = new jsPDF({ orientation, unit: 'px', format: [docW, docH], hotfixes: ['px_scaling'] })
  pdf.addImage(jpg, 'JPEG', 0, 0, docW, docH, undefined, 'FAST')
  pdf.save(`${slug}.pdf`)
}
