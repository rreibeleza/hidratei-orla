#!/bin/sh
# Sobe o servidor para a VPS (contabo). Rode da raiz do hidratei-orla. Não mexe no /etc/hidratei-cadastro.env.
set -eu
ssh contabo 'mkdir -p /opt/hidratei-cadastro/servidor /opt/hidratei-cadastro/docs'
scp -q package.json contabo:/opt/hidratei-cadastro/
scp -q servidor/servidor.mjs contabo:/opt/hidratei-cadastro/servidor/
scp -q docs/logica.js contabo:/opt/hidratei-cadastro/docs/
scp -q servidor/vps/hidratei-cadastro.service contabo:/etc/systemd/system/
scp -q servidor/vps/cadastro.caddy contabo:/etc/caddy/
ssh contabo 'caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null && systemctl reload caddy && systemctl daemon-reload && systemctl restart hidratei-cadastro && sleep 1 && systemctl is-active hidratei-cadastro'
