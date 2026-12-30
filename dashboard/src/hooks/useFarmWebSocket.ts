import { useState, useEffect, useRef, useCallback } from 'react';
import type { ActuatorState, AlarmEvent, ZoneSetpoint } from '@autogrow/shared';

export type GatewayRouteMode = 'DIRECT_LAN' | 'CLOUD_RELAY' | 'DEMO';

export interface GatewayPeerClient {
  id: string;
  ip: string;
  role: string;
  connected_at: string;
}

export interface DiscoveredGateway {
  gatewayId: string;
  hardwareUid?: string;
  lanIp?: string;
  lanUrl?: string;
  mdnsHost?: string;
  mdnsUrl?: string;
  wifiSsid?: string;
  wifiRssiDbm?: number | null;
  cpuTempC?: number | null;
  controllerAttached: boolean;
  usbDevices: Array<{ port: string; model: string; serial: string; status: string }>;
  piRelayOnline: boolean;
  lastPiIngestAt?: number;
}

export interface GatewayLicenseInfo {
  gateway_id?: string;
  client_org: string;
  plan_tier: string;
  contract_status: string;
  max_controllers: number;
  approved_version: string;
  updated_at?: string;
}

export interface ScadaCropCycle {
  cycle_id: string;
  farm_id: string;
  facility_id: string;
  facility_name: string;
  controller_serial: string;
  climate_serial?: string;
  shared_with?: string;
  crop_key: string;
  crop_name: string;
  area_sqm: number;
  target_ec: number;
  target_ph: number;
  started_at: string;
  status: string;
  summary?: {
    days_elapsed: number;
    avg_ec: number;
    avg_ph: number;
    avg_vpd: number;
    avg_vwc: number;
    avg_temp_air: number;
    in_target_pct: number;
    dose_a_count: number;
    dose_b_count: number;
    dose_acid_count: number;
    total_doses: number;
    target_ec: number;
    target_ph: number;
  };
}

export interface ScadaYieldBatch {
  id: string;
  batch_code: string;
  cycle_id?: string | null;
  farm_id: string;
  facility_id?: string;
  facility_name: string;
  controller_serial?: string;
  climate_serial?: string;
  shared_climate_with?: string;
  shared_dosing_with?: string;
  crop_key: string;
  crop_name: string;
  started_at?: string;
  harvest_date: string;
  cycle_days: number;
  area_sqm: number;
  total_kg: number;
  grade_a_kg: number;
  grade_a_percent: number;
  yield_density: number;
  daily_rate_kg: number;
  avg_brix: number;
  target_ec: number;
  target_ph: number;
  avg_ec: number;
  avg_ph: number;
  avg_vpd: number;
  avg_vwc: number;
  avg_temp_air: number;
  in_target_pct: number;
  dose_a_count: number;
  dose_b_count: number;
  dose_acid_count: number;
  total_doses: number;
  doses_per_kg: number;
  notes?: string;
}

export interface ScadaBestRecipeInfo {
  crop_key: string;
  crop_name: string;
  best_batch_id: string;
  best_batch_code: string;
  best_density: number;
  runner_up_density: number | null;
  delta_pct: number;
  winning_target_ec: number;
  winning_target_ph: number;
  winning_avg_vpd: number;
  total_doses: number;
  in_target_pct: number;
}

export interface TelemetryHistoryPoint {
  metric: string;
  value: number;
  unit?: string;
  source: string;
  recorded_at: string;
}

