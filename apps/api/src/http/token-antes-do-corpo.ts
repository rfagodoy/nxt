import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { JWT_ISSUER } from '../auth/jwt.constants'

/* Token conferido ANTES de ler o corpo (S-35).
 *
 * O `/api/import` aceita 12 MB de JSON, e o parser do Express roda antes dos guards do
 * Nest: sem isto, qualquer um — sem login — fazia a API ler e montar na memória 12 MB
 * por requisição antes de ouvir o 401. Aqui só a assinatura é conferida (barato e sem
 * banco); o guard de sempre continua decidindo o resto depois do parser. */
export function tokenValido(
  authorization: string | undefined,
  segredo: string | undefined,
  emissor: string,
): boolean {
  const m = /^Bearer\s+(\S+)$/.exec(authorization ?? '')
  if (!m || !segredo) return false
  try {
    jwt.verify(m[1], segredo, { algorithms: ['HS256'], issuer: emissor })
    return true
  } catch {
    return false
  }
}

export function tokenAntesDoCorpo(req: Request, res: Response, next: NextFunction): void {
  const authorization = req.headers.authorization
  if (
    tokenValido(
      typeof authorization === 'string' ? authorization : undefined,
      process.env.AUTH_JWT_SECRET,
      JWT_ISSUER,
    )
  ) {
    next()
    return
  }
  res.setHeader('Cache-Control', 'no-store')
  res.status(401).json({ statusCode: 401, message: 'Sua sessão terminou. Entre de novo.' })
}
