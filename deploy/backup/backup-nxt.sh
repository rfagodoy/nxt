#!/usr/bin/env bash
# Backup do Nxt: banco + anexos, com verificação, cifra, cópia externa, retenção e
# aviso de falha. Equivalente ao backup-nxt.ps1; a lógica do backup mora no .sql.
#
# Lê tudo do backup.env (600 root):
#   DATABASE_URL_MIGRACAO     conexão do login de MANUTENÇÃO (nxt_migrate). O login da
#                             aplicação não tem permissão de backup, de propósito.
#   BACKUP_COPIA_PARA         cópia FORA da máquina (NAS montado, disco removível)
#   BACKUP_SEM_COPIA_EXTERNA  "sim" = dispensa explícita (homologação/teste)
#   BACKUP_CERTIFICADO        certificado que cifra o .bak (criar-certificado-backup.sql)
#   BACKUP_DIAS               retenção, em dias (padrão 14)
# As variáveis de ambiente COPIA_PARA, CERTIFICADO, DIAS e MOTIVO valem mais que o arquivo.
#
# Aviso (B-14): sucesso e falha vão para o journal/syslog (`logger -t nxt-backup`;
# ver com journalctl -t nxt-backup) e para $LOGS/backup-estado.json, que o
# verificar-instalacao lê. Falha que só aparece num .log não é aviso.
#
# O agendamento é feito por agendar-backup.sh. Rodar agora:
#   sudo /opt/nxt/deploy/backup/backup-nxt.sh

set -euo pipefail

CONFIG=${CONFIG:-/etc/nxt/backup.env}
DESTINO=${DESTINO:-/opt/nxt/backup}
STORAGE=${STORAGE:-/opt/nxt/storage}
LOGS=${LOGS:-/opt/nxt/logs}
SQLCMD=${SQLCMD:-sqlcmd}
MOTIVO=${MOTIVO:-}
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../linux/nxt-comum.sh
. "$AQUI/../linux/nxt-comum.sh"

ESTADO="$LOGS/backup-estado.json"
EXTRA=()

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$1"; }
avisar() { command -v logger >/dev/null && logger -t nxt-backup -p "user.$1" "$2" || true; }
erro() {
  printf '\n[%s] FALHOU: %s\n' "$(date '+%F %T')" "$1" >&2
  gravar_estado "$ESTADO" falha "$1" ${EXTRA[@]+"${EXTRA[@]}"} || true
  avisar err "Backup do Nxt FALHOU: $1"
  exit 1
}
# Qualquer comando que falhe sem passar por erro() (set -e) também vira aviso.
trap 'erro "comando inesperado falhou na linha $LINENO"' ERR

[[ -f "$CONFIG" ]] || erro "Configuração não encontrada: $CONFIG"

URL="$(ler_env "$CONFIG" DATABASE_URL_MIGRACAO)"
if [[ -z "$URL" ]]; then
  URL="$(ler_env "$CONFIG" DATABASE_URL)"
  [[ -n "$URL" ]] && log "AVISO: $CONFIG não tem DATABASE_URL_MIGRACAO; usando DATABASE_URL (credencial da aplicação). Rode o instalador com --database-url-migracao."
fi
[[ -n "$URL" ]] || erro "Nem DATABASE_URL_MIGRACAO nem DATABASE_URL em $CONFIG"
ler_conexao_sql "$URL" || erro 'Não consegui ler a conexão do banco.'

COPIA_PARA=${COPIA_PARA:-$(ler_env "$CONFIG" BACKUP_COPIA_PARA)}
SEM_COPIA="$(ler_env "$CONFIG" BACKUP_SEM_COPIA_EXTERNA)"
CERTIFICADO=${CERTIFICADO:-$(ler_env "$CONFIG" BACKUP_CERTIFICADO)}
CERTIFICADO=${CERTIFICADO:--}
DIAS=${DIAS:-$(ler_env "$CONFIG" BACKUP_DIAS)}
DIAS=${DIAS:-14}

ROTULO=$(date +%Y%m%d-%H%M)
MOTIVO_LIMPO="$(printf '%s' "$MOTIVO" | tr -cd 'A-Za-z0-9._-')"
[[ -n "$MOTIVO_LIMPO" ]] && ROTULO="$ROTULO-$MOTIVO_LIMPO"
ARQUIVO="$DESTINO/$SQL_BANCO-$ROTULO.bak"
CIFRADO=sim; [[ "$CERTIFICADO" == "-" ]] && CIFRADO=nao
EXTRA=("arquivo=$ARQUIVO" "cifrado=$CIFRADO" "copiaExterna=$COPIA_PARA" "motivo=$MOTIVO_LIMPO")

mkdir -p "$DESTINO"