export interface GatewayHardwareTelemetry {
  gatewayId: string;
  hardwareUid: string;
  lanIp?: string;
  lanUrl?: string;
  mdnsHost?: string;
  mdnsUrl?: string;
  wifiSsid?: string;
  wifiRssiDbm?: number | null;
  cpuTempC: number | null;
  memFreeMb: number | null;
  uptimeSeconds: number;
  osUptimeSeconds: number | null;
  controllerAttached: boolean;
  usbDevices: Array<{ port: string; model: string; serial: string; status: string }>;
  lastUsbScanAt?: string;
  dataSource?: 'USB_SERIAL' | 'TEST_GENERATOR' | 'STANDBY' | string;
  testGeneratorEnabled?: boolean;
  testRowCount?: number;
  liveRowCount?: number;
  maxTestRows?: number;
  license?: GatewayLicenseInfo | null;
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
  telemetryHistory: Record<string, TelemetryHistoryPoint[]>;
  cropCycles: ScadaCropCycle[];
  yieldBatches: ScadaYieldBatch[];
  bestYieldByCrop: Record<string, ScadaBestRecipeInfo>;
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  lastUpdated: string;
  connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  routeMode: GatewayRouteMode;
  activeHttpBase: string;
  lanUrl: string;
  cloudUrl: string;
  selectedGatewayId: string;
  discoveredGateways: DiscoveredGateway[];
  linkNotice: string | null;
  gatewayTelemetry: GatewayHardwareTelemetry | null;
  configureGateways: (lanUrl: string, cloudUrl: string, gatewayId?: string) => Promise<void>;
  discoverGateways: (cloudBaseOverride?: string) => Promise<{ ok: boolean; gateways: DiscoveredGateway[]; error?: string }>;
  selectDiscoveredGateway: (gw: DiscoveredGateway) => Promise<void>;
  resetToDemo: () => void;
  scanUsbBus: () => Promise<{ ok: boolean; message: string }>;
  sendPing: (message?: string) => Promise<boolean>;
  emitTestAlarm: () => Promise<boolean>;
  toggleTestTelemetry: (opts: { enabled?: boolean; clearTestData?: boolean }) => Promise<{ ok: boolean; testGeneratorEnabled?: boolean; testRowCount?: number; error?: string }>;
  refreshHistory: () => Promise<void>;
  refreshYieldData: () => Promise<void>;
  recordYieldBatch: (payload: Record<string, unknown>) => Promise<{ ok: boolean; batch?: ScadaYieldBatch; error?: string }>;
  applyWinningYieldRecipe: (batch: ScadaYieldBatch) => Promise<boolean>;
  scanWifiNetworks: () => Promise<{ ok: boolean; networks: Array<{ ssid: string; signal_dbm?: number | null; encrypted?: boolean }>; error?: string }>;
  configureWifi: (ssid: string, password: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  updateLicense: (patch: Partial<GatewayLicenseInfo>) => Promise<{ ok: boolean; license?: GatewayLicenseInfo; error?: string }>;
}

const STORAGE_LAN_KEY = 'autogrow_scada_lan_url';
const STORAGE_CLOUD_KEY = 'autogrow_scada_cloud_url';
const STORAGE_GW_KEY = 'autogrow_scada_gateway_id';

function normalizeHttpUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean) return '';
  const withScheme = /^https?:\/\//i.test(clean)
    ? clean
    : /^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?$|^[a-z0-9.-]+\.local(?::\d+)?$/i.test(clean)
      ? clean.includes(':')
        ? `http://${clean}`
        : `http://${clean}:8080`
      : clean;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function toWsUrl(httpBase: string, gatewayId?: string): string {
  const parsed = new URL(httpBase);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const gwQ = gatewayId ? `&gatewayId=${encodeURIComponent(gatewayId)}` : '';
  return `${wsProto}//${parsed.host}/ws?client=scada${gwQ}`;
}

