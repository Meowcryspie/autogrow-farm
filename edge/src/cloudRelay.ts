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
  cycles: Array<Record<string, unknown>>;
  yieldBatches: Array<Record<string, unknown>>;
}

interface CropCycleRecord {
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
  summary?: Record<string, unknown>;
}

interface RelayYieldBatch {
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
const gatewayCycles = new Map<string, CropCycleRecord[]>();
const gatewayYieldBatches = new Map<string, RelayYieldBatch[]>();

function normalizeCropKey(rawName: unknown): string {
  const txt = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ');
  return txt
    .split(/\s+/)
    .filter((w) => w && !['f1', 'hydroponic', 'greenhouse'].includes(w))
    .map((w) => {
      if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
      if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -2);
      if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
      return w;
    })
    .join('-');
}

function daysAgoDate(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().split('T')[0];
}

function createDefaultCycles(): CropCycleRecord[] {
  return [
    {
      cycle_id: 'cyc-tom-01',
      farm_id: 'farm-cameron-01',
      facility_id: 'venlo-bay-01',
      facility_name: 'Venlo Bay 01 · Peaked Glasshouse',
      controller_serial: 'AG-8841-NZ',
      climate_serial: 'IC-2201-NZ',
      shared_with: '',
      crop_key: normalizeCropKey('Vine Tomatoes (Campari F1)'),
      crop_name: 'Vine Tomatoes (Campari F1)',
      area_sqm: 250,
      target_ec: 2.4,
      target_ph: 5.8,
      started_at: daysAgoDate(38),
      status: 'ACTIVE',
      summary: {
        days_elapsed: 39,
        avg_ec: 2.38,
        avg_ph: 5.81,
        avg_vpd: 1.15,
        avg_vwc: 65.0,
        avg_temp_air: 24.1,
        in_target_pct: 95.8,
        dose_a_count: 230,
        dose_b_count: 230,
        dose_acid_count: 48,
        total_doses: 508,
        target_ec: 2.4,
        target_ph: 5.8,
      },
    },
    {
      cycle_id: 'cyc-pep-01',
      farm_id: 'farm-cameron-01',
      facility_id: 'venlo-bay-02',
      facility_name: 'Venlo Bay 02 · Peaked Glasshouse',
      controller_serial: 'AG-8842-NZ',
      climate_serial: 'IC-2201-NZ',
      shared_with: '',
      crop_key: normalizeCropKey('Snack Peppers & Cucumbers'),
      crop_name: 'Snack Peppers & Cucumbers',
      area_sqm: 180,
      target_ec: 2.4,
      target_ph: 5.85,
      started_at: daysAgoDate(24),
      status: 'ACTIVE',
      summary: {
        days_elapsed: 25,
        avg_ec: 2.39,
        avg_ph: 5.85,
        avg_vpd: 1.18,
        avg_vwc: 62.0,
        avg_temp_air: 24.3,
        in_target_pct: 93.4,
        dose_a_count: 145,
        dose_b_count: 145,
        dose_acid_count: 34,
        total_doses: 324,
        target_ec: 2.4,
        target_ph: 5.85,
      },
    },
  ];
}

