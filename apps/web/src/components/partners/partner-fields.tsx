'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { Plus, Trash2, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCampoLigado } from '@/components/forms/campo'
import { apiJson, apiFetch } from '@/lib/http'
import { FloatingMenu } from '@/components/ui/floating-menu'
import { isValidCPF, isValidCNPJ } from '@nxt/contracts-core'
import { useLookupTable } from '@/hooks/use-lookup-table'
import {
  useNaturezaJuridica,
  useCatalogInactive,
  CNAE_INATIVOS_KEY,
  type CatalogEntry,
} from '@/hooks/use-catalogs'
import { PAISES, PAISES_SEED, PAISES_STORAGE_KEY } from '@/lib/paises'
import type { CustomField } from '@/hooks/use-partner-fields'

/* ─── tipos ───────────────────────────────────────────────── */

export type PartnerCategory = 'PJ_BR' | 'PJ_EST' | 'PF_BR' | 'PF_EST'

export interface PCon {
  id: string
  email: string
  nome: string
  telefone: string
  celular: string
  cargo: string
  website: string
}
export interface PEnd {
  id: string
  cep: string
  estado: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  address1: string
  address2: string
  pais_endereco: string
}
export interface PBan {
  id: string
  banco: string
  tipo_conta: string
  agencia: string
  conta: string
  pix: string
}
export interface PSoc {
  id: string
  nome: string
  documento: string
  participacao: string
  cargo: string
}

export interface PartnerFormValues {
  category: PartnerCategory
  documento: string
  razaoSocial: string
  nomeFantasia: string
  ie: string
  im: string
  rg: string
  orgaoExpedidor: string
  dataNascimento: string
  dataAbertura: string
  naturezaJuridica: string
  cnaePrincipal: string
  cnaesSecundarios: string[]
  paisOrigem: string
  contatos: PCon[]
  enderecos: PEnd[]
  bancos: PBan[]
  socios: PSoc[]
}

let _seq = 0
const uid = (p: string) => `${p}_${Date.now()}_${++_seq}`

export const newPCon = (nome = ''): PCon => ({
  id: uid('c'),
  email: '',
  nome,
  telefone: '',
  celular: '',
  cargo: '',
  website: '',
})
export const newPEnd = (cidade = '', estado = ''): PEnd => ({
  id: uid('e'),
  cep: '',
  estado,
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade,
  address1: '',
  address2: '',
  pais_endereco: '',
})
export const newPBan = (): PBan => ({
  id: uid('b'),
  banco: '',
  tipo_conta: '',
  agencia: '',
  conta: '',
  pix: '',
})
export const newPSoc = (): PSoc => ({
  id: uid('s'),
  nome: '',
  documento: '',
  participacao: '',
  cargo: '',
})

/** Converte "50", "50,00", "50.00 %" -> número; string vazia -> null; inválido -> NaN. */
const parsePart = (s: string): number | null => {
  const t = (s ?? '').replace('%', '').replace(/\s/g, '').replace(',', '.').trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

/**
 * Regra de negócio do quadro de sócios: se AO MENOS UM sócio tiver o campo
 * Participação preenchido, a soma das participações de todos deve ser exatamente 100%.
 * Retorna a mensagem de erro, ou `null` quando válido (inclusive quando nenhuma
 * participação foi informada). Usado ao salvar e ao ativar o parceiro.
 */
export function validateSociosParticipacao(socios: PSoc[]): string | null {
  const parsed = socios.map((s) => parsePart(s.participacao))
  if (!parsed.some((n) => n !== null)) return null // nenhuma participação preenchida
  if (parsed.some((n) => Number.isNaN(n)))
    return 'Há sócio com o campo Participação inválido. Use apenas números (ex.: 50 ou 50,00).'
  const soma = parsed.reduce<number>((acc, n) => acc + (n ?? 0), 0)
  if (Math.abs(soma - 100) > 0.01) {
    const fmt = soma.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return `A soma das participações dos sócios deve ser 100%. Soma atual: ${fmt}%.`
  }
  return null
}

export function emptyPartnerForm(category: PartnerCategory = 'PJ_BR'): PartnerFormValues {
  return {
    category,
    documento: '',
    razaoSocial: '',
    nomeFantasia: '',
    ie: '',
    im: '',
    rg: '',
    orgaoExpedidor: '',
    dataNascimento: '',
    dataAbertura: '',
    naturezaJuridica: '',
    cnaePrincipal: '',
    cnaesSecundarios: [],
    paisOrigem: category === 'PF_BR' ? 'Brasil' : '',
    contatos: [newPCon()],
    enderecos: [newPEnd()],
    bancos: [newPBan()],
    socios: [],
  }
}

/* ─── constantes ──────────────────────────────────────────── */

export const CATEGORIES: { value: PartnerCategory; label: string }[] = [
  { value: 'PJ_BR', label: 'PJ Brasileira' },
  { value: 'PJ_EST', label: 'PJ Estrangeira' },
  { value: 'PF_BR', label: 'PF Brasileira' },
  { value: 'PF_EST', label: 'PF Estrangeira' },
]

export const UF = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
]

export const TIPOS_CONTA = [
  { value: 'corrente', label: 'Conta Corrente' },
  { value: 'poupanca', label: 'Conta Poupança' },
  { value: 'pagamento', label: 'Conta de Pagamento' },
]

export const BRAZIL_BANKS = [
  '001 — Banco do Brasil',
  '003 — Banco da Amazônia',
  '004 — BNB',
  '033 — Santander',
  '041 — Banrisul',
  '047 — Banese',
  '070 — BRB',
  '077 — Banco Inter',
  '084 — Uniprime Norte do Paraná',
  '085 — Ailos',
  '097 — Credisis',
  '099 — Uniprime Central',
  '104 — Caixa Econômica Federal',
  '121 — Agibank',
  '133 — Cresol',
  '136 — Unicred',
  '197 — Stone Pagamentos',
  '208 — BTG Pactual',
  '212 — Banco Original',
  '218 — BS2',
  '224 — Banco Fibra',
  '237 — Bradesco',
  '246 — ABC Brasil',
  '260 — Nu Pagamentos (Nubank)',
  '290 — PagSeguro',
  '318 — Banco BMG',
  '323 — Mercado Pago',
  '336 — C6 Bank',
  '341 — Itaú Unibanco',
  '348 — XP Investimentos',
  '364 — Efí (Gerencianet)',
  '380 — PicPay',
  '389 — Banco Mercantil do Brasil',
  '403 — Cora',
  '422 — Banco Safra',
  '456 — Banco MUFG Brasil',
  '477 — Citibank',
  '487 — Deutsche Bank',
  '488 — JPMorgan Chase',
  '492 — ING Bank',
  '505 — Credit Suisse',
  '611 — Banco Paulista',
  '623 — Banco Pan',
  '633 — Banco Rendimento',
  '634 — Banco Triângulo',
  '637 — Banco Sofisa',
  '643 — Banco Pine',
  '655 — Votorantim',
  '707 — Banco Daycoval',
  '739 — Banco Cetelem',
  '748 — Sicredi',
  '752 — BNP Paribas Brasil',
  '756 — Sicoob',
]

/* ─── máscaras ────────────────────────────────────────────── */

