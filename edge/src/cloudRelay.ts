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

interface RelaySnapshot {
  gateway_id: string;
  hardware_uid?: string;
  cpu_temp_c?: number | null;
  mem_free_mb?: number | null;
  uptime_seconds?: number;
  os_uptime_seconds?: number | null;
  hardware_attached: boolean;
  usb_devices: Array<{ port: string; model: string; serial: string; status: string }>;
  last_usb_scan_at?: string;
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
  ip: string;
  connected_at: string;
}

const clientMetaMap = new Map<WebSocket, ClientMeta>();
let latestPiSnapshot: RelaySnapshot | null = null;
const pendingCommands: QueuedCommand[] = [];
const pendingAlarmAcks: string[] = [];
let pendingSetpoint: ZoneSetpoint | null = null;
let pendingScanRequest = false;
let pendingPing: { source: string; message: string } | null = null;

function isPiConnected(): boolean {
  if (!latestPiSnapshot) return false;
  return Date.now() - Date.parse(latestPiSnapshot.last_pi_ingest_at) < 10000;
}

function buildRelayTick(reason: string): string {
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
    pi_relay_online: isPiConnected(),
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    gateway_id: latestPiSnapshot?.gateway_id || 'waiting-for-pi-uplink',
    hardware_uid: latestPiSnapshot?.hardware_uid || '',
    cpu_temp_c: latestPiSnapshot?.cpu_temp_c ?? null,
    mem_free_mb: latestPiSnapshot?.mem_free_mb ?? null,
    uptime_seconds: latestPiSnapshot?.uptime_seconds ?? 0,
    os_uptime_seconds: latestPiSnapshot?.os_uptime_seconds ?? null,
    hardware_attached: latestPiSnapshot?.hardware_attached ?? false,
    usb_devices: latestPiSnapshot?.usb_devices ?? [],
    last_usb_scan_at: latestPiSnapshot?.last_usb_scan_at,
    connected_ws_clients: wsClients.length,
    scada_clients: scadaClients,
    mobile_clients: mobileClients,
    ws_clients: wsClients,
    last_ping: latestPiSnapshot?.last_ping ?? null,
    last_command: latestPiSnapshot?.last_command ?? null,
    timestamp: new Date().toISOString(),
    metrics: {},
    actuators: latestPiSnapshot?.actuators ?? {},
    active_alarms: latestPiSnapshot?.active_alarms ?? [],
    setpoint: latestPiSnapshot?.setpoint ?? null
  });
}

function broadcastRelayTick(reason: string): void {
  const payload = buildRelayTick(reason);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/ws', 'http://localhost');
  const rawRole = (url.searchParams.get('client') || 'client').toLowerCase();
  const role: ClientMeta['role'] =
    rawRole === 'scada' || rawRole === 'mobile' ? rawRole : 'client';

  clientMetaMap.set(ws, {
    id: Math.random().toString(36).slice(2, 10),
    role,
    ip: req.socket.remoteAddress || 'unknown',
    connected_at: new Date().toISOString()
  });

  ws.send(buildRelayTick('RELAY_WELCOME'));
  broadcastRelayTick('RELAY_CLIENT_JOINED');

  ws.on('close', () => {
    clientMetaMap.delete(ws);
    broadcastRelayTick('RELAY_CLIENT_LEFT');
  });
});

/** Pi Gateway posts live state here every 2s and drains queued cloud commands. */
app.post('/api/relay/ingest', (req, res) => {
  const b = req.body || {};
  latestPiSnapshot = {
    gateway_id: String(b.gateway_id || 'intellilink-pi'),
    hardware_uid: b.hardware_uid ? String(b.hardware_uid) : undefined,
    cpu_temp_c: typeof b.cpu_temp_c === 'number' ? b.cpu_temp_c : null,
    mem_free_mb: typeof b.mem_free_mb === 'number' ? b.mem_free_mb : null,
    uptime_seconds: typeof b.uptime_seconds === 'number' ? b.uptime_seconds : 0,
    os_uptime_seconds: typeof b.os_uptime_seconds === 'number' ? b.os_uptime_seconds : null,
    hardware_attached: Boolean(b.hardware_attached),
    usb_devices: Array.isArray(b.usb_devices) ? b.usb_devices : [],
    last_usb_scan_at: b.last_usb_scan_at,
    actuators: b.actuators || {},
    active_alarms: Array.isArray(b.active_alarms) ? b.active_alarms : [],
    setpoint: b.setpoint || null,
    last_ping: b.last_ping || null,
    last_command: b.last_command || null,
    last_pi_ingest_at: new Date().toISOString()
  };

  const out = {
    commands: pendingCommands.splice(0, pendingCommands.length),
    ack_alarms: pendingAlarmAcks.splice(0, pendingAlarmAcks.length),
    setpoint: pendingSetpoint,
    scan_requested: pendingScanRequest,
    ping: pendingPing
  };
  pendingSetpoint = null;
  pendingScanRequest = false;
  pendingPing = null;

  broadcastRelayTick('PI_RELAY_INGEST');
  res.json(out);
});

