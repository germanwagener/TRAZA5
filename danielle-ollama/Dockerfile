FROM ollama/ollama:latest
COPY ollama-entrypoint.sh /usr/local/bin/ollama-entrypoint.sh
RUN chmod +x /usr/local/bin/ollama-entrypoint.sh
ENTRYPOINT ["/usr/local/bin/ollama-entrypoint.sh"]
