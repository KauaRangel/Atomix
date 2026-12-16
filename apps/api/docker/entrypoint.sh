#!/bin/bash
set -Eeuo pipefail

MOUNT="/media/library-3"
CONFIG="/run/rclone/rclone.conf"
CACHE="/var/cache/atomix-teledisco"
TELEDISCO_URL="${TELEDISCO_WEBDAV_URL:-http://host.docker.internal:53235/}"
TELEDISCO_WAIT_SECONDS="${TELEDISCO_MOUNT_WAIT_SECONDS:-45}"

RCLONE_PID=""
API_PID=""

cleanup() {
    echo "[Atomix] Encerrando processos..."

    if [ -n "$API_PID" ]; then
        kill "$API_PID" 2>/dev/null || true
    fi

    if [ -n "$RCLONE_PID" ]; then
        kill "$RCLONE_PID" 2>/dev/null || true
        wait "$RCLONE_PID" 2>/dev/null || true
    fi

    fusermount3 -uz "$MOUNT" 2>/dev/null || true
}

drop_teledisco() {
    local reason="$1"
    echo "[Atomix] $reason API sobe sem library-3."

    if [ -n "$RCLONE_PID" ]; then
        kill "$RCLONE_PID" 2>/dev/null || true
        wait "$RCLONE_PID" 2>/dev/null || true
        RCLONE_PID=""
    fi

    fusermount3 -uz "$MOUNT" 2>/dev/null || true
}

trap cleanup EXIT TERM INT

echo "[Atomix] Preparando TeleDisco..."
echo "[Atomix] WebDAV: $TELEDISCO_URL"

mkdir -p "$MOUNT" "$CACHE" /run/rclone
chmod 700 /run/rclone

if [ ! -r /run/secrets/teledisco-bearer-token ]; then
    drop_teledisco "Segredo TeleDisco nao encontrado."
else
    cat > "$CONFIG" <<EOFCONFIG
[teledisco]
type = webdav
url = ${TELEDISCO_URL}
vendor = other
bearer_token_command = /usr/local/bin/atomix-teledisco-token
EOFCONFIG

    chmod 600 "$CONFIG"

    echo "[Atomix] Iniciando montagem FUSE..."

    rclone mount teledisco: "$MOUNT" \
        --config "$CONFIG" \
        --read-only \
        --vfs-cache-mode full \
        --vfs-cache-max-size 10G \
        --vfs-cache-max-age 168h \
        --vfs-read-chunk-size 16M \
        --vfs-read-chunk-size-limit 256M \
        --buffer-size 1M \
        --dir-cache-time 10s \
        --poll-interval 0 \
        --contimeout 10s \
        --timeout 15s \
        --retries 1 \
        --low-level-retries 1 \
        --cache-dir "$CACHE" \
        --log-level INFO &

    RCLONE_PID=$!

    READY=0

    for i in $(seq 1 "$TELEDISCO_WAIT_SECONDS"); do
        if ! kill -0 "$RCLONE_PID" 2>/dev/null; then
            drop_teledisco "rclone encerrou antes da montagem."
            break
        fi

        if mountpoint -q "$MOUNT"; then
            READY=1
            break
        fi

        sleep 1
    done

    if [ "$READY" -eq 1 ] && [ -n "$RCLONE_PID" ]; then
        # Montagem FUSE sozinha nao basta: token/porta errados geram I/O error e travam a API.
        if timeout 8 ls "$MOUNT" >/dev/null 2>&1; then
            echo "[Atomix] TeleDisco montado e legivel em $MOUNT"
        else
            drop_teledisco "TeleDisco montou, mas a leitura falhou (token/porta/auth)."
        fi
    elif [ -n "$RCLONE_PID" ]; then
        drop_teledisco "Timeout aguardando TeleDisco (${TELEDISCO_WAIT_SECONDS}s)."
    fi
fi

echo "[Atomix] Iniciando API NestJS..."

node /usr/src/app/dist/main.js &
API_PID=$!

set +e
if [ -n "$RCLONE_PID" ]; then
    EXITED_PID=""
    wait -n -p EXITED_PID "$RCLONE_PID" "$API_PID"
    STATUS=$?

    if [ "$EXITED_PID" = "$RCLONE_PID" ]; then
        echo "[Atomix] rclone encerrou; API continua sem library-3."
        RCLONE_PID=""
        wait "$API_PID"
        STATUS=$?
        exit "$STATUS"
    fi

    echo "[Atomix] API encerrou inesperadamente."
    exit "$STATUS"
fi

wait "$API_PID"
STATUS=$?
echo "[Atomix] API encerrou com codigo $STATUS."
exit "$STATUS"
