/* CSP das respostas que não são página (/api, /bff — JSON e arquivos): não rodam nada.
 *
 * Fica na raiz do web, e não em src/, porque o next.config.ts a importa e o pacote de
 * produção não leva src/ (o Next roda do .next). Em src/, o `next start` do pacote caía
 * com "Cannot find module './src/lib/csp'" (achado do CI, 29/11/2026). */
export const CSP_SEM_PAGINA =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