function withGatewayQuery(url: string, routeMode: GatewayRouteMode, gatewayId?: string): string {
  if (routeMode !== 'CLOUD_RELAY' || !gatewayId) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}gatewayId=${encodeURIComponent(gatewayId)}`;
}

function loadStoredString(key: string): string {
  try {
    return (localStorage.getItem(key) || '').trim();
  } catch {
    return '';
  }
}

function loadStoredUrl(key: string): string {
  return normalizeHttpUrl(loadStoredString(key));
}

function saveStoredUrl(key: string, val: string): void {
  try {
    if (val) localStorage.setItem(key, val);
    else localStorage.removeItem(key);
  } catch {
    // ignore storage restriction
  }
}

async function probeEdgeHealth(httpBase: string, timeoutMs: number, gatewayId?: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const q = gatewayId ? `?gatewayId=${encodeURIComponent(gatewayId)}` : '';
    const res = await fetch(`${httpBase}/api/status${q}`, { signal: controller.signal });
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
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>(() =>
    loadStoredString(STORAGE_GW_KEY)
  );
  const [discoveredGateways, setDiscoveredGateways] = useState<DiscoveredGateway[]>([]);
  const [activeHttpBase, setActiveHttpBase] = useState<string>('');
  const [routeMode, setRouteMode] = useState<GatewayRouteMode>('DEMO');
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [gatewayTelemetry, setGatewayTelemetry] = useState<GatewayHardwareTelemetry | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<Record<string, TelemetryHistoryPoint[]>>({});
  const [cropCycles, setCropCycles] = useState<ScadaCropCycle[]>([]);
  const [yieldBatches, setYieldBatches] = useState<ScadaYieldBatch[]>([]);
  const [bestYieldByCrop, setBestYieldByCrop] = useState<Record<string, ScadaBestRecipeInfo>>({});
  const lastHistoryFetchRef = useRef<number>(0);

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

  const discoverGateways = useCallback(
    async (
      cloudBaseOverride?: string
    ): Promise<{ ok: boolean; gateways: DiscoveredGateway[]; error?: string }> => {
      const targetCloud = normalizeHttpUrl(cloudBaseOverride ?? cloudUrl);
      if (!targetCloud) {
        return {
          ok: false,
          gateways: [],
          error: 'Enter an Off-Site Cloud Server / Relay URL first (e.g. http://127.0.0.1:8090).',
        };
      }
      try {
        const res = await fetch(`${targetCloud}/api/gateways`);
        if (!res.ok) {
          return { ok: false, gateways: [], error: `Cloud Relay returned HTTP ${res.status}` };
        }
        const json = await res.json();
        const rows = Array.isArray(json?.gateways) ? json.gateways : [];
        const mapped: DiscoveredGateway[] = rows
          .filter((r: any) => typeof r?.gateway_id === 'string' && r.gateway_id.trim())
          .map((r: any) => ({
            gatewayId: String(r.gateway_id).trim(),
            hardwareUid: typeof r.hardware_uid === 'string' ? r.hardware_uid : undefined,
            lanIp: typeof r.lan_ip === 'string' ? r.lan_ip : undefined,
            lanUrl: typeof r.lan_url === 'string' ? r.lan_url : undefined,
            mdnsHost: typeof r.mdns_host === 'string' ? r.mdns_host : undefined,
            mdnsUrl: typeof r.mdns_url === 'string' ? r.mdns_url : undefined,
            wifiSsid: typeof r.wifi_ssid === 'string' ? r.wifi_ssid : undefined,
            wifiRssiDbm: typeof r.wifi_rssi_dbm === 'number' ? r.wifi_rssi_dbm : null,
            cpuTempC: typeof r.cpu_temp_c === 'number' ? r.cpu_temp_c : null,
            controllerAttached: Boolean(r.controller_attached),
            usbDevices: Array.isArray(r.usb_devices) ? r.usb_devices : [],
            piRelayOnline: Boolean(r.pi_relay_online),
            lastPiIngestAt: typeof r.last_pi_ingest_at === 'number' ? r.last_pi_ingest_at : undefined,
          }));
        setDiscoveredGateways(mapped);
        return { ok: true, gateways: mapped };
      } catch {
        return { ok: false, gateways: [], error: `Cloud Relay unreachable at ${targetCloud}` };
      }
    },
    [cloudUrl]
  );

  const connectLoop = useCallback(
    async (lan: string, cloud: string, gwId: string) => {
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
          const okCloud = await probeEdgeHealth(cloud, 1500, gwId || undefined);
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
          connectLoop(lan, cloud, gwId);
        }, 3000);
        return;
      }

      setRouteMode(chosenMode);
      setActiveHttpBase(chosenBase);
      setLinkNotice(notice);
      setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTING' }));
      if (cloud) {
        void discoverGateways(cloud);
      }

      try {
        const ws = new WebSocket(toWsUrl(chosenBase, chosenMode === 'CLOUD_RELAY' ? gwId : undefined));
        wsRef.current = ws;

        ws.onopen = () => {
          if (generationRef.current !== myGen) return;
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'CONNECTED' }));
          const histTarget = withGatewayQuery(`${chosenBase}/api/telemetry/history?metric=all&limit=40`, chosenMode, gwId);
          fetch(histTarget)
            .then((r) => (r.ok ? r.json() : null))
            .then((json) => {
              if (generationRef.current !== myGen || !json?.series) return;
              setTelemetryHistory(json.series);
            })
            .catch(() => undefined);
          const yieldTarget = withGatewayQuery(`${chosenBase}/api/yield/batches`, chosenMode, gwId);
          fetch(yieldTarget)
            .then((r) => (r.ok ? r.json() : null))
            .then((json) => {
              if (generationRef.current !== myGen || !json) return;
              if (Array.isArray(json.batches)) setYieldBatches(json.batches);
              if (Array.isArray(json.cycles)) setCropCycles(json.cycles);
              if (json.best_by_crop && typeof json.best_by_crop === 'object') {
                setBestYieldByCrop(json.best_by_crop);
              }
            })
            .catch(() => undefined);
        };

        ws.onmessage = (event) => {
          if (generationRef.current !== myGen) return;
          try {
            const data = JSON.parse(String(event.data));
            if (data && data.type === 'TELEMETRY_TICK') {
              const incomingMetrics = data.metrics || {};
              setTelemetry((prev) => ({
                metrics:
                  Object.keys(incomingMetrics).length > 0
                    ? {
                        ...incomingMetrics,
                        water_temp:
                          typeof incomingMetrics.water_temp === 'number'
                            ? incomingMetrics.water_temp
                            : incomingMetrics.temp_water,
                        ppfd:
                          typeof incomingMetrics.ppfd === 'number'
                            ? incomingMetrics.ppfd
                            : incomingMetrics.par,
                      }
                    : prev.metrics,
                actuators: data.actuators || {},
                active_alarms: Array.isArray(data.active_alarms) ? data.active_alarms : [],
                setpoint: data.setpoint || null,
                lastUpdated: data.timestamp || new Date().toISOString(),
                connectionStatus: 'CONNECTED'
              }));
              setGatewayTelemetry({
                gatewayId: String(data.gateway_id || 'intellilink-pi'),
                hardwareUid: String(data.hardware_uid || ''),
                lanIp: typeof data.lan_ip === 'string' ? data.lan_ip : undefined,
                lanUrl: typeof data.lan_url === 'string' ? data.lan_url : undefined,
                mdnsHost: typeof data.mdns_host === 'string' ? data.mdns_host : undefined,
                mdnsUrl: typeof data.mdns_url === 'string' ? data.mdns_url : undefined,
                wifiSsid: typeof data.wifi_ssid === 'string' ? data.wifi_ssid : undefined,
                wifiRssiDbm: typeof data.wifi_rssi_dbm === 'number' ? data.wifi_rssi_dbm : null,
                cpuTempC: typeof data.cpu_temp_c === 'number' ? data.cpu_temp_c : null,
                memFreeMb: typeof data.mem_free_mb === 'number' ? data.mem_free_mb : null,
                uptimeSeconds: typeof data.uptime_seconds === 'number' ? data.uptime_seconds : 0,
                osUptimeSeconds: typeof data.os_uptime_seconds === 'number' ? data.os_uptime_seconds : null,
                controllerAttached: Boolean(data.hardware_attached),
                usbDevices: Array.isArray(data.usb_devices) ? data.usb_devices : [],
                lastUsbScanAt: data.last_usb_scan_at,
                dataSource: typeof data.data_source === 'string' ? data.data_source : 'STANDBY',
                testGeneratorEnabled: Boolean(data.test_generator_enabled),
                testRowCount: typeof data.test_row_count === 'number' ? data.test_row_count : 0,
                liveRowCount: typeof data.live_row_count === 'number' ? data.live_row_count : 0,
                maxTestRows: typeof data.max_test_rows === 'number' ? data.max_test_rows : 2000,
                license: data.license || null,
                connectedWsClients: typeof data.connected_ws_clients === 'number' ? data.connected_ws_clients : 0,
                scadaClients: typeof data.scada_clients === 'number' ? data.scada_clients : 0,
                mobileClients: typeof data.mobile_clients === 'number' ? data.mobile_clients : 0,
                wsClients: Array.isArray(data.ws_clients) ? data.ws_clients : [],
                lastPing: data.last_ping || null,
                lastCommand: data.last_command || null,
                relayMode: Boolean(data.relay_mode),
                piRelayOnline: data.pi_relay_online !== false
              });
              const reason = String(data.reason || '');
              const nowMs = Date.now();
              if (
                reason === 'CYCLE_UPDATED' ||
                reason === 'YIELD_BATCH_RECORDED' ||
                reason === 'COMMAND_EXECUTED'
              ) {
                const yieldTarget = withGatewayQuery(`${chosenBase}/api/yield/batches`, chosenMode, gwId);
                fetch(yieldTarget)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((json) => {
                    if (generationRef.current !== myGen || !json) return;
                    if (Array.isArray(json.batches)) setYieldBatches(json.batches);
                    if (Array.isArray(json.cycles)) setCropCycles(json.cycles);
                    if (json.best_by_crop && typeof json.best_by_crop === 'object') {
                      setBestYieldByCrop(json.best_by_crop);
                    }
                  })
                  .catch(() => undefined);
              }
              if (
                reason.startsWith('TEST_TELEMETRY') ||
                reason === 'TEST_DATA_CLEARED' ||
                (data.test_generator_enabled && nowMs - lastHistoryFetchRef.current > 4500)
              ) {
                lastHistoryFetchRef.current = nowMs;
                const histTarget = withGatewayQuery(`${chosenBase}/api/telemetry/history?metric=all&limit=40`, chosenMode, gwId);
                fetch(histTarget)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((json) => {
                    if (generationRef.current !== myGen || !json?.series) return;
                    setTelemetryHistory(json.series);
                  })
                  .catch(() => undefined);
              }
            }
          } catch {
            // ignore malformed websocket packet
          }
        };

        ws.onclose = () => {
          if (generationRef.current !== myGen) return;
          setTelemetry((prev) => ({ ...prev, connectionStatus: 'OFFLINE' }));
          reconnectRef.current = setTimeout(() => {
            connectLoop(lan, cloud, gwId);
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
    [cleanupTransport, discoverGateways]
  );

  useEffect(() => {
    connectLoop(lanUrl, cloudUrl, selectedGatewayId);
    return () => {
      generationRef.current += 1;
      cleanupTransport();
    };
  }, [lanUrl, cloudUrl, selectedGatewayId, connectLoop, cleanupTransport]);

  const configureGateways = useCallback(async (nextLanRaw: string, nextCloudRaw: string, nextGwId?: string) => {
    const cleanLan = normalizeHttpUrl(nextLanRaw);
    const cleanCloud = normalizeHttpUrl(nextCloudRaw);
    const cleanGw = (nextGwId ?? selectedGatewayId).trim();
    saveStoredUrl(STORAGE_LAN_KEY, cleanLan);
    saveStoredUrl(STORAGE_CLOUD_KEY, cleanCloud);
    saveStoredUrl(STORAGE_GW_KEY, cleanGw);
    setLanUrl(cleanLan);
    setCloudUrl(cleanCloud);
    if (nextGwId !== undefined) setSelectedGatewayId(cleanGw);
  }, [selectedGatewayId]);

  const selectDiscoveredGateway = useCallback(async (gw: DiscoveredGateway) => {
    const targetLan = normalizeHttpUrl(gw.lanUrl || gw.mdnsUrl || '');
    saveStoredUrl(STORAGE_GW_KEY, gw.gatewayId);
    if (targetLan) saveStoredUrl(STORAGE_LAN_KEY, targetLan);
    setSelectedGatewayId(gw.gatewayId);
    if (targetLan) setLanUrl(targetLan);
  }, []);

  const resetToDemo = useCallback(() => {
    saveStoredUrl(STORAGE_LAN_KEY, '');
    saveStoredUrl(STORAGE_CLOUD_KEY, '');
    saveStoredUrl(STORAGE_GW_KEY, '');
    setLanUrl('');
    setCloudUrl('');
    setSelectedGatewayId('');
  }, []);

  const scanUsbBus = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') {
      return { ok: false, message: 'Connect to a Pi Gateway first to scan physical USB ports.' };
    }
    try {
      const target = withGatewayQuery(`${activeHttpBase}/api/gateway/scan`, routeMode, selectedGatewayId);
      const res = await fetch(target, { method: 'POST' });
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
  }, [activeHttpBase, routeMode, selectedGatewayId]);

  const sendPing = useCallback(
    async (message?: string) => {
      if (!activeHttpBase || routeMode === 'DEMO') return false;
      try {
        const target = withGatewayQuery(`${activeHttpBase}/api/proto/ping`, routeMode, selectedGatewayId);
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'web-scada', message: message || 'Ping from Laptop Web SCADA' })
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [activeHttpBase, routeMode, selectedGatewayId]
  );

  const emitTestAlarm = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') return false;
    try {
      const target = withGatewayQuery(`${activeHttpBase}/api/proto/test-alarm`, routeMode, selectedGatewayId);
      const res = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ severity: 'INFO', message: 'Test Alert sent from Web SCADA -> Pi -> Mobile' })
      });
      return res.ok;
    } catch {
      return false;
    }
  }, [activeHttpBase, routeMode, selectedGatewayId]);

  const refreshHistory = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') return;
    try {
      const target = withGatewayQuery(`${activeHttpBase}/api/telemetry/history?metric=all&limit=40`, routeMode, selectedGatewayId);
      const res = await fetch(target);
      if (res.ok) {
        const json = await res.json();
        if (json?.series) setTelemetryHistory(json.series);
      }
    } catch {
      // ignore fetch error
    }
  }, [activeHttpBase, routeMode, selectedGatewayId]);

  const toggleTestTelemetry = useCallback(
    async (opts: { enabled?: boolean; clearTestData?: boolean }) => {
      if (!activeHttpBase || routeMode === 'DEMO') {
        return { ok: false, error: 'Connect to a Pi Gateway or Cloud Relay first.' };
      }
      try {
        const target = withGatewayQuery(`${activeHttpBase}/api/proto/test-telemetry`, routeMode, selectedGatewayId);
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(typeof opts.enabled === 'boolean' ? { enabled: opts.enabled } : {}),
            clear_test_data: Boolean(opts.clearTestData),
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          return { ok: false, error: json?.error || `HTTP ${res.status}` };
        }
        await refreshHistory();
        return {
          ok: true,
          testGeneratorEnabled: Boolean(json?.test_generator_enabled),
          testRowCount: typeof json?.test_row_count === 'number' ? json.test_row_count : undefined,
        };
      } catch {
        return { ok: false, error: 'Gateway unreachable when toggling test telemetry.' };
      }
    },
    [activeHttpBase, routeMode, selectedGatewayId, refreshHistory]
  );

  const scanWifiNetworks = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO' || routeMode === 'CLOUD_RELAY') {
      return { ok: false, networks: [], error: 'Connect directly to the Pi over local LAN/AP to scan Wi-Fi SSIDs.' };
    }
    try {
      const res = await fetch(`${activeHttpBase}/api/wifi/scan`);
      if (!res.ok) return { ok: false, networks: [], error: `Wi-Fi scan HTTP ${res.status}` };
      const json = await res.json();
      return { ok: true, networks: Array.isArray(json?.networks) ? json.networks : [] };
    } catch {
      return { ok: false, networks: [], error: 'Pi unreachable during Wi-Fi scan.' };
    }
  }, [activeHttpBase, routeMode]);

  const configureWifi = useCallback(
    async (ssid: string, password: string) => {
      if (!activeHttpBase || routeMode === 'DEMO' || routeMode === 'CLOUD_RELAY') {
        return { ok: false, error: 'Connect directly to the Pi over local LAN/AP to configure farm Wi-Fi.' };
      }
      try {
        const res = await fetch(`${activeHttpBase}/api/wifi/configure`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ssid, password }),
        });
        const json = await res.json();
        if (!res.ok) return { ok: false, error: json?.error || `HTTP ${res.status}` };
        return { ok: true, message: json?.message || `Saved Wi-Fi ${ssid}` };
      } catch {
        return { ok: false, error: 'Pi unreachable while saving Wi-Fi credentials.' };
      }
    },
    [activeHttpBase, routeMode]
  );

  const updateLicense = useCallback(
    async (patch: Partial<GatewayLicenseInfo>) => {
      if (!activeHttpBase || routeMode === 'DEMO') {
        return { ok: false, error: 'Connect to a Pi Gateway or Cloud Relay first.' };
      }
      try {
        const target = withGatewayQuery(`${activeHttpBase}/api/license`, routeMode, selectedGatewayId);
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const json = await res.json();
        if (!res.ok) return { ok: false, error: json?.error || `HTTP ${res.status}` };
        return { ok: true, license: json?.license };
      } catch {
        return { ok: false, error: 'Gateway unreachable when updating license.' };
      }
    },
    [activeHttpBase, routeMode, selectedGatewayId]
  );

  const refreshYieldData = useCallback(async () => {
    if (!activeHttpBase || routeMode === 'DEMO') return;
    try {
      const target = withGatewayQuery(`${activeHttpBase}/api/yield/batches`, routeMode, selectedGatewayId);
      const res = await fetch(target);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.batches)) setYieldBatches(json.batches);
        if (Array.isArray(json?.cycles)) setCropCycles(json.cycles);
        if (json?.best_by_crop && typeof json.best_by_crop === 'object') {
          setBestYieldByCrop(json.best_by_crop);
        }
      }
    } catch {
      // ignore refresh error
    }
  }, [activeHttpBase, routeMode, selectedGatewayId]);

  const recordYieldBatch = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!activeHttpBase || routeMode === 'DEMO') {
        return { ok: false, error: 'Running in Demo mode — batch stored locally.' };
      }
      try {
        const target = withGatewayQuery(`${activeHttpBase}/api/yield/batches`, routeMode, selectedGatewayId);
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) return { ok: false, error: json?.error || `HTTP ${res.status}` };
        await refreshYieldData();
        return { ok: true, batch: json?.batch };
      } catch {
        return { ok: false, error: 'Gateway unreachable when saving harvest batch.' };
      }
    },
    [activeHttpBase, routeMode, selectedGatewayId, refreshYieldData]
  );

  const applyWinningYieldRecipe = useCallback(
    async (batch: ScadaYieldBatch) => {
      if (!activeHttpBase || routeMode === 'DEMO') return false;
      try {
        const target = withGatewayQuery(`${activeHttpBase}/api/yield/apply-recipe`, routeMode, selectedGatewayId);
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            crop_name: batch.crop_name,
            target_ec: batch.target_ec || batch.avg_ec,
            target_ph: batch.target_ph || batch.avg_ph,
            target_vpd: batch.avg_vpd || 1.15,
          }),
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [activeHttpBase, routeMode, selectedGatewayId]
  );

  return {
    ...telemetry,
    telemetryHistory,
    cropCycles,
    yieldBatches,
    bestYieldByCrop,
    routeMode,
    activeHttpBase,
    lanUrl,
    cloudUrl,
    selectedGatewayId,
    discoveredGateways,
    linkNotice,
    gatewayTelemetry,
    configureGateways,
    discoverGateways,
    selectDiscoveredGateway,
    resetToDemo,
    scanUsbBus,
    sendPing,
    emitTestAlarm,
    toggleTestTelemetry,
    refreshHistory,
    refreshYieldData,
    recordYieldBatch,
    applyWinningYieldRecipe,
    scanWifiNetworks,
    configureWifi,
    updateLicense
  };
}
