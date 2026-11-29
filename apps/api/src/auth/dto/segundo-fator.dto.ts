import { IsString, MaxLength, MinLength } from 'class-validator'

/* Segundo fator (S-08). Os tetos de tamanho só barram lixo: quem decide se o código vale
   é a conferência (6 dígitos do aplicativo ou o código de recuperação). */

export class LoginSegundoFatorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  desafio: string

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  codigo: string
}

export class ConfirmarSegundoFatorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  codigo: string
}

export class DesativarSegundoFatorDto {
  @IsString()
  @MinLength(1)
  senha: string

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  codigo: string
}