export function maskCNPJ(v: string): string {
  const d = v
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 14)
  if (d.length <= 2) return d
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
}
export function maskCPF(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11)
  if (d.length <= 3) return d
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}
export function maskTelefone(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 10)
  if (!d.length) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
}
export function maskCelular(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11)
  if (!d.length) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}
export function maskCEP(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8)
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`
}
/** Formata telefone da Receita (fixo 10 díg ou celular 11 díg). */
export function maskFone(v: string): string {
  return v.replace(/\D/g, '').length > 10 ? maskCelular(v) : maskTelefone(v)
}

/* ─── controlador de estado (usado pelas duas telas) ─────── */

export function usePartnerForm(initial: PartnerFormValues) {
  const [values, setValues] = useState<PartnerFormValues>(initial)

  const set = useCallback(
    <K extends keyof PartnerFormValues>(k: K, v: PartnerFormValues[K]) =>
      setValues((p) => ({ ...p, [k]: v })),
    [],
  )

  /* trocar categoria reseta documento e país de origem (default Brasil p/ PF nacional) */
  const setCategory = useCallback(
    (category: PartnerCategory) =>
      setValues((p) => ({
        ...p,
        category,
        documento: '',
        paisOrigem: category === 'PF_BR' ? 'Brasil' : '',
      })),
    [],
  )

  const addCon = useCallback(
    () => setValues((p) => ({ ...p, contatos: [...p.contatos, newPCon()] })),
    [],
  )
  const remCon = useCallback(
    (id: string) => setValues((p) => ({ ...p, contatos: p.contatos.filter((x) => x.id !== id) })),
    [],
  )
  const updCon = useCallback(
    (id: string, k: keyof Omit<PCon, 'id'>, v: string) =>
      setValues((p) => ({
        ...p,
        contatos: p.contatos.map((x) => (x.id !== id ? x : { ...x, [k]: v })),
      })),
    [],
  )

  const addEnd = useCallback(
    () => setValues((p) => ({ ...p, enderecos: [...p.enderecos, newPEnd()] })),
    [],
  )
  const remEnd = useCallback(
    (id: string) => setValues((p) => ({ ...p, enderecos: p.enderecos.filter((x) => x.id !== id) })),
    [],
  )
  const updEnd = useCallback(
    (id: string, k: keyof Omit<PEnd, 'id'>, v: string) =>
      setValues((p) => ({
        ...p,
        enderecos: p.enderecos.map((x) => (x.id !== id ? x : { ...x, [k]: v })),
      })),
    [],
  )
  const patchEnd = useCallback(
    (id: string, patch: Partial<Omit<PEnd, 'id'>>) =>
      setValues((p) => ({
        ...p,
        enderecos: p.enderecos.map((x) => (x.id !== id ? x : { ...x, ...patch })),
      })),
    [],
  )

  const addBan = useCallback(
    () => setValues((p) => ({ ...p, bancos: [...p.bancos, newPBan()] })),
    [],
  )
  const remBan = useCallback(
    (id: string) => setValues((p) => ({ ...p, bancos: p.bancos.filter((x) => x.id !== id) })),
    [],
  )
  const updBan = useCallback(
    (id: string, k: keyof Omit<PBan, 'id'>, v: string) =>
      setValues((p) => ({
        ...p,
        bancos: p.bancos.map((x) => (x.id !== id ? x : { ...x, [k]: v })),
      })),
    [],
  )

  const addSoc = useCallback(
    () => setValues((p) => ({ ...p, socios: [...p.socios, newPSoc()] })),
    [],
  )
  const remSoc = useCallback(
    (id: string) => setValues((p) => ({ ...p, socios: p.socios.filter((x) => x.id !== id) })),
    [],
  )
  const updSoc = useCallback(
    (id: string, k: keyof Omit<PSoc, 'id'>, v: string) =>
      setValues((p) => ({
        ...p,
        socios: p.socios.map((x) => (x.id !== id ? x : { ...x, [k]: v })),
      })),
    [],
  )

  return {
    values,
    set,
    setValues,
    setCategory,
    addCon,
    remCon,
    updCon,
    addEnd,
    remEnd,
    updEnd,
    patchEnd,
    addBan,
    remBan,
    updBan,
    addSoc,
    remSoc,
    updSoc,
  }
}
export type PartnerForm = ReturnType<typeof usePartnerForm>

import { secaoTotalmenteTravada } from '@/lib/screen-locks'
import { linhaTemValorTravado } from '@nxt/screens-core'

/* ─── visibilidade: callback que decide se um campo nativo aparece ─── */
export type VisFn = (key: string) => boolean
const always: VisFn = () => true
const never: VisFn = () => false

/* ─── estilos + primitivos controlados (com modo leitura) ── */

const inputCls =
  'flex h-[var(--campo-altura)] w-full rounded-md border border-input bg-background px-3 text-[length:var(--campo-fonte)] shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors'
const readCls =
  'flex min-h-[var(--leitura-altura)] w-full items-center bg-transparent px-0 text-[length:var(--leitura-fonte)] font-medium text-foreground'

export function Field({
  label,
  required,
  span2,
  hint,
  children,
}: {
  label: string
  required?: boolean
  span2?: boolean
  hint?: string
  children: React.ReactNode
}) {
  const { ref, campoId, rotuloId, invalido } = useCampoLigado(label)
  return (
    <div
      ref={ref}
      data-invalido={invalido ? 'true' : undefined}
      className={cn('space-y-0.5', span2 && 'col-span-2')}
    >
      <label
        id={rotuloId}
        htmlFor={campoId}
        className="block text-[length:var(--rotulo-fonte)] font-normal text-muted-foreground"
      >
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </label>
      {children}
      {hint && <p className="text-[10px] text-muted-foreground normal-case">{hint}</p>}
    </div>
  )
}

/** ISO (aaaa-mm-dd) → dd/mm/aaaa na leitura; passa direto o que não for data. */
const fmtDateBR = (v: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (v ?? '')
}

function Txt({
  value,
  onChange,
  ro,
  type = 'text',
  placeholder,
  maxLength,
}: {
  value: string
  onChange: (v: string) => void
  ro?: boolean
  type?: string
  placeholder?: string
  maxLength?: number
}) {
  if (ro)
    return <span className={readCls}>{(type === 'date' ? fmtDateBR(value) : value) || '—'}</span>
  return (
    <input
      type={type}
      value={value}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={inputCls}
    />
  )
}

function Sel({
  value,
  onChange,
  ro,
  options,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  ro?: boolean
  options: { value: string; label: string }[]
  placeholder?: string
}) {
  if (ro)
    return (
      <span className={readCls}>
        {options.find((o) => o.value === value)?.label || value || '—'}
      </span>
    )
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {value && !options.some((o) => o.value === value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

/* ─── seletor de categoria (compartilhado) ───────────────── */
export function CategoryTabs({
  value,
  onChange,
  disabled,
}: {
  value: PartnerCategory
  onChange: (c: PartnerCategory) => void
  disabled?: boolean
}) {
  return (
    <div className="rounded-lg border bg-card p-1 grid grid-cols-4 gap-1">
      {CATEGORIES.map((c) => (
        <button
          key={c.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(c.value)}
          className={cn(
            'rounded-md py-1.5 px-3 text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed',
            value === c.value
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted',
          )}
        >
          {c.label}
        </button>
      ))}
    </div>
  )
}

/* ─── card de item múltiplo ──────────────────────────────── */
export function ItemCard({
  index,
  total,
  label,
  onRemove,
  ro,
  children,
}: {
  index: number
  total: number
  label: string
  onRemove: () => void
  ro?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="rounded-md border bg-card overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 bg-muted/30 border-b">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">
            {label} {index + 1}
          </span>
          {index === 0 && (
            <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary/10 text-primary">
              Principal
            </span>
          )}
        </div>
        {total > 1 && !ro && (
          <button
            type="button"
            onClick={onRemove}
            className="text-muted-foreground hover:text-destructive transition-colors"
            title={`Remover ${label.toLowerCase()}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="p-3 grid grid-cols-2 gap-[var(--form-gap)]">{children}</div>
    </div>
  )
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-medium transition-colors"
    >
      <Plus className="h-3.5 w-3.5" />
      {children}
    </button>
  )
}

