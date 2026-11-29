#!/usr/bin/env bash
# Funções comuns dos scripts de implantação do Linux (instalador, backup, volta e
# verificação). Equivalente ao deploy/windows/nxt-comum.ps1.
#
# Por que existe: a lógica que decide alguma coisa — comparar versões, montar o .env,
# ler a conexão do banco — ficava no meio do instalador, onde só dava para testar
# instalando. Aqui ela é pequena e tem teste (testes/nxt-comum.testes.sh).
#
# Uso: . "$(dirname "$0")/nxt-comum.sh"     (não executa nada sozinho)

# ── Versão ─────────────────────────────────────────────────────────────────────

# Compara duas versões X.Y.Z e imprime -1, 0 ou 1. Aceita "v" na frente e sufixo de
# codinome ("3.0.0-codd"). Falha (código 2) se não for versão: comparar texto inválido
# como se fosse zero deixaria instalar por cima de qualquer coisa.
comparar_versao() {
  local re='^v?([0-9]+)\.([0-9]+)\.([0-9]+)'
  local a1 a2 a3 b1 b2 b3
  [[ "$1" =~ $re ]] || { echo "Versão inválida: '$1' (esperado X.Y.Z)." >&2; return 2; }
  a1=${BASH_REMATCH[1]}; a2=${BASH_REMATCH[2]}; a3=${BASH_REMATCH[3]}
  [[ "$2" =~ $re ]] || { echo "Versão inválida: '$2' (esperado X.Y.Z)." >&2; return 2; }
  b1=${BASH_REMATCH[1]}; b2=${BASH_REMATCH[2]}; b3=${BASH_REMATCH[3]}
  local pa=("$a1" "$a2" "$a3") pb=("$b1" "$b2" "$b3") i
  for i in 0 1 2; do
    if (( 10#${pa[$i]} < 10#${pb[$i]} )); then echo -1; return 0; fi
    if (( 10#${pa[$i]} > 10#${pb[$i]} )); then echo 1; return 0; fi
  done
  echo 0
}

# Versão do package.json da raiz de uma instalação ou de uma origem (vazio se não há).
versao_da_pasta() {
  local pkg="$1/package.json"
  [[ -f "$pkg" ]] || return 0
  sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$pkg" | head -1
}

# ── Arquivos .env ──────────────────────────────────────────────────────────────

# Valor de uma variável num .env (a última ocorrência vence, como no systemd).
ler_env() {
  [[ -f "$1" ]] || return 0
  grep -E "^$2=" "$1" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true
}

# Define (ou troca) uma variável num .env, preservando o resto do arquivo.
definir_env() {
  local arquivo="$1" chave="$2" valor="$3" tmp
  tmp="$(mktemp)"
  [[ -f "$arquivo" ]] && grep -Ev "^$chave=" "$arquivo" > "$tmp" || true
  printf '%s=%s\n' "$chave" "$valor" >> "$tmp"
  cat "$tmp" > "$arquivo"
  rm -f "$tmp"
}

# Ajusta o web.env da instalação, no lugar:
#  · NXT_API_URL: endereço interno da API, lido pelo servidor do Next em tempo de
#    execução. O navegador nunca fala com a API direto (decisão do PO, 29/11/2026).
#  · Remove toda chave NEXT_PUBLIC_*: elas são embutidas no bundle no BUILD; num .env
#    de execução não fazem nada além de confundir quem lê.
# Imprime os nomes removidos (um por linha), para o instalador avisar.
ajustar_web_env() {
  local arquivo="$1" porta_api="${2:-3001}" tmp
  [[ -f "$arquivo" ]] || : > "$arquivo"
  grep -E '^NEXT_PUBLIC_[A-Za-z0-9_]*=' "$arquivo" | cut -d= -f1 || true
  tmp="$(mktemp)"
  grep -Ev '^NEXT_PUBLIC_[A-Za-z0-9_]*=' "$arquivo" > "$tmp" || true
  cat "$tmp" > "$arquivo"
  rm -f "$tmp"
  definir_env "$arquivo" NODE_ENV production
  [[ -n "$(ler_env "$arquivo" PORT)" ]] || definir_env "$arquivo" PORT 3000
  definir_env "$arquivo" NXT_API_URL "http://127.0.0.1:$porta_api"
}

# ── Segredos ───────────────────────────────────────────────────────────────────

novo_segredo() { head -c 48 /dev/urandom | base64 | tr -d '\n'; }

# ── Permissões (D-08) ──────────────────────────────────────────────────────────

# Tabela "caminho dono:grupo modo" do que a instalação precisa ter. Pura: o instalador
# aplica, a verificação confere, o teste lê — os três usam a mesma lista.
#   $1 raiz (/opt/nxt)  $2 pasta de config (/etc/nxt)  $3 usuário do serviço (nxt)
#   $4 grupo do SQL Server local que grava o .bak (mssql), vazio se o banco é remoto
# A aplicação é de root e ninguém mais grava nela; o usuário do serviço grava só em
# storage (anexos) e no cache do Next. Backup sem o usuário do serviço: o .bak tem
# todos os dados. backup.env (credencial de migração e backup) só root lê.
permissoes_esperadas() {
  local raiz="$1" config="$2" usuario="$3" grupo_sql="${4:-}"
  printf '%s root:root 755\n' "$raiz"
  printf '%s %s:%s 750\n' "$raiz/storage" "$usuario" "$usuario"
  printf '%s %s:%s 750\n' "$raiz/apps/web/.next/cache" "$usuario" "$usuario"
  printf '%s root:root 750\n' "$raiz/logs"
  if [[ -n "$grupo_sql" ]]; then
    printf '%s root:%s 770\n' "$raiz/backup" "$grupo_sql"
  else
    printf '%s root:root 700\n' "$raiz/backup"
  fi
  printf '%s root:%s 750\n' "$config" "$usuario"
  printf '%s root:%s 640\n' "$config/api.env" "$usuario"
  printf '%s root:%s 640\n' "$config/web.env" "$usuario"
  printf '%s root:root 600\n' "$config/backup.env"
}