function createDefaultYieldBatches(): RelayYieldBatch[] {
  return [
    {
      id: 'batch-03',
      batch_code: '2026-B03-TOM',
      cycle_id: 'cyc-tom-01',
      farm_id: 'farm-cameron-01',
      facility_id: 'venlo-bay-01',
      facility_name: 'Venlo Bay 01 · Peaked Glasshouse',
      controller_serial: 'AG-8841-NZ',
      climate_serial: 'IC-2201-NZ',
      shared_climate_with: '',
      shared_dosing_with: '',
      crop_key: normalizeCropKey('Vine Tomatoes (Campari F1)'),
      crop_name: 'Vine Tomatoes (Campari F1)',
      started_at: daysAgoDate(94),
      harvest_date: daysAgoDate(10),
      cycle_days: 84,
      area_sqm: 250,
      total_kg: 15300,
      grade_a_kg: 14596,
      grade_a_percent: 95.4,
      yield_density: 61.2,
      daily_rate_kg: 182.1,
      avg_brix: 8.4,
      target_ec: 2.5,
      target_ph: 5.8,
      avg_ec: 2.52,
      avg_ph: 5.78,
      avg_vpd: 1.15,
      avg_vwc: 65.0,
      avg_temp_air: 24.2,
      in_target_pct: 96.2,
      dose_a_count: 490,
      dose_b_count: 490,
      dose_acid_count: 100,
      total_doses: 1080,
      doses_per_kg: 0.07,
      notes: 'Generative EC 2.50 steering with shared IntelliClimate VPD 1.15 kPa.',
    },
    {
      id: 'batch-03b',
      batch_code: '2026-B02-TOM',
      cycle_id: 'cyc-tom-01',
      farm_id: 'farm-cameron-01',
      facility_id: 'venlo-bay-01',
      facility_name: 'Venlo Bay 01 · Peaked Glasshouse',
      controller_serial: 'AG-8841-NZ',
      climate_serial: 'IC-2201-NZ',
      shared_climate_with: '',
      shared_dosing_with: '',
      crop_key: normalizeCropKey('Vine Tomatoes (Campari F1)'),
      crop_name: 'Vine Tomatoes (Campari F1)',
      started_at: daysAgoDate(106),
      harvest_date: daysAgoDate(24),
      cycle_days: 82,
      area_sqm: 250,
      total_kg: 14450,
      grade_a_kg: 13554,
      grade_a_percent: 93.8,
      yield_density: 57.8,
      daily_rate_kg: 176.2,
      avg_brix: 8.1,
      target_ec: 2.25,
      target_ph: 5.85,
      avg_ec: 2.24,
      avg_ph: 5.86,
      avg_vpd: 1.12,
      avg_vwc: 64.0,
      avg_temp_air: 24.0,
      in_target_pct: 92.5,
      dose_a_count: 420,
      dose_b_count: 420,
      dose_acid_count: 90,
      total_doses: 930,
      doses_per_kg: 0.06,
      notes: 'Balanced EC 2.25 steering prior to mid-day K boost.',
    },
    {
      id: 'batch-01',
      batch_code: '2026-B01-TOM',
      cycle_id: 'cyc-tom-01',
      farm_id: 'farm-cameron-01',
      facility_id: 'venlo-bay-01',
      facility_name: 'Venlo Bay 01 · Peaked Glasshouse',
      controller_serial: 'AG-8841-NZ',
      climate_serial: 'IC-2201-NZ',
      shared_climate_with: '',
      shared_dosing_with: '',
      crop_key: normalizeCropKey('Vine Tomatoes (Campari F1)'),
      crop_name: 'Vine Tomatoes (Campari F1)',
      started_at: daysAgoDate(148),
      harvest_date: daysAgoDate(68),
      cycle_days: 80,
      area_sqm: 250,
      total_kg: 11900,
      grade_a_kg: 10531,
      grade_a_percent: 88.5,
      yield_density: 47.6,
      daily_rate_kg: 148.8,
      avg_brix: 7.2,
      target_ec: 1.85,
      target_ph: 6.0,
      avg_ec: 1.85,
      avg_ph: 6.05,
      avg_vpd: 1.05,
      avg_vwc: 67.0,
      avg_temp_air: 24.8,
      in_target_pct: 84.0,
      dose_a_count: 320,
      dose_b_count: 320,
      dose_acid_count: 75,
      total_doses: 715,
      doses_per_kg: 0.06,
      notes: 'Baseline lower-EC recipe; higher vegetative growth and lower Brix.',
    },
  ];
}

function getCyclesForGateway(gwId: string): CropCycleRecord[] {
  let list = gatewayCycles.get(gwId);
  if (!list) {
    list = createDefaultCycles();
    gatewayCycles.set(gwId, list);
  }
  return list;
}

function getYieldBatchesForGateway(gwId: string): RelayYieldBatch[] {
  let list = gatewayYieldBatches.get(gwId);
  if (!list) {
    list = createDefaultYieldBatches();
    gatewayYieldBatches.set(gwId, list);
  }
  return list;
}

