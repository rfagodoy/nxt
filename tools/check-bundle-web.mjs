/* Varredura do bundle do web (A-03, S-40e).
 *
 * Tudo que está em `apps/web/.next/static` é baixado por qualquer navegador. O
 * `import 'server-only'` protege os módulos que o têm; isto aqui pega o resto: um
 * import de servidor que escorregou para um componente cliente, um `NEXT_PUBLIC_`
 * com segredo, uma consulta SQL montada no cliente. Roda depois do build, no CI.
 *
 * Uso: node tools/check-bundle-web.mjs [pasta]   (padrão: apps/web/.next/static)
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative, extname } from 'node:path'

const ID = String.raw`[\w.\[\]"\x60]+`

export const PROIBIDOS = [
  {
    nome: 'Prisma Client',
    regex: /PrismaClient|@prisma\/client|\.prisma\/client|\bprisma\b/i,
    motivo: 'acesso ao banco só existe na API',
  },
  {
    nome: 'string de conexão SQL Server',
    regex: /sqlserver:\/\//i,
    motivo: 'endereço e senha do banco',
  },
  {
    nome: 'nome de segredo',
    regex: /\b(AUTH_JWT_SECRET|MAIL_ENCRYPTION_KEY|DATABASE_URL|ADMIN_PASSWORD|SMTP_PASS(WORD)?)\b/,
    motivo: 'variável de segredo do servidor',
  },
  {
    nome: 'SQL',
    regex: new RegExp(
      [
        String.raw`\bselect\s+(?:distinct\s+|top\s+\d+\s+)?(?:\*|${ID}(?:\s*,\s*${ID})*)\s+from\s+${ID}`,
        String.raw`\binsert\s+into\s+${ID}`,
        String.raw`\bdelete\s+from\s+${ID}`,
        String.raw`\bupdate\s+${ID}\s+set\s+${ID}\s*=`,
        String.raw`\b(?:create|alter|drop)\s+table\s+${ID}`,
      ].join('|'),
      'i',
    ),
    motivo: 'consulta ao banco não pertence ao navegador',
  },
  {
    nome: 'chave privada',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    motivo: 'material criptográfico',
  },
]

/* Só o que o navegador recebe. Os .map não são servidos em produção (o Next não os
   gera para o cliente sem `productionBrowserSourceMaps`), e conteriam o fonte inteiro. */
const EXTENSOES = new Set(['.js', '.mjs', '.cjs', '.css', '.json', '.html', '.txt'])

/* O NOME de uma variável mostrado como texto de ajuda numa tela (ex.: Configurações →
   E-mail pede "Defina MAIL_ENCRYPTION_KEY no ambiente") não vaza nada: o perigo é
   código do cliente LENDO a variável. Texto JSX compila para `children:"NOME"`. */
const textoDeTela = (texto, m) =>
  texto.slice(Math.max(0, m.index - 10), m.index) === 'children:"' &&
  texto[m.index + m[0].length] === '"'

/** @returns {{arquivo: string, nome: string, motivo: string, trecho: string}[]} */
export function varrerTexto(texto, arquivo) {
  const achados = []
  for (const p of PROIBIDOS) {
    const global = new RegExp(
      p.regex.source,
      p.regex.flags.includes('g') ? p.regex.flags : p.regex.flags + 'g',
    )
    const m = [...texto.matchAll(global)].find(
      (x) => !(p.nome === 'nome de segredo' && textoDeTela(texto, x)),
    )
    if (!m) continue
    const ini = Math.max(0, m.index - 50)
    const trecho = texto
      .slice(ini, Math.min(texto.length, m.index + m[0].length + 50))
      .replace(/\s+/g, ' ')
    achados.push({ arquivo, nome: p.nome, motivo: p.motivo, trecho: trecho.slice(0, 140) })
  }
  return achados
}

export function varrerPasta(pasta) {
  const achados = []
  const andar = (dir) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const caminho = join(dir, d.name)
      if (d.isDirectory()) andar(caminho)
      else if (EXTENSOES.has(extname(d.name).toLowerCase())) {
        achados.push(...varrerTexto(readFileSync(caminho, 'utf8'), relative(pasta, caminho)))
      }
    }
  }
  andar(pasta)
  return achados
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
  const pasta = process.argv[2] ?? join(raiz, 'apps', 'web', '.next', 'static')
  if (!existsSync(pasta) || !statSync(pasta).isDirectory()) {
    console.error(`Pasta ${pasta} não existe. Rode o build do web antes (npm run build).`)
    process.exit(2)
  }
  const achados = varrerPasta(pasta)
  if (achados.length) {
    console.error(`O bundle do navegador tem ${achados.length} trecho(s) que não deveria ter:`)
    for (const a of achados)
      console.error(`  - ${a.arquivo}: ${a.nome} (${a.motivo})\n      …${a.trecho}…`)
    process.exit(1)
  }
  console.log(`Bundle do web limpo (${pasta}).`)
}