/* ─── campo personalizado (não persistido — placeholder de exibição, Fase 2B) ─── */
export function CustomFieldInput({ field }: { field: CustomField }) {
  let input: React.ReactNode
  switch (field.type) {
    case 'number':
      input = <input type="number" name={field.name} className={inputCls} />
      break
    case 'date':
      input = <input type="date" name={field.name} className={inputCls} />
      break
    case 'time':
      input = <input type="time" name={field.name} className={inputCls} />
      break
    case 'datetime':
      input = <input type="datetime-local" name={field.name} className={inputCls} />
      break
    case 'currency':
      input = (
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            R$
          </span>
          <input type="number" step="0.01" name={field.name} className={cn(inputCls, 'pl-9')} />
        </div>
      )
      break
    case 'checkbox':
      input = (
        <div className="flex items-center gap-2 h-[var(--campo-altura)]">
          <input
            type="checkbox"
            id={field.name}
            name={field.name}
            className="h-3.5 w-3.5 rounded border-gray-300"
          />
          <label htmlFor={field.name} className="text-xs text-muted-foreground">
            Marcar
          </label>
        </div>
      )
      break
    case 'select':
      input = (
        <select name={field.name} className={inputCls}>
          <option value="">Selecione...</option>
          {field.options?.map((o) => (
            <option key={o.id} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )
      break
    default:
      input = (
        <input type="text" name={field.name} maxLength={field.maxLength} className={inputCls} />
      )
  }
  return <Field label={field.label}>{input}</Field>
}

export function CustomFieldsGrid({ fields }: { fields: CustomField[] }) {
  if (!fields.length) return null
  return (
    <div className="grid grid-cols-2 gap-[var(--form-gap)] pt-1">
      {fields.map((f) => (
        <CustomFieldInput key={f.id} field={f} />
      ))}
    </div>
  )
}

/* ═══════════════════════ grupos de campos ═══════════════════════ */

interface GroupProps {
  form: PartnerForm
  /** leitura da TELA INTEIRA (consulta): trava tudo de uma vez. */
  ro?: boolean
  isVisible?: VisFn
  /** campo a campo: travado pela Tela ou pela atividade do workflow. */
  isLocked?: VisFn
  customFields?: CustomField[]
  /** cadastro NOVO: a trava é "não alterar o que existe" — o autopreenchimento (CNPJ/CEP)
   *  pode preencher campo travado e qualquer linha sai (decisão do PO, 04/10/2026). */
  criando?: boolean
}

/** Trava efetiva de um campo nativo: a tela inteira em consulta OU o campo travado. */
const lockOf = (ro: boolean | undefined, isLocked: VisFn) => (key: string) =>
  Boolean(ro) || isLocked(key)

const isPJof = (c: PartnerCategory) => c === 'PJ_BR' || c === 'PJ_EST'
const isBRof = (c: PartnerCategory) => c === 'PJ_BR' || c === 'PF_BR'

/** Resposta do proxy /api/cnpj (cartão CNPJ normalizado da Receita, via backend). */
interface CnpjLookup {
  razaoSocial: string
  nomeFantasia: string
  dataAbertura: string
  situacao: string
  naturezaJuridica: string
  cnaePrincipal: string
  cnaesSecundarios: string[]
  endereco: {
    cep: string
    logradouro: string
    numero: string
    complemento: string
    bairro: string
    cidade: string
    estado: string
  }
  telefone: string
  email: string
  socios: { nome: string; qualificacao: string; documento: string }[]
}

/** Identificação: documento + razão/nome + campos por categoria (CNPJ/CPF/Código, IE/IM, RG, etc.). */
export function IdentificacaoFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
  customFields = [],
  criando = false,
}: GroupProps) {
  const lk = lockOf(ro, isLocked)
  const v = form.values
  const cat = v.category
  const isPJ = isPJof(cat)
  const { active: paisesAtivos } = useLookupTable(PAISES_STORAGE_KEY, PAISES_SEED)
  const paisesList = paisesAtivos.length ? paisesAtivos.map((e) => e.label) : PAISES
  const paisOpts = paisesList.map((p) => ({ value: p, label: p }))
  // Natureza Jurídica (catálogo QSA da Receita) — só faz sentido para PJ.
  const naturezas = useNaturezaJuridica()
  const naturezaOpts = naturezas.map((n) => ({
    value: n.code,
    label: `${n.code} — ${n.descricao}`,
  }))

  const docKey = cat === 'PJ_BR' ? 'cnpj' : cat === 'PF_BR' ? 'cpf' : 'codigo'
  const docMask = cat === 'PJ_BR' ? maskCNPJ : cat === 'PF_BR' ? maskCPF : (x: string) => x
  const docLabel =
    cat === 'PJ_BR'
      ? 'CNPJ'
      : cat === 'PF_BR'
        ? 'CPF'
        : cat === 'PF_EST'
          ? 'Passaporte / Documento'
          : 'Código'
  const docPlaceholder =
    cat === 'PJ_BR'
      ? '00.000.000/0000-00'
      : cat === 'PF_BR'
        ? '000.000.000-00'
        : 'Número do documento'
  const docHint =
    cat === 'PJ_BR'
      ? 'Novo formato alfanumérico — Reforma Tributária 2026'
      : cat === 'PJ_EST' || cat === 'PF_EST'
        ? 'Identificador no país de origem'
        : undefined

  /* ── busca de CNPJ (só PJ_BR): preenche o cadastro com o "cartão CNPJ" da Receita
     (via proxy /api/cnpj — o browser não fala com host externo por causa da CSP). ── */
  const [cnpjLoading, setCnpjLoading] = useState(false)
  const [cnpjMsg, setCnpjMsg] = useState<{ tone: 'error' | 'warn' | 'ok'; text: string } | null>(
    null,
  )

  /** Preenche o cadastro com o cartão CNPJ. `overwrite`=true (botão "Buscar", intento
   *  explícito) → dado da Receita vence; `overwrite`=false (auto ao digitar) → preenche só
   *  o que está VAZIO (não apaga o que o usuário já digitou, ex.: em edição). */
  const applyCnpj = (d: CnpjLookup, overwrite: boolean) => {
    const pick = (rfb: string, cur: string) => (overwrite ? rfb || cur : cur || rfb)
    /* ao EDITAR, campo travado não é sobrescrito pela Receita — a API recusaria a gravação */
    const livre = (k: string) => criando || !isLocked(k)
    const pk = (k: string, rfb: string, cur: string) => (livre(k) ? pick(rfb, cur) : cur)
    form.setValues((prev) => {
      const e0 = prev.enderecos[0]
      const c0 = prev.contatos[0]
      const cepFmt = d.endereco.cep ? maskCEP(d.endereco.cep) : ''
      const foneFmt = d.telefone ? maskFone(d.telefone) : ''
      const sociosRfb = (d.socios ?? []).map((s) => ({
        ...newPSoc(),
        nome: s.nome,
        documento: s.documento,
        cargo: s.qualificacao,
      }))
      const temSocioReal = (prev.socios ?? []).some((s) => s.nome?.trim())
      const temCnaeSec = (prev.cnaesSecundarios ?? []).length > 0
      return {
        ...prev,
        razaoSocial: pk('razao_social', d.razaoSocial, prev.razaoSocial),
        nomeFantasia: pk('nome_fantasia', d.nomeFantasia, prev.nomeFantasia),
        dataAbertura: pk('data_abertura', d.dataAbertura, prev.dataAbertura),
        naturezaJuridica: pk('natureza_juridica', d.naturezaJuridica, prev.naturezaJuridica),
        cnaePrincipal: pk('cnae_principal', d.cnaePrincipal, prev.cnaePrincipal),
        cnaesSecundarios:
          livre('cnaes_secundarios') &&
          (overwrite ? d.cnaesSecundarios?.length : !temCnaeSec && d.cnaesSecundarios?.length)
            ? d.cnaesSecundarios
            : prev.cnaesSecundarios,
        enderecos: e0
          ? [
              {
                ...e0,
                cep: pk('end_cep', cepFmt, e0.cep),
                logradouro: pk('end_logradouro', d.endereco.logradouro, e0.logradouro),
                numero: pk('end_numero', d.endereco.numero, e0.numero),
                complemento: pk('end_complemento', d.endereco.complemento, e0.complemento),
                bairro: pk('end_bairro', d.endereco.bairro, e0.bairro),
                cidade: pk('end_cidade', d.endereco.cidade, e0.cidade),
                estado: pk('end_estado', d.endereco.estado, e0.estado),
              },
              ...prev.enderecos.slice(1),
            ]
          : prev.enderecos,
        contatos: c0
          ? [
              {
                ...c0,
                email: pk('con_email', d.email, c0.email),
                telefone: pk('con_telefone', foneFmt, c0.telefone),
              },
              ...prev.contatos.slice(1),
            ]
          : prev.contatos,
        // QSA → Sócios (sem participação → vazia, evita a trava de soma 100%). Em auto,
        // só substitui se ainda não há sócio real (não apaga o quadro digitado).
        /* trocar o quadro inteiro removeria sócios: só quando nenhum campo de sócio está travado */
        socios:
          ['soc_nome', 'soc_documento', 'soc_participacao', 'soc_cargo'].every(livre) &&
          (overwrite ? sociosRfb.length : !temSocioReal && sociosRfb.length)
            ? sociosRfb
            : prev.socios,
      }
    })
  }

  const fetchCnpj = async (raw: string, overwrite = false) => {
    const digits = raw.replace(/\D/g, '')
    if (digits.length !== 14) return
    setCnpjLoading(true)
    setCnpjMsg(null)
    try {
      const res = await apiFetch(`/api/cnpj/${digits}`)
      if (res.status === 404) {
        setCnpjMsg({ tone: 'error', text: 'CNPJ não encontrado.' })
        return
      }
      if (!res.ok) throw new Error()
      const d = (await res.json()) as CnpjLookup
      applyCnpj(d, overwrite)
      setCnpjMsg(
        d.situacao && d.situacao !== 'ATIVA'
          ? { tone: 'warn', text: `Preenchido. Atenção: situação cadastral "${d.situacao}".` }
          : { tone: 'ok', text: 'Dados preenchidos pela Receita Federal.' },
      )
    } catch {
      setCnpjMsg({ tone: 'error', text: 'Erro ao buscar CNPJ.' })
    } finally {
      setCnpjLoading(false)
    }
  }

  /* documento inválido (dígito verificador) — só sinaliza quando COMPLETO, p/ não incomodar digitando */
  const docDigits = v.documento.replace(/[^0-9A-Za-z]/g, '')
  const docInvalido =
    (cat === 'PJ_BR' && docDigits.length === 14 && !isValidCNPJ(v.documento)) ||
    (cat === 'PF_BR' && docDigits.length === 11 && !isValidCPF(v.documento))

  return (
    <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-[var(--form-gap)]">
        {/* Razão Social / Nome Completo: campo-título em largura total (mais importante e mais longo) */}
        {isVisible('razao_social') && (
          <Field label={isPJ ? 'Razão Social' : 'Nome Completo'} required span2>
            <Txt
              value={v.razaoSocial}
              onChange={(x) => form.set('razaoSocial', x)}
              ro={lk('razao_social')}
              placeholder={isPJ ? 'Razão social da empresa' : 'Nome completo'}
            />
          </Field>
        )}
        {isVisible(docKey) && (
          <Field label={docLabel} required hint={docHint}>
            {lk(docKey) ? (
              <span className={readCls}>{v.documento || '—'}</span>
            ) : cat === 'PJ_BR' ? (
              <>
                <div className="flex gap-2">
                  <input
                    value={v.documento}
                    onChange={(e) => {
                      const m = docMask(e.target.value)
                      form.set('documento', m)
                      if (isValidCNPJ(m)) void fetchCnpj(m)
                    }}
                    placeholder={docPlaceholder}
                    maxLength={18}
                    className={cn(
                      inputCls,
                      docInvalido && 'border-red-500 focus-visible:ring-red-500',
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => void fetchCnpj(v.documento, true)}
                    disabled={cnpjLoading || !isValidCNPJ(v.documento)}
                    className="px-2.5 h-[var(--campo-altura)] shrink-0 text-xs rounded-md border hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                  >
                    {cnpjLoading && <Loader2 className="h-3 w-3 animate-spin" />}Buscar
                  </button>
                </div>
                {docInvalido ? (
                  <p className="text-[11px] mt-0.5 text-red-500">
                    CNPJ inválido — confira o número.
                  </p>
                ) : (
                  cnpjMsg && (
                    <p
                      className={cn(
                        'text-[11px] mt-0.5',
                        cnpjMsg.tone === 'error'
                          ? 'text-red-500'
                          : cnpjMsg.tone === 'warn'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400',
                      )}
                    >
                      {cnpjMsg.text}
                    </p>
                  )
                )}
              </>
            ) : (
              <>
                <input
                  value={v.documento}
                  onChange={(e) => form.set('documento', docMask(e.target.value))}
                  placeholder={docPlaceholder}
                  maxLength={cat === 'PF_BR' ? 14 : undefined}
                  className={cn(
                    inputCls,
                    docInvalido && 'border-red-500 focus-visible:ring-red-500',
                  )}
                />
                {docInvalido && (
                  <p className="text-[11px] mt-0.5 text-red-500">
                    CPF inválido — confira o número.
                  </p>
                )}
              </>
            )}
          </Field>
        )}
        {isPJ && isVisible('nome_fantasia') && (
          <Field label="Nome Fantasia">
            <Txt
              value={v.nomeFantasia}
              onChange={(x) => form.set('nomeFantasia', x)}
              ro={lk('nome_fantasia')}
              placeholder="Nome fantasia (se houver)"
            />
          </Field>
        )}
        {isPJ && (
          <>
            {isVisible('data_abertura') && (
              <Field label="Data de Abertura">
                <Txt
                  type="date"
                  value={v.dataAbertura}
                  onChange={(x) => form.set('dataAbertura', x)}
                  ro={lk('data_abertura')}
                />
              </Field>
            )}
          </>
        )}
        {cat === 'PJ_BR' && (
          <>
            {isVisible('natureza_juridica') && (
              <Field label="Natureza Jurídica">
                <Sel
                  value={v.naturezaJuridica}
                  onChange={(x) => form.set('naturezaJuridica', x)}
                  ro={lk('natureza_juridica')}
                  options={naturezaOpts}
                  placeholder="Selecione..."
                />
              </Field>
            )}
            {isVisible('ie') && (
              <Field label="Inscrição Estadual">
                <Txt
                  value={v.ie}
                  onChange={(x) => form.set('ie', x)}
                  ro={lk('ie')}
                  placeholder="Inscrição estadual"
                />
              </Field>
            )}
            {isVisible('im') && (
              <Field label="Inscrição Municipal">
                <Txt
                  value={v.im}
                  onChange={(x) => form.set('im', x)}
                  ro={lk('im')}
                  placeholder="Inscrição municipal"
                />
              </Field>
            )}
          </>
        )}
        {cat === 'PF_BR' && (
          <>
            {isVisible('rg') && (
              <Field label="RG">
                <Txt
                  value={v.rg}
                  onChange={(x) => form.set('rg', x)}
                  ro={lk('rg')}
                  placeholder="00.000.000-0"
                />
              </Field>
            )}
            {isVisible('orgao_expedidor') && (
              <Field label="Órgão Expedidor">
                <Txt
                  value={v.orgaoExpedidor}
                  onChange={(x) => form.set('orgaoExpedidor', x)}
                  ro={lk('orgao_expedidor')}
                  placeholder="Ex: SSP/SP"
                />
              </Field>
            )}
            {isVisible('data_nascimento') && (
              <Field label="Data de Nascimento" required>
                <Txt
                  type="date"
                  value={v.dataNascimento}
                  onChange={(x) => form.set('dataNascimento', x)}
                  ro={lk('data_nascimento')}
                />
              </Field>
            )}
            {isVisible('pais_origem') && (
              <Field label="País de Origem">
                <Sel
                  value={v.paisOrigem}
                  onChange={(x) => form.set('paisOrigem', x)}
                  ro={lk('pais_origem')}
                  options={paisOpts}
                />
              </Field>
            )}
          </>
        )}
        {(cat === 'PJ_EST' || cat === 'PF_EST') && (
          <>
            {isVisible('pais_origem') && (
              <Field label="País de Origem" required>
                <Sel
                  value={v.paisOrigem}
                  onChange={(x) => form.set('paisOrigem', x)}
                  ro={lk('pais_origem')}
                  options={paisOpts}
                  placeholder="Selecione o país..."
                />
              </Field>
            )}
            {cat === 'PF_EST' && isVisible('data_nascimento') && (
              <Field label="Data de Nascimento" required>
                <Txt
                  type="date"
                  value={v.dataNascimento}
                  onChange={(x) => form.set('dataNascimento', x)}
                  ro={lk('data_nascimento')}
                />
              </Field>
            )}
          </>
        )}
      </div>
      <CustomFieldsGrid fields={customFields} />
    </>
  )
}

/** Contato (múltiplos). */
export function ContatoFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
  customFields = [],
  criando = false,
}: GroupProps) {
  const lk = lockOf(ro, isLocked)
  /* linha com valor em campo travado não sai (apagar a linha apagaria o valor protegido) */
  const presa = (row: object) => !criando && linhaTemValorTravado('contatos', row, isLocked)
  const v = form.values
  const isPJ = isPJof(v.category)
  const travada = secaoTotalmenteTravada(
    [
      'con_nome',
      'con_cargo',
      'con_email',
      'con_telefone',
      'con_celular',
      ...(isPJ ? ['con_website'] : []),
    ],
    isVisible,
    lk,
  )
  const isBR = isBRof(v.category)
  return (
    <>
      <div className="space-y-3 max-h-[calc(100vh-24rem)] overflow-y-auto pr-1">
        {v.contatos.map((c, idx) => (
          <ItemCard
            key={c.id}
            index={idx}
            total={v.contatos.length}
            label="Contato"
            onRemove={() => form.remCon(c.id)}
            ro={ro || travada || presa(c)}
          >
            {/* identidade do contato primeiro (nome + cargo), depois e-mail em largura total */}
            {isVisible('con_nome') && (
              <Field label="Nome do Contato">
                <Txt
                  value={c.nome}
                  onChange={(x) => form.updCon(c.id, 'nome', x)}
                  ro={lk('con_nome')}
                  placeholder="Pessoa responsável"
                />
              </Field>
            )}
            {isVisible('con_cargo') && (
              <Field label="Cargo do Contato">
                <Txt
                  value={c.cargo}
                  onChange={(x) => form.updCon(c.id, 'cargo', x)}
                  ro={lk('con_cargo')}
                  placeholder="Ex: Diretor Comercial"
                />
              </Field>
            )}
            {isVisible('con_email') && (
              <Field label="E-mail" span2>
                <Txt
                  type="email"
                  value={c.email}
                  onChange={(x) => form.updCon(c.id, 'email', x)}
                  ro={lk('con_email')}
                  placeholder="email@empresa.com"
                />
              </Field>
            )}
            {isVisible('con_telefone') && (
              <Field label="Telefone">
                <Txt
                  value={c.telefone}
                  onChange={(x) => form.updCon(c.id, 'telefone', isBR ? maskTelefone(x) : x)}
                  ro={lk('con_telefone')}
                  placeholder={isBR ? '(00) 0000-0000' : '+1 (000) 000-0000'}
                />
              </Field>
            )}
            {isVisible('con_celular') && (
              <Field label="Celular / WhatsApp">
                <Txt
                  value={c.celular}
                  onChange={(x) => form.updCon(c.id, 'celular', isBR ? maskCelular(x) : x)}
                  ro={lk('con_celular')}
                  placeholder={isBR ? '(00) 00000-0000' : '+1 (000) 000-0000'}
                />
              </Field>
            )}
            {isPJ && isVisible('con_website') && (
              <Field label="Website" span2>
                <Txt
                  value={c.website}
                  onChange={(x) => form.updCon(c.id, 'website', x)}
                  ro={lk('con_website')}
                  placeholder="https://www.empresa.com"
                />
              </Field>
            )}
          </ItemCard>
        ))}
      </div>
      <CustomFieldsGrid fields={customFields} />
      {!(ro || travada) && <AddButton onClick={form.addCon}>Adicionar contato</AddButton>}
    </>
  )
}

