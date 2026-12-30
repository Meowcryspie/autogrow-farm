import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { ActuatorCommandSchema, ZoneSetpointSchema } from '@autogrow/shared';
import type { ActuatorState, AlarmEvent, ZoneSetpoint } from '@autogrow/shared';

const RELAY_PORT = Number(process.env.RELAY_PORT) || 8090;

interface QueuedCommand {
  command_id: string;
  farm_id: string;
  zone_id?: string;
  controller_serial?: string;
  actuator_id: string;
  action: 'RUN_TIMED' | 'STOP' | 'PAUSE_ALL';
  duration_sec: number;
  issued_by: string;
  created_at: string;
  expires_at: string;
}

interface GatewayOutbox {
  commands: QueuedCommand[];
  ackAlarms: string[];
  setpoint: ZoneSetpoint | null;
  scanRequested: boolean;
  ping: { source: string; message: string } | null;
  testTelemetry: { enabled?: boolean; clear_test_data?: boolean } | null;
  license: Record<string, unknown> | null;
}

interface TelemetryHistoryRow {
  metric: string;
  value: number;
  unit: string;
  source: string;
  recorded_at: string;
}

interface RelaySnapshot {
  gateway_id: string;
  hardware_uid?: string;
  lan_ip?: string;
  lan_url?: string;
  mdns_host?: string;
  mdns_url?: string;
  wifi_ssid?: string;
  wifi_rssi_dbm?: number | null;
  cpu_temp_c?: number | null;
  mem_free_mb?: number | null;
  uptime_seconds?: number;
  os_uptime_seconds?: number | null;
  hardware_attached: boolean;
  usb_devices: Array<{ port: string; model: string; serial: string; status: string }>;
  last_usb_scan_at?: string;
  metrics: Record<string, number>;
  data_source: string;
  test_generator_enabled: boolean;
  test_row_count: number;
  live_row_count: number;
  max_test_rows: number;
  license?: Record<string, unknown> | null;
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  last_ping?: Record<string, unknown> | null;
  last_command?: Record<string, unknown> | null;
  last_pi_ingest_at: string;
}

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

interface ClientMeta {
  id: string;
  role: 'scada' | 'mobile' | 'client';
  gatewayId?: string;
  ip: string;
  connected_at: string;
}

const clientMetaMap = new Map<WebSocket, ClientMeta>();
const gatewaySnapshots = new Map<string, RelaySnapshot>();
const gatewayOutboxes = new Map<string, GatewayOutbox>();
const gatewayHistory = new Map<string, TelemetryHistoryRow[]>();

function getOutbox(gatewayId: string): GatewayOutbox {
  let box = gatewayOutboxes.get(gatewayId);
  if (!box) {
    box = { commands: [], ackAlarms: [], setpoint: null, scanRequested: false, ping: null, testTelemetry: null, license: null };
    gatewayOutboxes.set(gatewayId, box);
  }
  return box;
}

function resolveGatewayId(requested?: string): string | undefined {
  if (requested && gatewaySnapshots.has(requested)) return requested;
  let newestId: string | undefined;
  let newestTs = 0;
  for (const [gwId, snap] of gatewaySnapshots.entries()) {
    const ts = Date.parse(snap.last_pi_ingest_at) || 0;
    if (ts >= newestTs) {
      newestTs = ts;
      newestId = gwId;
    }
  }
  return newestId || requested;
}

function isSnapshotOnline(snap?: RelaySnapshot | null): boolean {
  if (!snap) return false;
  return Date.now() - Date.parse(snap.last_pi_ingest_at) < 12000;
}

