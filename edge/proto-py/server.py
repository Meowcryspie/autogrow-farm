#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Autogrow Farm - Headless Python 3.5.3 IntelliLink Edge Bridge for Pi 3B.

Zero external dependencies (Python 3.5.3 stdlib + SQLite 3.16.2 WAL).
Runs strictly as the headless hardware/API/WebSocket gateway (no hosted web UI)
so Laptop Web SCADA and Expo Mobile App connect directly over LAN on :8080,
and optionally push/pull over an upstream Cloud Server Relay when enabled.
"""

from __future__ import print_function
import base64
import glob
import hashlib
import http.server
import json
import math
import os
import random
import signal
import socket
import socketserver
import sqlite3
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import uuid

PORT = int(os.environ.get('PORT', '8080'))
FARM_ID = os.environ.get('FARM_ID', 'farm-akl-001')
ZONE_ID = os.environ.get('ZONE_ID', 'zone-1')
GATEWAY_ID = os.environ.get('GATEWAY_ID', socket.gethostname() or 'intellilink-qcil0321061')
CLOUD_RELAY_URL = os.environ.get('CLOUD_RELAY_URL', '').strip().rstrip('/')

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
DB_PATH = os.path.join(DATA_DIR, 'proto_edge.sqlite')

WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
MAX_DOSE_CAP_SEC = 300
MAX_TEST_ROWS = 2000
MAX_LIVE_ROWS = 20000
TEST_GENERATOR_INTERVAL_SEC = 5.0
TEST_GENERATOR_TTL_SEC = 1800
METRIC_UNITS = {
    'ec': 'mS/cm',
    'ph': 'pH',
    'vpd': 'kPa',
    'temp_air': 'C',
    'temp_water': 'C',
    'humidity': '%',
    'co2': 'ppm',
    'par': 'umol/m2/s',
    'vwc': '%',
    'rootzone_pore_ec': 'mS/cm',
}
DEFAULT_ACTUATORS = [
    'pump-acid',
    'pump-nutrient-a',
    'pump-nutrient-b',
    'valve-irrigation-1',
    'ridge-vent-north',
]
START_TIME = time.time()


def utc_now_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def parse_iso_epoch(raw_iso):
    if not raw_iso:
        return None
    text = str(raw_iso).strip()
    if text.endswith('Z'):
        text = text[:-1]
    if '.' in text:
        text = text.split('.')[0]
    try:
        import calendar
        tm = time.strptime(text, '%Y-%m-%dT%H:%M:%S')
        return float(calendar.timegm(tm))
    except Exception:
        return None


def read_network_info():
    """Discovers active LAN IPv4, mDNS .local host, Wi-Fi SSID and signal strength."""
    lan_ip = ''
    wifi_ssid = ''
    wifi_rssi_dbm = None
    mdns_host = '{}.local'.format(GATEWAY_ID)

    try:
        out = subprocess.check_output(['hostname', '-I'], timeout=2).decode('utf-8', errors='replace')
        for token in out.split():
            if '.' in token and not token.startswith('127.'):
                lan_ip = token.strip()
                break
    except Exception:
        pass

    try:
        wifi_ssid = subprocess.check_output(['iwgetid', '-r'], timeout=2).decode('utf-8', errors='replace').strip()
    except Exception:
        pass

    try:
        if os.path.isfile('/proc/net/wireless'):
            with open('/proc/net/wireless', 'r') as fh:
                for line in fh:
                    if 'wlan0' in line:
                        parts = line.split()
                        if len(parts) >= 4:
                            wifi_rssi_dbm = int(float(parts[3].rstrip('.')))
    except Exception:
        pass

    return {
        'lan_ip': lan_ip,
        'lan_url': 'http://{}:{}'.format(lan_ip, PORT) if lan_ip else '',
        'mdns_host': mdns_host,
        'mdns_url': 'http://{}:{}'.format(mdns_host, PORT),
        'port': PORT,
        'wifi_ssid': wifi_ssid,
        'wifi_rssi_dbm': wifi_rssi_dbm,
    }


def scan_wifi_networks():
    """Safely scans nearby 2.4 GHz Wi-Fi SSIDs via iwlist wlan0 scan."""
    networks = []
    try:
        raw = subprocess.check_output(
            ['sudo', '-n', 'iwlist', 'wlan0', 'scan'],
            timeout=8,
            stderr=subprocess.STDOUT,
        ).decode('utf-8', errors='replace')
        current = {}
        for line in raw.splitlines():
            s = line.strip()
            if s.startswith('Cell '):
                if current.get('ssid'):
                    networks.append(current)
                current = {'ssid': '', 'signal_dbm': None, 'encrypted': False}
            elif s.startswith('ESSID:'):
                current['ssid'] = s[len('ESSID:'):].strip().strip('"')
            elif 'Signal level=' in s:
                try:
                    sig_part = s.split('Signal level=')[1].split()[0]
                    current['signal_dbm'] = int(sig_part)
                except Exception:
                    pass
            elif 'Encryption key:on' in s:
                current['encrypted'] = True
        if current.get('ssid'):
            networks.append(current)
    except Exception:
        pass

    seen = set()
    unique = []
    for net in networks:
        if net['ssid'] not in seen:
            seen.add(net['ssid'])
            unique.append(net)
    return unique


def read_pi_vitals():
    """Reads live Linux host CPU temperature, memory, uptime, network, and gateway ID."""
    cpu_temp_c = None
    mem_free_mb = None
    mem_total_mb = None
    os_uptime_sec = None
    hardware_id = GATEWAY_ID

    try:
        with open('/sys/class/thermal/thermal_zone0/temp', 'r') as fh:
            cpu_temp_c = round(float(fh.read().strip()) / 1000.0, 1)
    except Exception:
        pass

    try:
        mem_avail = None
        mem_tot = None
        with open('/proc/meminfo', 'r') as fh:
            for line in fh:
                if line.startswith('MemTotal:'):
                    mem_tot = int(line.split()[1]) // 1024
                elif line.startswith('MemAvailable:'):
                    mem_avail = int(line.split()[1]) // 1024
        mem_total_mb = mem_tot
        mem_free_mb = mem_avail
    except Exception:
        pass

    try:
        with open('/proc/uptime', 'r') as fh:
            os_uptime_sec = int(float(fh.read().split()[0]))
    except Exception:
        pass

    try:
        id_path = '/opt/intellilink/id'
        if os.path.isfile(id_path):
            with open(id_path, 'r') as fh:
                raw_id = fh.read().strip()
                if raw_id:
                    hardware_id = raw_id
    except Exception:
        pass

    net_info = read_network_info()

    return {
        'gateway_id': GATEWAY_ID,
        'hardware_uid': hardware_id,
        'hardware_model': 'Raspberry Pi 3 Model B Rev 1.2',
        'cpu_temp_c': cpu_temp_c,
        'mem_free_mb': mem_free_mb,
        'mem_total_mb': mem_total_mb,
        'os_uptime_seconds': os_uptime_sec,
        'service_uptime_seconds': int(time.time() - START_TIME),
        'lan_ip': net_info['lan_ip'],
        'lan_url': net_info['lan_url'],
        'mdns_host': net_info['mdns_host'],
        'mdns_url': net_info['mdns_url'],
        'port': net_info['port'],
        'wifi_ssid': net_info['wifi_ssid'],
        'wifi_rssi_dbm': net_info['wifi_rssi_dbm'],
    }


def scan_usb_controllers():
    """Honestly enumerates attached USB/ACM serial controller nodes."""
    ports = sorted(glob.glob('/dev/ttyACM*') + glob.glob('/dev/ttyUSB*'))
    devices = []
    for dev_path in ports:
        devices.append({
            'port': dev_path,
            'model': 'USB Serial Controller',
            'serial': os.path.basename(dev_path).upper(),
            'status': 'DETECTED',
        })
    return devices


class ProtoDatabase(object):
    """Thread-safe SQLite WAL storage compatible with SQLite 3.16.2."""

    def __init__(self, db_path):
        if not os.path.isdir(os.path.dirname(db_path)):
            os.makedirs(os.path.dirname(db_path))
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute('PRAGMA journal_mode = WAL;')
            self._conn.execute('PRAGMA synchronous = NORMAL;')
            self._conn.execute('PRAGMA foreign_keys = ON;')
            self._init_schema()
            self._ensure_default_setpoint()

    def _init_schema(self):
        self._conn.executescript("""
        CREATE TABLE IF NOT EXISTS executed_commands (
          command_id TEXT PRIMARY KEY,
          farm_id TEXT NOT NULL,
          zone_id TEXT,
          controller_serial TEXT,
          actuator_id TEXT NOT NULL,
          action TEXT NOT NULL,
          duration_sec REAL NOT NULL,
          issued_by TEXT,
          executed_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS active_alarms (
          alarm_id TEXT PRIMARY KEY,
          farm_id TEXT NOT NULL,
          zone_id TEXT,
          severity TEXT NOT NULL,
          code TEXT NOT NULL,
          message TEXT NOT NULL,
          triggered_at TEXT NOT NULL,
          acknowledged_at TEXT,
          resolved_at TEXT
        );

        CREATE TABLE IF NOT EXISTS zone_setpoints (
          farm_id TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          crop_profile TEXT NOT NULL,
          target_ec REAL NOT NULL,
          ec_deadband REAL NOT NULL,
          target_ph REAL NOT NULL,
          ph_deadband REAL NOT NULL,
          target_vpd REAL NOT NULL,
          target_temp_day REAL NOT NULL,
          target_temp_night REAL NOT NULL,
          target_vwc_irrigation REAL NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (farm_id, zone_id)
        );

        CREATE TABLE IF NOT EXISTS proto_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source TEXT NOT NULL,
          event_type TEXT NOT NULL,
          summary TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS telemetry_readings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          farm_id TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          metric TEXT NOT NULL,
          value REAL NOT NULL,
          unit TEXT NOT NULL,
          source TEXT NOT NULL,
          recorded_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_telemetry_metric_id
          ON telemetry_readings(metric, id DESC);

        CREATE INDEX IF NOT EXISTS idx_telemetry_source_id
          ON telemetry_readings(source, id DESC);

        CREATE TABLE IF NOT EXISTS gateway_license (
          gateway_id TEXT PRIMARY KEY,
          client_org TEXT NOT NULL,
          plan_tier TEXT NOT NULL,
          contract_status TEXT NOT NULL,
          max_controllers INTEGER NOT NULL,
          approved_version TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        """)
        self._conn.commit()
        self._ensure_default_license()

    def _ensure_default_license(self):
        cur = self._conn.execute(
            'SELECT * FROM gateway_license WHERE gateway_id = ?',
            (GATEWAY_ID,),
        )
        if cur.fetchone() is None:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO gateway_license (
                  gateway_id, client_org, plan_tier, contract_status,
                  max_controllers, approved_version, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (GATEWAY_ID, 'Highlands Commercial Glasshouses', 'Commercial Pro', 'ACTIVE', 6, '1.0.0', utc_now_iso()),
            )
            self._conn.commit()

    def _ensure_default_setpoint(self):
        cur = self._conn.execute(
            'SELECT * FROM zone_setpoints WHERE farm_id = ? AND zone_id = ?',
            (FARM_ID, ZONE_ID),
        )
        if cur.fetchone() is None:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO zone_setpoints (
                  farm_id, zone_id, crop_profile, target_ec, ec_deadband,
                  target_ph, ph_deadband, target_vpd, target_temp_day,
                  target_temp_night, target_vwc_irrigation, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    FARM_ID,
                    ZONE_ID,
                    'Standby (Waiting for USB Controller)',
                    2.40,
                    0.15,
                    5.80,
                    0.20,
                    1.15,
                    24.0,
                    18.0,
                    58.0,
                    utc_now_iso(),
                ),
            )
            self._conn.commit()

    def log_event(self, source, event_type, summary):
        with self._lock:
            self._conn.execute(
                'INSERT INTO proto_events (source, event_type, summary, created_at) VALUES (?, ?, ?, ?)',
                (source, event_type, summary, utc_now_iso()),
            )
            self._conn.execute(
                'DELETE FROM proto_events WHERE id NOT IN (SELECT id FROM proto_events ORDER BY id DESC LIMIT 100)'
            )
            self._conn.commit()

    def get_recent_events(self, limit=30):
        with self._lock:
            rows = self._conn.execute(
                'SELECT id, source, event_type, summary, created_at FROM proto_events ORDER BY id DESC LIMIT ?',
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def try_record_command(self, cmd):
        cmd_id = str(cmd.get('command_id', '')).strip()
        if not cmd_id:
            return (False, 'Missing command_id')
        expires_epoch = parse_iso_epoch(cmd.get('expires_at'))
        if expires_epoch is not None and time.time() > (expires_epoch + 15.0):
            return (False, 'Command expired')
        with self._lock:
            exists = self._conn.execute(
                'SELECT command_id FROM executed_commands WHERE command_id = ?',
                (cmd_id,),
            ).fetchone()
            if exists is not None:
                return (False, 'Duplicate command_id')
            self._conn.execute(
                """
                INSERT INTO executed_commands (
                  command_id, farm_id, zone_id, controller_serial,
                  actuator_id, action, duration_sec, issued_by, executed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cmd_id,
                    str(cmd.get('farm_id') or FARM_ID),
                    str(cmd.get('zone_id') or ZONE_ID),
                    str(cmd.get('controller_serial') or ''),
                    str(cmd.get('actuator_id')),
                    str(cmd.get('action')),
                    float(cmd.get('duration_sec') or 0),
                    str(cmd.get('issued_by') or 'unknown'),
                    utc_now_iso(),
                ),
            )
            self._conn.commit()
        return (True, 'ACCEPTED')

    def get_setpoint(self):
        with self._lock:
            row = self._conn.execute(
                'SELECT * FROM zone_setpoints WHERE farm_id = ? AND zone_id = ?',
                (FARM_ID, ZONE_ID),
            ).fetchone()
            return dict(row) if row else None

    def save_setpoint(self, sp):
        with self._lock:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO zone_setpoints (
                  farm_id, zone_id, crop_profile, target_ec, ec_deadband,
                  target_ph, ph_deadband, target_vpd, target_temp_day,
                  target_temp_night, target_vwc_irrigation, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(sp.get('farm_id') or FARM_ID),
                    str(sp.get('zone_id') or ZONE_ID),
                    str(sp.get('crop_profile') or 'Custom'),
                    float(sp.get('target_ec', 2.4)),
                    float(sp.get('ec_deadband', 0.15)),
                    float(sp.get('target_ph', 5.8)),
                    float(sp.get('ph_deadband', 0.20)),
                    float(sp.get('target_vpd', 1.15)),
                    float(sp.get('target_temp_day', 24.0)),
                    float(sp.get('target_temp_night', 18.0)),
                    float(sp.get('target_vwc_irrigation', 58.0)),
                    utc_now_iso(),
                ),
            )
            self._conn.commit()

    def create_alarm(self, severity, code, message):
        alarm_id = str(uuid.uuid4())
        now_iso = utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO active_alarms (
                  alarm_id, farm_id, zone_id, severity, code, message, triggered_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (alarm_id, FARM_ID, ZONE_ID, severity, code, message, now_iso),
            )
            self._conn.commit()
        return {
            'alarm_id': alarm_id,
            'farm_id': FARM_ID,
            'zone_id': ZONE_ID,
            'severity': severity,
            'code': code,
            'message': message,
            'triggered_at': now_iso,
            'acknowledged_at': None,
            'resolved_at': None,
        }

    def get_active_alarms(self):
        with self._lock:
            rows = self._conn.execute(
                'SELECT * FROM active_alarms WHERE farm_id = ? AND resolved_at IS NULL ORDER BY triggered_at DESC',
                (FARM_ID,),
            ).fetchall()
            return [dict(r) for r in rows]

    def resolve_alarm(self, alarm_id):
        now_iso = utc_now_iso()
        with self._lock:
            cur = self._conn.execute(
                'UPDATE active_alarms SET acknowledged_at = COALESCE(acknowledged_at, ?), resolved_at = ? WHERE alarm_id = ?',
                (now_iso, now_iso, alarm_id),
            )
            self._conn.commit()
            return cur.rowcount > 0

    def insert_telemetry_batch(self, metric_map, source='TEST_GENERATOR'):
        now_iso = utc_now_iso()
        max_rows = MAX_TEST_ROWS if source == 'TEST_GENERATOR' else MAX_LIVE_ROWS
        rows_to_insert = []
        for metric, val in metric_map.items():
            rows_to_insert.append((
                FARM_ID,
                ZONE_ID,
                str(metric),
                float(val),
                METRIC_UNITS.get(metric, ''),
                source,
                now_iso,
            ))
        if not rows_to_insert:
            return []
        with self._lock:
            self._conn.executemany(
                """
                INSERT INTO telemetry_readings (
                  farm_id, zone_id, metric, value, unit, source, recorded_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                rows_to_insert,
            )
            # Rolling FIFO ring buffer: delete oldest rows beyond max_rows for this source
            self._conn.execute(
                """
                DELETE FROM telemetry_readings
                WHERE source = ?
                  AND id NOT IN (
                    SELECT id FROM telemetry_readings
                    WHERE source = ?
                    ORDER BY id DESC
                    LIMIT ?
                  )
                """,
                (source, source, max_rows),
            )
            self._conn.commit()
        return [
            {
                'farm_id': r[0],
                'zone_id': r[1],
                'metric': r[2],
                'value': r[3],
                'unit': r[4],
                'source': r[5],
                'recorded_at': r[6],
            }
            for r in rows_to_insert
        ]

    def get_history(self, metric='ec', limit=60, source=None):
        safe_limit = max(1, min(500, int(limit)))
        with self._lock:
            if source:
                rows = self._conn.execute(
                    """
                    SELECT metric, value, unit, source, recorded_at
                    FROM telemetry_readings
                    WHERE farm_id = ? AND metric = ? AND source = ?
                    ORDER BY id DESC
                    LIMIT ?
                    """,
                    (FARM_ID, metric, source, safe_limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    """
                    SELECT metric, value, unit, source, recorded_at
                    FROM telemetry_readings
                    WHERE farm_id = ? AND metric = ?
                    ORDER BY id DESC
                    LIMIT ?
                    """,
                    (FARM_ID, metric, safe_limit),
                ).fetchall()
        result = [dict(r) for r in reversed(rows)]
        return result

    def get_reading_counts(self):
        with self._lock:
            test_cnt = self._conn.execute(
                "SELECT COUNT(*) AS c FROM telemetry_readings WHERE source = 'TEST_GENERATOR'"
            ).fetchone()['c']
            live_cnt = self._conn.execute(
                "SELECT COUNT(*) AS c FROM telemetry_readings WHERE source = 'USB_SERIAL'"
            ).fetchone()['c']
        return {'test_row_count': int(test_cnt), 'live_row_count': int(live_cnt)}

    def clear_test_readings(self):
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM telemetry_readings WHERE source = 'TEST_GENERATOR'"
            )
            self._conn.commit()
            return int(cur.rowcount or 0)

    def get_license(self):
        with self._lock:
            row = self._conn.execute(
                'SELECT * FROM gateway_license WHERE gateway_id = ?',
                (GATEWAY_ID,),
            ).fetchone()
            return dict(row) if row else None

    def save_license(self, payload):
        current = self.get_license() or {}
        client_org = str(payload.get('client_org') or current.get('client_org') or 'Highlands Commercial Glasshouses').strip()
        plan_tier = str(payload.get('plan_tier') or current.get('plan_tier') or 'Commercial Pro').strip()
        contract_status = str(payload.get('contract_status') or current.get('contract_status') or 'ACTIVE').strip().upper()
        try:
            max_ctrls = max(1, min(64, int(payload.get('max_controllers') or current.get('max_controllers') or 6)))
        except Exception:
            max_ctrls = 6
        approved_version = str(payload.get('approved_version') or current.get('approved_version') or '1.0.0').strip()
        now_iso = utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO gateway_license (
                  gateway_id, client_org, plan_tier, contract_status,
                  max_controllers, approved_version, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (GATEWAY_ID, client_org, plan_tier, contract_status, max_ctrls, approved_version, now_iso),
            )
            self._conn.commit()
        return self.get_license()


def build_ws_frame(text_payload, opcode=0x1):
    data = text_payload.encode('utf-8') if isinstance(text_payload, str) else text_payload
    header = bytearray([0x80 | (opcode & 0x0F)])
    length = len(data)
    if length < 126:
        header.append(length)
    elif length < 65536:
        header.append(126)
        header.extend(struct.pack('!H', length))
    else:
        header.append(127)
        header.extend(struct.pack('!Q', length))
    return bytes(header) + data


def recv_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            return None
        buf.extend(chunk)
    return bytes(buf)


def read_ws_frame(sock):
    head = recv_exact(sock, 2)
    if head is None:
        return None
    b1, b2 = head[0], head[1]
    opcode = b1 & 0x0F
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        ext = recv_exact(sock, 2)
        if ext is None:
            return None
        length = struct.unpack('!H', ext)[0]
    elif length == 127:
        ext = recv_exact(sock, 8)
        if ext is None:
            return None
        length = struct.unpack('!Q', ext)[0]
    if length > 1048576:
        return None
    mask = recv_exact(sock, 4) if masked else None
    if masked and mask is None:
        return None
    payload = recv_exact(sock, length) if length > 0 else b''
    if payload is None:
        return None
    if masked:
        unmasked = bytearray(length)
        for i in range(length):
            unmasked[i] = payload[i] ^ mask[i % 4]
        payload = bytes(unmasked)
    return (opcode, payload)


class EdgeProtoRuntime(object):
    """Coordinates actuators, Pi vitals, USB scan, DB persistence, and WS broadcast."""

    def __init__(self, db):
        self.db = db
        self.lock = threading.Lock()
        self.actuators = {}
        for act_id in DEFAULT_ACTUATORS:
            self.actuators[act_id] = {
                'farm_id': FARM_ID,
                'actuator_id': act_id,
                'status': 'IDLE',
                'remaining_seconds': 0,
                'updated_at': utc_now_iso(),
            }
        self.ws_clients = {}
        self.usb_devices = scan_usb_controllers()
        self.vitals = read_pi_vitals()
        self.last_ping = None
        self.last_command = None
        self.last_usb_scan_at = utc_now_iso()
        self.cloud_relay_url = CLOUD_RELAY_URL
        self.cloud_relay_status = 'DISABLED' if not CLOUD_RELAY_URL else 'CONFIGURED'
        self.test_generator_enabled = False
        self.test_generator_started_at = 0.0
        self.last_test_sample_at = 0.0
        self.test_phase = 0.0
        self.latest_metrics = {}
        self.pending_relay_readings = []
        self.db.log_event(
            GATEWAY_ID,
            'BOOT',
            'Headless IntelliLink Gateway started (Python {} / SQLite {})'.format(
                sys.version.split()[0], sqlite3.sqlite_version
            ),
        )

    def _compute_next_test_metrics(self):
        sp = self.db.get_setpoint() or {}
        t_ec = float(sp.get('target_ec') or 2.2)
        t_ph = float(sp.get('target_ph') or 5.8)
        t_vpd = float(sp.get('target_vpd') or 1.15)
        t_temp = float(sp.get('target_temp_day') or 24.0)
        t_vwc = float(sp.get('target_vwc_irrigation') or 62.0)

        with self.lock:
            self.test_phase += 0.35
            ph_val = self.test_phase
            prev = dict(self.latest_metrics)
            nut_active = self.actuators.get('pump-nutrient-a', {}).get('status') == 'ACTIVE' or self.actuators.get('pump-nutrient-b', {}).get('status') == 'ACTIVE'
            acid_active = self.actuators.get('pump-acid', {}).get('status') == 'ACTIVE'
            irrig_active = self.actuators.get('valve-irrigation-1', {}).get('status') == 'ACTIVE'

        ec_base = prev.get('ec', t_ec - 0.12)
        ec_drift = (0.04 if nut_active else 0.0) + math.sin(ph_val) * 0.03 + random.uniform(-0.01, 0.015)
        ec = round(max(0.6, min(3.5, ec_base + (t_ec - ec_base) * 0.12 + ec_drift)), 2)

        ph_base = prev.get('ph', t_ph + 0.08)
        ph_drift = (-0.05 if acid_active else 0.008) + math.cos(ph_val * 0.8) * 0.02 + random.uniform(-0.01, 0.01)
        ph = round(max(4.8, min(7.2, ph_base + (t_ph - ph_base) * 0.15 + ph_drift)), 2)

        temp_air = round(t_temp + math.sin(ph_val * 0.5) * 0.6 + random.uniform(-0.15, 0.15), 1)
        temp_water = round(max(16.0, temp_air - 2.1 + random.uniform(-0.1, 0.1)), 1)
        vpd = round(max(0.4, min(2.0, t_vpd + math.sin(ph_val * 0.7) * 0.08 + random.uniform(-0.02, 0.02))), 2)
        humidity = round(max(40.0, min(92.0, 74.0 - (vpd - 0.9) * 14.0 + random.uniform(-0.5, 0.5))), 1)
        co2 = int(round(780 + math.cos(ph_val * 0.4) * 55 + random.uniform(-10, 10)))
        par = int(round(max(0, 520 + math.sin(ph_val * 0.3) * 110 + random.uniform(-12, 12))))

        vwc_base = prev.get('vwc', t_vwc + 1.5)
        vwc_delta = (0.9 if irrig_active else -0.08) + random.uniform(-0.12, 0.12)
        vwc = round(max(30.0, min(88.0, vwc_base + vwc_delta)), 1)
        pore_ec = round(min(4.2, ec + 0.28 + random.uniform(-0.02, 0.02)), 2)

        return {
            'ec': ec,
            'ph': ph,
            'vpd': vpd,
            'temp_air': temp_air,
            'temp_water': temp_water,
            'humidity': humidity,
            'co2': co2,
            'par': par,
            'vwc': vwc,
            'rootzone_pore_ec': pore_ec,
        }

    def set_test_generator(self, enabled=None, clear_test_data=False, triggered_by='api'):
        deleted = 0
        if clear_test_data:
            deleted = self.db.clear_test_readings()
            with self.lock:
                self.pending_relay_readings = []
            self.db.log_event(triggered_by, 'TEST_DATA_CLEARED', 'Cleared {} test rows from SQLite FIFO'.format(deleted))

        if enabled is True:
            with self.lock:
                has_usb = len(self.usb_devices) > 0
            if has_usb:
                return {
                    'ok': False,
                    'test_generator_enabled': False,
                    'deleted_rows': deleted,
                    'error': 'Physical USB controller is attached — test generator stays OFF.',
                }
            sample = self._compute_next_test_metrics()
            inserted = self.db.insert_telemetry_batch(sample, source='TEST_GENERATOR')
            with self.lock:
                self.test_generator_enabled = True
                self.test_generator_started_at = time.time()
                self.last_test_sample_at = time.time()
                self.latest_metrics = sample
                self.pending_relay_readings.extend(inserted)
                if len(self.pending_relay_readings) > 120:
                    self.pending_relay_readings = self.pending_relay_readings[-120:]
            self.db.log_event(triggered_by, 'TEST_GEN_ON', 'Test reading generator turned ON (5s SQLite FIFO)')
            self.broadcast_tick(reason='TEST_TELEMETRY_ON')
        elif enabled is False:
            with self.lock:
                self.test_generator_enabled = False
                self.latest_metrics = {}
            self.db.log_event(triggered_by, 'TEST_GEN_OFF', 'Test reading generator turned OFF (STANDBY)')
            self.broadcast_tick(reason='TEST_TELEMETRY_OFF')
        elif clear_test_data:
            self.broadcast_tick(reason='TEST_DATA_CLEARED')

        counts = self.db.get_reading_counts()
        with self.lock:
            is_on = self.test_generator_enabled
        return {
            'ok': True,
            'test_generator_enabled': is_on,
            'deleted_rows': deleted,
            'test_row_count': counts['test_row_count'],
            'live_row_count': counts['live_row_count'],
            'max_test_rows': MAX_TEST_ROWS,
        }

    def register_ws(self, client_id, sock, ip_addr, role, user_agent):
        clean_role = role if role in ('scada', 'mobile', 'relay') else 'client'
        with self.lock:
            self.ws_clients[client_id] = {
                'id': client_id,
                'sock': sock,
                'ip': ip_addr,
                'role': clean_role,
                'user_agent': user_agent,
                'connected_at': utc_now_iso(),
                'send_lock': threading.Lock(),
            }
        self.db.log_event(ip_addr, 'WS_CONNECT', '{} connected'.format(clean_role.upper()))
        self.send_tick_to_client(client_id, reason='WS_WELCOME')
        self.broadcast_tick(reason='WS_CLIENT_JOINED')

    def unregister_ws(self, client_id):
        info = None
        with self.lock:
            info = self.ws_clients.pop(client_id, None)
        if info is not None:
            self.db.log_event(info['ip'], 'WS_DISCONNECT', '{} disconnected'.format(info['role'].upper()))
            self.broadcast_tick(reason='WS_CLIENT_LEFT')

    def set_ws_role(self, client_id, role):
        if role not in ('scada', 'mobile', 'relay'):
            return
        with self.lock:
            if client_id in self.ws_clients:
                self.ws_clients[client_id]['role'] = role
        self.broadcast_tick(reason='WS_ROLE_UPDATED')

    def list_ws_clients(self):
        with self.lock:
            return [
                {
                    'id': c['id'],
                    'ip': c['ip'],
                    'role': c['role'],
                    'user_agent': c['user_agent'],
                    'connected_at': c['connected_at'],
                }
                for c in self.ws_clients.values()
            ]

    def run_usb_scan(self, triggered_by='api'):
        devs = scan_usb_controllers()
        now_iso = utc_now_iso()
        with self.lock:
            self.usb_devices = devs
            self.last_usb_scan_at = now_iso
        self.db.log_event(
            triggered_by,
            'USB_SCAN',
            'Scanned /dev/ttyACM* & /dev/ttyUSB*: {} controller(s)'.format(len(devs)),
        )
        self.broadcast_tick(reason='USB_SCANNED')
        return {
            'gateway_id': GATEWAY_ID,
            'controller_attached': len(devs) > 0,
            'devices': devs,
            'scanned_at': now_iso,
        }

    def apply_command(self, cmd):
        act_id = str(cmd.get('actuator_id') or '').strip()
        action = str(cmd.get('action') or '').strip()
        duration = min(MAX_DOSE_CAP_SEC, max(0, int(round(float(cmd.get('duration_sec') or 0)))))
        now_iso = utc_now_iso()
        issued_by = str(cmd.get('issued_by') or 'client')

        with self.lock:
            if action in ('STOP', 'PAUSE_ALL'):
                targets = list(self.actuators.keys()) if action == 'PAUSE_ALL' else [act_id]
                for key in targets:
                    if key:
                        self.actuators[key] = {
                            'farm_id': FARM_ID,
                            'actuator_id': key,
                            'status': 'IDLE',
                            'remaining_seconds': 0,
                            'updated_at': now_iso,
                        }
            elif action == 'RUN_TIMED' and act_id:
                self.actuators[act_id] = {
                    'farm_id': FARM_ID,
                    'actuator_id': act_id,
                    'status': 'ACTIVE',
                    'current_action': 'RUN_TIMED',
                    'remaining_seconds': max(1, duration),
                    'updated_at': now_iso,
                }
            else:
                return False

            self.last_command = {
                'command_id': str(cmd.get('command_id') or ''),
                'actuator_id': act_id or 'ALL',
                'action': action,
                'duration_sec': duration,
                'issued_by': issued_by,
                'controller_serial': str(cmd.get('controller_serial') or ''),
                'executed_at': now_iso,
            }

        self.db.log_event(
            issued_by,
            'COMMAND',
            '{} on {} ({}s){}'.format(
                action,
                act_id or 'ALL',
                duration,
                ' [{}]'.format(cmd['controller_serial']) if cmd.get('controller_serial') else '',
            ),
        )
        self.broadcast_tick(reason='COMMAND_EXECUTED')
        return True

    def pause_all(self, source='api-emergency-pause'):
        now_iso = utc_now_iso()
        with self.lock:
            for key in list(self.actuators.keys()):
                self.actuators[key] = {
                    'farm_id': FARM_ID,
                    'actuator_id': key,
                    'status': 'IDLE',
                    'remaining_seconds': 0,
                    'updated_at': now_iso,
                }
            self.last_command = {
                'command_id': str(uuid.uuid4()),
                'actuator_id': 'ALL',
                'action': 'PAUSE_ALL',
                'duration_sec': 0,
                'issued_by': source,
                'executed_at': now_iso,
            }
        self.db.log_event(source, 'EMERGENCY_PAUSE', 'Paused all outputs cleanly')
        self.broadcast_tick(reason='EMERGENCY_PAUSE')

    def tick_second(self):
        changed = False
        sampled_test = False
        now_ts = time.time()
        now_iso = utc_now_iso()
        usb_now = scan_usb_controllers()
        vitals_now = read_pi_vitals()
        need_sample = False

        with self.lock:
            self.usb_devices = usb_now
            self.vitals = vitals_now
            if len(usb_now) > 0 and self.test_generator_enabled:
                self.test_generator_enabled = False
                self.latest_metrics = {}
                changed = True
                self.db.log_event(GATEWAY_ID, 'TEST_GEN_AUTO_OFF', 'Physical USB controller detected — auto-stopped test generator')
            elif self.test_generator_enabled:
                if (now_ts - self.test_generator_started_at) >= TEST_GENERATOR_TTL_SEC:
                    self.test_generator_enabled = False
                    self.latest_metrics = {}
                    changed = True
                    self.db.log_event(GATEWAY_ID, 'TEST_GEN_TTL', 'Test reading generator auto-stopped after 30m limit')
                elif (now_ts - self.last_test_sample_at) >= TEST_GENERATOR_INTERVAL_SEC:
                    need_sample = True

            for key, st in list(self.actuators.items()):
                if st.get('status') == 'ACTIVE':
                    rem = int(st.get('remaining_seconds') or 0)
                    if rem > 1:
                        st['remaining_seconds'] = rem - 1
                        st['updated_at'] = now_iso
                        changed = True
                    else:
                        self.actuators[key] = {
                            'farm_id': FARM_ID,
                            'actuator_id': key,
                            'status': 'IDLE',
                            'remaining_seconds': 0,
                            'updated_at': now_iso,
                        }
                        changed = True

        if need_sample:
            sample = self._compute_next_test_metrics()
            inserted = self.db.insert_telemetry_batch(sample, source='TEST_GENERATOR')
            with self.lock:
                if self.test_generator_enabled:
                    self.last_test_sample_at = now_ts
                    self.latest_metrics = sample
                    self.pending_relay_readings.extend(inserted)
                    if len(self.pending_relay_readings) > 120:
                        self.pending_relay_readings = self.pending_relay_readings[-120:]
                    sampled_test = True

        reason = 'TEST_TELEMETRY_TICK' if sampled_test else ('ACTUATOR_TICK' if changed else 'HEARTBEAT')
        self.broadcast_tick(reason=reason)

    def build_status_dict(self):
        counts = self.db.get_reading_counts()
        lic = self.db.get_license()
        with self.lock:
            usb_copy = list(self.usb_devices)
            vitals_copy = dict(self.vitals)
            clients = [
                {
                    'id': c['id'],
                    'ip': c['ip'],
                    'role': c['role'],
                    'connected_at': c['connected_at'],
                }
                for c in self.ws_clients.values()
            ]
            scada_count = sum(1 for c in clients if c['role'] == 'scada')
            mobile_count = sum(1 for c in clients if c['role'] == 'mobile')
            last_ping = self.last_ping
            last_cmd = self.last_command
            scan_at = self.last_usb_scan_at
            relay_url = self.cloud_relay_url
            relay_status = self.cloud_relay_status
            test_on = self.test_generator_enabled

        data_source = 'USB_SERIAL' if len(usb_copy) > 0 else ('TEST_GENERATOR' if test_on else 'STANDBY')
        return {
            'status': 'ONLINE',
            'mode': 'TEST_GENERATOR_ACTIVE' if test_on else ('USB_LIVE' if len(usb_copy) > 0 else 'HEADLESS_GATEWAY_STANDBY'),
            'data_source': data_source,
            'test_generator_enabled': test_on,
            'test_row_count': counts['test_row_count'],
            'live_row_count': counts['live_row_count'],
            'max_test_rows': MAX_TEST_ROWS,
            'max_live_rows': MAX_LIVE_ROWS,
            'license': lic,
            'farm_id': FARM_ID,
            'zone_id': ZONE_ID,
            'gateway_id': vitals_copy['gateway_id'],
            'hardware_uid': vitals_copy['hardware_uid'],
            'hardware': vitals_copy['hardware_model'],
            'lan_ip': vitals_copy.get('lan_ip', ''),
            'lan_url': vitals_copy.get('lan_url', ''),
            'mdns_host': vitals_copy.get('mdns_host', ''),
            'mdns_url': vitals_copy.get('mdns_url', ''),
            'wifi_ssid': vitals_copy.get('wifi_ssid', ''),
            'wifi_rssi_dbm': vitals_copy.get('wifi_rssi_dbm'),
            'cpu_temp_c': vitals_copy['cpu_temp_c'],
            'mem_free_mb': vitals_copy['mem_free_mb'],
            'mem_total_mb': vitals_copy['mem_total_mb'],
            'os_uptime_seconds': vitals_copy['os_uptime_seconds'],
            'uptime_seconds': vitals_copy['service_uptime_seconds'],
            'python_version': sys.version.split()[0],
            'sqlite_version': sqlite3.sqlite_version,
            'db_mode': 'SQLITE_WAL',
            'usb_devices': usb_copy,
            'controller_attached': len(usb_copy) > 0,
            'last_usb_scan_at': scan_at,
            'connected_ws_clients': len(clients),
            'scada_clients': scada_count,
            'mobile_clients': mobile_count,
            'ws_clients': clients,
            'last_ping': last_ping,
            'last_command': last_cmd,
            'cloud_relay_url': relay_url,
            'cloud_relay_status': relay_status,
            'timestamp': utc_now_iso(),
        }

    def build_tick_dict(self, reason='HEARTBEAT'):
        counts = self.db.get_reading_counts()
        lic = self.db.get_license()
        with self.lock:
            act_copy = dict((k, dict(v)) for k, v in self.actuators.items())
            usb_copy = list(self.usb_devices)
            vitals_copy = dict(self.vitals)
            clients = [
                {'id': c['id'], 'ip': c['ip'], 'role': c['role'], 'connected_at': c['connected_at']}
                for c in self.ws_clients.values()
            ]
            scada_count = sum(1 for c in clients if c['role'] == 'scada')
            mobile_count = sum(1 for c in clients if c['role'] == 'mobile')
            last_ping = self.last_ping
            last_cmd = self.last_command
            scan_at = self.last_usb_scan_at
            test_on = self.test_generator_enabled
            metrics_copy = dict(self.latest_metrics)

        data_source = 'USB_SERIAL' if len(usb_copy) > 0 else ('TEST_GENERATOR' if test_on else 'STANDBY')
        return {
            'type': 'TELEMETRY_TICK',
            'reason': reason,
            'farm_id': FARM_ID,
            'zone_id': ZONE_ID,
            'gateway_id': vitals_copy['gateway_id'],
            'hardware_uid': vitals_copy['hardware_uid'],
            'lan_ip': vitals_copy.get('lan_ip', ''),
            'lan_url': vitals_copy.get('lan_url', ''),
            'mdns_host': vitals_copy.get('mdns_host', ''),
            'mdns_url': vitals_copy.get('mdns_url', ''),
            'wifi_ssid': vitals_copy.get('wifi_ssid', ''),
            'wifi_rssi_dbm': vitals_copy.get('wifi_rssi_dbm'),
            'cpu_temp_c': vitals_copy['cpu_temp_c'],
            'mem_free_mb': vitals_copy['mem_free_mb'],
            'uptime_seconds': vitals_copy['service_uptime_seconds'],
            'os_uptime_seconds': vitals_copy['os_uptime_seconds'],
            'mode': 'TEST_GENERATOR_ACTIVE' if test_on else ('USB_LIVE' if len(usb_copy) > 0 else 'HEADLESS_GATEWAY_STANDBY'),
            'data_source': data_source,
            'test_generator_enabled': test_on,
            'test_row_count': counts['test_row_count'],
            'live_row_count': counts['live_row_count'],
            'max_test_rows': MAX_TEST_ROWS,
            'license': lic,
            'hardware_attached': len(usb_copy) > 0,
            'usb_devices': usb_copy,
            'last_usb_scan_at': scan_at,
            'connected_ws_clients': len(clients),
            'scada_clients': scada_count,
            'mobile_clients': mobile_count,
            'ws_clients': clients,
            'last_ping': last_ping,
            'last_command': last_cmd,
            'timestamp': utc_now_iso(),
            'metrics': metrics_copy,
            'actuators': act_copy,
            'active_alarms': self.db.get_active_alarms(),
            'setpoint': self.db.get_setpoint(),
        }

    def send_tick_to_client(self, client_id, reason='HEARTBEAT'):
        payload = json.dumps(self.build_tick_dict(reason=reason))
        frame = build_ws_frame(payload)
        with self.lock:
            client = self.ws_clients.get(client_id)
        if client is None:
            return
        try:
            with client['send_lock']:
                client['sock'].sendall(frame)
        except Exception:
            self.unregister_ws(client_id)

    def broadcast_tick(self, reason='HEARTBEAT'):
        payload = json.dumps(self.build_tick_dict(reason=reason))
        frame = build_ws_frame(payload)
        with self.lock:
            snapshot = list(self.ws_clients.items())
        dead_ids = []
        for client_id, client in snapshot:
            try:
                with client['send_lock']:
                    client['sock'].sendall(frame)
            except Exception:
                dead_ids.append(client_id)
        for cid in dead_ids:
            self.unregister_ws(cid)

    def trigger_ping(self, source='client', message='Bidirectional Pi Ping'):
        ping_obj = {
            'id': str(uuid.uuid4())[:8],
            'source': source,
            'message': message,
            'timestamp': utc_now_iso(),
        }
        with self.lock:
            self.last_ping = ping_obj
        self.db.log_event(source, 'PING', '{} (#{})'.format(message, ping_obj['id']))
        self.broadcast_tick(reason='PROTO_PING')
        return ping_obj


RUNTIME = None


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class ProtoRequestHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'

    def log_message(self, fmt, *args):
        sys.stdout.write('[HTTP] {} - {}\n'.format(self.address_string(), fmt % args))
        sys.stdout.flush()

    def _send_cors_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')

    def _send_json(self, code, data):
        body = json.dumps(data).encode('utf-8')
        self.send_response(code)
        self._send_cors_headers()
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return None
        if length <= 0 or length > 1048576:
            return {}
        raw = self.rfile.read(length).decode('utf-8')
        try:
            return json.loads(raw)
        except Exception:
            return None

    def _handle_ws_upgrade(self, query_string):
        ws_key = self.headers.get('Sec-WebSocket-Key', '').strip()
        if not ws_key:
            self._send_json(400, {'error': 'Missing Sec-WebSocket-Key'})
            return
        qs = urllib.parse.parse_qs(query_string)
        role = qs.get('client', ['client'])[0].lower()
        accept = base64.b64encode(
            hashlib.sha1((ws_key + WS_MAGIC).encode('ascii')).digest()
        ).decode('ascii')

        resp = (
            'HTTP/1.1 101 Switching Protocols\r\n'
            'Upgrade: websocket\r\n'
            'Connection: Upgrade\r\n'
            'Sec-WebSocket-Accept: {}\r\n\r\n'.format(accept)
        )
        self.connection.sendall(resp.encode('ascii'))
        client_id = str(uuid.uuid4())[:8]
        ip_addr = self.client_address[0]
        ua = self.headers.get('User-Agent', 'unknown')
        RUNTIME.register_ws(client_id, self.connection, ip_addr, role, ua)

        try:
            while True:
                frame = read_ws_frame(self.connection)
                if frame is None:
                    break
                opcode, payload = frame
                if opcode == 0x8:
                    try:
                        self.connection.sendall(build_ws_frame(b'', opcode=0x8))
                    except Exception:
                        pass
                    break
                elif opcode == 0x9:
                    self.connection.sendall(build_ws_frame(payload, opcode=0xA))
                elif opcode == 0x1:
                    msg_text = payload.decode('utf-8', errors='replace')
                    try:
                        obj = json.loads(msg_text)
                        if isinstance(obj, dict) and obj.get('type') == 'HELLO' and obj.get('role'):
                            RUNTIME.set_ws_role(client_id, str(obj['role']).lower())
                            continue
                    except Exception:
                        pass
                    RUNTIME.trigger_ping(source='ws:{}'.format(ip_addr), message=msg_text[:120])
        except Exception:
            pass
        finally:
            RUNTIME.unregister_ws(client_id)
            self.close_connection = True

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/ws' and 'websocket' in self.headers.get('Upgrade', '').lower():
            self._handle_ws_upgrade(parsed.query)
            return

        if path == '/':
            st = RUNTIME.build_status_dict()
            st['service'] = 'autogrow-intellilink-gateway'
            st['note'] = 'Headless Pi hardware/API bridge. Open Web SCADA on laptop or Expo Mobile App and connect to this endpoint.'
            self._send_json(200, st)
            return

        if path == '/api/status':
            self._send_json(200, RUNTIME.build_status_dict())
            return

        if path == '/api/telemetry/live':
            tick = RUNTIME.build_tick_dict(reason='HTTP_SNAPSHOT')
            metrics_map = tick.get('metrics') or {}
            tick['readings'] = [
                {
                    'metric': k,
                    'value': v,
                    'unit': METRIC_UNITS.get(k, ''),
                    'source': tick.get('data_source', 'STANDBY'),
                    'recorded_at': tick['timestamp'],
                }
                for k, v in metrics_map.items()
            ]
            tick['alarms'] = tick.pop('active_alarms')
            tick['recent_events'] = RUNTIME.db.get_recent_events(15)
            self._send_json(200, tick)
            return

        if path == '/api/telemetry/history':
            qs = urllib.parse.parse_qs(parsed.query)
            metric = qs.get('metric', ['ec'])[0]
            try:
                limit = int(qs.get('limit', ['60'])[0])
            except Exception:
                limit = 60
            source = qs.get('source', [None])[0]
            counts = RUNTIME.db.get_reading_counts()
            if metric == 'all':
                series = {}
                for m_key in ('ec', 'ph', 'vpd', 'vwc', 'temp_air', 'co2'):
                    series[m_key] = RUNTIME.db.get_history(m_key, limit=limit, source=source)
                self._send_json(200, {
                    'farm_id': FARM_ID,
                    'zone_id': ZONE_ID,
                    'metric': 'all',
                    'series': series,
                    'test_row_count': counts['test_row_count'],
                    'live_row_count': counts['live_row_count'],
                    'max_test_rows': MAX_TEST_ROWS,
                })
                return
            rows = RUNTIME.db.get_history(metric, limit=limit, source=source)
            self._send_json(200, {
                'farm_id': FARM_ID,
                'zone_id': ZONE_ID,
                'metric': metric,
                'hardware_attached': len(scan_usb_controllers()) > 0,
                'test_row_count': counts['test_row_count'],
                'live_row_count': counts['live_row_count'],
                'max_test_rows': MAX_TEST_ROWS,
                'history': rows,
            })
            return

        if path == '/api/license':
            self._send_json(200, RUNTIME.db.get_license() or {})
            return

        if path == '/api/alarms':
            self._send_json(200, RUNTIME.db.get_active_alarms())
            return

        if path == '/api/setpoints':
            self._send_json(200, RUNTIME.db.get_setpoint())
            return

        if path == '/api/gateway/devices':
            with RUNTIME.lock:
                devs = list(RUNTIME.usb_devices)
                scanned_at = RUNTIME.last_usb_scan_at
            self._send_json(200, {
                'gateway_id': GATEWAY_ID,
                'controller_attached': len(devs) > 0,
                'devices': devs,
                'scanned_at': scanned_at,
            })
            return

        if path == '/api/wifi/status':
            self._send_json(200, read_network_info())
            return

        if path == '/api/wifi/scan':
            nets = scan_wifi_networks()
            self._send_json(200, {'networks': nets, 'scanned_at': utc_now_iso()})
            return

        if path == '/api/proto/events':
            self._send_json(200, {
                'status': RUNTIME.build_status_dict(),
                'events': RUNTIME.db.get_recent_events(30),
                'alarms': RUNTIME.db.get_active_alarms(),
                'setpoint': RUNTIME.db.get_setpoint(),
            })
            return

        self._send_json(404, {'error': 'Not found (headless Pi API gateway only)'})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == '/api/commands':
            body = self._read_json_body()
            if body is None:
                self._send_json(400, {'error': 'Malformed JSON payload'})
                return
            ok, reason = RUNTIME.db.try_record_command(body)
            if not ok:
                self._send_json(409, {'error': 'Command rejected: {}'.format(reason)})
                return
            applied = RUNTIME.apply_command(body)
            if not applied:
                self._send_json(400, {'error': 'Unsupported actuator action'})
                return
            self._send_json(200, {
                'success': True,
                'command_id': body.get('command_id'),
                'status': 'EXECUTING',
                'actuator': body.get('actuator_id'),
            })
            return

        if path == '/api/emergency-pause':
            RUNTIME.pause_all(source='api-emergency-pause:{}'.format(self.client_address[0]))
            self._send_json(200, {'success': True, 'message': 'All active actuators paused cleanly'})
            return

        if path.startswith('/api/alarms/') and path.endswith('/ack'):
            alarm_id = urllib.parse.unquote(path[len('/api/alarms/'):-len('/ack')])
            RUNTIME.db.resolve_alarm(alarm_id)
            RUNTIME.db.log_event(self.client_address[0], 'ALARM_ACK', 'Acknowledged alarm {}'.format(alarm_id))
            RUNTIME.broadcast_tick(reason='ALARM_ACK')
            self._send_json(200, {'success': True, 'resolved_id': alarm_id})
            return

        if path == '/api/setpoints':
            body = self._read_json_body()
            if body is None:
                self._send_json(400, {'error': 'Invalid setpoint payload'})
                return
            RUNTIME.db.save_setpoint(body)
            saved = RUNTIME.db.get_setpoint()
            RUNTIME.db.log_event(
                self.client_address[0],
                'SETPOINT',
                'Updated EC {} / pH {} / VPD {}'.format(
                    saved['target_ec'], saved['target_ph'], saved['target_vpd']
                ),
            )
            RUNTIME.broadcast_tick(reason='SETPOINT_UPDATED')
            self._send_json(200, {'success': True, 'setpoint': saved})
            return

        if path == '/api/gateway/scan':
            res = RUNTIME.run_usb_scan(triggered_by=self.client_address[0])
            self._send_json(200, res)
            return

        if path == '/api/gateway/cloud-relay':
            body = self._read_json_body()
            if body is None:
                self._send_json(400, {'error': 'Invalid payload'})
                return
            next_url = str(body.get('cloud_relay_url') or '').strip().rstrip('/')
            with RUNTIME.lock:
                RUNTIME.cloud_relay_url = next_url
                RUNTIME.cloud_relay_status = 'ACTIVE' if next_url else 'DISABLED'
            RUNTIME.db.log_event(self.client_address[0], 'CLOUD_RELAY', next_url or 'DISABLED')
            self._send_json(200, {'success': True, 'cloud_relay_url': next_url})
            return

        if path == '/api/proto/ping':
            body = self._read_json_body() or {}
            ping = RUNTIME.trigger_ping(
                source=str(body.get('source') or self.client_address[0]),
                message=str(body.get('message') or 'Bidirectional Pi Ping'),
            )
            self._send_json(200, {'success': True, 'ping': ping})
            return

        if path == '/api/proto/test-alarm':
            body = self._read_json_body() or {}
            alarm = RUNTIME.db.create_alarm(
                severity=str(body.get('severity') or 'INFO'),
                code='PROTO_COMMS_CHECK',
                message=str(
                    body.get('message')
                    or 'Live Pi Gateway Comms Verified ({} @ {})'.format(
                        GATEWAY_ID, utc_now_iso()
                    )
                ),
            )
            RUNTIME.db.log_event(
                self.client_address[0],
                'ALARM_EMIT',
                'Test alarm PROTO_COMMS_CHECK emitted ({})'.format(alarm['alarm_id'][:8]),
            )
            RUNTIME.broadcast_tick(reason='TEST_ALARM')
            self._send_json(200, {'success': True, 'alarm': alarm})
            return

        if path == '/api/proto/test-telemetry':
            body = self._read_json_body() or {}
            enabled = body.get('enabled') if 'enabled' in body else None
            clear_data = bool(body.get('clear_test_data', False))
            res = RUNTIME.set_test_generator(
                enabled=enabled,
                clear_test_data=clear_data,
                triggered_by=self.client_address[0],
            )
            status_code = 200 if res.get('ok') else 409
            self._send_json(status_code, res)
            return

        if path == '/api/license':
            body = self._read_json_body()
            if body is None:
                self._send_json(400, {'error': 'Invalid license payload'})
                return
            saved = RUNTIME.db.save_license(body)
            RUNTIME.db.log_event(
                self.client_address[0],
                'LICENSE_UPDATE',
                '{} ({} / max {} ctrl / ver {})'.format(
                    saved['plan_tier'], saved['contract_status'], saved['max_controllers'], saved['approved_version']
                ),
            )
            RUNTIME.broadcast_tick(reason='LICENSE_UPDATED')
            self._send_json(200, {'success': True, 'license': saved})
            return

        if path == '/api/wifi/configure':
            body = self._read_json_body()
            if body is None:
                self._send_json(400, {'error': 'Invalid Wi-Fi payload'})
                return
            ssid = str(body.get('ssid') or '').strip()
            psk = str(body.get('password') or '').strip()
            if not ssid:
                self._send_json(400, {'error': 'Wi-Fi SSID is required'})
                return
            if os.path.isdir('/etc/wpa_supplicant') and os.name == 'posix':
                try:
                    net_id = subprocess.check_output(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'add_network'], timeout=4).decode('utf-8', 'ignore').strip()
                    subprocess.check_call(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'set_network', net_id, 'ssid', '"{}"'.format(ssid)], timeout=4)
                    if psk:
                        subprocess.check_call(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'set_network', net_id, 'psk', '"{}"'.format(psk)], timeout=4)
                    else:
                        subprocess.check_call(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'set_network', net_id, 'key_mgmt', 'NONE'], timeout=4)
                    subprocess.check_call(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'enable_network', net_id], timeout=4)
                    subprocess.check_call(['sudo', '-n', 'wpa_cli', '-i', 'wlan0', 'save_config'], timeout=4)
                    RUNTIME.db.log_event(self.client_address[0], 'WIFI_CONFIG', 'Added farm Wi-Fi SSID {}'.format(ssid))
                    self._send_json(200, {'success': True, 'ssid': ssid, 'message': 'Saved Wi-Fi "{}" and initiating association.'.format(ssid)})
                except Exception as exc:
                    self._send_json(500, {'error': 'Unable to configure wpa_supplicant: {}'.format(exc)})
            else:
                RUNTIME.db.log_event(self.client_address[0], 'WIFI_CONFIG_PREVIEW', 'Validated farm Wi-Fi SSID {} (local host mode)'.format(ssid))
                self._send_json(200, {'success': True, 'ssid': ssid, 'simulated': True, 'message': 'Validated Wi-Fi "{}" (applied automatically when running on Raspberry Pi OS).'.format(ssid)})
            return

        self._send_json(404, {'error': 'Unknown endpoint'})


def ticker_loop(stop_event):
    while not stop_event.is_set():
        time.sleep(1.0)
        try:
            RUNTIME.tick_second()
        except Exception as exc:
            sys.stderr.write('[TICK ERROR] {}\n'.format(exc))


def cloud_relay_loop(stop_event):
    """Pushes Pi state to optional Cloud Relay URL and executes queued remote commands."""
    while not stop_event.is_set():
        time.sleep(2.0)
        with RUNTIME.lock:
            relay_url = RUNTIME.cloud_relay_url
        if not relay_url:
            continue
        batch = []
        try:
            tick = RUNTIME.build_tick_dict(reason='CLOUD_SYNC')
            tick['vitals'] = RUNTIME.vitals
            with RUNTIME.lock:
                batch = list(RUNTIME.pending_relay_readings)
                RUNTIME.pending_relay_readings = []
            tick['telemetry_readings'] = batch
            req = urllib.request.Request(
                relay_url + '/api/relay/ingest',
                data=json.dumps(tick).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                reply = json.loads(resp.read().decode('utf-8'))
            with RUNTIME.lock:
                RUNTIME.cloud_relay_status = 'ONLINE'
            for cmd in reply.get('commands', []):
                ok, _ = RUNTIME.db.try_record_command(cmd)
                if ok:
                    RUNTIME.apply_command(cmd)
            for ack_id in reply.get('ack_alarms', []):
                RUNTIME.db.resolve_alarm(ack_id)
                RUNTIME.broadcast_tick(reason='CLOUD_ALARM_ACK')
            if reply.get('setpoint'):
                RUNTIME.db.save_setpoint(reply['setpoint'])
                RUNTIME.broadcast_tick(reason='CLOUD_SETPOINT')
            if reply.get('scan_requested'):
                RUNTIME.run_usb_scan(triggered_by='cloud-relay')
            if reply.get('ping'):
                RUNTIME.trigger_ping(
                    source=str(reply['ping'].get('source') or 'cloud-relay'),
                    message=str(reply['ping'].get('message') or 'Cloud Relay Ping'),
                )
            if reply.get('test_telemetry'):
                tt = reply['test_telemetry']
                RUNTIME.set_test_generator(
                    enabled=tt.get('enabled') if 'enabled' in tt else None,
                    clear_test_data=bool(tt.get('clear_test_data', False)),
                    triggered_by='cloud-relay',
                )
            if reply.get('license'):
                RUNTIME.db.save_license(reply['license'])
                RUNTIME.broadcast_tick(reason='CLOUD_LICENSE')
        except Exception:
            if batch:
                with RUNTIME.lock:
                    RUNTIME.pending_relay_readings = (batch + RUNTIME.pending_relay_readings)[-120:]
            with RUNTIME.lock:
                RUNTIME.cloud_relay_status = 'UNREACHABLE'


def main():
    global RUNTIME
    db = ProtoDatabase(DB_PATH)
    RUNTIME = EdgeProtoRuntime(db)

    stop_event = threading.Event()
    ticker = threading.Thread(target=ticker_loop, args=(stop_event,))
    ticker.daemon = True
    ticker.start()

    relay_worker = threading.Thread(target=cloud_relay_loop, args=(stop_event,))
    relay_worker.daemon = True
    relay_worker.start()

    server = ThreadingHTTPServer(('0.0.0.0', PORT), ProtoRequestHandler)

    def handle_sig(signum, frame):
        stop_event.set()
        threading.Thread(target=server.shutdown).start()

    signal.signal(signal.SIGTERM, handle_sig)
    signal.signal(signal.SIGINT, handle_sig)

    sys.stdout.write('[Autogrow Headless Pi Gateway] Listening on 0.0.0.0:{}\n'.format(PORT))
    sys.stdout.flush()
    try:
        server.serve_forever()
    finally:
        stop_event.set()
        server.server_close()


if __name__ == '__main__':
    main()
