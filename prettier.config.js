/** @type {import('prettier').Config} */
module.exports = {
  semi: false,
  singleQuote: true,
  trailingComma: 'all',
  printWidth: 100,
  tabWidth: 2,
  // o Git do Windows (core.autocrlf) entrega CRLF no checkout; o repositório guarda LF
  endOfLine: 'auto',
}
