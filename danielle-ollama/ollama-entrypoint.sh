#!/bin/sh
set -eu

ollama serve &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' INT TERM

until ollama list >/dev/null 2>&1; do
  sleep 1
done

if ollama list | grep -q 'qwen2.5:1.5b'; then
  ollama rm qwen2.5:1.5b || true
fi

if ! ollama list | grep -q 'qwen2.5:0.5b-instruct'; then
  ollama pull qwen2.5:0.5b-instruct
fi

# Precarga el modelo para que el primer mensaje no tenga que esperar el arranque en frío.
ollama run qwen2.5:0.5b-instruct "Respond OK" >/dev/null 2>&1 || true

wait "$server_pid"
