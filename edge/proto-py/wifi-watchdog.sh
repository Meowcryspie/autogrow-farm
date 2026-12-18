#!/bin/bash
# Safe Wi-Fi power-save & link-recovery watchdog for Raspberry Pi 3B (brcmfmac)
# Pings only the local router default gateway so ISP outages never interrupt local LAN mode.

iw dev wlan0 set power_save off 2>/dev/null || true

FAIL_COUNT=0
while true; do
  sleep 60
  GW_IP=$(ip route | awk '/default/ {print $3; exit}')
  if [ -n "$GW_IP" ] && ping -c 1 -W 2 "$GW_IP" >/dev/null 2>&1; then
    FAIL_COUNT=0
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    if [ "$FAIL_COUNT" -ge 3 ]; then
      logger -t autogrow-wifi "Local gateway unreachable for 3 checks; reconnecting wlan0"
      wpa_cli -i wlan0 reconnect >/dev/null 2>&1 || true
      FAIL_COUNT=0
    fi
  fi
done
