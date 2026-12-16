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
if ollama list | grep -q 'qwen2.5:0.5b-instruct'; then
  ollama rm qwen2.5:0.5b-instruct || true
fi

if ! ollama list | grep -q 'smollm2:135m-instruct-q3_K_S'; then
  ollama pull smollm2:135m-instruct-q3_K_S
fi

# Precarga el modelo con pocos hilos para evitar que el arranque en frío se cancele.
curl -fsS --max-time 300 http://127.0.0.1:11434/api/generate -H 'Content-Type: application/json' -d '{"model":"smollm2:135m-instruct-q3_K_S","prompt":"OK","stream":false,"keep_alive":"30m","options":{"num_predict":1,"num_ctx":512,"num_thread":8}}' >/dev/null || true

wait "$server_pid"