function computeBestByCrop(batches: RelayYieldBatch[]): Record<string, Record<string, unknown>> {
  const byCrop: Record<string, RelayYieldBatch[]> = {};
  for (const b of batches) {
    const ck = b.crop_key || normalizeCropKey(b.crop_name);
    if (!byCrop[ck]) byCrop[ck] = [];
    byCrop[ck].push(b);
  }
  const res: Record<string, Record<string, unknown>> = {};
  for (const [ck, grp] of Object.entries(byCrop)) {
    const ranked = [...grp].sort((a, b) => (b.yield_density || 0) - (a.yield_density || 0));
    const top = ranked[0];
    const runner = ranked[1] || null;
    const deltaPct =
      runner && runner.yield_density > 0
        ? Number((((top.yield_density - runner.yield_density) / runner.yield_density) * 100).toFixed(1))
        : 0;
    res[ck] = {
      crop_key: ck,
      crop_name: top.crop_name,
      best_batch_id: top.id,
      best_batch_code: top.batch_code,
      best_density: top.yield_density,
      runner_up_density: runner ? runner.yield_density : null,
      delta_pct: deltaPct,
      winning_target_ec: top.target_ec,
      winning_target_ph: top.target_ph,
      winning_avg_vpd: top.avg_vpd,
      total_doses: top.total_doses,
      in_target_pct: top.in_target_pct,
    };
  }
  return res;
}

function getOutbox(gatewayId: string): GatewayOutbox {
  let box = gatewayOutboxes.get(gatewayId);
  if (!box) {
    box = { commands: [], ackAlarms: [], setpoint: null, scanRequested: false, ping: null, testTelemetry: null, license: null, cycles: [], yieldBatches: [] };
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

  if (Array.isArray(b.crop_cycles) && b.crop_cycles.length > 0) {
    gatewayCycles.set(gwId, b.crop_cycles);
  }
  if (Array.isArray(b.yield_batches) && b.yield_batches.length > 0) {
    gatewayYieldBatches.set(gwId, b.yield_batches);
  }

  const box = getOutbox(gwId);
  const out = {
    commands: box.commands.splice(0, box.commands.length),
    ack_alarms: box.ackAlarms.splice(0, box.ackAlarms.length),
    setpoint: box.setpoint,
    scan_requested: box.scanRequested,
    ping: box.ping,
    test_telemetry: box.testTelemetry,
    license: box.license,
    cycles: box.cycles.splice(0, box.cycles.length),
    yield_batches: box.yieldBatches.splice(0, box.yieldBatches.length)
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

app.get('/api/cycles', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const farmId = typeof req.query.farmId === 'string' ? req.query.farmId : '';
  const all = getCyclesForGateway(gwId);
  res.json({ cycles: farmId ? all.filter((c) => c.farm_id === farmId) : all });
});

app.post('/api/cycles', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const b = req.body || {};
  const cropName = String(b.crop_name || '').trim();
  if (!cropName) {
    res.status(400).json({ error: 'crop_name is required' });
    return;
  }
  const cropKey = normalizeCropKey(cropName) || cropName.toLowerCase();
  const list = getCyclesForGateway(gwId);
  const ctrl = String(b.controller_serial || '').trim() || gwId;
  const existingIdx = list.findIndex(
    (c) => (b.cycle_id && c.cycle_id === b.cycle_id) || (c.controller_serial === ctrl && c.crop_key === cropKey && c.status === 'ACTIVE')
  );
  const record: CropCycleRecord = {
    cycle_id: String(b.cycle_id || (existingIdx >= 0 ? list[existingIdx].cycle_id : `cyc-${Date.now().toString(36)}`)),
    farm_id: String(b.farm_id || 'farm-cameron-01'),
    facility_id: String(b.facility_id || ''),
    facility_name: String(b.facility_name || 'Grow Facility'),
    controller_serial: ctrl,
    climate_serial: String(b.climate_serial || ''),
    shared_with: String(b.shared_with || ''),
    crop_key: cropKey,
    crop_name: cropName,
    area_sqm: Math.max(1, Number(b.area_sqm || 100)),
    target_ec: Number(b.target_ec || 2.2),
    target_ph: Number(b.target_ph || 5.8),
    started_at: String(b.started_at || (existingIdx >= 0 ? list[existingIdx].started_at : daysAgoDate(0))).slice(0, 10),
    status: 'ACTIVE',
    summary: existingIdx >= 0 ? list[existingIdx].summary : { days_elapsed: 1, avg_ec: Number(b.target_ec || 2.2), avg_ph: Number(b.target_ph || 5.8), avg_vpd: 1.15, avg_vwc: 64, avg_temp_air: 24, in_target_pct: 95, dose_a_count: 0, dose_b_count: 0, dose_acid_count: 0, total_doses: 0, target_ec: Number(b.target_ec || 2.2), target_ph: Number(b.target_ph || 5.8) },
  };
  if (existingIdx >= 0) list[existingIdx] = record;
  else list.unshift(record);
  getOutbox(gwId).cycles.push(record as unknown as Record<string, unknown>);
  broadcastRelayTick('CYCLE_UPDATED', gwId);
  res.json({ success: true, cycle: record });
});

app.get('/api/yield/batches', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const farmId = typeof req.query.farmId === 'string' ? req.query.farmId : '';
  const cropParam = typeof req.query.crop === 'string' ? req.query.crop : '';
  let items = getYieldBatchesForGateway(gwId);
  if (farmId) items = items.filter((b) => b.farm_id === farmId);
  if (cropParam) {
    const ck = normalizeCropKey(cropParam);
    items = items.filter((b) => b.crop_key === ck);
  }
  res.json({
    batches: items,
    best_by_crop: computeBestByCrop(items),
    cycles: getCyclesForGateway(gwId),
  });
});

