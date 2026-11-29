/* Senhas que aparecem em vazamentos (S-09). Lista embarcada, sem dependência e sem
 * chamada externa: o servidor nunca manda a senha (nem parte do hash) para fora.
 *
 * Duas conferências:
 *  1. a senha inteira, em minúsculas, está na lista de senhas completas;
 *  2. o "radical" — a senha sem números e símbolos nas pontas, com as trocas comuns
 *     de letra por símbolo desfeitas (@→a, 0→o, 1→i, 3→e, 4→a, 5→s, $→s, 7→t) — é
 *     uma palavra óbvia. É o que pega "Senha@2026", "Contratos2026!" e "P@ssw0rd1":
 *     quem tenta adivinhar começa exatamente por essas variações.
 *
 * Fonte: listas públicas das senhas mais usadas (internacionais e do Brasil), mais as
 * palavras deste sistema e do ramo (contrato, parceiro, nxt). */

const COMPLETAS = new Set([
  '1234567890',
  '0987654321',
  '12345678910',
  '123456789012',
  '1234512345',
  '1122334455',
  '1111111111',
  '0000000000',
  '1231231231',
  '1q2w3e4r5t',
  '1qaz2wsx3edc',
  'q1w2e3r4t5',
  'qwertyuiop',
  'asdfghjkl',
  'asdfghjkl1',
  'zxcvbnm123',
  'qazwsxedc1',
  'qwerty1234',
  'qwerty123456',
  'abcdefghij',
  'abcd123456',
  'abc1234567',
  'a1b2c3d4e5',
  'password123',
  'password1234',
  'passw0rd123',
  'iloveyou12',
  'iloveyou123',
  'princess12',
  'sunshine12',
  'football12',
  'baseball12',
  'superman12',
  'trustno123',
  'starwars12',
  'whatever12',
  'qwertyqwerty',
  'asdasdasd1',
  'zaq12wsxcde',
  'changeme123',
  'welcome123',
  'letmein123',
  'senha12345',
  'senha123456',
  'mudar12345',
  'mudar123456',
  'trocar1234',
  'brasil1234',
  'admin12345',
  'admin123456',
  'administrador',
  'administrator',
  'nxt1234567',
  'contratos123',
])

const RADICAIS = new Set([
  // internacionais
  'password',
  'passwd',
  'pass',
  'qwerty',
  'qwertyuiop',
  'asdf',
  'asdfgh',
  'asdfghjkl',
  'zxcvbnm',
  'qazwsx',
  'abc',
  'abcd',
  'abcdef',
  'abcdefgh',
  'abcdefghij',
  'iloveyou',
  'loveyou',
  'love',
  'admin',
  'administrator',
  'root',
  'user',
  'guest',
  'test',
  'tester',
  'testing',
  'welcome',
  'letmein',
  'changeme',
  'default',
  'secret',
  'master',
  'monkey',
  'dragon',
  'shadow',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'soccer',
  'superman',
  'batman',
  'starwars',
  'trustno',
  'whatever',
  'freedom',
  'hello',
  'charlie',
  'michael',
  'jordan',
  'jennifer',
  'computer',
  'internet',
  'login',
  'access',
  'manager',
  'qwe',
  'qweasd',
  'qweasdzxc',
  'killer',
  'pokemon',
  'naruto',
  'cookie',
  'flower',
  'summer',
  'winter',
  'spring',
  'autumn',
  'google',
  'microsoft',
  'windows',
  'samsung',
  'apple',
  'iphone',
  'android',
  'facebook',
  'instagram',
  'linkedin',
  // Brasil
  'senha',
  'minhasenha',
  'senhaforte',
  'novasenha',
  'mudar',
  'mudarsenha',
  'trocar',
  'trocarsenha',
  'alterar',
  'bemvindo',
  'bemvinda',
  'brasil',
  'brazil',
  'amor',
  'teamo',
  'flamengo',
  'corinthians',
  'palmeiras',
  'saopaulo',
  'santos',
  'gremio',
  'internacional',
  'cruzeiro',
  'atletico',
  'vasco',
  'botafogo',
  'fluminense',
  'bahia',
  'jesus',
  'deus',
  'deusefiel',
  'familia',
  'gabriel',
  'lucas',
  'mateus',
  'pedro',
  'maria',
  'joao',
  'jose',
  'ana',
  'juliana',
  'fernanda',
  'amanda',
  'beatriz',
  'camila',
  'carlos',
  'rafael',
  'daniel',
  'bruno',
  'felipe',
  'gustavo',
  'leonardo',
  'marcos',
  'thiago',
  'vitoria',
  'futebol',
  'teste',
  'usuario',
  'empresa',
  'sistema',
  'acesso',
  'entrar',
  'segredo',
  'principal',
  'padrao',
  'inicial',
  'provisoria',
  'temporaria',
  'administrador',
  'financeiro',
  'compras',
  'juridico',
  'contabil',
  'diretoria',
  'gerente',
  'suporte',
  'servidor',
  // deste sistema e do ramo
  'nxt',
  'nxtnxt',
  'nexti',
  'contrato',
  'contratos',
  'parceiro',
  'parceiros',
  'fornecedor',
  'fornecedores',
  'cliente',
  'clientes',
  'aditivo',
  'workflow',
  'processo',
  'processos',
])

const LEET: Record<string, string> = {
  '@': 'a',
  '4': 'a',
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '3': 'e',
  '5': 's',
  $: 's',
  '7': 't',
}

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** A senha sem números e símbolos nas pontas e com as trocas de letra desfeitas. */
export function radicalDaSenha(senha: string): string {
  const base = semAcento(senha.toLowerCase())
  const nucleo = base.replace(/^[^a-z]+/, '').replace(/[^a-z]+$/, '')
  return [...nucleo]
    .map((c) => LEET[c] ?? c)
    .join('')
    .replace(/[^a-z]/g, '')
}

function repetitiva(s: string): boolean {
  return new Set(s).size <= 3
}

/** Sequência do teclado ou do alfabeto (abcdef…, 123456…, qwerty…) do começo ao fim. */
function sequencial(s: string): boolean {
  const linhas = [
    'abcdefghijklmnopqrstuvwxyz',
    '01234567890',
    '09876543210',
    'qwertyuiop',
    'asdfghjkl',
    'zxcvbnm',
  ]
  return s.length >= 6 && linhas.some((l) => l.includes(s))
}

/** A senha é óbvia demais para valer, mesmo tendo o tamanho mínimo? */
export function senhaFraca(senha: string): boolean {
  const minusculas = semAcento((senha ?? '').toLowerCase())
  if (COMPLETAS.has(minusculas)) return true
  if (repetitiva(minusculas) || sequencial(minusculas)) return true
  const radical = radicalDaSenha(senha ?? '')
  if (radical.length === 0) return true // só números e símbolos
  if (RADICAIS.has(radical)) return true
  // a mesma palavra óbvia repetida ("nxtnxt", "senhasenha")
  for (const r of RADICAIS) {
    if (
      r.length >= 3 &&
      radical.length % r.length === 0 &&
      r.repeat(radical.length / r.length) === radical
    )
      return true
  }
  return sequencial(radical) || repetitiva(radical)
}