/** Endereço (múltiplos) — com busca de CEP (ViaCEP) para endereços nacionais. */
export function EnderecoFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
  customFields = [],
  criando = false,
}: GroupProps) {
  const lk = lockOf(ro, isLocked)
  const presa = (row: object) => !criando && linhaTemValorTravado('enderecos', row, isLocked)
  /* ao EDITAR, a busca de CEP não sobrescreve campo travado */
  const livre = (k: string) => criando || !isLocked(k)
  const v = form.values
  const isBR = isBRof(v.category)
  const travada = secaoTotalmenteTravada(
    isBR
      ? [
          'end_cep',
          'end_estado',
          'end_logradouro',
          'end_numero',
          'end_complemento',
          'end_bairro',
          'end_cidade',
        ]
      : ['end_address1', 'end_address2', 'end_cidade', 'end_estado', 'end_cep', 'end_pais'],
    isVisible,
    lk,
  )
  const { active: paisesAtivos } = useLookupTable(PAISES_STORAGE_KEY, PAISES_SEED)
  const paisesList = paisesAtivos.length ? paisesAtivos.map((e) => e.label) : PAISES
  const [cepLoading, setCepLoading] = useState<Record<string, boolean>>({})
  const [cepError, setCepError] = useState<Record<string, string>>({})

  const fetchCep = async (id: string, rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '')
    if (digits.length !== 8) return
    setCepLoading((p) => ({ ...p, [id]: true }))
    setCepError((p) => ({ ...p, [id]: '' }))
    try {
      // Consulta pela PRÓPRIA origem (proxy server-side). O browser não fala com a
      // ViaCEP direto — CSP connect-src 'self'.
      const res = await apiFetch(`/api/cep/${digits}`)
      if (res.status === 404) {
        setCepError((p) => ({ ...p, [id]: 'CEP não encontrado.' }))
        return
      }
      if (!res.ok) throw new Error()
      const data = (await res.json()) as {
        logradouro?: string
        bairro?: string
        cidade?: string
        estado?: string
      }
      form.patchEnd(id, {
        ...(data.logradouro && livre('end_logradouro') ? { logradouro: data.logradouro } : {}),
        ...(data.bairro && livre('end_bairro') ? { bairro: data.bairro } : {}),
        ...(data.cidade && livre('end_cidade') ? { cidade: data.cidade } : {}),
        ...(data.estado && livre('end_estado') ? { estado: data.estado } : {}),
      })
    } catch {
      setCepError((p) => ({ ...p, [id]: 'Erro ao buscar CEP.' }))
    } finally {
      setCepLoading((p) => ({ ...p, [id]: false }))
    }
  }

  return (
    <>
      <div className="space-y-3 max-h-[calc(100vh-24rem)] overflow-y-auto pr-1">
        {v.enderecos.map((en, idx) => (
          <ItemCard
            key={en.id}
            index={idx}
            total={v.enderecos.length}
            label="Endereço"
            onRemove={() => form.remEnd(en.id)}
            ro={ro || travada || presa(en)}
          >
            {isBR ? (
              <>
                {isVisible('end_cep') && (
                  <Field label="CEP" required={idx === 0}>
                    {lk('end_cep') ? (
                      <span className={readCls}>{en.cep || '—'}</span>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <input
                            value={en.cep}
                            onChange={(e) => {
                              const m = maskCEP(e.target.value)
                              form.updEnd(en.id, 'cep', m)
                              if (m.replace(/\D/g, '').length === 8) void fetchCep(en.id, m)
                            }}
                            placeholder="00000-000"
                            maxLength={9}
                            className={inputCls}
                          />
                          <button
                            type="button"
                            onClick={() => void fetchCep(en.id, en.cep)}
                            disabled={cepLoading[en.id]}
                            className="px-2.5 h-[var(--campo-altura)] shrink-0 text-xs rounded-md border hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                          >
                            {cepLoading[en.id] && <Loader2 className="h-3 w-3 animate-spin" />}
                            Buscar
                          </button>
                        </div>
                        {cepError[en.id] && (
                          <p className="text-[11px] text-red-500 mt-0.5">{cepError[en.id]}</p>
                        )}
                      </>
                    )}
                  </Field>
                )}
                {isVisible('end_estado') && (
                  <Field label="Estado" required={idx === 0}>
                    <Sel
                      value={en.estado}
                      onChange={(x) => form.updEnd(en.id, 'estado', x)}
                      ro={lk('end_estado')}
                      options={UF.map((u) => ({ value: u, label: u }))}
                      placeholder="Selecione..."
                    />
                  </Field>
                )}
                {isVisible('end_logradouro') && (
                  <Field label="Logradouro" required={idx === 0}>
                    <Txt
                      value={en.logradouro}
                      onChange={(x) => form.updEnd(en.id, 'logradouro', x)}
                      ro={lk('end_logradouro')}
                      placeholder="Rua, Avenida..."
                    />
                  </Field>
                )}
                {isVisible('end_numero') && (
                  <Field label="Número" required={idx === 0}>
                    <Txt
                      value={en.numero}
                      onChange={(x) => form.updEnd(en.id, 'numero', x)}
                      ro={lk('end_numero')}
                      placeholder="Nº"
                    />
                  </Field>
                )}
                {isVisible('end_complemento') && (
                  <Field label="Complemento">
                    <Txt
                      value={en.complemento}
                      onChange={(x) => form.updEnd(en.id, 'complemento', x)}
                      ro={lk('end_complemento')}
                      placeholder="Apto, sala, bloco..."
                    />
                  </Field>
                )}
                {isVisible('end_bairro') && (
                  <Field label="Bairro" required={idx === 0}>
                    <Txt
                      value={en.bairro}
                      onChange={(x) => form.updEnd(en.id, 'bairro', x)}
                      ro={lk('end_bairro')}
                      placeholder="Bairro"
                    />
                  </Field>
                )}
                {isVisible('end_cidade') && (
                  <Field label="Cidade" required={idx === 0} span2>
                    <Txt
                      value={en.cidade}
                      onChange={(x) => form.updEnd(en.id, 'cidade', x)}
                      ro={lk('end_cidade')}
                      placeholder="Cidade"
                    />
                  </Field>
                )}
              </>
            ) : (
              <>
                {isVisible('end_address1') && (
                  <Field label="Endereço — Linha 1" required={idx === 0} span2>
                    <Txt
                      value={en.address1}
                      onChange={(x) => form.updEnd(en.id, 'address1', x)}
                      ro={lk('end_address1')}
                      placeholder="Street address, P.O. box"
                    />
                  </Field>
                )}
                {isVisible('end_address2') && (
                  <Field label="Endereço — Linha 2" span2>
                    <Txt
                      value={en.address2}
                      onChange={(x) => form.updEnd(en.id, 'address2', x)}
                      ro={lk('end_address2')}
                      placeholder="Apt, suite, floor..."
                    />
                  </Field>
                )}
                {isVisible('end_cidade') && (
                  <Field label="Cidade" required={idx === 0}>
                    <Txt
                      value={en.cidade}
                      onChange={(x) => form.updEnd(en.id, 'cidade', x)}
                      ro={lk('end_cidade')}
                      placeholder="City"
                    />
                  </Field>
                )}
                {isVisible('end_estado') && (
                  <Field label="Estado / Província">
                    <Txt
                      value={en.estado}
                      onChange={(x) => form.updEnd(en.id, 'estado', x)}
                      ro={lk('end_estado')}
                      placeholder="State / Province"
                    />
                  </Field>
                )}
                {isVisible('end_cep') && (
                  <Field label="CEP / ZIP Code">
                    <Txt
                      value={en.cep}
                      onChange={(x) => form.updEnd(en.id, 'cep', x)}
                      ro={lk('end_cep')}
                      placeholder="Postal code"
                    />
                  </Field>
                )}
                {isVisible('end_pais') && (
                  <Field label="País" required={idx === 0}>
                    <Sel
                      value={en.pais_endereco}
                      onChange={(x) => form.updEnd(en.id, 'pais_endereco', x)}
                      ro={lk('end_pais')}
                      options={paisesList.map((p) => ({ value: p, label: p }))}
                      placeholder="Selecione o país..."
                    />
                  </Field>
                )}
              </>
            )}
          </ItemCard>
        ))}
      </div>
      <CustomFieldsGrid fields={customFields} />
      {!(ro || travada) && <AddButton onClick={form.addEnd}>Adicionar endereço</AddButton>}
    </>
  )
}

