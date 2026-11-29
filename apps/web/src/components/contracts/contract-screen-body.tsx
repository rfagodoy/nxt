'use client'

/**
 * R3 — corpo de uma seção do cadastro de Contrato dirigido pela tela.
 * `ContractSectionNative` renderiza o componente NATIVO real da seção (seções de campos
 * respeitam a visibilidade da tela via `screenVis`; seções-bloco são atômicas), e
 * `ContractCustomFields` renderiza os campos PERSONALIZADOS capturados naquela seção
 * (persistidos via /api/screen-values). Usado no cadastro novo (accordion) e no detalhe (abas).
 */
import {
  Field,
  IdentificacaoFields,
  VigenciaFields,
  ValoresFields,
  PartesFields,
  ReajustesFields,
  DocumentosFields,
  LancamentosFields,
  AditivosFields,
  type ContractForm,
} from './contract-fields'
import { ContractHistory } from './contract-history'
import { ScreenCustomInput } from '@/components/screens/screen-renderer'
import type { ResolvedContractSection } from '@/lib/screen-contract-layout'
import type { ScreenField } from '@/lib/screen-types'
import { fieldValueKey } from '@/lib/screen-types'

/** Contexto com tudo que as seções nativas podem precisar (callbacks, flags). Campos
 *  opcionais: cada seção usa só o que lhe cabe. */
export interface ContractNativeCtx {
  form: ContractForm
  ro?: boolean // contrato travado (detalhe) → leitura
  dualView?: boolean // grade de pagamentos com visões Planejar/Baixas (só no cadastro novo)
  autoNumero?: boolean // numeração automática (cadastro novo)
  numeroPreview?: string
  moedaCode: string
  contractId?: string // Histórico (auditoria) só no detalhe
  reloadKey?: number
  onOpenSearch?: (parteId: string, origem: string, excludeIds: string[]) => void
  onNewPartner?: () => void
  onOpenCessaoSearch?: (aditivoId: string, cessaoId: string, origem: string) => void
  onActivate?: (id: string) => void
  onRevise?: (id: string) => void
  /** a tela deixa "Renovar período"? (ausente = sim) */
  renovacaoLiberada?: boolean
}

export function ContractSectionNative({
  section,
  ctx,
}: {
  section: ResolvedContractSection
  ctx: ContractNativeCtx
}) {
  const { nativeKey, screenVis, screenLock } = section
  const { form } = ctx
  const screenReq = (key: string) => section.nativosObrigatorios.some((n) => n.key === key)
  /* Seção-BLOCO é atômica: não tem campo a campo, então a trava dela chega inteira aqui. */
  const ro = ctx.ro || section.locked
  /* CONSULTA pela tela (seção ou tela travada) ≠ contrato travado pela situação: o contrato
     vigente ainda registra baixa e reajuste aplicado; a seção em consulta, não — a API recusaria. */
  const consulta = section.locked
  switch (nativeKey) {
    case 'dados_gerais':
      return (
        <IdentificacaoFields
          form={form}
          ro={ro}
          isVisible={screenVis}
          isLocked={screenLock}
          isRequired={screenReq}
          autoNumero={ctx.autoNumero}
          numeroPreview={ctx.numeroPreview}
        />
      )
    case 'vigencia':
      return (
        <VigenciaFields
          form={form}
          ro={ro}
          isVisible={screenVis}
          isLocked={screenLock}
          isRequired={screenReq}
          renovar={ctx.renovacaoLiberada ?? true}
        />
      )
    case 'valor':
      return (
        <ValoresFields
          form={form}
          ro={ro}
          isVisible={screenVis}
          isLocked={screenLock}
          isRequired={screenReq}
        />
      )
    case 'partes':
      return (
        <PartesFields
          form={form}
          ro={ro}
          contractId={ctx.contractId}
          onOpenSearch={ctx.onOpenSearch!}
          onNewPartner={ctx.onNewPartner!}
        />
      )
    case 'pagamentos':
      return (
        <LancamentosFields
          form={form}
          field="pagamentos"
          moedaCode={ctx.moedaCode}
          travado={ro}
          consulta={consulta}
          dualView={ctx.dualView}
        />
      )
    case 'recebimentos':
      return (
        <LancamentosFields
          form={form}
          field="recebimentos"
          moedaCode={ctx.moedaCode}
          travado={ro}
          consulta={consulta}
          dualView={ctx.dualView}
        />
      )
    case 'reajuste':
      return <ReajustesFields form={form} ro={ro} consulta={consulta} />
    case 'aditivos':
      return (
        <AditivosFields
          form={form}
          ro={consulta}
          onOpenCessaoSearch={ctx.onOpenCessaoSearch!}
          onActivate={ctx.onActivate!}
          onRevise={ctx.onRevise!}
        />
      )
    case 'documentos':
      return <DocumentosFields form={form} ro={ro} />
    case 'historico':
      return ctx.contractId ? (
        <ContractHistory contractId={ctx.contractId} reloadKey={ctx.reloadKey ?? 0} />
      ) : null
    default:
      return null // seção 100% personalizada: só os campos custom (abaixo)
  }
}

export function ContractCustomFields({
  fields,
  screenValues,
  onScreenChange,
  ro,
}: {
  fields: ScreenField[]
  screenValues: Record<string, string>
  onScreenChange: (fieldId: string, value: string) => void
  ro?: boolean
}) {
  if (fields.length === 0) return null
  return (
    <div className="grid grid-cols-2 gap-[var(--form-gap)] pt-1">
      {fields.map((f) => (
        <div key={f.id} className={f.type === 'textarea' ? 'col-span-2' : ''}>
          <Field label={f.label} required={f.required && !ro && !f.locked}>
            <ScreenCustomInput
              field={f}
              value={screenValues[fieldValueKey(f)] ?? ''}
              ro={ro || f.locked}
              onChange={(v) => onScreenChange(fieldValueKey(f), v)}
            />
          </Field>
        </div>
      ))}
    </div>
  )
}