function buildRelayTick(reason: string, targetGatewayId?: string): string {
  const gwId = resolveGatewayId(targetGatewayId);
  const snap = gwId ? gatewaySnapshots.get(gwId) : undefined;
  let scadaClients = 0;
  let mobileClients = 0;
  const wsClients: ClientMeta[] = [];

  for (const [sock, meta] of clientMetaMap.entries()) {
    if (sock.readyState === WebSocket.OPEN) {
      wsClients.push(meta);
      if (meta.role === 'scada') scadaClients += 1;
      if (meta.role === 'mobile') mobileClients += 1;
    }
  }

  return JSON.stringify({
    type: 'TELEMETRY_TICK',
    reason,
    relay_mode: true,
    pi_relay_online: isSnapshotOnline(snap),
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    gateway_id: snap?.gateway_id || gwId || 'waiting-for-pi-uplink',
    hardware_uid: snap?.hardware_uid || '',
    lan_ip: snap?.lan_ip || '',
    lan_url: snap?.lan_url || '',
    mdns_host: snap?.mdns_host || '',
    mdns_url: snap?.mdns_url || '',
    wifi_ssid: snap?.wifi_ssid || '',
    wifi_rssi_dbm: snap?.wifi_rssi_dbm ?? null,
    cpu_temp_c: snap?.cpu_temp_c ?? null,
    mem_free_mb: snap?.mem_free_mb ?? null,
    uptime_seconds: snap?.uptime_seconds ?? 0,
    os_uptime_seconds: snap?.os_uptime_seconds ?? null,
    hardware_attached: snap?.hardware_attached ?? false,
    usb_devices: snap?.usb_devices ?? [],
    last_usb_scan_at: snap?.last_usb_scan_at,
    connected_ws_clients: wsClients.length,
    scada_clients: scadaClients,
    mobile_clients: mobileClients,
    ws_clients: wsClients,
    last_ping: snap?.last_ping ?? null,
    last_command: snap?.last_command ?? null,
    timestamp: new Date().toISOString(),
    data_source: snap?.data_source ?? 'STANDBY',
    test_generator_enabled: snap?.test_generator_enabled ?? false,
    test_row_count: snap?.test_row_count ?? 0,
    live_row_count: snap?.live_row_count ?? 0,
    max_test_rows: snap?.max_test_rows ?? 2000,
    license: snap?.license ?? null,
    metrics: snap?.metrics ?? {},
    actuators: snap?.actuators ?? {},
    active_alarms: snap?.active_alarms ?? [],
    setpoint: snap?.setpoint ?? null
  });
}

function broadcastRelayTick(reason: string, sourceGatewayId?: string): void {
  for (const [client, meta] of clientMetaMap.entries()) {
    if (client.readyState === WebSocket.OPEN) {
      if (!meta.gatewayId || !sourceGatewayId || meta.gatewayId === sourceGatewayId) {
        client.send(buildRelayTick(reason, meta.gatewayId || sourceGatewayId));
      }
    }
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/ws', 'http://localhost');
  const rawRole = (url.searchParams.get('client') || 'client').toLowerCase();
  const gatewayId = url.searchParams.get('gatewayId') || undefined;
  const role: ClientMeta['role'] =
    rawRole === 'scada' || rawRole === 'mobile' ? rawRole : 'client';

  clientMetaMap.set(ws, {
    id: Math.random().toString(36).slice(2, 10),
    role,
    gatewayId,
    ip: req.socket.remoteAddress || 'unknown',
    connected_at: new Date().toISOString()
  });

  ws.send(buildRelayTick('RELAY_WELCOME', gatewayId));
  broadcastRelayTick('RELAY_CLIENT_JOINED', gatewayId);

  ws.on('close', () => {
    clientMetaMap.delete(ws);
    broadcastRelayTick('RELAY_CLIENT_LEFT', gatewayId);
  });
});

