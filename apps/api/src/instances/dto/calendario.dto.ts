import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'

/* Corpo do PUT do calendário comercial (S-21). Antes era `Partial<StoredCalendar>` — uma
   interface, que o ValidationPipe não enxerga: qualquer campo passava. O service continua
   normalizando (ordena, tira repetidos, deriva `holidays`); aqui fica a forma. */

const MINUTOS_NO_DIA = 24 * 60

export class DiaNaoUtilDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'A data do dia não útil precisa estar no formato AAAA-MM-DD.',
  })
  date!: string

  @IsString()
  @MaxLength(200)
  name!: string

  @IsIn(['NACIONAL', 'ESTADUAL', 'MUNICIPAL', 'EMENDA', 'FOLGA'])
  kind!: 'NACIONAL' | 'ESTADUAL' | 'MUNICIPAL' | 'EMENDA' | 'FOLGA'
}

export class CalendarioDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  workdays?: number[]

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTOS_NO_DIA)
  startMinute?: number

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTOS_NO_DIA)
  endMinute?: number

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTOS_NO_DIA)
  breakStartMinute?: number | null

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MINUTOS_NO_DIA)
  breakEndMinute?: number | null

  /** Fuso em minutos em relação ao UTC (BRT = -180). */
  @IsOptional()
  @IsInt()
  @Min(-14 * 60)
  @Max(14 * 60)
  tzOffsetMinutes?: number

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => DiaNaoUtilDto)
  days?: DiaNaoUtilDto[]

  /** Derivado de `days` pelo service; aceito porque a tela devolve o objeto do GET. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  holidays?: string[]
}
