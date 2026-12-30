#!/bin/sh
# Sobe o servidor para a VPS (hostinger, desde 29/12/2026). Rode da raiz do hidratei-orla. Não mexe no /etc/hidratei-cadastro.env.
set -eu
ssh hostinger 'mkdir -p /opt/hidratei-cadastro/servidor /opt/hidratei-cadastro/docs'
scp -q package.json hostinger:/opt/hidratei-cadastro/
scp -q servidor/servidor.mjs hostinger:/opt/hidratei-cadastro/servidor/
scp -q docs/logica.js hostinger:/opt/hidratei-cadastro/docs/
scp -q servidor/vps/hidratei-cadastro.service hostinger:/etc/systemd/system/
scp -q servidor/vps/cadastro.caddy hostinger:/etc/caddy/
ssh hostinger 'caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null && systemctl reload caddy && systemctl daemon-reload && systemctl restart hidratei-cadastro && sleep 1 && systemctl is-active hidratei-cadastro'
