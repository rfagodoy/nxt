import { Type } from 'class-transformer'
import {
  IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, ValidateNested,
} from 'class-validator'

/* ─── Definição da Tela (Screen) ─────────────────────────────────────────── */

export class ScreenFieldOptionDto {
  @IsString() value!: string
  @IsString() label!: string
}

export class ScreenFieldValidationDto {
  @IsOptional() @IsInt() maxLength?: number
  @IsOptional() min?: number
  @IsOptional() max?: number
  @IsOptional() @IsString() pattern?: string
}

export class ScreenFieldDto {
  @IsString() id!: string
  /** Identidade do CAMPO no tipo (compartilhada pelas telas). Ausente = campo novo:
   *  o servidor adota o próprio id como chave. Ver ScreenField.fieldKey no schema. */
  @IsOptional() @IsString() fieldKey?: string
  @IsOptional() @IsString() sectionId?: string
  @IsString() name!: string
  @IsString() label!: string
  @IsString() type!: string
  @IsString() source!: string            // NATIVE | CUSTOM
  @IsOptional() @IsString() nativeKey?: string
  @IsString() mode!: string              // [LEGADO] VIEW | EDIT — não é trava (ver `locked`)
  @IsOptional() @IsBoolean() locked?: boolean    // campo TRAVADO: mostra o valor, não aceita alteração
  @IsOptional() @IsBoolean() visible?: boolean   // nativo: liga/desliga no cadastro
  @IsBoolean() required!: boolean
  @IsOptional() @IsString() placeholder?: string
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ScreenFieldOptionDto)
  options?: ScreenFieldOptionDto[]
  @IsOptional() @ValidateNested() @Type(() => ScreenFieldValidationDto)
  validation?: ScreenFieldValidationDto
  @IsOptional() @IsArray() @IsString({ each: true })
  hiddenCategories?: string[]   // tipos de parceiro onde o campo é oculto (visibilidade por tipo)
  @IsOptional() @IsArray() @IsString({ each: true })
  requiredCategories?: string[] // tipos de parceiro onde o campo é obrigatório (por tipo; ausente = required global)
  @IsInt() order!: number
}

export class ScreenSectionDto {
  @IsString() id!: string
  /** Identidade da SEÇÃO na tela. Ausente = seção nova: o servidor adota o próprio id.
   *  Sem ela de volta, o servidor recalculava a chave a partir do `id` e a seção
   *  espelhada (id novo, chave da origem) derivava — a linha era apagada e recriada com
   *  a chave errada, e a propagação seguinte criava uma SEGUNDA seção de mesmo nome. */
  @IsOptional() @IsString() sectionKey?: string
  @IsString() label!: string
  @IsString() name!: string
  @IsOptional() @IsString() source?: string      // NATIVE | CUSTOM
  @IsOptional() @IsString() nativeKey?: string
  @IsOptional() @IsBoolean() visible?: boolean
  /** Seção SOMENTE CONSULTA: nenhum campo dela é editável. */
  @IsOptional() @IsBoolean() locked?: boolean
  @IsInt() order!: number
  @IsBoolean() defaultOpen!: boolean
}

export class SaveScreenDto {
  @IsString() name!: string
  @IsOptional() @IsString() description?: string
  @IsString() subjectType!: string       // FORNECEDOR | CONTRATO | GENERICA
  @IsOptional() @IsString() status?: string
  @IsOptional() @IsBoolean() isDefault?: boolean
  @IsOptional() @IsBoolean() isSystem?: boolean
  /** Tela SOMENTE CONSULTA: nenhum campo é editável, independente do `mode` de cada campo. */
  @IsOptional() @IsBoolean() readOnly?: boolean
  @IsArray() @ValidateNested({ each: true }) @Type(() => ScreenSectionDto)
  sections!: ScreenSectionDto[]
  @IsArray() @ValidateNested({ each: true }) @Type(() => ScreenFieldDto)
  fields!: ScreenFieldDto[]
  /**
   * CHAVES de campos personalizados que o usuário mandou excluir do TIPO.
   *
   * Exclusão é DITA, nunca deduzida. Antes o servidor inferia "excluir do tipo" a partir
   * de "não veio no payload", e três caminhos omitiam campo sem querer — editar um campo
   * (a gaveta remontava o objeto sem a chave), excluir uma seção, ou salvar de uma aba
   * aberta antes de um colega criar o campo em outra tela. Qualquer um deles apagava o
   * campo de todas as telas e órfanava os valores já preenchidos.
   */
  @IsOptional() @IsArray() @IsString({ each: true })
  removedFieldKeys?: string[]
}

/* ─── Valores preenchidos (ScreenFieldValue) ─────────────────────────────── */

export class ScreenValueDto {
  @IsString() fieldId!: string
  /** Valor canônico como texto (multiselect/checkbox chegam já serializados). */
  @IsString() value!: string
}

export class PutValuesDto {
  @IsString() subjectType!: string        // PARTNER | CONTRACT | PROCESS_INSTANCE
  @IsString() subjectId!: string
  @IsArray() @ValidateNested({ each: true }) @Type(() => ScreenValueDto)
  values!: ScreenValueDto[]
}

/** Leitura em lote: valores de VÁRIOS subjects de uma vez (listagem/exportação). */
export class BatchValuesDto {
  @IsString() subjectType!: string        // PARTNER | CONTRACT | PROCESS_INSTANCE
  @IsArray() @IsString({ each: true })
  subjectIds!: string[]
}

/** Corpo do "Duplicar tela" (S-21): só o nome opcional da cópia. */
export class DuplicarTelaDto {
  @IsOptional() @IsString() @MaxLength(200)
  name?: string
}
