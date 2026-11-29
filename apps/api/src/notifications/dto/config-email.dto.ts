import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { PORTAS_SMTP } from '../mail-settings.service'

/* Corpo do PUT da configuração de e-mail (S-21). Antes era uma interface, que o
   ValidationPipe não enxerga — dava para mandar até o `passwordEnc` cifrado. */
export class ConfigEmailDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  host?: string

  @IsOptional()
  @IsIn([...PORTAS_SMTP], { message: 'Porta não aceita. Use 25, 465, 587 ou 2525.' })
  port?: number

  @IsOptional()
  @IsIn(['NONE', 'SSL', 'STARTTLS'])
  security?: 'NONE' | 'SSL' | 'STARTTLS'

  @IsOptional()
  @IsString()
  @MaxLength(255)
  user?: string

  /** Ausente = mantém (se servidor, porta e usuário não mudaram); vazia = remove. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  password?: string

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fromName?: string

  @IsOptional()
  @IsString()
  @MaxLength(255)
  fromEmail?: string

  @IsOptional()
  @IsString()
  @MaxLength(255)
  replyTo?: string

  @IsOptional()
  @IsBoolean()
  allowSelfSigned?: boolean
}