/** Dados Bancários (múltiplos) — com autocomplete de bancos brasileiros. */
export function BancarioFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
  customFields = [],
  criando = false,
}: GroupProps) {
  const lk = lockOf(ro, isLocked)
  const presa = (row: object) => !criando && linhaTemValorTravado('bancos', row, isLocked)
  const v = form.values
  const travada = secaoTotalmenteTravada(
    ['ban_banco', 'ban_tipo_conta', 'ban_agencia', 'ban_conta', 'ban_pix'],
    isVisible,
    lk,
  )
  return (
    <>
      <datalist id="brasil-banks">
        {BRAZIL_BANKS.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <div className="space-y-3 max-h-[calc(100vh-24rem)] overflow-y-auto pr-1">
        {v.bancos.map((b, idx) => (
          <ItemCard
            key={b.id}
            index={idx}
            total={v.bancos.length}
            label="Banco"
            onRemove={() => form.remBan(b.id)}
            ro={ro || travada || presa(b)}
          >
            {isVisible('ban_banco') && (
              <Field label="Banco">
                {lk('ban_banco') ? (
                  <span className={readCls}>{b.banco || '—'}</span>
                ) : (
                  <input
                    list="brasil-banks"
                    value={b.banco}
                    onChange={(e) => form.updBan(b.id, 'banco', e.target.value)}
                    placeholder="Digite o nome ou número do banco..."
                    className={inputCls}
                  />
                )}
              </Field>
            )}
            {isVisible('ban_tipo_conta') && (
              <Field label="Tipo de Conta">
                <Sel
                  value={b.tipo_conta}
                  onChange={(x) => form.updBan(b.id, 'tipo_conta', x)}
                  ro={lk('ban_tipo_conta')}
                  options={TIPOS_CONTA}
                  placeholder="Selecione..."
                />
              </Field>
            )}
            {isVisible('ban_agencia') && (
              <Field label="Agência">
                <Txt
                  value={b.agencia}
                  onChange={(x) => form.updBan(b.id, 'agencia', x)}
                  ro={lk('ban_agencia')}
                  placeholder="0000"
                />
              </Field>
            )}
            {isVisible('ban_conta') && (
              <Field label="Conta">
                <Txt
                  value={b.conta}
                  onChange={(x) => form.updBan(b.id, 'conta', x)}
                  ro={lk('ban_conta')}
                  placeholder="00000-0"
                />
              </Field>
            )}
            {isVisible('ban_pix') && (
              <Field label="Chave PIX" span2>
                <Txt
                  value={b.pix}
                  onChange={(x) => form.updBan(b.id, 'pix', x)}
                  ro={lk('ban_pix')}
                  placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                />
              </Field>
            )}
          </ItemCard>
        ))}
      </div>
      <CustomFieldsGrid fields={customFields} />
      {!(ro || travada) && <AddButton onClick={form.addBan}>Adicionar banco</AddButton>}
    </>
  )
}

/** Quadro de Sócios (somente PJ) — tabela compacta. */
export function SociosFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
  criando = false,
}: GroupProps) {
  const lk = lockOf(ro, isLocked)
  const presa = (row: object) => !criando && linhaTemValorTravado('socios', row, isLocked)
  const v = form.values
  const isBR = isBRof(v.category)
  const travada = secaoTotalmenteTravada(
    ['soc_nome', 'soc_documento', 'soc_participacao', 'soc_cargo'],
    isVisible,
    lk,
  )
  return (
    <>
      {v.socios.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-3">Nenhum sócio cadastrado.</p>
      ) : (
        <div className="space-y-2 max-h-[calc(100vh-24rem)] overflow-y-auto pr-1">
          <div className="grid grid-cols-12 gap-2 px-1 sticky top-0 bg-card z-10 py-1">
            <div className="col-span-1" />
            {isVisible('soc_nome') && (
              <p className="col-span-3 text-[length:var(--rotulo-fonte)] text-muted-foreground">
                Nome
              </p>
            )}
            {isVisible('soc_documento') && (
              <p className="col-span-3 text-[length:var(--rotulo-fonte)] text-muted-foreground">
                {isBR ? 'CPF' : 'Documento'}
              </p>
            )}
            {isVisible('soc_participacao') && (
              <p className="col-span-2 text-[length:var(--rotulo-fonte)] text-muted-foreground">
                Participação %
              </p>
            )}
            {isVisible('soc_cargo') && (
              <p className="col-span-2 text-[11px] font-medium text-muted-foreground">
                Cargo / Função
              </p>
            )}
            <div className="col-span-1" />
          </div>
          {v.socios.map((s, idx) => (
            <div
              key={s.id}
              className="grid grid-cols-12 gap-2 items-center p-2 rounded-md border bg-muted/20"
            >
              <span className="col-span-1 text-[11px] text-muted-foreground text-center font-medium">
                {idx + 1}
              </span>
              {isVisible('soc_nome') && (
                <div className="col-span-3">
                  <input
                    value={s.nome}
                    onChange={(e) => form.updSoc(s.id, 'nome', e.target.value)}
                    disabled={lk('soc_nome')}
                    placeholder="Nome completo"
                    className={inputCls}
                  />
                </div>
              )}
              {isVisible('soc_documento') && (
                <div className="col-span-3">
                  <input
                    value={s.documento}
                    onChange={(e) => form.updSoc(s.id, 'documento', e.target.value)}
                    disabled={lk('soc_documento')}
                    placeholder={isBR ? '000.000.000-00' : 'Documento'}
                    className={inputCls}
                  />
                </div>
              )}
              {isVisible('soc_participacao') && (
                <div className="col-span-2">
                  <input
                    value={s.participacao}
                    onChange={(e) => form.updSoc(s.id, 'participacao', e.target.value)}
                    disabled={lk('soc_participacao')}
                    placeholder="0,00 %"
                    className={inputCls}
                  />
                </div>
              )}
              {isVisible('soc_cargo') && (
                <div className="col-span-2">
                  <input
                    value={s.cargo}
                    onChange={(e) => form.updSoc(s.id, 'cargo', e.target.value)}
                    disabled={lk('soc_cargo')}
                    placeholder="Ex: Sócio-Diretor"
                    className={inputCls}
                  />
                </div>
              )}
              <div className="col-span-1 flex justify-center">
                {!(ro || travada || presa(s)) && (
                  <button
                    aria-label="Remover sócio"
                    type="button"
                    onClick={() => form.remSoc(s.id)}
                    className="text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {!(ro || travada) && <AddButton onClick={form.addSoc}>Adicionar sócio</AddButton>}
    </>
  )
}

/* ── CNAE: catálogo grande (~1.332) — busca no servidor, não select nativo ── */
const cnaeLabelCache = new Map<string, string>()

/** Combobox de busca de CNAE (server-side, debounced). Chama onPick com o código. */
function CnaeCombo({
  onPick,
  exclude,
  placeholder,
}: {
  onPick: (code: string) => void
  exclude: string[]
  placeholder?: string
}) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<CatalogEntry[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { inactive } = useCatalogInactive(CNAE_INATIVOS_KEY) // CNAEs desativados não são ofertados

  // A lista flutua no <body> e decide sozinha abrir para cima (a seção CNAE é a última
  // do formulário; dentro da área rolável ela ficava cortada ou atrás do rodapé fixo).
  const reveal = () => setOpen(true)

  // Ao abrir, já traz uma lista (primeiros CNAEs); ao digitar, busca no servidor.
  // Assim o campo funciona como um combobox navegável, não só "digite para buscar".
  useEffect(() => {
    if (!open) return
    const term = q.trim()
    setLoading(true)
    const t = setTimeout(
      () => {
        void apiJson<CatalogEntry[]>(
          `/api/cnae?limit=50${term ? `&search=${encodeURIComponent(term)}` : ''}`,
        ).then((data) => {
          const list = data ?? []
          list.forEach((e) => cnaeLabelCache.set(e.code, e.descricao))
          setResults(list.filter((e) => !exclude.includes(e.code) && !inactive.has(e.code)))
          setLoading(false)
        })
      },
      term ? 250 : 0,
    )
    return () => clearTimeout(t)
  }, [q, open, exclude, inactive])

  return (
    <div className="relative">
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          reveal()
        }}
        onFocus={reveal}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder ?? 'Clique para ver a lista ou digite para buscar...'}
        className={inputCls}
      />
      {open && (
        <FloatingMenu
          anchor={inputRef}
          onClose={() => setOpen(false)}
          matchWidth
          className="glass max-h-60 overflow-auto rounded-xl text-popover-foreground"
        >
          {loading && <div className="px-3 py-2 text-xs text-muted-foreground">Carregando…</div>}
          {!loading && results.length === 0 && (
            <div className="px-3 py-2 text-xs text-muted-foreground">Nenhum CNAE encontrado.</div>
          )}
          {results.map((e) => (
            <button
              key={e.code}
              type="button"
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => {
                onPick(e.code)
                setQ('')
                setResults([])
                setOpen(false)
              }}
              className="block w-full px-3 py-1.5 text-left text-xs hover:bg-muted"
            >
              <span className="mr-2 font-mono tabular-nums text-primary">{e.code}</span>
              {e.descricao}
            </button>
          ))}
          {!loading && !q.trim() && results.length >= 50 && (
            <div className="px-3 py-1.5 text-[11px] text-muted-foreground border-t bg-muted/30">
              Digite para buscar em todo o catálogo…
            </div>
          )}
        </FloatingMenu>
      )}
    </div>
  )
}

/** Seção CNAE (só PJ): CNAE principal (1) + secundários (N), do catálogo IBGE. */
export function CnaeFields({
  form,
  ro,
  isVisible = always,
  isLocked = never,
}: {
  form: PartnerForm
  ro?: boolean
  isVisible?: VisFn
  isLocked?: VisFn
}) {
  const lk = lockOf(ro, isLocked)
  const v = form.values
  const [, force] = useState(0)

  // Resolve as descrições dos códigos já selecionados (edição) fora do cache.
  useEffect(() => {
    const codes = [v.cnaePrincipal, ...v.cnaesSecundarios].filter(
      (c) => c && !cnaeLabelCache.has(c),
    )
    if (!codes.length) return
    void apiJson<CatalogEntry[]>(
      `/api/cnae/by-codes?codes=${encodeURIComponent(codes.join(','))}`,
    ).then((data) => {
      const list = data ?? []
      list.forEach((e) => cnaeLabelCache.set(e.code, e.descricao))
      force((x) => x + 1)
    })
  }, [v.cnaePrincipal, v.cnaesSecundarios])

  const label = (code: string) => cnaeLabelCache.get(code) ?? code
  const usados = [v.cnaePrincipal, ...v.cnaesSecundarios].filter(Boolean)

  const Chip = ({ code, onRemove }: { code: string; onRemove?: () => void }) => (
    <div className="flex items-center gap-2 rounded-md border bg-muted/20 px-2.5 min-h-[var(--campo-altura)] text-[length:var(--leitura-fonte)]">
      <span className="font-mono tabular-nums text-primary">{code}</span>
      <span className="min-w-0 flex-1 truncate">{label(code)}</span>
      {onRemove && (
        <button
          aria-label={`Remover ${code}`}
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )

  return (
    <div className="space-y-4">
      {isVisible('cnae_principal') && (
        <div className="space-y-1.5">
          <p className="text-[length:var(--rotulo-fonte)] text-muted-foreground">CNAE Principal</p>
          {v.cnaePrincipal ? (
            <Chip
              code={v.cnaePrincipal}
              onRemove={lk('cnae_principal') ? undefined : () => form.set('cnaePrincipal', '')}
            />
          ) : lk('cnae_principal') ? (
            <span className={readCls}>—</span>
          ) : (
            <CnaeCombo
              onPick={(c) => form.set('cnaePrincipal', c)}
              exclude={usados}
              placeholder="Buscar CNAE principal..."
            />
          )}
        </div>
      )}

      {isVisible('cnaes_secundarios') && (
        <div className="space-y-1.5">
          <p className="text-[length:var(--rotulo-fonte)] text-muted-foreground">
            CNAEs Secundários
          </p>
          {v.cnaesSecundarios.length === 0 && lk('cnaes_secundarios') && (
            <span className={readCls}>—</span>
          )}
          {v.cnaesSecundarios.length > 0 && (
            <div className="space-y-1.5">
              {v.cnaesSecundarios.map((code) => (
                <Chip
                  key={code}
                  code={code}
                  onRemove={
                    lk('cnaes_secundarios')
                      ? undefined
                      : () =>
                          form.set(
                            'cnaesSecundarios',
                            v.cnaesSecundarios.filter((c) => c !== code),
                          )
                  }
                />
              ))}
            </div>
          )}
          {!lk('cnaes_secundarios') && (
            <CnaeCombo
              onPick={(c) => form.set('cnaesSecundarios', [...v.cnaesSecundarios, c])}
              exclude={usados}
              placeholder="Adicionar CNAE secundário..."
            />
          )}
        </div>
      )}
    </div>
  )
}
