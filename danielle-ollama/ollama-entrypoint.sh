#!/bin/sh
set -eu

ollama serve &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' INT TERM

until ollama list >/dev/null 2>&1; do
  sleep 1
done

if ! ollama list | grep -q 'qwen2.5:1.5b'; then
  ollama pull qwen2.5:1.5b
fi

wait "$server_pid"
