import type { NextFunction, Request, Response } from 'express'

/** Respostas da API carregam dado da organização: nada de guardar em cache de navegador
 *  nem de proxy (E-03). Um download de anexo ou um relatório guardado em cache de disco
 *  sobrevive ao logout e fica ao alcance de quem usar a mesma máquina depois.
 *  Quem precisar de cache (nenhuma rota hoje) sobrescreve o cabeçalho no handler. */
export function semCache(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Pragma', 'no-cache')
  next()
}
