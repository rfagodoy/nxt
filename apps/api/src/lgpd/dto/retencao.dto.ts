import { IsInt, IsOptional, Max, Min } from 'class-validator'

/** Prazos em dias; vazio (null) = desligado. A regra completa está em lgpd/retencao.ts. */
export class PrazosRetencaoDto {
  @IsOptional()
  @IsInt({ message: 'O prazo de parceiro inativo deve ser um número inteiro de dias.' })
  @Min(1, { message: 'O prazo de parceiro inativo deve ser de pelo menos 1 dia.' })
  @Max(36500, { message: 'O prazo de parceiro inativo passou do limite de 36500 dias.' })
  parceiroInativoDias?: number | null

  @IsOptional()
  @IsInt({ message: 'O prazo da trilha deve ser um número inteiro de dias.' })
  @Min(1, { message: 'O prazo da trilha deve ser de pelo menos 1 dia.' })
  @Max(36500, { message: 'O prazo da trilha passou do limite de 36500 dias.' })
  trilhaDias?: number | null

  @IsOptional()
  @IsInt({ message: 'O prazo dos anexos deve ser um número inteiro de dias.' })
  @Min(1, { message: 'O prazo dos anexos deve ser de pelo menos 1 dia.' })
  @Max(36500, { message: 'O prazo dos anexos passou do limite de 36500 dias.' })
  anexosDias?: number | null
}