app.post('/api/yield/batches', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const b = req.body || {};
  const cropName = String(b.crop_name || b.crop || '').trim();
  const totalKg = Number(b.total_kg ?? b.totalKg ?? 0);
  const areaSqm = Number(b.area_sqm ?? b.areaSqM ?? 0);
  if (!cropName || totalKg <= 0 || areaSqm <= 0) {
    res.status(400).json({ ok: false, error: 'crop_name, total_kg (>0), and area_sqm (>0) are required' });
    return;
  }
  const cropKey = normalizeCropKey(cropName) || cropName.toLowerCase();
  const cycleDays = Math.max(1, Number(b.cycle_days ?? b.cycleDays ?? 45));
  const gradeAKgRaw = b.grade_a_kg ?? b.gradeAKg;
  const gradeAPctRaw = b.grade_a_percent ?? b.gradeAPercent;
  const gradeAPct = gradeAKgRaw !== undefined
    ? Number(Math.min(100, Math.max(0, (Number(gradeAKgRaw) / totalKg) * 100)).toFixed(1))
    : Number(Math.min(100, Math.max(0, Number(gradeAPctRaw ?? 95))).toFixed(1));
  const gradeAKg = gradeAKgRaw !== undefined ? Number(gradeAKgRaw) : Number(((totalKg * gradeAPct) / 100).toFixed(1));
  const da = Number(b.dose_a_count ?? 0);
  const dbCount = Number(b.dose_b_count ?? 0);
  const dacid = Number(b.dose_acid_count ?? 0);
  const totalDoses = Number(b.total_doses ?? (da + dbCount + dacid));
  const list = getYieldBatchesForGateway(gwId);
  const batchCode =
    String(b.batch_code || b.batchCode || '').trim().toUpperCase() ||
    `2026-B${String(list.length + 1).padStart(2, '0')}-${cropName.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'CRP'}`;

  const saved: RelayYieldBatch = {
    id: String(b.id || `batch-${Date.now().toString(36)}`),
    batch_code: batchCode,
    cycle_id: b.cycle_id ? String(b.cycle_id) : null,
    farm_id: String(b.farm_id || b.farmId || 'farm-cameron-01'),
    facility_id: String(b.facility_id || ''),
    facility_name: String(b.facility_name || b.facilityName || 'Grow Bay'),
    controller_serial: String(b.controller_serial || b.controllerSerial || ''),
    climate_serial: String(b.climate_serial || b.climateSerial || ''),
    shared_climate_with: String(b.shared_climate_with || ''),
    shared_dosing_with: String(b.shared_dosing_with || ''),
    crop_key: cropKey,
    crop_name: cropName,
    started_at: String(b.started_at || daysAgoDate(cycleDays)).slice(0, 10),
    harvest_date: String(b.harvest_date || b.harvestDate || daysAgoDate(0)).slice(0, 10),
    cycle_days: cycleDays,
    area_sqm: areaSqm,
    total_kg: totalKg,
    grade_a_kg: gradeAKg,
    grade_a_percent: gradeAPct,
    yield_density: Number((totalKg / areaSqm).toFixed(1)),
    daily_rate_kg: Number((totalKg / cycleDays).toFixed(1)),
    avg_brix: Number(Number(b.avg_brix ?? b.avgBrix ?? 7.8).toFixed(1)),
    target_ec: Number(b.target_ec ?? 2.2),
    target_ph: Number(b.target_ph ?? 5.8),
    avg_ec: Number(b.avg_ec ?? b.target_ec ?? 2.2),
    avg_ph: Number(b.avg_ph ?? b.target_ph ?? 5.8),
    avg_vpd: Number(b.avg_vpd ?? 1.15),
    avg_vwc: Number(b.avg_vwc ?? 64),
    avg_temp_air: Number(b.avg_temp_air ?? 24.0),
    in_target_pct: Number(b.in_target_pct ?? 94.0),
    dose_a_count: da,
    dose_b_count: dbCount,
    dose_acid_count: dacid,
    total_doses: totalDoses,
    doses_per_kg: Number((totalDoses / totalKg).toFixed(2)),
    notes: String(b.notes || 'Logged via Autogrow Cycle Yield Engine.'),
  };
  list.unshift(saved);
  getOutbox(gwId).yieldBatches.push(saved as unknown as Record<string, unknown>);
  broadcastRelayTick('YIELD_BATCH_RECORDED', gwId);
  res.json({ success: true, batch: saved });
});