log "Backup do banco $SQL_BANCO em $SQL_SERVIDOR"
# Senha pelo ambiente: com -P ela aparece na lista de processos para qualquer usuário.
# -C aceita o certificado do servidor (SQL Server em rede interna costuma ter
# certificado autoassinado); com certificado válido, pode sair.
SQLCMDPASSWORD="$SQL_SENHA" "$SQLCMD" -S "$SQL_SERVIDOR" -U "$SQL_USUARIO" -C -b -f i:65001 \
  -i "$AQUI/backup-sqlserver.sql" \
  -v BANCO="$SQL_BANCO" DESTINO="$DESTINO/" ROTULO="$ROTULO" CERTIFICADO="$CERTIFICADO" \
  || erro 'BACKUP DATABASE falhou (veja a mensagem do SQL Server acima).'

[[ -s "$ARQUIVO" ]] || erro "O SQL Server disse que gravou, mas $ARQUIVO não existe ou está vazio. Se o SQL Server for remoto ou estiver em container, DESTINO precisa ser um caminho que ELE enxergue."
log "Banco: $(du -h "$ARQUIVO" | cut -f1) em $ARQUIVO"

# Anexos: ficam FORA do banco. Restaurar só o banco devolve um sistema com documentos
# quebrados — link apontando para arquivo que não existe mais.
ANEXOS=""
if [[ -d "$STORAGE" ]]; then
  ANEXOS="$DESTINO/storage-$ROTULO.tar.gz"
  tar -czf "$ANEXOS" -C "$(dirname "$STORAGE")" "$(basename "$STORAGE")"
  log "Anexos: $(du -h "$ANEXOS" | cut -f1)"
else
  log "AVISO: pasta de anexos não encontrada ($STORAGE) — nada a arquivar"
fi

# Só o que ESTE backup gera: apagar por extensão levaria junto qualquer .bak alheio
# largado na pasta — risco real quando o destino é um compartilhamento de rede.
expurgar() {
  find "$1" -maxdepth 1 -type f \( -name "$SQL_BANCO-*.bak" -o -name 'storage-*.tar.gz' \) -mtime "+$DIAS" -print -delete | wc -l
}

# Cópia FORA da máquina: é o que separa "tenho backup" de "sobrevivo a perder o
# servidor". Disco, fonte e sala são pontos únicos de falha do destino primário.
if [[ -n "$COPIA_PARA" ]]; then
  mkdir -p "$COPIA_PARA" || erro "Destino externo inacessível ($COPIA_PARA). O backup LOCAL está íntegro em $DESTINO."
  COPIADOS=0
  for ORIGEM in "$ARQUIVO" "$ANEXOS"; do
    [[ -n "$ORIGEM" && -f "$ORIGEM" ]] || continue
    ALVO="$COPIA_PARA/$(basename "$ORIGEM")"
    cp -f "$ORIGEM" "$ALVO" || erro "Falha ao copiar para $COPIA_PARA. O backup LOCAL está íntegro em $DESTINO."
    # Tamanho conferido: cópia truncada por queda de rede é falha SILENCIOSA.
    [[ "$(stat -c%s "$ALVO")" == "$(stat -c%s "$ORIGEM")" ]] || erro "Cópia externa incompleta: $ALVO. Não confie nela."
    COPIADOS=$((COPIADOS + 1))
  done
  log "Cópia externa: $COPIADOS arquivo(s) em $COPIA_PARA"
  log "Retenção externa: $(expurgar "$COPIA_PARA") arquivo(s) com mais de $DIAS dias removido(s)"
fi

# Retenção: só apaga DEPOIS de o backup novo estar no disco, verificado e copiado para
# fora. Apagar antes deixaria uma janela sem nenhum backup válido.
log "Retenção: $(expurgar "$DESTINO") arquivo(s) com mais de $DIAS dias removido(s)"

AVISOS=""
[[ "$CERTIFICADO" == "-" ]] && AVISOS="backup NÃO cifrado (sem BACKUP_CERTIFICADO)"
if [[ -z "$COPIA_PARA" ]]; then
  if [[ "$SEM_COPIA" == "sim" ]]; then M='sem cópia externa (dispensada no backup.env)'
  else M='sem cópia externa: o backup está na mesma máquina que ele protege'; fi
  AVISOS="${AVISOS:+$AVISOS; }$M"
fi
trap - ERR
if [[ -n "$AVISOS" ]]; then
  log "AVISO: Backup concluído com aviso: $AVISOS."
  gravar_estado "$ESTADO" aviso "Backup concluído com aviso: $AVISOS." "${EXTRA[@]}"
  avisar warning "Backup do Nxt concluído com aviso: $AVISOS. Arquivo: $ARQUIVO"
else
  gravar_estado "$ESTADO" ok 'Backup concluído.' "${EXTRA[@]}"
  avisar info "Backup do Nxt concluído: $ARQUIVO"
fi
log 'Backup concluído.'
