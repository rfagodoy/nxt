import { SetMetadata } from '@nestjs/common'

/* Declarações de acesso. Toda rota declara uma delas, na classe ou no método:
 *
 *   @Public()          aberta, sem sessão (public.decorator.ts)
 *   @Autenticado()     qualquer usuário com sessão válida
 *   @Roles('admin')    só os papéis listados (roles.decorator.ts)
 *
 * O RolesGuard global NEGA a rota que não declarar nada: esquecer a declaração fecha
 * a porta em vez de abri-la. A do método vence a da classe (ver declaracao-de-acesso.ts). */

export const AUTENTICADO_KEY = 'nxt:autenticado'
export const SENHA_PROVISORIA_KEY = 'nxt:senha-provisoria'
export const SEM_SEGUNDO_FATOR_KEY = 'nxt:sem-segundo-fator'

/** Liberada para qualquer usuário autenticado da organização. */
export const Autenticado = () => SetMetadata(AUTENTICADO_KEY, true)

/** Continua liberada enquanto o usuário tem senha provisória (troca obrigatória).
 *  Só a troca da própria senha e o `/auth/me` usam; todo o resto responde 403. */
export const PermiteSenhaProvisoria = () => SetMetadata(SENHA_PROVISORIA_KEY, true)

/** Continua liberada para o administrador que ainda não cadastrou o segundo fator (S-08).
 *  Só o `/auth/me`, a troca da própria senha e o cadastro do segundo fator usam. */
export const PermiteSemSegundoFator = () => SetMetadata(SEM_SEGUNDO_FATOR_KEY, true)