app.get('/api/status', (_req, res) => {
  res.json({
    status: isPiConnected() ? 'ONLINE' : 'WAITING_FOR_PI_UPLINK',
    relay_mode: true,
    pi_relay_online: isPiConnected(),
    gateway_id: latestPiSnapshot?.gateway_id || 'waiting-for-pi-uplink',
    hardware_uid: latestPiSnapshot?.hardware_uid || '',
    cpu_temp_c: latestPiSnapshot?.cpu_temp_c ?? null,
    mem_free_mb: latestPiSnapshot?.mem_free_mb ?? null,
    os_uptime_seconds: latestPiSnapshot?.os_uptime_seconds ?? null,
    uptime_seconds: latestPiSnapshot?.uptime_seconds ?? 0,
    usb_devices: latestPiSnapshot?.usb_devices ?? [],
    controller_attached: latestPiSnapshot?.hardware_attached ?? false,
    connected_ws_clients: wss.clients.size,
    timestamp: new Date().toISOString()
  });
});

app.get('/api/telemetry/live', (_req, res) => {
  res.json({
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    relay_mode: true,
    readings: [],
    actuators: latestPiSnapshot?.actuators ?? {},
    alarms: latestPiSnapshot?.active_alarms ?? [],
    setpoint: latestPiSnapshot?.setpoint ?? null
  });
});

app.get('/api/telemetry/history', (req, res) => {
  res.json({
    farm_id: 'farm-akl-001',
    zone_id: 'zone-1',
    metric: String(req.query.metric || 'vpd'),
    history: []
  });
});

app.post('/api/commands', (req, res) => {
  const parsed = ActuatorCommandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid command payload' });
    return;
  }
  pendingCommands.push(parsed.data);
  res.json({
    success: true,
    queued_for_pi: true,
    command_id: parsed.data.command_id,
    status: 'QUEUED_FOR_PI',
    actuator: parsed.data.actuator_id
  });
});

app.post('/api/alarms/:id/ack', (req, res) => {
  pendingAlarmAcks.push(req.params.id);
  res.json({ success: true, queued_ack: req.params.id });
});

app.post('/api/setpoints', (req, res) => {
  const parsed = ZoneSetpointSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid setpoint payload' });
    return;
  }
  pendingSetpoint = parsed.data;
  res.json({ success: true, queued_setpoint: parsed.data });
});

app.post('/api/gateway/scan', (_req, res) => {
  pendingScanRequest = true;
  res.json({
    gateway_id: latestPiSnapshot?.gateway_id || 'waiting-for-pi-uplink',
    controller_attached: latestPiSnapshot?.hardware_attached ?? false,
    devices: latestPiSnapshot?.usb_devices ?? [],
    queued: true,
    scanned_at: new Date().toISOString()
  });
});

app.post('/api/proto/ping', (req, res) => {
  pendingPing = {
    source: String(req.body?.source || 'cloud-client'),
    message: String(req.body?.message || 'Ping via Cloud Relay')
  };
  res.json({ success: true, queued_ping: pendingPing });
});

setInterval(() => {
  if (wss.clients.size > 0) {
    broadcastRelayTick('RELAY_HEARTBEAT');
  }
}, 2000);

httpServer.listen(RELAY_PORT, '0.0.0.0', () => {
  console.log(`[Autogrow Cloud Relay Simulator] Listening on http://0.0.0.0:${RELAY_PORT} (ws://0.0.0.0:${RELAY_PORT}/ws)`);
});