/** Multi-gateway Pi Check-in + Telemetry Ingest (Auto IP Discovery + Command Drain). */
app.post('/api/relay/ingest', (req, res) => {
  const b = req.body || {};
  const gwId = String(b.gateway_id || b.vitals?.gateway_id || 'intellilink-pi');
  const lanIp = String(b.lan_ip || b.vitals?.lan_ip || '');
  const port = Number(b.vitals?.port || 8080);

  gatewaySnapshots.set(gwId, {
    gateway_id: gwId,
    hardware_uid: String(b.hardware_uid || b.vitals?.hardware_uid || ''),
    lan_ip: lanIp,
    lan_url: String(b.lan_url || b.vitals?.lan_url || (lanIp ? `http://${lanIp}:${port}` : '')),
    mdns_host: String(b.mdns_host || b.vitals?.mdns_host || `${gwId}.local`),
    mdns_url: String(b.mdns_url || b.vitals?.mdns_url || `http://${gwId}.local:${port}`),
    wifi_ssid: String(b.wifi_ssid || b.vitals?.wifi_ssid || ''),
    wifi_rssi_dbm: typeof (b.wifi_rssi_dbm ?? b.vitals?.wifi_rssi_dbm) === 'number'
      ? (b.wifi_rssi_dbm ?? b.vitals?.wifi_rssi_dbm)
      : null,
    cpu_temp_c: typeof (b.cpu_temp_c ?? b.vitals?.cpu_temp_c) === 'number'
      ? (b.cpu_temp_c ?? b.vitals?.cpu_temp_c)
      : null,
    mem_free_mb: typeof (b.mem_free_mb ?? b.vitals?.mem_free_mb) === 'number'
      ? (b.mem_free_mb ?? b.vitals?.mem_free_mb)
      : null,
    uptime_seconds: typeof b.uptime_seconds === 'number' ? b.uptime_seconds : 0,
    os_uptime_seconds: typeof b.os_uptime_seconds === 'number' ? b.os_uptime_seconds : null,
    hardware_attached: Boolean(b.hardware_attached),
    usb_devices: Array.isArray(b.usb_devices) ? b.usb_devices : [],
    last_usb_scan_at: b.last_usb_scan_at,
    metrics: b.metrics && typeof b.metrics === 'object' ? b.metrics : {},
    data_source: String(b.data_source || 'STANDBY'),
    test_generator_enabled: Boolean(b.test_generator_enabled),
    test_row_count: typeof b.test_row_count === 'number' ? b.test_row_count : 0,
    live_row_count: typeof b.live_row_count === 'number' ? b.live_row_count : 0,
    max_test_rows: typeof b.max_test_rows === 'number' ? b.max_test_rows : 2000,
    license: b.license || null,
    actuators: b.actuators || {},
    active_alarms: Array.isArray(b.active_alarms) ? b.active_alarms : [],
    setpoint: b.setpoint || null,
    last_ping: b.last_ping || null,
    last_command: b.last_command || null,
    last_pi_ingest_at: new Date().toISOString()
  });

  if (Array.isArray(b.telemetry_readings) && b.telemetry_readings.length > 0) {
    const existing = gatewayHistory.get(gwId) || [];
    const incoming = b.telemetry_readings.filter((r: any) => r && typeof r.metric === 'string' && typeof r.value === 'number');
    const merged = [...existing, ...incoming];
    gatewayHistory.set(gwId, merged.slice(-2000));
  }

  const box = getOutbox(gwId);
  const out = {
    commands: box.commands.splice(0, box.commands.length),
    ack_alarms: box.ackAlarms.splice(0, box.ackAlarms.length),
    setpoint: box.setpoint,
    scan_requested: box.scanRequested,
    ping: box.ping,
    test_telemetry: box.testTelemetry,
    license: box.license
  };
  box.setpoint = null;
  box.scanRequested = false;
  box.ping = null;
  box.testTelemetry = null;
  box.license = null;

  broadcastRelayTick('PI_RELAY_INGEST', gwId);
  res.json(out);
});

/** Auto-Discovery Endpoint: returns every Pi gateway that checked in + its LAN URL. */
app.get('/api/gateways', (_req, res) => {
  const gateways = Array.from(gatewaySnapshots.values()).map((snap) => ({
    gateway_id: snap.gateway_id,
    hardware_uid: snap.hardware_uid || '',
    lan_ip: snap.lan_ip || '',
    lan_url: snap.lan_url || '',
    mdns_host: snap.mdns_host || '',
    mdns_url: snap.mdns_url || '',
    wifi_ssid: snap.wifi_ssid || '',
    wifi_rssi_dbm: snap.wifi_rssi_dbm ?? null,
    cpu_temp_c: snap.cpu_temp_c ?? null,
    controller_attached: snap.hardware_attached,
    usb_devices: snap.usb_devices,
    pi_relay_online: isSnapshotOnline(snap),
    last_pi_ingest_at: snap.last_pi_ingest_at
  }));
  res.json({ gateways, timestamp: new Date().toISOString() });
});

app.get('/api/status', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined);
  const snap = gwId ? gatewaySnapshots.get(gwId) : undefined;
  res.json({
    status: isSnapshotOnline(snap) ? 'ONLINE' : 'WAITING_FOR_PI_UPLINK',
    relay_mode: true,
    pi_relay_online: isSnapshotOnline(snap),
    gateway_id: snap?.gateway_id || gwId || 'waiting-for-pi-uplink',
    hardware_uid: snap?.hardware_uid || '',
    lan_ip: snap?.lan_ip || '',
    lan_url: snap?.lan_url || '',
    mdns_url: snap?.mdns_url || '',
    wifi_ssid: snap?.wifi_ssid || '',
    cpu_temp_c: snap?.cpu_temp_c ?? null,
    mem_free_mb: snap?.mem_free_mb ?? null,
    os_uptime_seconds: snap?.os_uptime_seconds ?? null,
    uptime_seconds: snap?.uptime_seconds ?? 0,
    usb_devices: snap?.usb_devices ?? [],
    controller_attached: snap?.hardware_attached ?? false,
    data_source: snap?.data_source ?? 'STANDBY',
    test_generator_enabled: snap?.test_generator_enabled ?? false,
    test_row_count: snap?.test_row_count ?? 0,
    live_row_count: snap?.live_row_count ?? 0,
    max_test_rows: snap?.max_test_rows ?? 2000,
    license: snap?.license ?? null,
    connected_ws_clients: wss.clients.size,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/telemetry/live', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined);
  const snap = gwId ? gatewaySnapshots.get(gwId) : undefined;
  const mMap = snap?.metrics ?? {};
  res.json({
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    gateway_id: snap?.gateway_id || gwId || 'waiting-for-pi-uplink',
    relay_mode: true,
    data_source: snap?.data_source ?? 'STANDBY',
    test_generator_enabled: snap?.test_generator_enabled ?? false,
    test_row_count: snap?.test_row_count ?? 0,
    metrics: mMap,
    readings: Object.entries(mMap).map(([metric, value]) => ({
      metric,
      value,
      source: snap?.data_source ?? 'STANDBY',
      recorded_at: snap?.last_pi_ingest_at || new Date().toISOString()
    })),
    actuators: snap?.actuators ?? {},
    alarms: snap?.active_alarms ?? [],
    setpoint: snap?.setpoint ?? null
  });
});

