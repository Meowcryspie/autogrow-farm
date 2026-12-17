import { useState, useEffect, useRef, useCallback } from 'react';
import type { ActuatorState, AlarmEvent, ZoneSetpoint } from '@autogrow/shared';

export type GatewayRouteMode = 'DIRECT_LAN' | 'CLOUD_RELAY' | 'DEMO';

export interface GatewayPeerClient {
  id: string;
  ip: string;
  role: string;
  connected_at: string;
}

export interface GatewayHardwareTelemetry {
  gatewayId: string;
  hardwareUid: string;
  cpuTempC: number | null;
  memFreeMb: number | null;
  uptimeSeconds: number;
  osUptimeSeconds: number | null;
  controllerAttached: boolean;
  usbDevices: Array<{ port: string; model: string; serial: string; status: string }>;
  lastUsbScanAt?: string;
  connectedWsClients: number;
  scadaClients: number;
  mobileClients: number;
  wsClients: GatewayPeerClient[];
  lastPing?: { id: string; source: string; message: string; timestamp: string } | null;
  lastCommand?: {
    command_id: string;
    actuator_id: string;
    action: string;
    duration_sec: number;
    issued_by: string;
    executed_at: string;
  } | null;
  relayMode?: boolean;
  piRelayOnline?: boolean;
}

export interface LiveTelemetryState {
  metrics: Record<string, number>;
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  lastUpdated: string;
  connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  routeMode: GatewayRouteMode;
  activeHttpBase: string;
  lanUrl: string;
  cloudUrl: string;
  linkNotice: string | null;
  gatewayTelemetry: GatewayHardwareTelemetry | null;
  configureGateways: (lanUrl: string, cloudUrl: string) => Promise<void>;
  resetToDemo: () => void;
  scanUsbBus: () => Promise<{ ok: boolean; message: string }>;
  sendPing: (message?: string) => Promise<boolean>;
  emitTestAlarm: () => Promise<boolean>;
}

const STORAGE_LAN_KEY = 'autogrow_scada_lan_url';
const STORAGE_CLOUD_KEY = 'autogrow_scada_cloud_url';

function normalizeHttpUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function toWsUrl(httpBase: string): string {
  const parsed = new URL(httpBase);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${parsed.host}/ws?client=scada`;
}

function loadStoredUrl(key: string): string {
  try {
    return normalizeHttpUrl(localStorage.getItem(key) || '');
  } catch {
    return '';
  }
}

function saveStoredUrl(key: string, val: string): void {
  try {
    if (val) localStorage.setItem(key, val);
    else localStorage.removeItem(key);
  } catch {
    // ignore storage restriction
  }
}

async function probeEdgeHealth(httpBase: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${httpBase}/api/status`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function useFarmWebSocket(): LiveTelemetryState {
  const [lanUrl, setLanUrl] = useState<string>(() => loadStoredUrl(STORAGE_LAN_KEY));
  const [cloudUrl, setCloudUrl] = useState<string>(() => loadStoredUrl(STORAGE_CLOUD_KEY));
  const [activeHttpBase, setActiveHttpBase] = useState<string>('');
  const [routeMode, setRouteMode] = useState<GatewayRouteMode>('DEMO');
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [gatewayTelemetry, setGatewayTelemetry] = useState<GatewayHardwareTelemetry | null>(null);

  const [telemetry, setTelemetry] = useState<{
    metrics: Record<string, number>;
    actuators: Record<string, ActuatorState>;
    active_alarms: AlarmEvent[];
    setpoint: ZoneSetpoint | null;
    lastUpdated: string;
    connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  }>({
    metrics: {
      ec: 2.35,
      ph: 5.82,
      vpd: 1.15,
      temp_air: 22.4,
      humidity: 72.0,
      vwc: 64.5,
      ppfd: 450,
      water_temp: 20.8
    },
    actuators: {},
    active_alarms: [],
    setpoint: null,
    lastUpdated: new Date().toISOString(),
    connectionStatus: 'CONNECTING'
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const generationRef = useRef<number>(0);

  const cleanupTransport = useCallback(() => {
    if (reconnectRef.current) {
      clearTimeout(reconnectRef.current);
      reconnectRef.current = null;
    }
    if (demoTimerRef.current) {
      clearInterval(demoTimerRef.current);
      demoTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close failure
      }
      wsRef.current = null;
    }
  }, []);

  const connectLoop = useCallback(
    async (lan: string, cloud: string) => {
      cleanupTransport();
      const myGen = ++generationRef.current;

      const host = window.location.hostname || 'localhost';
      const isHttpsOrigin = window.location.protocol === 'https:';
      const isHostedStatic = host.includes('github.io') || host.includes('vercel.app');

      // Pure Demo fallback ONLY when no gateway URLs are configured
      if (!lan && !cloud) {
        if (isHostedStatic) {
          setRouteMode('DEMO');
          setActiveHttpBase('');
          setGatewayTelemetry(null);
          setLinkNotice(null);
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTED' }));
          demoTimerRef.current = setInterval(() => {
            setTelemetry((prev) => ({
              ...prev,
              metrics: {
                ...prev.metrics,
                ec: Math.max(1.5, Math.min(2.5, Number((prev.metrics.ec + (Math.random() * 0.04 - 0.02)).toFixed(2)))),
                ph: Math.max(5.6, Math.min(6.2, Number((prev.metrics.ph + (Math.random() * 0.02 - 0.01)).toFixed(2)))),
                temp_air: Number((prev.metrics.temp_air + (Math.random() * 0.2 - 0.1)).toFixed(1)),
                co2: Math.round(750 + Math.random() * 30),
                vwc: Number((64.0 + Math.random() * 0.8).toFixed(1))
              },
              lastUpdated: new Date().toISOString(),
              connectionStatus: 'CONNECTED'
            }));
          }, 2000);
          return;
        }

        // Local dev default: check local edge on :8080 if running; otherwise Demo gracefully
        const defaultEdge = `http://${host}:8080`;
        const hasLocalEdge = await probeEdgeHealth(defaultEdge, 700);
        if (generationRef.current !== myGen) return;
        if (!hasLocalEdge) {
          setRouteMode('DEMO');
          setActiveHttpBase('');
          setGatewayTelemetry(null);
          setLinkNotice('No Gateway URL saved yet — showing Demo Preview. Click Gateway Link to connect to your Pi.');
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTED' }));
          return;
        }
        lan = defaultEdge;
      }

      let chosenBase = '';
      let chosenMode: GatewayRouteMode = 'DIRECT_LAN';
      let notice: string | null = null;

      if (lan) {
        if (isHttpsOrigin && lan.startsWith('http://')) {
          notice = 'HTTPS browser blocks http:// LAN IP — open SCADA locally (http://localhost:3000) for Direct mode, or use an https:// Cloud URL.';
        } else {
          const okLan = await probeEdgeHealth(lan, 950);
          if (generationRef.current !== myGen) return;
          if (okLan) {
            chosenBase = lan;
            chosenMode = 'DIRECT_LAN';
          }
        }
      }

      if (!chosenBase && cloud) {
        if (isHttpsOrigin && cloud.startsWith('http://')) {
          notice = 'HTTPS browser requires https:// for Cloud Server URL.';
        } else {
          const okCloud = await probeEdgeHealth(cloud, 1500);
          if (generationRef.current !== myGen) return;
          if (okCloud) {
            chosenBase = cloud;
            chosenMode = 'CLOUD_RELAY';
            notice = lan ? 'Direct Pi LAN unreachable — switched to Cloud Server Relay.' : null;
          }
        }
      }

      if (!chosenBase) {
        setRouteMode(cloud && !lan ? 'CLOUD_RELAY' : 'DIRECT_LAN');
        setActiveHttpBase(lan || cloud);
        setGatewayTelemetry(null);
        setLinkNotice(notice || `Gateway unreachable at ${lan || cloud}. Retrying...`);
        setTelemetry((prev) => ({ ...prev, connectionStatus: 'OFFLINE' }));
        reconnectRef.current = setTimeout(() => {
          connectLoop(lan, cloud);
        }, 3000);
        return;
      }

      setRouteMode(chosenMode);
      setActiveHttpBase(chosenBase);
      setLinkNotice(notice);
      setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTING' }));

      try {
        const ws = new WebSocket(toWsUrl(chosenBase));
        wsRef.current = ws;

        ws.onopen = () => {
          if (generationRef.current !== myGen) return;
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTED' }));
        };

        ws.onmessage = (event) => {
          if (generationRef.current !== myGen) return;
          try {
            const data = JSON.parse(String(event.data));
            if (data && data.type === 'TELEMETRY_TICK') {
              setTelemetry({
                metrics: data.metrics || {},
                actuators: data.actuators || {},
                active_alarms: Array.isArray(data.active_alarms) ? data.active_alarms : [],
                setpoint: data.setpoint || null,
                lastUpdated: data.timestamp || new Date().toISOString(),
                connectionStatus: 'CONNECTED'
              });
              setGatewayTelemetry({
                gatewayId: String(data.gateway_id || 'intellilink-pi'),
                hardwareUid: String(data.hardware_uid || ''),
                cpuTempC: typeof data.cpu_temp_c === 'number' ? data.cpu_temp_c : null,
                memFreeMb: typeof data.mem_free_mb === 'number' ? data.mem_free_mb : null,
                uptimeSeconds: typeof data.uptime_seconds === 'number' ? data.uptime_seconds : 0,
                osUptimeSeconds: typeof data.os_uptime_seconds === 'number' ? data.os_uptime_seconds : null,
                controllerAttached: Boolean(data.hardware_attached),
                usbDevices: Array.isArray(data.usb_devices) ? data.usb_devices : [],
                lastUsbScanAt: data.last_usb_scan_at,
                connectedWsClients: typeof data.connected_ws_clients === 'number' ? data.connected_ws_clients : 0,
                scadaClients: typeof data.scada_clients === 'number' ? data.scada_clients : 0,
                mobileClients: typeof data.mobile_clients === 'number' ? data.mobile_clients : 0,
                wsClients: Array.isArray(data.ws_clients) ? data.ws_clients : [],
                lastPing: data.last_ping || null,
                lastCommand: data.last_command || null,
                relayMode: Boolean(data.relay_mode),
                piRelayOnline: data.pi_relay_online !== false
              });
            }
          } catch {
            // ignore malformed websocket packet
          }
        };

        ws.onclose = () => {
          if (generationRef.current !== myGen) return;
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'OFFLINE' }));
          reconnectRef.current = setTimeout(() => {
            connectLoop(lan, cloud);
          }, 3000);
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };
      } catch {
        setTelemetry((prev) => ({ ...prev, connectionStatus: 'OFFLINE' }));
      }
    },
    [cleanupTransport]
  );

  useEffect(() => {
    connectLoop(lanUrl, cloudUrl);
    return () => {
      generationRef.current += 1;
      cleanupTransport();
    };
  }, [lanUrl, cloudUrl, connectLoop, cleanupTransport]);

  const configureGateways = useCallback(async (nextLanRaw: string, nextCloudRaw: string) => {
    const cleanLan = normalizeHttpUrl(nextLanRaw);
    const cleanCloud = normalizeHttpUrl(nextCloudRaw);
    saveStoredUrl(STORAGE_LAN_KEY, cleanLan);
    saveStoredUrl(STORAGE_CLOUD_KEY, cleanCloud);
    setLanUrl(cleanLan);
    setCloudUrl(cleanCloud);
  }, []);

  const resetToDemo = useCallback(() => {
    saveStoredUrl(STORAGE_LAN_KEY, '');
    saveStoredUrl(STORAGE_CLOUD_KEY, '');
    setLanUrl('');
    setCloudUrl('');
  }, []);

  const scanUsbBus = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') {
      return { ok: false, message: 'Connect to a Pi Gateway first to scan physical USB ports.' };
    }
    try {
      const res = await fetch(`${activeHttpBase}/api/gateway/scan`, { method: 'POST' });
      if (!res.ok) return { ok: false, message: `Scan failed (HTTP ${res.status})` };
      const json = await res.json();
      const count = Array.isArray(json.devices) ? json.devices.length : 0;
      return {
        ok: true,
        message: count > 0 ? `Detected ${count} controller(s)` : 'Scanned Pi USB bus: 0 controllers attached'
      };
    } catch {
      return { ok: false, message: 'Gateway unreachable during USB scan' };
    }
  }, [activeHttpBase, routeMode]);

  const sendPing = useCallback(
    async (message?: string) => {
      if (!activeHttpBase || routeMode === 'DEMO') return false;
      try {
        const res = await fetch(`${activeHttpBase}/api/proto/ping`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'web-scada', message: message || 'Ping from Laptop Web SCADA' })
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [activeHttpBase, routeMode]
  );

  const emitTestAlarm = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') return false;
    try {
      const res = await fetch(`${activeHttpBase}/api/proto/test-alarm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ severity: 'INFO', message: 'Test Alert sent from Web SCADA -> Pi -> Mobile' })
      });
      return res.ok;
    } catch {
      return false;
    }
  }, [activeHttpBase, routeMode]);

  return {
    ...telemetry,
    routeMode,
    activeHttpBase,
    lanUrl,
    cloudUrl,
    linkNotice,
    gatewayTelemetry,
    configureGateways,
    resetToDemo,
    scanUsbBus,
    sendPing,
    emitTestAlarm
  };
}
