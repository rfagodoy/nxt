/* Rotas que abrem sem sessão por decisão de LGPD (P-11): o aviso de privacidade tem de
   ser lido ANTES de entrar — o link fica na tela de login. Exata, para não abrir por
   engano uma rota parecida (ex.: /settings/privacidade, que é do admin). */

export const ROTA_DO_AVISO = '/privacidade'

export function ehAvisoDePrivacidade(pathname: string): boolean {
  return pathname === ROTA_DO_AVISO || pathname === `${ROTA_DO_AVISO}/`
}