app.get('/api/telemetry/history', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined);
  const metric = String(req.query.metric || 'ec');
  const limit = Math.max(1, Math.min(500, Number(req.query.limit || 60)));
  const rows = gwId ? (gatewayHistory.get(gwId) || []) : [];
  if (metric === 'all') {
    const series: Record<string, TelemetryHistoryRow[]> = {};
    for (const k of ['ec', 'ph', 'vpd', 'vwc', 'temp_air', 'co2']) {
      series[k] = rows.filter((r) => r.metric === k).slice(-limit);
    }
    res.json({ farm_id: 'farm-akl-001', zone_id: 'zone-1', metric: 'all', series });
    return;
  }
  res.json({
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    metric,
    history: rows.filter((r) => r.metric === metric).slice(-limit)
  });
});

app.get('/api/license', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined);
  const snap = gwId ? gatewaySnapshots.get(gwId) : undefined;
  res.json(snap?.license || {});
});

app.post('/api/license', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  getOutbox(gwId).license = req.body || {};
  res.json({ success: true, queued: true, gateway_id: gwId, license: req.body });
});

app.post('/api/proto/test-telemetry', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const payload = {
    enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
    clear_test_data: Boolean(req.body?.clear_test_data)
  };
  if (payload.clear_test_data) {
    gatewayHistory.set(gwId, (gatewayHistory.get(gwId) || []).filter((r) => r.source !== 'TEST_GENERATOR'));
  }
  getOutbox(gwId).testTelemetry = payload;
  res.json({ ok: true, queued: true, gateway_id: gwId, ...payload });
});

app.post('/api/commands', (req, res) => {
  const parsed = ActuatorCommandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid command payload' });
    return;
  }
  const requestedGw = typeof req.body?.intelli_link_id === 'string'
    ? req.body.intelli_link_id
    : typeof req.query.gatewayId === 'string'
      ? req.query.gatewayId
      : undefined;
  const gwId = resolveGatewayId(requestedGw) || 'intellilink-pi';
  getOutbox(gwId).commands.push(parsed.data);
  res.json({
    success: true,
    queued_for_pi: true,
    gateway_id: gwId,
    command_id: parsed.data.command_id,
    status: 'QUEUED_FOR_PI',
    actuator: parsed.data.actuator_id
  });
});

app.post('/api/alarms/:id/ack', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  getOutbox(gwId).ackAlarms.push(req.params.id);
  res.json({ success: true, gateway_id: gwId, queued_ack: req.params.id });
});

app.post('/api/setpoints', (req, res) => {
  const parsed = ZoneSetpointSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid setpoint payload' });
    return;
  }
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  getOutbox(gwId).setpoint = parsed.data;
  res.json({ success: true, gateway_id: gwId, queued_setpoint: parsed.data });
});

app.post('/api/gateway/scan', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const snap = gatewaySnapshots.get(gwId);
  getOutbox(gwId).scanRequested = true;
  res.json({
    gateway_id: snap?.gateway_id || gwId,
    controller_attached: snap?.hardware_attached ?? false,
    devices: snap?.usb_devices ?? [],
    queued: true,
    scanned_at: new Date().toISOString()
  });
});

app.post('/api/proto/ping', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const ping = {
    source: String(req.body?.source || 'cloud-client'),
    message: String(req.body?.message || 'Ping via Cloud Relay')
  };
  getOutbox(gwId).ping = ping;
  res.json({ success: true, gateway_id: gwId, queued_ping: ping });
});

setInterval(() => {
  if (wss.clients.size > 0) {
    broadcastRelayTick('RELAY_HEARTBEAT');
  }
}, 2000);

httpServer.listen(RELAY_PORT, '0.0.0.0', () => {
  console.log(`[Autogrow Multi-Gateway Cloud Relay] Listening on http://0.0.0.0:${RELAY_PORT} (ws://0.0.0.0:${RELAY_PORT}/ws)`);
});
