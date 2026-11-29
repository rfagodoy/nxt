import { IsOptional, IsString, MaxLength } from 'class-validator'

/**
 * Pedido do titular (P-08). Fica no registro de LGPD — por isso NÃO leva nome, CPF nem
 * contato de quem pediu: só o protocolo e o canal, que permitem achar o pedido no
 * sistema de atendimento da empresa.
 */
export class PedidoTitularDto {
  @IsOptional()
  @IsString({ message: 'O protocolo deve ser um texto.' })
  @MaxLength(60, { message: 'O protocolo pode ter até 60 caracteres.' })
  protocolo?: string

  @IsOptional()
  @IsString({ message: 'O canal deve ser um texto.' })
  @MaxLength(60, { message: 'O canal pode ter até 60 caracteres.' })
  canal?: string

  @IsOptional()
  @IsString({ message: 'A observação deve ser um texto.' })
  @MaxLength(500, { message: 'A observação pode ter até 500 caracteres.' })
  observacao?: string
}
