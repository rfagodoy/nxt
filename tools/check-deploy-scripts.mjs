#!/usr/bin/env node
/* Confere os scripts de implantação — as duas coisas que só quebram na máquina do
 * cliente, onde não há ninguém para depurar.
 *
 * 1. Todo .ps1 precisa de BOM UTF-8.
 *    O Windows Server traz PowerShell 5.1, que lê arquivo sem BOM como ANSI. Um
 *    "ç" vira dois bytes soltos e o PARSER QUEBRA — o instalador nem chega a rodar.
 *    Isso passou despercebido aqui porque o pwsh 7 (o desta máquina) assume UTF-8 e
 *    aceita o arquivo sem BOM: o script parece correto até chegar no servidor.
 *
 * 2. Todo .sh precisa de fim de linha LF.
 *    Com CRLF, o shell tenta executar "/bin/bash\r" e devolve "bad interpreter".
 *
 * Uso: node tools/check-deploy-scripts.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, extname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const ALVO = join(RAIZ, 'deploy')

function arquivos(dir) {
  const saida = []
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho))
    else saida.push(caminho)
  }
  return saida
}

const problemas = []
let conferidos = 0

for (const caminho of arquivos(ALVO)) {
  const ext = extname(caminho).toLowerCase()
  if (ext !== '.ps1' && ext !== '.sh') continue
  conferidos++
  const bytes = readFileSync(caminho)
  const rel = relative(RAIZ, caminho).replace(/\\/g, '/')

  if (ext === '.ps1') {
    const temBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    const temAcento = /[^\x00-\x7f]/.test(bytes.toString('utf8'))
    if (!temBom && temAcento) {
      problemas.push(
        `${rel}: .ps1 com caractere acentuado e SEM BOM UTF-8 — o PowerShell 5.1 do Windows Server não vai conseguir nem interpretar o arquivo.`,
      )
    }
  }

  if (ext === '.sh' && bytes.includes('\r\n')) {
    problemas.push(
      `${rel}: .sh com fim de linha CRLF — no Linux isso vira "bad interpreter: /bin/bash^M".`,
    )
  }
}

// 3. O nginx publica só o web.
const NGINX = join(ALVO, 'nginx', 'nxt.conf')
const nginx = readFileSync(NGINX, 'utf8').replace(/#.*$/gm, '')
if (/location\s+\/api\/?\s*\{/.test(nginx) || /location\s+\^~\s+\/api/.test(nginx)) {
  problemas.push(
    'deploy/nginx/nxt.conf: `location /api/` publica a API inteira — o navegador deve falar só com o web.',
  )
}
for (const bloco of nginx.matchAll(/location\s+([^{]*)\{([^}]*)\}/g)) {
  const alvo = bloco[1].trim()
  if (/proxy_pass\s+http:\/\/nxt_api/.test(bloco[2]) && alvo !== '= /api/health') {
    problemas.push(
      `deploy/nginx/nxt.conf: \`location ${alvo}\` manda para a API — só \`location = /api/health\` pode.`,
    )
  }
}
if (!/^\s*server_tokens\s+off\s*;/m.test(nginx)) {
  problemas.push(
    'deploy/nginx/nxt.conf: falta `server_tokens off;` — o nginx divulga a própria versão.',
  )
}
const xff = [...nginx.matchAll(/proxy_set_header\s+X-Forwarded-For\s+(\S+)\s*;/gi)].map((m) => m[1])
if (xff.length === 0 || xff.some((v) => v !== '$remote_addr')) {
  problemas.push(
    'deploy/nginx/nxt.conf: X-Forwarded-For tem de ser `$remote_addr` (sobrescrito), senão o cliente escolhe o próprio IP.',
  )
}

// 4. Nada de NEXT_PUBLIC_API_URL na implantação. Vale toda linha que não seja
// comentário nem a REMOÇÃO da variável antiga (a atualização limpa o web.env de
// quem já instalou: `.Remove(`, `grep -v`, `sed '/.../d'` ou `unset`). Documentação
// (.md) pode citar o nome para explicar a mudança.
const REMOCAO = /\.Remove\(|grep\s+-v|\/d['"]|\bunset\s/
for (const caminho of arquivos(ALVO)) {
  if (extname(caminho).toLowerCase() === '.md') continue
  const rel = relative(RAIZ, caminho).replace(/\\/g, '/')
  readFileSync(caminho, 'utf8')
    .split(/\r?\n/)
    .forEach((linha, i) => {
      if (!linha.includes('NEXT_PUBLIC_API_URL')) return
      if (/^\s*(#|\/\/|<!--)/.test(linha) || REMOCAO.test(linha)) return
      problemas.push(
        `${rel}:${i + 1}: usa NEXT_PUBLIC_API_URL — o web lê NXT_API_URL no servidor (http://127.0.0.1:3001).`,
      )
    })
}

console.log(`Scripts de implantação conferidos: ${conferidos}`)
if (problemas.length > 0) {
  console.error('\nREPROVADO:')
  for (const p of problemas) console.error(`  ✗ ${p}`)
  process.exit(1)
}
console.log('OK — scripts legíveis no destino e nginx publicando só o web.')
