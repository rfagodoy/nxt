import { IsBoolean } from 'class-validator'

export class PermissaoDadosPessoaisDto {
  @IsBoolean({ message: 'Informe se o usuário pode ou não ver os dados pessoais.' })
  permitir: boolean
}
