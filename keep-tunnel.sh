#!/bin/bash
# Tunnel'ı sürekli canlı tut
while true; do
  cloudflared tunnel --url http://localhost:3000 --no-autoupdate > /tmp/cf.log 2>&1
  echo "[$(date)] tunnel öldü, 5 saniye sonra yeniden başlıyor..."
  sleep 5
done