app.post('/api/yield/apply-recipe', (req, res) => {
  const gwId = resolveGatewayId(typeof req.query.gatewayId === 'string' ? req.query.gatewayId : undefined) || 'intellilink-pi';
  const snap = gatewaySnapshots.get(gwId);
  const nextSp: ZoneSetpoint = {
    farm_id: 'farm-cameron-01',
    zone_id: 'zone-1',
    crop_profile: String(req.body?.crop_name ?? snap?.setpoint?.crop_profile ?? 'Winning Yield Recipe'),
    target_ec: Number(req.body?.target_ec ?? snap?.setpoint?.target_ec ?? 2.4),
    target_ph: Number(req.body?.target_ph ?? snap?.setpoint?.target_ph ?? 5.8),
    target_vpd: Number(req.body?.target_vpd ?? snap?.setpoint?.target_vpd ?? 1.15),
    ec_deadband: snap?.setpoint?.ec_deadband ?? 0.15,
    ph_deadband: snap?.setpoint?.ph_deadband ?? 0.2,
    target_temp_day: snap?.setpoint?.target_temp_day ?? 24.0,
    target_temp_night: snap?.setpoint?.target_temp_night ?? 18.0,
    target_vwc_irrigation: snap?.setpoint?.target_vwc_irrigation ?? 58.0,
    updated_at: new Date().toISOString(),
  };
  getOutbox(gwId).setpoint = nextSp;
  if (snap) snap.setpoint = nextSp;
  broadcastRelayTick('SETPOINT_UPDATED', gwId);
  res.json({ success: true, gateway_id: gwId, setpoint: nextSp });
});

setInterval(() => {
  if (wss.clients.size > 0) {
    broadcastRelayTick('RELAY_HEARTBEAT');
  }
}, 2000);

httpServer.listen(RELAY_PORT, '0.0.0.0', () => {
  console.log(`[Autogrow Multi-Gateway Cloud Relay] Listening on http://0.0.0.0:${RELAY_PORT} (ws://0.0.0.0:${RELAY_PORT}/ws)`);
});
