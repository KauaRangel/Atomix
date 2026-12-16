#!/bin/sh
set -eu

SECRET="/run/secrets/teledisco-bearer-token"

if [ ! -r "$SECRET" ]; then
    echo "Segredo TeleDisco indisponivel." >&2
    exit 1
fi

TOKEN="$(tr -d '\r\n' < "$SECRET")"

if [ -z "$TOKEN" ]; then
    echo "Segredo TeleDisco vazio." >&2
    exit 1
fi

printf '%s' "$TOKEN"