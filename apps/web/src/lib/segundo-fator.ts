/* Regras de tela do segundo fator (S-08). Funções puras, testadas sem navegador. */

/** Chave em grupos de 4 ("ABCD EFGH …"): é assim que se digita sem se perder. */
export function agruparSegredo(segredo: string): string {
  return segredo.replace(/(.{4})(?=.)/g, '$1 ')
}

/** Texto para copiar ou baixar os códigos de recuperação. */
export function textoDosCodigos(codigos: string[], agora: Date = new Date()): string {
  return [
    'Nxt — códigos de recuperação do segundo fator',
    `Gerados em ${agora.toLocaleDateString('pt-BR')}. Cada código vale uma vez.`,
    '',
    ...codigos,
    '',
  ].join('\n')
}
