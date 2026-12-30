import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Signal,
  Wifi,
  Battery,
  Droplet,
  Thermometer,
  Bell,
  CheckCircle,
  Plus,
  RotateCcw,
  Smartphone,
  ShieldCheck,
  ArrowLeft,
  Activity,
  Lock,
  TrendingUp,
  User,
  Sliders,
  Layers,
  Pencil,
  Trash2,
  QrCode,
  RefreshCw,
  Sparkles,
  X,
  SlidersHorizontal,
  ChevronDown,
  Cpu,
  Info,
  Folder,
  FolderOpen,
} from 'lucide-react';
import type { ActuatorState, AlarmEvent, ZoneSetpoint } from '@autogrow/shared';
import type {
  GatewayHardwareTelemetry,
  GatewayLicenseInfo,
  GatewayRouteMode,
  TelemetryHistoryPoint,
} from '../hooks/useFarmWebSocket';
import type { AppRole } from '../types/auth';
import { EcGauge } from './graphics/EcGauge';
import {
  AttachedController,
  AttachedSensor,
  ensureControllers,
  FarmLocationData,
  FARMS_DATA,
  getStructureTypeLabel,
  TileStructure,
} from './FarmDigitalTwinMap';

type StandardTimeFilter = '24H' | '7D' | '30D' | '90D' | '12M';

const STANDARD_TIME_FILTERS: { id: StandardTimeFilter; label: string; maxDays: number }[] = [
  { id: '24H', label: 'Last 24 Hours', maxDays: 1 },
  { id: '7D', label: 'Last 7 Days', maxDays: 7 },
  { id: '30D', label: 'Last 30 Days', maxDays: 35 },
  { id: '90D', label: 'Last 90 Days', maxDays: 95 },
  { id: '12M', label: 'Last 12 Months', maxDays: 370 },
];

function getTimeFilterLabel(tf: StandardTimeFilter): string {
  return STANDARD_TIME_FILTERS.find((o) => o.id === tf)?.label || 'Last 24 Hours';
}

function getTimeFilterMaxDays(tf: StandardTimeFilter): number {
  return STANDARD_TIME_FILTERS.find((o) => o.id === tf)?.maxDays ?? 35;
}

function formatCompactK(val: number): string {
  if (val >= 1000) return `${Number((val / 1000).toFixed(1))}K`;
  return String(Math.round(val));
}

function isGrowStructureType(type: TileStructure['type']): boolean {
  return type === 'greenhouse' || type === 'polyhouse' || type === 'beds';
}

function parseCropList(raw?: string): string[] {
  return Array.from(
    new Set(
      (raw || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

const WebTrendChart: React.FC<{
  values: number[];
  safeMin: number;
  safeMax: number;
  color: string;
  labels: string[];
  decimals?: number;
  unit?: string;
  showAllDots?: boolean;
}> = ({ values, safeMin, safeMax, color, labels, decimals = 2, unit = '', showAllDots = false }) => {
  const w = 296;
  const h = 114;
  const padL = 34;
  const padR = 12;
  const padT = 16;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const all = [...values, safeMin, safeMax];
  const rMin = Math.min(...all);
  const rMax = Math.max(...all);
  const span = Math.max(0.2, rMax - rMin);
  const yMin = rMin - span * 0.2;
  const yMax = rMax + span * 0.2;
  const toY = (v: number) => padT + plotH - ((v - yMin) / Math.max(0.01, yMax - yMin)) * plotH;
  const toX = (i: number) => padL + (values.length <= 1 ? plotW / 2 : (i / (values.length - 1)) * plotW);
  const bandTop = toY(safeMax);
  const bandBot = toY(safeMin);
  const pts = values.map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block', marginTop: '4px' }}>
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" strokeWidth="0.8" />
      <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke="#CBD5E1" strokeWidth="0.8" />
      <text x={padL - 4} y={padT + 4} fontSize="8" fontWeight="700" fill="#64748B" textAnchor="end">{yMax.toFixed(decimals)}</text>
      <text x={padL - 4} y={padT + plotH} fontSize="8" fontWeight="700" fill="#64748B" textAnchor="end">{yMin.toFixed(decimals)}</text>
      <rect x={padL} y={bandTop} width={plotW} height={Math.max(4, bandBot - bandTop)} rx="3" fill={color} opacity="0.14" />
      <line x1={padL} y1={bandTop} x2={w - padR} y2={bandTop} stroke={color} strokeWidth="0.9" strokeDasharray="3 3" opacity="0.65" />
      <line x1={padL} y1={bandBot} x2={w - padR} y2={bandBot} stroke={color} strokeWidth="0.9" strokeDasharray="3 3" opacity="0.65" />
      <text x={w - padR} y={Math.max(9, bandTop - 2)} fontSize="7.5" fontWeight="800" fill={color} textAnchor="end">Max {safeMax.toFixed(decimals)}{unit ? ` ${unit}` : ''}</text>
      <text x={w - padR} y={Math.min(padT + plotH - 2, bandBot + 8)} fontSize="7.5" fontWeight="800" fill={color} textAnchor="end">Min {safeMin.toFixed(decimals)}{unit ? ` ${unit}` : ''}</text>
      <polyline fill="none" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" points={pts} />
      {values.map((v, i) => {
        const cx = toX(i);
        const cy = toY(v);
        const isOut = v < safeMin - 0.001 || v > safeMax + 0.001;
        const isLast = i === values.length - 1;
        const showLbl = showAllDots || values.length <= 5 || isOut || isLast;
        const lblY = (i % 2 === 0 ? cy > padT + 12 : cy > padT + plotH - 16) ? Math.max(9, cy - 6) : Math.min(padT + plotH - 2, cy + 10);
        return (
          <g key={i}>
            {isOut && <circle cx={cx} cy={cy} r={5.5} fill="#FEE2E2" />}
            <circle cx={cx} cy={cy} r={isOut || isLast ? 3.5 : 2.8} fill={isOut ? '#DC2626' : color} stroke="#FFFFFF" strokeWidth="1" />
            {showLbl && (
              <text x={i === values.length - 1 ? Math.min(w - padR - 2, cx) : i === 0 ? Math.max(padL + 2, cx) : cx} y={lblY} fontSize="8" fontWeight="800" fill={isOut ? '#DC2626' : '#0F172A'} textAnchor={i === values.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>
                {v.toFixed(decimals)}
              </text>
            )}
          </g>
        );
      })}
      {labels.map((lbl, i) => (
        <text key={i} x={padL + (labels.length <= 1 ? plotW / 2 : (i / (labels.length - 1)) * plotW)} y={h - 4} fontSize="8" fontWeight="700" fill="#64748B" textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}>
          {lbl}
        </text>
      ))}
    </svg>
  );
};

function webIsoToScreen(tx: number, ty: number, z: number, cols: number, rows: number): [number, number] {
  const originX = 540;
  const originY = 115 - (cols + rows - 22) * 5;
  return [
    Math.round((originX + (tx - ty) * 32) * 10) / 10,
    Math.round((originY + (tx + ty) * 16 - z) * 10) / 10,
  ];
}

const ptStr = (p: [number, number]) => `${p[0]},${p[1]}`;

const WebFarmDesignLogo: React.FC<{
  structures: TileStructure[];
  gridCols?: number;
  gridRows?: number;
  unconfiguredSerials: Set<string>;
}> = ({ structures, gridCols: propCols, gridRows: propRows, unconfiguredSerials }) => {
  const items = structures.map((s, idx) => ({
    id: s.id,
    type: s.type,
    tileX: s.tileX ?? (idx % 2) * 5 + 1,
    tileY: s.tileY ?? Math.floor(idx / 2) * 4 + 1,
    wTiles: s.wTiles ?? 4,
    hTiles: s.hTiles ?? 3,
    attn: ensureControllers(s).some((c) => c.status === 'ATTENTION' || unconfiguredSerials.has(c.serial)),
  }));
  const maxX = items.reduce((m, s) => Math.max(m, s.tileX + s.wTiles), 10);
  const maxY = items.reduce((m, s) => Math.max(m, s.tileY + s.hTiles), 8);
  const cols = propCols ?? Math.max(12, maxX + 1);
  const rows = propRows ?? Math.max(10, maxY + 1);

  const pTop0 = webIsoToScreen(0, 0, 0, cols, rows);
  const pTop1 = webIsoToScreen(cols, 0, 0, cols, rows);
  const pTop2 = webIsoToScreen(cols, rows, 0, cols, rows);
  const pTop3 = webIsoToScreen(0, rows, 0, cols, rows);
  const pBot1 = webIsoToScreen(cols, 0, -18, cols, rows);
  const pBot2 = webIsoToScreen(cols, rows, -18, cols, rows);
  const pBot3 = webIsoToScreen(0, rows, -18, cols, rows);
  const topPeak = webIsoToScreen(0, 0, 58, cols, rows);

  const minX = Math.min(pTop3[0], pBot3[0], pTop0[0]) - 18;
  const maxXp = Math.max(pTop1[0], pBot1[0], pTop2[0]) + 18;
  const minY = Math.min(topPeak[1], pTop0[1] - 42) - 10;
  const maxYp = pBot2[1] + 16;
  const vbW = Math.max(120, maxXp - minX);
  const vbH = Math.max(80, maxYp - minY);

  const sorted = [...items].sort(
    (a, b) => a.tileX + a.tileY + (a.wTiles + a.hTiles) * 0.5 - (b.tileX + b.tileY + (b.wTiles + b.hTiles) * 0.5)
  );

  return (
    <svg viewBox={`${minX.toFixed(1)} ${minY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`} style={{ width: '100%', height: '100%', display: 'block' }} preserveAspectRatio="xMidYMid meet">
      <rect x={minX} y={minY} width={vbW} height={vbH} fill="#F1F5F9" />
      <polygon points={`${ptStr(pTop1)} ${ptStr(pTop2)} ${ptStr(pBot2)} ${ptStr(pBot1)}`} fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.9" />
      <polygon points={`${ptStr(pTop3)} ${ptStr(pTop2)} ${ptStr(pBot2)} ${ptStr(pBot3)}`} fill="#94A3B8" stroke="#64748B" strokeWidth="0.9" />
      <polygon points={`${ptStr(pTop0)} ${ptStr(pTop1)} ${ptStr(pTop2)} ${ptStr(pTop3)}`} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
      {rows >= 6 &&
        Array.from({ length: cols }).map((_, rx) => {
          const rA = webIsoToScreen(rx, 4, 0.5, cols, rows);
          const rB = webIsoToScreen(rx + 1, 4, 0.5, cols, rows);
          const rC = webIsoToScreen(rx + 1, 5, 0.5, cols, rows);
          const rD = webIsoToScreen(rx, 5, 0.5, cols, rows);
          return <polygon key={`rd-${rx}`} points={`${ptStr(rA)} ${ptStr(rB)} ${ptStr(rC)} ${ptStr(rD)}`} fill="#E2E8F0" stroke="#CBD5E1" strokeWidth="0.5" />;
        })}
      {sorted.map((s) => {
        const roofStroke = s.attn ? '#F59E0B' : '#38BDF8';
        if (s.type === 'beds') {
          const p0 = webIsoToScreen(s.tileX, s.tileY, 1, cols, rows);
          const p1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, 1, cols, rows);
          const p2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, 1, cols, rows);
          const p3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, 1, cols, rows);
          return (
            <g key={s.id}>
              <polygon points={`${ptStr(p0)} ${ptStr(p1)} ${ptStr(p2)} ${ptStr(p3)}`} fill="rgba(255,255,255,0.95)" stroke={s.attn ? '#F59E0B' : '#CBD5E1'} strokeWidth="1.2" />
              {Array.from({ length: s.wTiles * 2 }).map((_, ci) =>
                Array.from({ length: Math.max(2, s.hTiles * 2) }).map((__, rj) => {
                  const pt = webIsoToScreen(s.tileX + (ci + 0.5) * 0.5, s.tileY + (rj + 0.5) * 0.5, 4.5, cols, rows);
                  return <circle key={`c-${ci}-${rj}`} cx={pt[0]} cy={pt[1]} r="3" fill={s.attn ? '#F59E0B' : '#10B981'} stroke="#047857" strokeWidth="0.5" />;
                })
              )}
            </g>
          );
        }
        if (s.type === 'silos' || s.type === 'water_tank') {
          const p0 = webIsoToScreen(s.tileX, s.tileY, 1, cols, rows);
          const p1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, 1, cols, rows);
          const p2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, 1, cols, rows);
          const p3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, 1, cols, rows);
          const t1 = webIsoToScreen(s.tileX + 0.8, s.tileY + s.hTiles / 2, 2, cols, rows);
          const t2 = webIsoToScreen(s.tileX + s.wTiles - 0.8, s.tileY + s.hTiles / 2, 2, cols, rows);
          const sh = 40;
          return (
            <g key={s.id}>
              <polygon points={`${ptStr(p0)} ${ptStr(p1)} ${ptStr(p2)} ${ptStr(p3)}`} fill="rgba(226,232,240,0.88)" stroke={s.attn ? '#F59E0B' : '#94A3B8'} strokeWidth="1.1" />
              {[t1, t2].map((tb, idx) => (
                <g key={idx}>
                  <path d={`M ${tb[0] - 12},${tb[1]} L ${tb[0] - 12},${tb[1] - sh} A 12,6 0 0,1 ${tb[0] + 12},${tb[1] - sh} L ${tb[0] + 12},${tb[1]} A 12,6 0 0,1 ${tb[0] - 12},${tb[1]} Z`} fill="#CBD5E1" stroke="#64748B" strokeWidth="0.8" />
                  <ellipse cx={tb[0]} cy={tb[1] - sh} rx="12" ry="6" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.8" />
                </g>
              ))}
            </g>
          );
        }
        if (s.type === 'headhouse') {
          const hh = 28;
          const p1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, 2, cols, rows);
          const p2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, 2, cols, rows);
          const p3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, 2, cols, rows);
          const w0 = webIsoToScreen(s.tileX, s.tileY, hh, cols, rows);
          const w1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, hh, cols, rows);
          const w2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, hh, cols, rows);
          const w3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, hh, cols, rows);
          return (
            <g key={s.id}>
              <polygon points={`${ptStr(p1)} ${ptStr(p2)} ${ptStr(w2)} ${ptStr(w1)}`} fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.9" />
              <polygon points={`${ptStr(p3)} ${ptStr(p2)} ${ptStr(w2)} ${ptStr(w3)}`} fill="#CBD5E1" stroke="#94A3B8" strokeWidth="0.9" />
              <polygon points={`${ptStr(w0)} ${ptStr(w1)} ${ptStr(w2)} ${ptStr(w3)}`} fill="#F1F5F9" stroke={s.attn ? '#F59E0B' : '#94A3B8'} strokeWidth="1.1" />
            </g>
          );
        }
        const wallH = 34;
        const ridgeH = 50;
        const p0 = webIsoToScreen(s.tileX, s.tileY, 2, cols, rows);
        const p1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, 2, cols, rows);
        const p2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, 2, cols, rows);
        const p3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, 2, cols, rows);
        const w0 = webIsoToScreen(s.tileX, s.tileY, wallH, cols, rows);
        const w1 = webIsoToScreen(s.tileX + s.wTiles, s.tileY, wallH, cols, rows);
        const w2 = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles, wallH, cols, rows);
        const w3 = webIsoToScreen(s.tileX, s.tileY + s.hTiles, wallH, cols, rows);
        const r1s = webIsoToScreen(s.tileX, s.tileY + s.hTiles * 0.25, ridgeH, cols, rows);
        const r1e = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles * 0.25, ridgeH, cols, rows);
        const r2s = webIsoToScreen(s.tileX, s.tileY + s.hTiles * 0.75, ridgeH, cols, rows);
        const r2e = webIsoToScreen(s.tileX + s.wTiles, s.tileY + s.hTiles * 0.75, ridgeH, cols, rows);
        return (
          <g key={s.id}>
            <polygon points={`${ptStr(p0)} ${ptStr(p1)} ${ptStr(p2)} ${ptStr(p3)}`} fill="rgba(240,253,244,0.78)" stroke={s.attn ? '#F59E0B' : '#CBD5E1'} strokeWidth="1.1" />
            <polygon points={`${ptStr(p1)} ${ptStr(p2)} ${ptStr(w2)} ${ptStr(w1)}`} fill="rgba(241,245,249,0.68)" stroke="#94A3B8" strokeWidth="0.8" />
            <polygon points={`${ptStr(p3)} ${ptStr(p2)} ${ptStr(w2)} ${ptStr(w3)}`} fill="rgba(203,213,225,0.74)" stroke="#64748B" strokeWidth="0.8" />
            <polygon points={`${ptStr(w0)} ${ptStr(w1)} ${ptStr(r1e)} ${ptStr(r1s)}`} fill={s.attn ? 'rgba(254,243,199,0.65)' : 'rgba(186,230,253,0.55)'} stroke={roofStroke} strokeWidth="0.9" />
            <polygon points={`${ptStr(r1s)} ${ptStr(r1e)} ${ptStr(r2e)} ${ptStr(r2s)}`} fill={s.attn ? 'rgba(253,230,138,0.45)' : 'rgba(224,242,254,0.45)'} stroke={roofStroke} strokeWidth="0.9" />
            <polygon points={`${ptStr(r2s)} ${ptStr(r2e)} ${ptStr(w2)} ${ptStr(w3)}`} fill={s.attn ? 'rgba(254,243,199,0.65)' : 'rgba(186,230,253,0.55)'} stroke={roofStroke} strokeWidth="0.9" />
          </g>
        );
      })}
    </svg>
  );
};

interface PhoneAppViewProps {
  farms?: FarmLocationData[];
  onFarmsChange?: React.Dispatch<React.SetStateAction<FarmLocationData[]>>;
  activeFarmIndex?: number;
  onActiveFarmIndexChange?: (idx: number) => void;
  metrics: Record<string, number>;
  telemetryHistory?: Record<string, TelemetryHistoryPoint[]>;
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  routeMode?: GatewayRouteMode;
  activeHttpBase?: string;
  gatewayTelemetry?: GatewayHardwareTelemetry | null;
  userRole?: AppRole;
  sessionEmail?: string;
  onSignOut?: () => void;
  onScanGateway?: () => Promise<{ ok: boolean; message: string }>;
  onPingGateway?: () => Promise<boolean>;
  onToggleTestTelemetry?: (opts: { enabled?: boolean; clearTestData?: boolean }) => Promise<{ ok: boolean; testGeneratorEnabled?: boolean; testRowCount?: number; error?: string }>;
  onScanWifi?: () => Promise<{ ok: boolean; networks: Array<{ ssid: string; signal_dbm?: number | null; encrypted?: boolean }>; error?: string }>;
  onConfigureWifi?: (ssid: string, password: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onUpdateLicense?: (patch: Partial<GatewayLicenseInfo>) => Promise<{ ok: boolean; license?: GatewayLicenseInfo; error?: string }>;
  onTriggerCommand: (actuatorId: string, durationSec: number) => Promise<boolean>;
  onAcknowledgeAlarm: (alarmId: string) => Promise<void>;
  isStandaloneMobile?: boolean;
}

type MobileScreen =
  | 'trends'
  | 'yield'
  | 'yield_crop'
  | 'farms'
  | 'alarms'
  | 'profile'
  | 'facilities'
  | 'controllers'
  | 'controller_detail'
  | 'add_farm'
  | 'link_controller';

const CONTROLLER_MODELS: AttachedController['model'][] = [
  'IntelliDose Hub',
  'MultiGrow MGC-Pro 16-Ch',
  'Autogrow EC Mini',
  'IntelliClimate Pro',
];

export const PhoneAppView: React.FC<PhoneAppViewProps> = ({
  farms: controlledFarms,
  onFarmsChange,
  activeFarmIndex,
  onActiveFarmIndexChange,
  metrics,
  telemetryHistory = {},
  actuators,
  active_alarms,
  setpoint,
  connectionStatus,
  routeMode = 'DEMO',
  activeHttpBase = '',
  gatewayTelemetry = null,
  userRole = 'superadmin',
  sessionEmail,
  onSignOut,
  onScanGateway,
  onPingGateway,
  onToggleTestTelemetry,
  onScanWifi,
  onConfigureWifi,
  onUpdateLicense,
  onTriggerCommand,
  onAcknowledgeAlarm,
  isStandaloneMobile = false,
}) => {
  const [internalFarms, setInternalFarms] = useState<FarmLocationData[]>(() => FARMS_DATA);
  const farms = controlledFarms && controlledFarms.length > 0 ? controlledFarms : internalFarms;
  const setFarms = onFarmsChange ?? setInternalFarms;

  const [selectedFarmId, setSelectedFarmId] = useState<string>(
    farms[activeFarmIndex || 0]?.id || farms[0].id
  );
  const selectedFarmIdx = useMemo(() => {
    const idx = farms.findIndex((f) => f.id === selectedFarmId);
    return idx >= 0 ? idx : 0;
  }, [farms, selectedFarmId]);
  const selectedFarm = farms[selectedFarmIdx] || farms[0];

  const [selectedFacilityId, setSelectedFacilityId] = useState<string>(
    selectedFarm.structures[0]?.id || ''
  );
  const selectedFacility: TileStructure | undefined = useMemo(
    () =>
      selectedFarm.structures.find((s) => s.id === selectedFacilityId) ||
      selectedFarm.structures[0],
    [selectedFarm, selectedFacilityId]
  );

  const facilityControllers: AttachedController[] = useMemo(
    () => (selectedFacility ? ensureControllers(selectedFacility) : []),
    [selectedFacility]
  );

  const [selectedControllerKey, setSelectedControllerKey] = useState<string>('');
  const selectedController: AttachedController | undefined = useMemo(
    () =>
      facilityControllers.find((c) => (c.id || c.serial) === selectedControllerKey) ||
      facilityControllers[0],
    [facilityControllers, selectedControllerKey]
  );

  const ROOT_SCREENS: readonly MobileScreen[] = ['trends', 'yield', 'farms', 'alarms', 'profile'];
  const SCREEN_LABELS: Record<MobileScreen, string> = {
    trends: 'Trends',
    yield: 'Yield',
    yield_crop: 'Crop Records',
    farms: 'Farms',
    alarms: 'Alarms',
    profile: 'Profile',
    facilities: 'Facilities',
    controllers: 'Device Link',
    controller_detail: 'Controller',
    add_farm: 'New Farm',
    link_controller: 'Link Hardware',
  };
  const FALLBACK_PARENTS: Partial<Record<MobileScreen, MobileScreen>> = {
    add_farm: 'farms',
    facilities: 'farms',
    controllers: 'facilities',
    link_controller: 'controllers',
    controller_detail: 'controllers',
    yield_crop: 'yield',
  };

  const [activeScreen, setActiveScreen] = useState<MobileScreen>('farms');
  const [navHistory, setNavHistory] = useState<MobileScreen[]>([]);
  const isDeepScreen = !ROOT_SCREENS.includes(activeScreen);
  const prevScreenLabel =
    navHistory.length > 0
      ? SCREEN_LABELS[navHistory[navHistory.length - 1]]
      : SCREEN_LABELS[FALLBACK_PARENTS[activeScreen] ?? 'farms'];

  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const navigateTo = useCallback((nextScreen: MobileScreen) => {
    setNavHistory((prev) => [...prev, activeScreen]);
    setActiveScreen(nextScreen);
  }, [activeScreen]);

  const replaceCurrentScreen = useCallback((nextScreen: MobileScreen) => {
    setNavHistory((prev) => (prev.length > 0 ? prev : ['farms']));
    setActiveScreen(nextScreen);
  }, []);

  const switchRootTab = useCallback((tab: MobileScreen) => {
    setNavHistory([]);
    setActiveScreen(tab);
  }, []);

  const goBack = useCallback(() => {
    if (!isDeepScreen) return;
    if (navHistory.length > 0) {
      const target = navHistory[navHistory.length - 1];
      setNavHistory((prev) => prev.slice(0, -1));
      setActiveScreen(target);
      return;
    }
    setActiveScreen(FALLBACK_PARENTS[activeScreen] ?? 'farms');
  }, [activeScreen, isDeepScreen, navHistory]);

  const [ctrlDetailTab, setCtrlDetailTab] = useState<'sensors' | 'controls'>('sensors');
  const ctrlSwipeRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setShowAddFacForm(false);
    setShowYieldCalc(false);
    setShowFilterModal(false);
    setShowYieldAiRecipes(false);
    setShowDeviceLinkSheet(false);
    setCtrlDetailTab('sensors');
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeScreen]);

  const [selectedPreset, setSelectedPreset] = useState<'compact' | 'standard' | 'promax'>('standard');
  const [zoomScale, setZoomScale] = useState<number>(95);

  // Farm CRUD & Rename
  const [newFarmName, setNewFarmName] = useState('');
  const [newFarmLocation, setNewFarmLocation] = useState('');
  const [newFarmFacilityName, setNewFarmFacilityName] = useState('Venlo Bay 01 · Starter Glasshouse');
  const [addFarmError, setAddFarmError] = useState<string | null>(null);
  const [editingFarmId, setEditingFarmId] = useState<string | null>(null);
  const [draftFarmName, setDraftFarmName] = useState('');
  const [draftFarmLocation, setDraftFarmLocation] = useState('');

  // Facility CRUD & Rename
  const [showAddFacForm, setShowAddFacForm] = useState(false);
  const [newFacName, setNewFacName] = useState('');
  const [newFacType, setNewFacType] = useState<'greenhouse' | 'polyhouse' | 'beds' | 'silos'>('greenhouse');
  const [newFacZone, setNewFacZone] = useState('');
  const [editingFacId, setEditingFacId] = useState<string | null>(null);
  const [draftFacName, setDraftFacName] = useState('');
  const [draftFacZone, setDraftFacZone] = useState('');

  // Controller QR Link & Rename
  const [qrInput, setQrInput] = useState('');
  const [qrFeedback, setQrFeedback] = useState<string | null>(null);
  const [linkModel, setLinkModel] = useState<AttachedController['model']>('IntelliDose Hub');
  const [linkSerial, setLinkSerial] = useState('ID-7104-NZ');
  const [linkPiId, setLinkPiId] = useState('IL-PI-01');
  const [linkPort, setLinkPort] = useState('USB-1');
  const [linkCrop, setLinkCrop] = useState('');
  const [linkCropErr, setLinkCropErr] = useState<string | null>(null);
  const [selectedYieldSourceKey, setSelectedYieldSourceKey] = useState('');

  // Gateways & Trends/Logs/Tasks/Alarms History
  const [gateways, setGateways] = useState<
    Array<{ id: string; name: string; farmId: string; ip: string; facilityIds?: string[]; online?: boolean }>
  >(() =>
    farms
      .filter((f) => f.id === 'farm-cameron-01')
      .map((f, i) => ({
        id: `IL-PI-0${i + 1}`,
        name: `IntelliLink Gateway #0${i + 1}`,
        farmId: f.id,
        ip: `192.168.${10 + i * 10}.2`,
        online: true,
      }))
  );
  const [gwCardModes, setGwCardModes] = useState<Record<string, 'devices' | 'info' | null>>({});
  const [ctrlCropDrafts, setCtrlCropDrafts] = useState<Record<string, string>>({});
  const [ctrlCropSaved, setCtrlCropSaved] = useState<Record<string, boolean>>({});
  const [ctrlCropErrors, setCtrlCropErrors] = useState<Record<string, string>>({});
  const [busFoldersOpen, setBusFoldersOpen] = useState<Record<string, boolean>>({});
  const [busScannedAt, setBusScannedAt] = useState<Record<string, string>>({});
  const [showDeviceLinkSheet, setShowDeviceLinkSheet] = useState(false);
  const [showPairGwModal, setShowPairGwModal] = useState(false);
  const [gwPairInput, setGwPairInput] = useState('');
  const [gwPairError, setGwPairError] = useState<string | null>(null);
  const [gwPairLoading, setGwPairLoading] = useState(false);
  const [trendsTimeframe, setTrendsTimeframe] = useState<StandardTimeFilter>('24H');
  const [expandedCtrlId, setExpandedCtrlId] = useState<string | null>(null);
  const [yieldCropFilter, setYieldCropFilter] = useState<string>('ALL');
  const [yieldPeriod, setYieldPeriod] = useState<StandardTimeFilter>('30D');
  const [activeYieldCrop, setActiveYieldCrop] = useState<string>('');
  const [showRecipeManual, setShowRecipeManual] = useState(false);
  const [gatewayLogs, setGatewayLogs] = useState([
    { id: 'gl-1', pi: 'IL-PI-01', ts: '08:42', level: 'OK', msg: 'TLS heartbeat OK · polling serial channels' },
    { id: 'gl-2', pi: 'IL-PI-01', ts: '08:39', level: 'WARN', msg: 'Inline-1 threshold lockout triggered' },
  ]);
  const [appliedRecipeMsg, setAppliedRecipeMsg] = useState<string | null>(null);
  const [alarmSubTab, setAlarmSubTab] = useState<'active' | 'history'>('active');
  const [alarmFarmId, setAlarmFarmId] = useState<string>('ALL');
  const [alarmTimeframe, setAlarmTimeframe] = useState<StandardTimeFilter>('24H');
  const historicalAlarms = [
    { id: 'h-1', farmName: farms[0]?.name || '', tf: '24H', sev: 'CRITICAL', res: 'LOCKOUT', ts: 'Today 07:42', reason: 'ID-4402-MY · EC 1.48 < 1.6 mS', dur: '14m' },
    { id: 'h-2', farmName: farms[0]?.name || '', tf: '24H', sev: 'WARNING', res: 'AUTO-CLEARED', ts: 'Today 05:18', reason: 'AG-8841-NZ · pH 6.45 > 6.4', dur: '8m' },
    { id: 'h-3', farmName: farms[0]?.name || '', tf: '7D', sev: 'CRITICAL', res: 'LOCKOUT', ts: '3d ago 14:11', reason: 'AG-8840-NZ · pH 7.00 > 6.4', dur: '35m' },
  ];

  // Yield Calculator & Harvest Batches CRUD
  const daysAgoIso = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().split('T')[0];
  };
  const [yieldBatches, setYieldBatches] = useState<Array<{
    id: string;
    batchCode: string;
    farmId: string;
    date: string;
    crop: string;
    facilityName?: string;
    controllerSerial?: string;
    envSummary?: string;
    totalKg: number;
    areaSqM: number;
    yieldDensity: number;
    gradeAPercent: number;
  }>>([
    { id: 'b-03', batchCode: '2026-B03-TOM', farmId: 'farm-cameron-01', date: daysAgoIso(10), crop: 'Vine Tomatoes (Campari F1)', facilityName: 'Venlo Bay 01 · Peaked Glasshouse', controllerSerial: 'AG-8841-NZ', envSummary: 'EC 2.35 · pH 5.82 · VPD 1.15 · VWC 65%', totalKg: 15300, areaSqM: 250, yieldDensity: 61.2, gradeAPercent: 95.4 },
    { id: 'b-03b', batchCode: '2026-B02-TOM', farmId: 'farm-cameron-01', date: daysAgoIso(24), crop: 'Vine Tomatoes (Campari F1)', facilityName: 'Venlo Bay 01 · Peaked Glasshouse', controllerSerial: 'AG-8841-NZ', envSummary: 'EC 2.35 · pH 5.82 · VPD 1.15 · VWC 65%', totalKg: 14450, areaSqM: 250, yieldDensity: 57.8, gradeAPercent: 93.8 },
    { id: 'b-06', batchCode: '2026-B06-PEP', farmId: 'farm-cameron-01', date: daysAgoIso(14), crop: 'Snack Peppers & Cucumbers', facilityName: 'Venlo Bay 02 · Peaked Glasshouse', controllerSerial: 'AG-8842-NZ', envSummary: 'EC 2.40 · pH 5.85 · VPD 1.18 · VWC 62%', totalKg: 9720, areaSqM: 180, yieldDensity: 54.0, gradeAPercent: 94.6 },
  ]);
  const [expandedYieldCrops, setExpandedYieldCrops] = useState<Record<string, boolean>>({});
  const [showYieldAiRecipes, setShowYieldAiRecipes] = useState(false);
  const [unconfiguredSerials, setUnconfiguredSerials] = useState<string[]>(['AG-8842-NZ']);
  const [dockPos, setDockPos] = useState<{ right: number; bottom: number }>({ right: 14, bottom: 68 });
  const dockDragRef = useRef<{ startX: number; startY: number; startRight: number; startBottom: number; moved: boolean } | null>(null);
  const suppressDockClickRef = useRef(false);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const autoOpenConfigRef = useRef(false);
  const [showYieldCalc, setShowYieldCalc] = useState(false);
  const [yKg, setYKg] = useState('1200');
  const [yArea, setYArea] = useState('40');
  const [yGradeAKg, setYGradeAKg] = useState('1140');

  // Alarm Limits & Hardware Schedules (per-controller cutoff state)
  const [alarmLimits, setAlarmLimits] = useState({ ecLow: 1.0, ecHigh: 3.2, phLow: 5.2, phHigh: 6.4, autoLockout: true });
  const [showConfigWiring, setShowConfigWiring] = useState(false);
  const [dosingPattern, setDosingPattern] = useState<'Sequential' | 'Proportional'>('Sequential');
  const [doseIntervalSec, setDoseIntervalSec] = useState(180);
  const [dayNightCfg, setDayNightCfg] = useState({
    dayStart: '06:00',
    dayStop: '20:00',
    nightEcTarget: 1.6,
    freshWaterDilution: false,
  });
  const [irrigationCfg, setIrrigationCfg] = useState<{
    mode: 'Single' | 'Sequential' | 'Independent';
    stations: number;
    durationSec: number;
    daytimeOnly: boolean;
  }>({
    mode: 'Sequential',
    stations: 2,
    durationSec: 90,
    daytimeOnly: true,
  });
  const [buzzerMuted, setBuzzerMuted] = useState(false);
  const [calibFeedback, setCalibFeedback] = useState<string | null>(null);
  const [showFarmsGuide, setShowFarmsGuide] = useState(false);
  const [showWalkthrough, setShowWalkthrough] = useState(false);

  // User Profile & Collapsed Technician drawer
  const [profileName, setProfileName] = useState('Agronomy Operator');
  const [profileEmail, setProfileEmail] = useState('operator@autogrow.my');
  const [profileOrg, setProfileOrg] = useState('Autogrow Commercial Farms');
  const [profileTempUnit, setProfileTempUnit] = useState<'°C' | '°F'>('°C');
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [showTechLink, setShowTechLink] = useState(false);

  // Dosing State & Two-Step Confirmation
  const [lastDoseMsg, setLastDoseMsg] = useState('12 mins ago');
  const [dosingMode, setDosingMode] = useState<'Auto' | 'Manual' | 'Off'>('Auto');
  const [selectedStage, setSelectedStage] = useState<string>('Bloom');
  const [targetEC, setTargetEC] = useState<number>(setpoint?.target_ec ?? 1.8);
  const [pendingPulse, setPendingPulse] = useState<{
    actuatorId: string;
    label: string;
    durationSec: number;
  } | null>(null);
  const [pulseFeedback, setPulseFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (selectedFacility && selectedFacility.metrics.targetEc > 0) {
      setTargetEC(selectedFacility.metrics.targetEc);
    }
    setShowConfigWiring(autoOpenConfigRef.current);
    autoOpenConfigRef.current = false;
  }, [selectedFacility?.id, selectedController?.serial]);

  const stagePresets = [
    { label: 'Seedling', target: 0.8 },
    { label: 'Veg', target: 1.4 },
    { label: 'Bloom', target: 1.8 },
    { label: 'Peak', target: 2.2 },
  ];

  const presets = {
    compact: { width: 340, height: 720, label: '340 × 720 · Compact' },
    standard: { width: 380, height: 800, label: '380 × 800 · iPhone / Pixel' },
    promax: { width: 420, height: 860, label: '420 × 860 · Pro Max / Ultra' },
  };
  const currentFrame = presets[selectedPreset];
  const frameDimsRef = useRef({ width: currentFrame.width, height: currentFrame.height });
  frameDimsRef.current = { width: currentFrame.width, height: currentFrame.height };

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (!dockDragRef.current) return;
      const dx = e.clientX - dockDragRef.current.startX;
      const dy = e.clientY - dockDragRef.current.startY;
      if (!dockDragRef.current.moved && Math.hypot(dx, dy) > 5) {
        dockDragRef.current.moved = true;
        suppressDockClickRef.current = true;
      }
      if (dockDragRef.current.moved) {
        const maxR = Math.max(12, frameDimsRef.current.width - 66);
        const maxB = Math.max(70, frameDimsRef.current.height - 150);
        setDockPos({
          right: Math.max(10, Math.min(maxR, dockDragRef.current.startRight - dx)),
          bottom: Math.max(66, Math.min(maxB, dockDragRef.current.startBottom - dy)),
        });
      }
    };
    const handleUp = () => {
      if (!dockDragRef.current) return;
      const wasMoved = dockDragRef.current.moved;
      dockDragRef.current = null;
      if (wasMoved) {
        setTimeout(() => { suppressDockClickRef.current = false; }, 0);
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, []);

  const isSuperAdmin = userRole === 'superadmin';
  const [phoneTestMsg, setPhoneTestMsg] = useState<string | null>(null);
  const [phoneWifiSsid, setPhoneWifiSsid] = useState('');
  const [phoneWifiPass, setPhoneWifiPass] = useState('');
  const [phoneWifiNets, setPhoneWifiNets] = useState<Array<{ ssid: string; signal_dbm?: number | null }>>([]);

  const isWaitingForUsb =
    connectionStatus === 'CONNECTED' &&
    routeMode !== 'DEMO' &&
    gatewayTelemetry !== null &&
    !gatewayTelemetry.controllerAttached &&
    !gatewayTelemetry.testGeneratorEnabled;

  const hasRealLiveTelemetry =
    connectionStatus === 'CONNECTED' &&
    routeMode !== 'DEMO' &&
    gatewayTelemetry !== null &&
    (gatewayTelemetry.controllerAttached || gatewayTelemetry.testGeneratorEnabled);

  const isDemoSelectedFarm = selectedFarm.id === 'farm-cameron-01';
  const hasFacilityTelemetry =
    isDemoSelectedFarm ||
    hasRealLiveTelemetry ||
    Boolean(selectedFacility && selectedFacility.metrics.ec > 0);
  const isWaitingForReadings = isWaitingForUsb || !hasFacilityTelemetry;

  const rawEC =
    isWaitingForReadings
      ? 0
      : hasRealLiveTelemetry && metrics.ec !== undefined
        ? metrics.ec
        : connectionStatus === 'CONNECTED' && metrics.ec !== undefined
          ? metrics.ec
          : selectedFacility?.metrics.ec ?? (isDemoSelectedFarm ? 1.82 : 0);
  const liveECDisplay = isWaitingForReadings ? '--' : rawEC.toFixed(2);
  const livePH = isWaitingForReadings
    ? '--'
    : connectionStatus === 'CONNECTED' && metrics.ph !== undefined
      ? metrics.ph.toFixed(2)
      : (selectedFacility?.metrics.ph ?? (isDemoSelectedFarm ? 5.85 : 0)).toFixed(2);
  const liveTemp = isWaitingForReadings
    ? '--'
    : metrics.temp_air !== undefined
      ? metrics.temp_air.toFixed(1)
      : isDemoSelectedFarm
        ? '22.4'
        : '--';
  const liveWaterTemp = isWaitingForReadings
    ? '--'
    : connectionStatus === 'CONNECTED' && metrics.temp_water !== undefined
      ? metrics.temp_water.toFixed(1)
      : (selectedFacility?.metrics.waterTemp ?? (isDemoSelectedFarm ? 21.0 : 0)).toFixed(1);
  const liveVPD = isWaitingForReadings
    ? '--'
    : connectionStatus === 'CONNECTED' && metrics.vpd !== undefined
      ? metrics.vpd.toFixed(2)
      : (selectedFacility?.metrics.vpd ?? (isDemoSelectedFarm ? 1.15 : 0)).toFixed(2);
  const liveCO2 = isWaitingForReadings
    ? '--'
    : metrics.co2 !== undefined
      ? Math.round(metrics.co2)
      : isDemoSelectedFarm
        ? 780
        : '--';
  const liveVWC = isWaitingForReadings
    ? '--'
    : connectionStatus === 'CONNECTED' && metrics.vwc !== undefined
      ? metrics.vwc.toFixed(1)
      : (selectedFacility?.metrics.vwc ?? (isDemoSelectedFarm ? 64.5 : 0)).toFixed(1);
  const livePoreEC = isWaitingForReadings
    ? '--'
    : metrics.rootzone_pore_ec !== undefined
      ? metrics.rootzone_pore_ec.toFixed(2)
      : rawEC > 0
        ? (rawEC + 0.25).toFixed(2)
        : '--';

  const isThresholdLocked =
    !isWaitingForReadings &&
    alarmLimits.autoLockout &&
    (selectedController?.status === 'ATTENTION' ||
      (rawEC > 0 && (rawEC < alarmLimits.ecLow || rawEC > alarmLimits.ecHigh)) ||
      (Number(livePH) > 0 && (Number(livePH) < alarmLimits.phLow || Number(livePH) > alarmLimits.phHigh)));
  const isInterlockLocked = dosingMode === 'Off' || isThresholdLocked;

  const attentionCount = farms.reduce(
    (sum, f) =>
      sum +
      f.structures.reduce(
        (fs, s) =>
          fs +
          ensureControllers(s).filter(
            (c) => c.status === 'ATTENTION' || unconfiguredSerials.includes(c.serial)
          ).length,
        0
      ),
    0
  );

  const requestPulse = (actuatorId: string, label: string, durationSec: number) => {
    if (dosingMode === 'Off') {
      setPulseFeedback('Blocked: Dosing mode is set to OFF.');
      setTimeout(() => setPulseFeedback(null), 2400);
      return;
    }
    if (isThresholdLocked) {
      setPulseFeedback('Blocked: Alarm Lockout active — readings outside safe bounds.');
      setTimeout(() => setPulseFeedback(null), 2400);
      return;
    }
    setPendingPulse({ actuatorId, label, durationSec });
  };

  const confirmPulse = async () => {
    if (!pendingPulse) return;
    const target = pendingPulse;
    setPendingPulse(null);
    await onTriggerCommand(target.actuatorId, target.durationSec);
    setLastDoseMsg(`Just now (${selectedController?.serial} · ${target.label})`);
    setPulseFeedback(`Dispatched ${target.durationSec}s bounded pulse to ${target.label}`);
    setTimeout(() => setPulseFeedback(null), 2600);
  };

  const handleOpenFarm = (farmId: string, idx: number) => {
    setSelectedFarmId(farmId);
    onActiveFarmIndexChange?.(idx);
    const farm = farms[idx];
    if (farm?.structures[0]) {
      setSelectedFacilityId(farm.structures[0].id);
      const ctrls = ensureControllers(farm.structures[0]);
      setSelectedControllerKey(ctrls[0]?.id || ctrls[0]?.serial || '');
    } else {
      setSelectedFacilityId('');
      setSelectedControllerKey('');
    }
    navigateTo('facilities');
  };

  const handleCreateFarm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFarmName.trim();
    const cleanLoc = newFarmLocation.trim();
    if (cleanName.length < 3 || !cleanLoc) {
      setAddFarmError('Enter Farm Name and Place / Location.');
      return;
    }
    const idSuffix = Date.now().toString().slice(-4);
    const createdStruct: TileStructure | null = newFarmFacilityName.trim()
      ? {
          id: `fac-${idSuffix}`,
          name: newFarmFacilityName.trim(),
          type: 'greenhouse',
          tileX: 1,
          tileY: 1,
          wTiles: 4,
          hTiles: 3,
          rotation: 0,
          zone: 'Zone 01',
          crop: '',
          crops: [],
          controller: {
            id: '',
            model: 'IntelliDose Hub',
            serial: '',
            crop: '',
            crops: [],
            firmware: 'Standby',
            wifiSSID: '',
            rssi: 0,
            ipAddress: '',
            status: 'ONLINE',
            doseCountHour: 0,
            doseCountTotal: 0,
          },
          controllers: [],
          metrics: { ec: 0, targetEc: 0, ph: 0, targetPh: 0, vpd: 0, vwc: 0, waterTemp: 0 },
          pumps: { pumpA: 'IDLE', pumpB: 'IDLE', acid: 'IDLE' },
        }
      : null;

    const newFarm: FarmLocationData = {
      id: `farm-${idSuffix}`,
      name: cleanName,
      location: cleanLoc,
      tag: 'Commercial SCADA Estate',
      isActive: true,
      gridCols: 12,
      gridRows: 10,
      structures: createdStruct ? [createdStruct] : [],
      stats: {
        totalAreaSqM: 0,
        activeControllers: 0,
        crop: 'Clean Start · No Crops Yet',
        avgEc: '--',
        status: 'ALL ONLINE',
      },
    };

    const nextFarms = [...farms, newFarm];
    setFarms(nextFarms);
    setSelectedFarmId(newFarm.id);
    onActiveFarmIndexChange?.(nextFarms.length - 1);
    setSelectedFacilityId(createdStruct ? createdStruct.id : '');
    setSelectedControllerKey('');
    setNewFarmName('');
    setNewFarmLocation('');
    setAddFarmError(null);
    replaceCurrentScreen('facilities');
  };

  const handleCreateFacility = (e: React.FormEvent) => {
    e.preventDefault();
    if (newFacName.trim().length < 2) return;
    const idSuffix = Date.now().toString().slice(-4);
    const isDemoFarm = selectedFarm.id === 'farm-cameron-01';
    const createdStruct: TileStructure = {
      id: `fac-${idSuffix}`,
      name: newFacName.trim(),
      type: newFacType,
      tileX: 1,
      tileY: 1,
      wTiles: 4,
      hTiles: 3,
      rotation: 0,
      zone: newFacZone.trim() || 'Zone 01',
      crop: '',
      crops: [],
      controller: {
        id: '',
        model: 'IntelliDose Hub',
        serial: '',
        crop: '',
        crops: [],
        firmware: 'Standby',
        wifiSSID: '',
        rssi: 0,
        ipAddress: '',
        status: 'ONLINE',
        doseCountHour: 0,
        doseCountTotal: 0,
      },
      controllers: [],
      metrics: isDemoFarm
        ? { ec: 1.9, targetEc: 1.9, ph: 5.8, targetPh: 5.8, vpd: 1.05, vwc: 65.0, waterTemp: 20.4 }
        : { ec: 0, targetEc: 0, ph: 0, targetPh: 0, vpd: 0, vwc: 0, waterTemp: 0 },
      pumps: { pumpA: 'IDLE', pumpB: 'IDLE', acid: 'IDLE' },
    };
    setFarms((prev) =>
      prev.map((f) =>
        f.id === selectedFarm.id ? { ...f, structures: [...f.structures, createdStruct] } : f
      )
    );
    setNewFacName('');
    setNewFacZone('');
    setNewFacType('greenhouse');
    setShowAddFacForm(false);
    setSelectedFacilityId(createdStruct.id);
    setSelectedControllerKey('');
    navigateTo('controllers');
  };

  const handleLinkController = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacility) return;
    const cleanSerial = linkSerial.trim().toUpperCase();
    if (cleanSerial.length < 3) return;
    const ctrlCrops = parseCropList(linkCrop);
    if (isGrowStructureType(selectedFacility.type) && ctrlCrops.length === 0) {
      setLinkCropErr('Enter the crop(s) this controller monitors.');
      return;
    }
    setLinkCropErr(null);
    const newCtrlId = `${cleanSerial}-${Date.now().toString().slice(-3)}`;
    setFarms((prev) =>
      prev.map((farm) => {
        if (farm.id !== selectedFarm.id) return farm;
        const updatedStructures = farm.structures.map((struct) => {
          if (struct.id !== selectedFacility.id) return struct;
          const ctrls = ensureControllers(struct);
          const assignedList =
            ctrlCrops.length > 0
              ? ctrlCrops
              : isGrowStructureType(struct.type)
                ? []
                : ['General Utility'];
          const hasMetrics = farm.id === 'farm-cameron-01' || hasRealLiveTelemetry || struct.metrics.ec > 0;
          const newCtrl: AttachedController = {
            id: newCtrlId,
            model: linkModel,
            serial: cleanSerial,
            crop: assignedList[0] || 'General Utility',
            crops: assignedList,
            firmware: 'v5.0-Rev3',
            wifiSSID: `${linkPiId} (${linkPort})`,
            rssi: -46,
            ipAddress: `192.168.10.${60 + ctrls.length}`,
            status: 'ONLINE',
            doseCountHour: 0,
            doseCountTotal: 0,
            sensors: [
              { id: `${newCtrlId}-s1`, name: 'EC Substrate Probe', type: 'ec', value: hasMetrics ? (hasRealLiveTelemetry ? rawEC : struct.metrics.ec) : 0, unit: 'mS/cm', pin: 'AN-01', status: 'NORMAL' },
              { id: `${newCtrlId}-s2`, name: 'Glass pH Electrode', type: 'ph', value: hasMetrics ? (hasRealLiveTelemetry ? Number(livePH) || 0 : struct.metrics.ph) : 0, unit: 'pH', pin: 'AN-02', status: 'NORMAL' },
              { id: `${newCtrlId}-s3`, name: 'Air Temp & VPD Sensor', type: 'vpd', value: hasMetrics ? (hasRealLiveTelemetry ? Number(liveVPD) || 0 : struct.metrics.vpd) : 0, unit: 'kPa', pin: 'I2C-1', status: 'NORMAL' },
            ],
          };
          const nextCtrls = [...ctrls, newCtrl];
          const nextCrops = isGrowStructureType(struct.type)
            ? Array.from(
                new Set(
                  nextCtrls.flatMap((c) =>
                    c.crops && c.crops.length > 0
                      ? c.crops
                      : [c.crop].filter((x): x is string => Boolean(x))
                  )
                )
              )
            : struct.crops;
          return { ...struct, crop: nextCrops?.[0] || struct.crop, crops: nextCrops, controllers: nextCtrls };
        });
        return { ...farm, structures: updatedStructures };
      })
    );
    setLinkCrop('');
    setSelectedControllerKey(newCtrlId);
    replaceCurrentScreen('controller_detail');
  };

  const controllerSensors: AttachedSensor[] = selectedController?.sensors || [];

  const phoneContent = (
    <div style={{
      width: isStandaloneMobile ? '100%' : `min(${currentFrame.width}px, 100%)`,
      height: isStandaloneMobile ? '100%' : `${currentFrame.height}px`,
      maxWidth: '100%',
      backgroundColor: '#FFFFFF',
      borderRadius: isStandaloneMobile ? '0' : '44px',
      border: isStandaloneMobile ? 'none' : '10px solid #1F2937',
      boxShadow: isStandaloneMobile ? 'none' : '0 25px 60px -15px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(0, 0, 0, 0.1)',
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      userSelect: 'none',
      margin: '0 auto',
      boxSizing: 'border-box',
    }}>
      {!isStandaloneMobile && (
        <div style={{
          position: 'absolute',
          top: '10px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '105px',
          height: '24px',
          backgroundColor: '#1F2937',
          borderRadius: '16px',
          zIndex: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
        }}>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#111827' }} />
          <div style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: connectionStatus === 'CONNECTED' ? '#15803D' : '#EF4444' }} />
        </div>
      )}

      {/* Status Bar */}
      <div style={{
        height: isStandaloneMobile ? '36px' : '40px',
        padding: '8px 20px 0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        fontSize: '11px',
        fontFamily: 'sans-serif',
        color: '#111827',
        fontWeight: 600,
        backgroundColor: '#FFFFFF',
        zIndex: 40,
      }}>
        <span>09:41</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Signal size={12} />
          <Wifi size={12} color={connectionStatus === 'CONNECTED' ? '#15803D' : '#EF4444'} />
          <Battery size={13} />
        </div>
      </div>

      {/* App Body */}
      <div
        ref={bodyScrollRef}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || !isDeepScreen) return;
          const t = e.changedTouches[0];
          if (!t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          const fromRightEdge = start.x >= currentFrame.width - 52 && dx < -54;
          const swipedRight = dx > 64;
          if ((swipedRight || fromRightEdge) && Math.abs(dy) < 40) {
            goBack();
          }
        }}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#F9FAFB', overflowY: 'auto', overflowX: 'hidden', paddingBottom: isDeepScreen && ['facilities', 'controllers'].includes(activeScreen) ? '156px' : (isDeepScreen || ['farms', 'yield'].includes(activeScreen)) ? '100px' : '28px' }}
      >

        {/* ================= TAB 1: TRENDS (EC / PH / VPD + INTELLILINK SCHEMATIC) ================= */}
        {activeScreen === 'trends' && (() => {
          const trendLabels =
            trendsTimeframe === '24H'
              ? ['00:00', '08:00', '16:00', 'Now']
              : trendsTimeframe === '7D'
                ? ['7d', '5d', '2d', 'Today']
                : trendsTimeframe === '30D'
                  ? ['30d', '20d', '10d', 'Today']
                  : trendsTimeframe === '90D'
                    ? ['90d', '60d', '30d', 'Today']
                    : ['12m', '8m', '4m', 'Now'];
          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {gatewayTelemetry?.testGeneratorEnabled && (
                <div style={{ backgroundColor: '#FFFBEB', border: '1px solid #F59E0B', borderRadius: '8px', padding: '7px 10px', fontSize: '10.5px', fontWeight: 800, color: '#92400E' }}>
                  TEST READINGS ACTIVE ({gatewayTelemetry.testRowCount ?? 0} SQLite rows)
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0, flex: '1 1 150px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#15803D', letterSpacing: '0.03em' }}>TRENDS & LINK HEALTH</div>
                  <h3 style={{ fontSize: '19px', fontWeight: 800, color: '#111827', margin: 0 }}>{selectedFarm.name}</h3>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#334155', paddingTop: '4px', flexShrink: 0 }}>
                  {getTimeFilterLabel(trendsTimeframe)}
                </span>
              </div>

              {[
                { key: 'ec', title: 'Plant Food Strength (EC)', val: isWaitingForReadings ? '-- mS/cm' : `${rawEC.toFixed(2)} mS/cm`, band: 'Healthy mix target: 1.4 – 2.6 mS', color: '#15803D', min: 1.4, max: 2.6, unit: 'mS', liveVal: rawEC, vals: !isDemoSelectedFarm ? [rawEC, rawEC] : trendsTimeframe === '24H' ? [rawEC - 0.14, rawEC - 0.08, rawEC - 0.02, rawEC + 0.06, rawEC + 0.03, rawEC - 0.04, rawEC] : [rawEC - 0.22, rawEC - 0.12, rawEC + 0.08, rawEC + 0.14, rawEC - 0.06, rawEC + 0.02, rawEC] },
                { key: 'ph', title: 'Water Acidity Balance (pH)', val: isWaitingForReadings ? '-- pH' : `${livePH} pH`, band: 'Root absorption safe band: 5.5 – 6.2 pH', color: '#0284C7', min: 5.5, max: 6.2, unit: 'pH', liveVal: Number(livePH) || 0, vals: !isDemoSelectedFarm ? [Number(livePH) || 0, Number(livePH) || 0] : trendsTimeframe === '24H' ? [Number(livePH) - 0.1, Number(livePH) - 0.04, Number(livePH) + 0.05, Number(livePH) + 0.11, Number(livePH) + 0.04, Number(livePH) - 0.02, Number(livePH)] : [Number(livePH) - 0.16, Number(livePH) - 0.06, Number(livePH) + 0.14, 6.26, Number(livePH) - 0.05, Number(livePH) + 0.03, Number(livePH)] },
                { key: 'vpd', title: 'Leaf Drink Rate (VPD)', val: isWaitingForReadings ? '-- kPa' : `${liveVPD} kPa`, band: 'Optimal transpiration pull: 0.8 – 1.2 kPa', color: '#D97706', min: 0.8, max: 1.2, unit: 'kPa', liveVal: Number(liveVPD) || 0, vals: !isDemoSelectedFarm ? [Number(liveVPD) || 0, Number(liveVPD) || 0] : trendsTimeframe === '24H' ? [Number(liveVPD) - 0.18, Number(liveVPD) - 0.06, Number(liveVPD) + 0.14, Number(liveVPD) + 0.2, Number(liveVPD) + 0.08, Number(liveVPD) - 0.03, Number(liveVPD)] : [Number(liveVPD) - 0.12, Number(liveVPD) + 0.08, 1.26, Number(liveVPD) - 0.05, Number(liveVPD) + 0.1, Number(liveVPD) + 0.02, Number(liveVPD)] },
              ].map((ch) => {
                const livePts = telemetryHistory[ch.key] || [];
                const showChart = livePts.length >= 2 || isDemoSelectedFarm || (hasRealLiveTelemetry && ch.liveVal > 0);
                const chartVals = livePts.length >= 2 ? livePts.slice(-14).map((p) => p.value) : ch.vals;
                const chartLabels = livePts.length >= 2 ? [livePts[0].recorded_at.slice(11, 16), `${livePts.length} SQLite pts`, livePts[livePts.length - 1].recorded_at.slice(11, 16)] : trendLabels;
                return (
                <div key={ch.title} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '10px 12px', overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                    <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827' }}>{ch.title}</span>
                    <span style={{ fontSize: '13px', fontWeight: 900, color: showChart ? ch.color : '#64748B' }}>{ch.val}</span>
                  </div>
                  <div style={{ fontSize: '10px', color: '#6B7280', marginBottom: '2px' }}>{ch.band}</div>
                  {showChart ? (
                    <WebTrendChart values={chartVals} safeMin={ch.min} safeMax={ch.max} color={ch.color} unit={ch.unit} labels={chartLabels} />
                  ) : (
                    <div style={{ fontSize: '11px', color: '#64748B', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '10px', textAlign: 'center', marginTop: '4px' }}>
                      No live readings yet · Connect Pi or enable Test Readings in Profile.
                    </div>
                  )}
                </div>
                );
              })}

              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Activity size={14} color="#15803D" /> IntelliLink Port Connections
                </div>
                <div style={{ fontSize: '10.5px', color: '#6B7280' }}>Attached devices by USB/Inline port (IP hidden inside Config)</div>
                {(() => {
                  const visibleGws = gateways.filter((g) => g.farmId === selectedFarm.id || (isDemoSelectedFarm && gateways.length <= 1));
                  if (visibleGws.length === 0) {
                    return (
                      <div style={{ fontSize: '11px', color: '#64748B', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '10px', textAlign: 'center' }}>
                        No IntelliLink gateways paired to {selectedFarm.name} yet.
                      </div>
                    );
                  }
                  return visibleGws.map((gw) => {
                  const farmObj = farms.find((f) => f.id === gw.farmId) || selectedFarm;
                  const links = farmObj.structures.flatMap((st) =>
                    ensureControllers(st).map((c, idx) => ({
                      structId: st.id,
                      structName: st.name.split('·')[0].trim(),
                      ctrlKey: c.id || c.serial,
                      serial: c.serial,
                      port: idx === 0 ? 'USB-1' : `USB-${idx + 1}`,
                    }))
                  );
                  return (
                    <div key={gw.id} style={{ border: '1px solid #E5E7EB', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '8px', fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ fontWeight: 800, color: '#111827' }}>{gw.name} ({gw.id})</div>
                      {links.map((lk) => (
                        <div
                          key={lk.ctrlKey}
                          onClick={() => {
                            setSelectedFarmId(farmObj.id);
                            setSelectedFacilityId(lk.structId);
                            setExpandedCtrlId(lk.ctrlKey);
                            navigateTo('controllers');
                          }}
                          style={{ color: '#15803D', fontWeight: 700, paddingLeft: '8px', borderLeft: '2px solid #15803D', cursor: 'pointer' }}
                        >
                          └─ {lk.port} ──▶ {lk.serial} ({lk.structName}) · Inspect ›
                        </div>
                      ))}
                    </div>
                  );
                });
                })()}
              </div>
            </div>
          );
        })()}

        {/* ================= TAB 2: YIELD OVERVIEW (COLLAPSIBLE PER CROP -> OPEN CROP PAGE) ================= */}
        {activeScreen === 'yield' && (() => {
          const farmYieldBatches = yieldBatches.filter((b) => b.farmId === selectedFarm.id);
          const growStructures = selectedFarm.structures.filter((s) => isGrowStructureType(s.type));
          const cropOpts = Array.from(
            new Set([
              ...growStructures
                .flatMap((s) => [
                  s.crop,
                  ...(s.crops || []),
                  ...ensureControllers(s).flatMap((c) => [c.crop, ...(c.crops || [])]),
                ])
                .filter((c): c is string => Boolean(c && c.trim())),
              ...farmYieldBatches.map((b) => b.crop),
            ])
          );
          const maxDays = getTimeFilterMaxDays(yieldPeriod);
          const periodCheck = (iso: string) => {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return true;
            return Math.max(0, (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)) <= maxDays;
          };
          const periodBatches = farmYieldBatches.filter((b) => periodCheck(b.date));
          const cropListRaw = yieldCropFilter === 'ALL' ? cropOpts : [yieldCropFilter];
          const cropList = cropListRaw;

          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0, flex: '1 1 150px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#15803D', letterSpacing: '0.03em' }}>
                    {yieldCropFilter === 'ALL' ? 'YIELD & CALCULATOR' : `YIELD · ${yieldCropFilter.toUpperCase()}`}
                  </div>
                  <h3 style={{ fontSize: '19px', fontWeight: 800, color: '#111827', margin: 0 }}>{selectedFarm.name}</h3>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#334155', paddingTop: '4px', flexShrink: 0 }}>
                  {getTimeFilterLabel(yieldPeriod)}
                </span>
              </div>

              {cropList.length === 0 && (
                <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '16px', textAlign: 'center', fontSize: '12px', color: '#475569' }}>
                  <strong style={{ color: '#0F172A', display: 'block', marginBottom: '4px' }}>No Crops Registered on {selectedFarm.name} Yet</strong>
                  Open Farms › Add a Facility › Device Link › attach a controller and type any crop(s) it monitors.
                </div>
              )}

              {cropList.map((cropName) => {
                const items = periodBatches.filter((b) => b.crop.toLowerCase() === cropName.toLowerCase());
                const totalKgCrop = items.reduce((s, x) => s + x.totalKg, 0);
                const meanDens = items.length > 0 ? items.reduce((s, x) => s + x.yieldDensity, 0) / items.length : 0;
                const meanGradeA = items.length > 0 ? (items.reduce((s, x) => s + x.gradeAPercent, 0) / items.length).toFixed(1) : '0.0';
                const isExp = Boolean(expandedYieldCrops[cropName]);
                const series = items.length >= 2 ? [...items].reverse().map((x) => x.yieldDensity) : items.length === 1 ? [meanDens, meanDens] : [];
                const cLabels = items.length >= 2 ? [...items].reverse().map((x) => x.date.slice(5)) : ['P1', 'Now'];

                return (
                  <div
                    key={cropName}
                    style={{
                      backgroundColor: isExp ? '#F0FDF4' : '#FFFFFF',
                      borderRadius: '12px',
                      border: isExp ? '2px solid #15803D' : '1px solid #E5E7EB',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      onClick={() => setExpandedYieldCrops((p) => ({ ...p, [cropName]: !p[cropName] }))}
                      style={{ display: 'flex', flexDirection: 'column', gap: '8px', cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <div style={{ minWidth: 0, flex: '1 1 130px' }}>
                          <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827' }}>{cropName}</div>
                          <div style={{ fontSize: '10.5px', color: '#6B7280' }}>
                            {items.length} records
                            {(() => {
                              const token = cropName.toLowerCase().split(' ')[0];
                              const linkedRooms = growStructures.filter((s) => {
                                const allC = [s.crop, ...(s.crops || []), ...ensureControllers(s).flatMap((c) => [c.crop, ...(c.crops || [])])]
                                  .filter(Boolean)
                                  .map((x) => String(x).toLowerCase());
                                return allC.some((c) => c === cropName.toLowerCase() || (token.length >= 3 && c.includes(token)));
                              });
                              const ctrls = linkedRooms.flatMap((r) => ensureControllers(r));
                              return ctrls.length > 0
                                ? ` · ${ctrls.map((c) => c.serial).join(', ')} · EC ${linkedRooms[0].metrics.ec.toFixed(2)}`
                                : '';
                            })()}
                          </div>
                        </div>
                        <ChevronDown
                          size={16}
                          color={isExp ? '#15803D' : '#4B5563'}
                          style={{ transform: isExp ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}
                        />
                      </div>

                      {isExp && (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
                            <div style={{ backgroundColor: '#FFFFFF', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                              <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Harvest (kg)</div>
                              <div style={{ fontSize: '14px', fontWeight: 800 }}>{formatCompactK(totalKgCrop)}</div>
                            </div>
                            <div style={{ backgroundColor: '#FFFFFF', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                              <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Density (kg/m²)</div>
                              <div style={{ fontSize: '14px', fontWeight: 800 }}>{meanDens.toFixed(1)}</div>
                            </div>
                            <div style={{ backgroundColor: '#FFFFFF', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                              <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Grade A (%)</div>
                              <div style={{ fontSize: '14px', fontWeight: 800, color: '#15803D' }}>{meanGradeA}</div>
                            </div>
                          </div>
                          {series.length >= 2 ? (
                            <WebTrendChart
                              values={series}
                              safeMin={Number((meanDens * 0.88).toFixed(1))}
                              safeMax={Number((meanDens * 1.08).toFixed(1))}
                              color="#15803D"
                              decimals={1}
                              unit="kg/m²"
                              showAllDots
                              labels={cLabels}
                            />
                          ) : (
                            <div style={{ fontSize: '10.5px', color: '#64748B' }}>
                              No harvest batches logged for {cropName} yet — open Crop Records to log harvest weight.
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #E5E7EB', paddingTop: '8px' }}>
                      <button
                        onClick={() => {
                          setActiveYieldCrop(cropName);
                          setSelectedYieldSourceKey('');
                          navigateTo('yield_crop');
                        }}
                        style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10.5px', fontWeight: 800, padding: '5px 10px', borderRadius: '7px', cursor: 'pointer' }}
                      >
                        Open Crop Records ›
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* ================= CROP YIELD DETAIL, AI RECIPES & RECORD CREATION PAGE ================= */}
        {activeScreen === 'yield_crop' && (() => {
          const cropName = activeYieldCrop || selectedFarm.structures[0]?.crop || 'Custom Crop';
          const maxDays = getTimeFilterMaxDays(yieldPeriod);
          const growStructures = selectedFarm.structures.filter((s) => isGrowStructureType(s.type));
          const facilityPool = growStructures.length > 0 ? growStructures : selectedFarm.structures;
          const controllerChoices = facilityPool.flatMap((fac) =>
            ensureControllers(fac).map((ctrl) => ({
              key: `${fac.id}::${ctrl.id || ctrl.serial}`,
              fac,
              ctrl,
            }))
          );
          const cropToken = cropName.toLowerCase().split(' ')[0];
          const matchingChoices = controllerChoices.filter(({ fac, ctrl }) => {
            const allC = [ctrl.crop, ...(ctrl.crops || []), fac.crop, ...(fac.crops || [])]
              .filter(Boolean)
              .map((x) => String(x).toLowerCase());
            return allC.some((c) => c === cropName.toLowerCase() || (cropToken.length >= 3 && c.includes(cropToken)));
          });
          const scopedChoices = matchingChoices.length > 0 ? matchingChoices : controllerChoices;
          const defaultChoice = scopedChoices[0];
          const activeChoice =
            scopedChoices.find((c) => c.key === selectedYieldSourceKey) || defaultChoice;
          const selectedFac = activeChoice?.fac || facilityPool[0];
          const selectedCtrl = activeChoice?.ctrl;
          const envSnapshot = selectedFac
            ? selectedFac.metrics.ec > 0 || hasRealLiveTelemetry
              ? `EC ${(hasRealLiveTelemetry ? rawEC : selectedFac.metrics.ec).toFixed(2)} · pH ${(hasRealLiveTelemetry ? Number(livePH) || 0 : selectedFac.metrics.ph).toFixed(2)} · VPD ${(hasRealLiveTelemetry ? Number(liveVPD) || 0 : selectedFac.metrics.vpd).toFixed(2)} · VWC ${(hasRealLiveTelemetry ? Number(liveVWC) || 0 : selectedFac.metrics.vwc).toFixed(0)}%`
              : 'No live sensor telemetry recorded yet'
            : undefined;
          const cropBatches = yieldBatches.filter((b) => {
            if (b.farmId !== selectedFarm.id) return false;
            const sameCrop = b.crop.toLowerCase() === cropName.toLowerCase() || b.crop.toLowerCase().includes(cropName.toLowerCase().split(' ')[0]);
            if (!sameCrop) return false;
            const d = new Date(b.date);
            if (Number.isNaN(d.getTime())) return true;
            return Math.max(0, (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)) <= maxDays;
          });
          const totalKgCrop = cropBatches.reduce((s, x) => s + x.totalKg, 0);
          const meanDens = cropBatches.length > 0 ? cropBatches.reduce((s, x) => s + x.yieldDensity, 0) / cropBatches.length : 0;
          const meanGradeA = cropBatches.length > 0 ? (cropBatches.reduce((s, x) => s + x.gradeAPercent, 0) / cropBatches.length).toFixed(1) : '0.0';
          const recipesAll = [
            { crop: 'Vine Tomatoes · Bloom', ec: 2.4, ph: 5.8, vpd: 1.15 },
            { crop: 'Snack Peppers & Cucumbers', ec: 2.3, ph: 5.8, vpd: 1.1 },
            { crop: 'Albion Strawberries · Peak', ec: 1.8, ph: 5.7, vpd: 1.05 },
            { crop: 'Crisphead Butter Lettuce', ec: 1.5, ph: 5.8, vpd: 0.85 },
          ];
          const firstWord = cropName.toLowerCase().split(' ')[0];
          const cropRecipes = recipesAll.filter((r) => r.crop.toLowerCase().includes(firstWord));
          const displayRecipes = cropRecipes.length > 0 ? cropRecipes : recipesAll.slice(0, 1);

          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#15803D' }}>{selectedFarm.name}</div>
                  <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#111827', margin: 0 }}>{cropName}</h3>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', paddingTop: '2px' }}>
                  <button
                    type="button"
                    onClick={() => setShowYieldAiRecipes((v) => !v)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                      backgroundColor: showYieldAiRecipes ? '#0F172A' : '#FFFFFF',
                      color: showYieldAiRecipes ? '#34D399' : '#15803D',
                      border: '1px solid #CBD5E1',
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: '999px',
                      cursor: 'pointer',
                    }}
                  >
                    <Sparkles size={11} />
                    {showYieldAiRecipes ? 'Hide AI' : 'AI'}
                  </button>
                  <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#334155', flexShrink: 0 }}>
                    {getTimeFilterLabel(yieldPeriod)}
                  </span>
                </div>
              </div>

              {showYieldAiRecipes && (
                <div style={{ backgroundColor: '#F0FDF4', borderRadius: '12px', border: '1px solid #BBF7D0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#14532D', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Sparkles size={13} color="#15803D" /> AI Crop Feeding Recipes ({cropName})
                  </div>
                  {appliedRecipeMsg && <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{appliedRecipeMsg}</div>}
                  {displayRecipes.map((rec) => (
                    <div key={rec.crop} style={{ border: '1px solid #BBF7D0', backgroundColor: '#FFFFFF', borderRadius: '8px', padding: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 800, color: '#111827' }}>{rec.crop}</div>
                        <div style={{ fontSize: '10.5px', color: '#475569' }}>EC {rec.ec} · pH {rec.ph} · VPD {rec.vpd}</div>
                      </div>
                      <button
                        onClick={() => { setTargetEC(rec.ec); setAppliedRecipeMsg(`Applied ${rec.crop} (EC ${rec.ec})`); }}
                        style={{ padding: '4px 8px', borderRadius: '6px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Apply
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Harvest (kg)</div>
                  <div style={{ fontSize: '14px', fontWeight: 800 }}>{formatCompactK(totalKgCrop)}</div>
                </div>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Density (kg/m²)</div>
                  <div style={{ fontSize: '14px', fontWeight: 800 }}>{meanDens.toFixed(1)}</div>
                </div>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Grade A (%)</div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#15803D' }}>{meanGradeA}</div>
                </div>
              </div>

              {showYieldCalc ? (
                <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827' }}>Create Yield Record</div>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Linked Controller & Grow Room</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {scopedChoices.slice(0, 6).map(({ key, fac, ctrl }) => {
                      const active = activeChoice?.key === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setSelectedYieldSourceKey(key);
                          }}
                          style={{
                            padding: '4px 7px',
                            borderRadius: '6px',
                            border: `1px solid ${active ? '#15803D' : '#CBD5E1'}`,
                            backgroundColor: active ? '#F0FDF4' : '#F8FAFC',
                            color: active ? '#15803D' : '#334155',
                            fontSize: '10px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {fac.name.split('·')[0].trim()} · {ctrl.serial}
                        </button>
                      );
                    })}
                  </div>
                  {selectedFac && (
                    <div style={{ padding: '8px', borderRadius: '8px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '10.5px' }}>
                      <div style={{ fontWeight: 800, color: '#15803D' }}>
                        Auto-Filled Environment {selectedCtrl ? `· ${selectedCtrl.model} (${selectedCtrl.serial})` : ''}
                      </div>
                      <div style={{ fontFamily: 'monospace', color: '#334155', marginTop: '2px' }}>{envSnapshot}</div>
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
                    <input type="number" placeholder="Total kg" value={yKg} onChange={(e) => setYKg(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
                    <input type="number" placeholder="Area m²" value={yArea} onChange={(e) => setYArea(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
                    <input type="number" placeholder="Grade A kg" value={yGradeAKg} onChange={(e) => setYGradeAKg(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
                  </div>
                  <div style={{ padding: '8px', borderRadius: '8px', backgroundColor: '#F0FDF4', fontSize: '11px', fontFamily: 'monospace', color: '#15803D' }}>
                    Density = {((parseFloat(yKg) || 0) / Math.max(1, parseFloat(yArea) || 1)).toFixed(1)} kg/m² · Grade A = {Math.min(100, (((parseFloat(yGradeAKg) || 0) / Math.max(1, parseFloat(yKg) || 1)) * 100)).toFixed(1)}%
                  </div>
                  <button
                    onClick={() => {
                      const kg = parseFloat(yKg) || 0;
                      const area = Math.max(1, parseFloat(yArea) || 1);
                      const gKg = parseFloat(yGradeAKg) || kg;
                      if (kg <= 0) return;
                      setYieldBatches((prev) => [{
                        id: `b-${Date.now()}`,
                        batchCode: `2026-B0${prev.length + 1}`,
                        farmId: selectedFarm.id,
                        date: daysAgoIso(0),
                        crop: cropName,
                        facilityName: selectedFac?.name,
                        controllerSerial: selectedCtrl?.serial,
                        envSummary: envSnapshot,
                        totalKg: kg,
                        areaSqM: area,
                        yieldDensity: Number((kg / area).toFixed(1)),
                        gradeAPercent: Number(Math.min(100, (gKg / kg) * 100).toFixed(1)),
                      }, ...prev]);
                      setShowYieldCalc(false);
                    }}
                    style={{ padding: '9px', borderRadius: '8px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                  >
                    Save Harvest Record
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowYieldCalc(true)}
                  style={{ padding: '9px', borderRadius: '10px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
                >
                  + Create Yield Record for {cropName}
                </button>
              )}

              {cropBatches.map((item) => (
                <div key={item.id} style={{ border: '1px solid #E5E7EB', backgroundColor: '#FFFFFF', borderRadius: '10px', padding: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#111827' }}>{item.batchCode} · {item.date}</span>
                    <button onClick={() => setYieldBatches((prev) => prev.filter((b) => b.id !== item.id))} style={{ background: 'none', border: 'none', color: '#DC2626', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>Delete</button>
                  </div>
                  {(item.controllerSerial || item.envSummary) && (
                    <div style={{ fontSize: '10px', fontFamily: 'monospace', color: '#15803D', marginBottom: '2px' }}>
                      {item.controllerSerial ? `${item.controllerSerial} · ` : ''}{item.envSummary || ''}
                    </div>
                  )}
                  <div style={{ fontSize: '11.5px', color: '#4B5563' }}>{item.totalKg} kg ({item.areaSqM} m²) · {item.yieldDensity} kg/m² · <strong style={{ color: '#15803D' }}>{item.gradeAPercent}% Gr A</strong></div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* ================= TAB 3 (DEFAULT MAIN): MY FARMS + RENAME/DELETE ================= */}
        {activeScreen === 'farms' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                <h3 style={{ fontSize: '24px', fontWeight: 800, color: '#111827', margin: 0, letterSpacing: '-0.02em' }}>
                  My farms
                </h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowFarmsGuide((v) => !v)}
                  style={{
                    backgroundColor: showFarmsGuide ? '#0F172A' : '#FFFFFF',
                    color: showFarmsGuide ? '#FFFFFF' : '#334155',
                    border: '1px solid #CBD5E1',
                    fontSize: '10.5px',
                    fontWeight: 700,
                    padding: '4px 8px',
                    borderRadius: '999px',
                    cursor: 'pointer',
                  }}
                >
                  {showFarmsGuide ? 'Close Guide' : '? Guide'}
                </button>
              </div>
            </div>

            {showFarmsGuide && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #CBD5E1', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#0F172A' }}>
                  On-Site Quick Guide (Zero Farming Knowledge Needed)
                </div>
                <div style={{ fontSize: '11px', color: '#475569', lineHeight: '16px' }}>
                  1. Plug the grey controller box into the Raspberry Pi (IntelliLink) by USB, then tap Scan in Controllers.
                </div>
                <div style={{ fontSize: '11px', color: '#475569', lineHeight: '16px' }}>
                  2. Open any controller to see plain-English verdicts: Food Strength (EC), Water Balance (pH), and Root Wetness.
                </div>
                <div style={{ fontSize: '11px', color: '#475569', lineHeight: '16px' }}>
                  3. Leave Mode on Auto so pumps feed small safe bursts automatically — tap Off to pause pumps during maintenance.
                </div>
                <div style={{ fontSize: '11px', color: '#475569', lineHeight: '16px' }}>
                  4. Green readings = healthy plants; Amber/Red = check tank water level or rinse the probe.
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '11px', color: '#6B7280', fontWeight: 500 }}>Farms</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#111827', fontFamily: 'monospace' }}>{farms.length}</div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '11px', color: attentionCount > 0 ? '#B45309' : '#6B7280', fontWeight: 600 }}>Attention Needed</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: attentionCount > 0 ? '#B45309' : '#111827', fontFamily: 'monospace' }}>
                  {attentionCount}
                </div>
              </div>
            </div>

            {farms.map((farm, idx) => {
              const ctrlCount = farm.structures.reduce((s, st) => s + ensureControllers(st).length, 0);
              const unconfSet = new Set(unconfiguredSerials);
              const attnCountFarm = farm.structures.reduce(
                (fs, st) =>
                  fs +
                  ensureControllers(st).filter(
                    (c) => c.status === 'ATTENTION' || unconfSet.has(c.serial)
                  ).length,
                0
              );
              const hasAttn = attnCountFarm > 0;
              const isEd = editingFarmId === farm.id;
              return (
                <div key={farm.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid #E5E7EB', padding: '14px', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflow: 'hidden' }}>
                  {/* Unclickable fixed-size 2.5D Console Web isometric farm snapshot */}
                  <div style={{ width: '100%', height: '132px', borderRadius: '10px', overflow: 'hidden', border: '1px solid #E2E8F0', backgroundColor: '#F1F5F9', marginBottom: '8px', pointerEvents: 'none' }}>
                    <WebFarmDesignLogo structures={farm.structures} gridCols={farm.gridCols} gridRows={farm.gridRows} unconfiguredSerials={unconfSet} />
                  </div>
                  <div onClick={() => handleOpenFarm(farm.id, idx)} style={{ cursor: 'pointer' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: hasAttn ? '#FEF3C7' : '#DCFCE7', color: hasAttn ? '#B45309' : '#15803D', padding: '2px 8px', borderRadius: '4px' }}>
                        {hasAttn ? `${attnCountFarm} ATTENTION` : 'ALL ONLINE'}
                      </span>
                      <span style={{ fontSize: '11px', color: '#6B7280' }}>{farm.location}</span>
                    </div>
                    <h4 style={{ fontSize: '15.5px', fontWeight: 800, color: '#111827', margin: '0 0 4px 0' }}>{farm.name}</h4>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '11.5px', color: '#4B5563', borderTop: '1px solid #F3F4F6', paddingTop: '8px' }}>
                    <span>{farm.structures.length} Facilities · {ctrlCount} Ctrl</span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        onClick={() => {
                          setEditingFarmId(isEd ? null : farm.id);
                          setDraftFarmName(farm.name);
                          setDraftFarmLocation(farm.location);
                        }}
                        style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        <Pencil size={10} /> {isEd ? 'Close' : 'Edit'}
                      </button>
                      <button onClick={() => handleOpenFarm(farm.id, idx)} style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10px', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', cursor: 'pointer' }}>
                        Facilities ›
                      </button>
                    </div>
                  </div>

                  {isEd && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Name:</div>
                      <input type="text" value={draftFarmName} onChange={(e) => setDraftFarmName(e.target.value)} placeholder="Farm Name" style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Place:</div>
                      <input type="text" value={draftFarmLocation} onChange={(e) => setDraftFarmLocation(e.target.value)} placeholder="Place / Location" style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => {
                            if (draftFarmName.trim().length < 3) return;
                            setFarms((prev) =>
                              prev.map((f) =>
                                f.id === farm.id
                                  ? { ...f, name: draftFarmName.trim(), location: draftFarmLocation.trim() || f.location }
                                  : f
                              )
                            );
                            setEditingFarmId(null);
                          }}
                          style={{ flex: 1, padding: '7px', borderRadius: '6px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Save Rename
                        </button>
                        {farms.length > 1 && (
                          <button
                            onClick={() => {
                              setFarms((prev) => prev.filter((f) => f.id !== farm.id));
                              setEditingFarmId(null);
                            }}
                            style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', color: '#DC2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                          >
                            <Trash2 size={11} /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ================= FACILITIES + RENAME/DELETE ================= */}
        {activeScreen === 'facilities' && (() => {
          const totalFacCtrls = selectedFarm.structures.reduce((s, st) => s + ensureControllers(st).length, 0);
          return (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#111827', margin: '0 0 2px 0' }}>Facilities</h3>
              <div style={{ fontSize: '11.5px', color: '#6B7280' }}>
                {selectedFarm.name} · {selectedFarm.structures.length} {selectedFarm.structures.length === 1 ? 'Facility' : 'Facilities'} · {totalFacCtrls} Controllers
              </div>
            </div>

            {selectedFarm.structures.length === 0 && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '16px', textAlign: 'center', fontSize: '12px', color: '#475569' }}>
                <strong style={{ color: '#0F172A', display: 'block', marginBottom: '4px' }}>No Facilities Yet in {selectedFarm.name}</strong>
                Tap the + button at bottom-right to add your first growing facility cleanly.
              </div>
            )}

            {selectedFarm.structures.map((struct) => {
              const ctrls = ensureControllers(struct);
              const ctrlCrops = Array.from(
                new Set(
                  ctrls.flatMap((c) => (c.crops && c.crops.length > 0 ? c.crops : c.crop ? [c.crop] : []))
                )
              );
              const facCropsLabel = ctrlCrops.length > 0
                ? ctrlCrops.join(', ')
                : struct.crops && struct.crops.length > 0
                  ? struct.crops.join(', ')
                  : struct.crop;
              const facAttnCount = ctrls.filter(
                (c) => c.status === 'ATTENTION' || unconfiguredSerials.includes(c.serial)
              ).length;
              const isAttn = facAttnCount > 0;
              const isEd = editingFacId === struct.id;
              return (
                <div key={struct.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px' }}>
                  <div
                    onClick={() => {
                      setSelectedFacilityId(struct.id);
                      setSelectedControllerKey(ctrls[0]?.id || ctrls[0]?.serial || '');
                      setExpandedCtrlId(null);
                      navigateTo('controllers');
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827', flex: 1, minWidth: 120 }}>{struct.name}</span>
                      {isAttn && <span style={{ fontSize: '9.5px', fontWeight: 800, backgroundColor: '#FEF3C7', color: '#B45309', padding: '2px 6px', borderRadius: '999px' }}>{facAttnCount} ATTENTION</span>}
                    </div>
                    <div style={{ fontSize: '11px', color: '#6B7280', marginBottom: '8px' }}>
                      {getStructureTypeLabel(struct.type)} · {struct.zone}{facCropsLabel ? ` · ${facCropsLabel}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #F3F4F6', paddingTop: '6px' }}>
                    <button
                      onClick={() => {
                        setEditingFacId(isEd ? null : struct.id);
                        setDraftFacName(struct.name);
                        setDraftFacZone(struct.zone);
                      }}
                      style={{ padding: '2px 7px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {isEd ? 'Close' : 'Edit'}
                    </button>
                    <button
                      onClick={() => {
                        setSelectedFacilityId(struct.id);
                        setSelectedControllerKey(ctrls[0]?.id || ctrls[0]?.serial || '');
                        setExpandedCtrlId(null);
                        navigateTo('controllers');
                      }}
                      style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', padding: '2px 8px', borderRadius: '5px', cursor: 'pointer' }}
                    >
                      Device Link ›
                    </button>
                  </div>
                  {isEd && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Name:</div>
                      <input type="text" value={draftFacName} onChange={(e) => setDraftFacName(e.target.value)} style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Zone:</div>
                      <input type="text" value={draftFacZone} onChange={(e) => setDraftFacZone(e.target.value)} style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Crop:</div>
                      <input
                        type="text"
                        value={facCropsLabel || 'Assigned via Device Link'}
                        readOnly
                        disabled
                        style={{ padding: '7px', borderRadius: '6px', border: '1px solid #E2E8F0', backgroundColor: '#F3F4F6', color: '#6B7280', fontSize: '12px' }}
                      />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => {
                            if (draftFacName.trim().length < 2) return;
                            setFarms((prev) =>
                              prev.map((f) =>
                                f.id === selectedFarm.id
                                  ? {
                                    ...f,
                                    structures: f.structures.map((st) =>
                                      st.id === struct.id
                                        ? {
                                          ...st,
                                          name: draftFacName.trim(),
                                          zone: draftFacZone.trim() || st.zone,
                                        }
                                        : st
                                    ),
                                  }
                                  : f
                              )
                            );
                            setEditingFacId(null);
                          }}
                          style={{ flex: 1, padding: '7px', borderRadius: '6px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Save Facility
                        </button>
                        {selectedFarm.structures.length > 1 && (
                          <button
                            onClick={() => {
                              setFarms((prev) =>
                                prev.map((f) =>
                                  f.id === selectedFarm.id
                                    ? { ...f, structures: f.structures.filter((st) => st.id !== struct.id) }
                                    : f
                                )
                              );
                              setEditingFacId(null);
                            }}
                            style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', color: '#DC2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          );
        })()}

        {/* ================= DEVICE LINK (INTELLILINKS -> CONNECTED DEVICES, INFO & TASKS) ================= */}
        {activeScreen === 'controllers' && selectedFacility && (() => {
          const resolveCtrlGwId = (c: AttachedController): string => {
            const m = /^([A-Za-z0-9_-]+)\s*(?:\(|$)/.exec((c.wifiSSID || '').trim());
            const candidate = m?.[1] || '';
            if (gateways.some((g) => g.id.toLowerCase() === candidate.toLowerCase())) return candidate;
            return gateways.find((g) => g.farmId === selectedFarm.id)?.id || gateways[0]?.id || 'IL-PI-01';
          };

          const facilityGateways: typeof gateways = [];
          const seenGwIds = new Set<string>();
          const pushUniqueGw = (g: (typeof gateways)[number]) => {
            const low = g.id.toLowerCase();
            if (!seenGwIds.has(low)) {
              seenGwIds.add(low);
              facilityGateways.push(g);
            }
          };
          for (const g of gateways) {
            if (g.facilityIds?.includes(selectedFacility.id)) pushUniqueGw(g);
          }
          for (const ctrl of facilityControllers) {
            const gwId = resolveCtrlGwId(ctrl);
            const found = gateways.find((g) => g.id.toLowerCase() === gwId.toLowerCase());
            if (found) pushUniqueGw(found);
            else pushUniqueGw({ id: gwId, name: `IntelliLink ${gwId}`, farmId: selectedFarm.id, ip: '192.168.10.2', facilityIds: [selectedFacility.id] });
          }
          if (facilityGateways.length === 0) {
            const fallback = gateways.find((g) => g.farmId === selectedFarm.id) || (isDemoSelectedFarm ? gateways[0] : undefined);
            if (fallback) pushUniqueGw(fallback);
          }

          const getCardMode = (gwId: string, idx: number): 'devices' | 'info' | null => {
            if (gwCardModes[gwId] !== undefined) return gwCardModes[gwId];
            if (expandedCtrlId) {
              const matchCtrl = facilityControllers.find((c) => (c.id || c.serial) === expandedCtrlId);
              if (matchCtrl && resolveCtrlGwId(matchCtrl).toLowerCase() === gwId.toLowerCase()) return 'devices';
            }
            return idx === 0 ? 'devices' : null;
          };

          const handleSaveCtrlCrop = (ctrlKey: string) => {
            const targetCtrl = facilityControllers.find((c) => (c.id || c.serial) === ctrlKey);
            const raw = ctrlCropDrafts[ctrlKey] ?? (targetCtrl?.crops?.join(', ') || targetCtrl?.crop || '');
            const parsed = parseCropList(raw);
            if (isGrowStructureType(selectedFacility.type) && parsed.length === 0) {
              setCtrlCropErrors((prev) => ({ ...prev, [ctrlKey]: 'Enter at least one crop name.' }));
              return;
            }
            setFarms((prev) =>
              prev.map((farm) =>
                farm.id !== selectedFarm.id
                  ? farm
                  : {
                    ...farm,
                    structures: farm.structures.map((st) => {
                      if (st.id !== selectedFacility.id) return st;
                      const updatedCtrls = ensureControllers(st).map((c) =>
                        (c.id || c.serial) === ctrlKey
                          ? { ...c, crop: parsed[0] || c.crop, crops: parsed }
                          : c
                      );
                      const nextFacCrops = isGrowStructureType(st.type)
                        ? Array.from(
                            new Set(
                              updatedCtrls.flatMap((c) =>
                                c.crops && c.crops.length > 0
                                  ? c.crops
                                  : [c.crop].filter((x): x is string => Boolean(x))
                              )
                            )
                          )
                        : st.crops;
                      return { ...st, crop: nextFacCrops?.[0] || st.crop, crops: nextFacCrops, controllers: updatedCtrls };
                    }),
                  }
              )
            );
            setCtrlCropErrors((prev) => { const n = { ...prev }; delete n[ctrlKey]; return n; });
            setCtrlCropSaved((prev) => ({ ...prev, [ctrlKey]: true }));
            setTimeout(() => setCtrlCropSaved((prev) => ({ ...prev, [ctrlKey]: false })), 2000);
          };

          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#111827', margin: '0 0 2px 0' }}>Device Link</h3>
                <div style={{ fontSize: '11px', color: '#6B7280' }}>
                  {selectedFarm.name} › {selectedFacility.name}
                </div>
              </div>

              {facilityGateways.length === 0 && (
                <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '14px', textAlign: 'center', fontSize: '12px', color: '#475569', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
                  <strong style={{ color: '#0F172A' }}>No IntelliLink Gateway Paired Here Yet</strong>
                  <div>Use Link Controller or Pair IntelliLink Pi to attach hardware and assign crop(s).</div>
                  <button
                    type="button"
                    onClick={() => navigateTo('link_controller')}
                    style={{ backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '8px 12px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    + Pair IntelliLink / Link Controller
                  </button>
                </div>
              )}

              {facilityGateways.map((gw, gwIdx) => {
                const mode = getCardMode(gw.id, gwIdx);
                const isDevicesOpen = mode === 'devices';
                const isInfoOpen = mode === 'info';
                const gwDevices = facilityControllers.filter((c) => {
                  const g = resolveCtrlGwId(c).toLowerCase();
                  return g === gw.id.toLowerCase() || (gwIdx === 0 && !facilityGateways.some((o) => o.id.toLowerCase() === g));
                });
                const isOnline =
                  routeMode !== 'DEMO' && gatewayTelemetry?.gatewayId?.toLowerCase() === gw.id.toLowerCase()
                    ? connectionStatus === 'CONNECTED'
                    : gw.online !== false;
                const gwLogs = gatewayLogs.filter((l) => l.pi.toLowerCase() === gw.id.toLowerCase()).slice(0, 3);

                return (
                  <div
                    key={gw.id}
                    style={{
                      backgroundColor: isDevicesOpen || isInfoOpen ? '#F0FDF4' : '#FFFFFF',
                      borderRadius: '12px',
                      border: isDevicesOpen || isInfoOpen ? '1.5px solid #15803D' : '1px solid #E5E7EB',
                      padding: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div
                        onClick={() => setGwCardModes((prev) => ({ ...prev, [gw.id]: isDevicesOpen ? null : 'devices' }))}
                        style={{ flex: 1, minWidth: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '14px', fontWeight: 800, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {gw.name}
                          </div>
                          <div style={{ fontSize: '10.5px', color: '#475569', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {gwDevices.length} {gwDevices.length === 1 ? 'Connected Device' : 'Connected Devices'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <span style={{ fontSize: '9.5px', fontWeight: 800, backgroundColor: isOnline ? '#DCFCE7' : '#FEE2E2', color: isOnline ? '#15803D' : '#DC2626', padding: '2px 7px', borderRadius: '999px' }}>
                            {isOnline ? 'ONLINE' : 'OFFLINE'}
                          </span>
                          <ChevronDown size={15} color="#374151" style={{ transform: `rotate(${isDevicesOpen ? '180deg' : '0deg'})`, transition: 'transform 0.15s' }} />
                        </div>
                      </div>

                      <button
                        type="button"
                        aria-label={`Link info for ${gw.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setGwCardModes((prev) => ({ ...prev, [gw.id]: isInfoOpen ? null : 'info' }));
                        }}
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '7px',
                          border: `1px solid ${isInfoOpen ? '#0F172A' : '#CBD5E1'}`,
                          backgroundColor: isInfoOpen ? '#0F172A' : '#F8FAFC',
                          color: isInfoOpen ? '#34D399' : '#334155',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <Info size={14} />
                      </button>
                    </div>

                    {isDevicesOpen && (
                      <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {gwDevices.length === 0 ? (
                          <div style={{ textAlign: 'center', padding: '10px', backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '11.5px', color: '#475569' }}>
                            No controllers attached to {gw.id}. Tap QR at bottom-right to link a device.
                          </div>
                        ) : (
                          gwDevices.map((ctrl) => {
                            const key = ctrl.id || ctrl.serial;
                            const isUnconf = unconfiguredSerials.includes(ctrl.serial);
                            const isAttn = ctrl.status === 'ATTENTION' || isUnconf;
                            const sCount = ctrl.sensors?.length || 0;
                            const cropVal = ctrlCropDrafts[key] ?? (ctrl.crops && ctrl.crops.length > 0 ? ctrl.crops.join(', ') : ctrl.crop || '');
                            return (
                              <div
                                key={key}
                                style={{
                                  backgroundColor: '#FFFFFF',
                                  borderRadius: '10px',
                                  border: `1px solid ${isAttn ? '#FCD34D' : '#CBD5E1'}`,
                                  padding: '10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '7px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{ctrl.model}</div>
                                    <div style={{ fontSize: '10.5px', fontFamily: 'monospace', color: '#64748B' }}>
                                      {ctrl.serial} · {ctrl.wifiSSID || 'USB-1'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedControllerKey(key);
                                      navigateTo('controller_detail');
                                    }}
                                    style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', padding: '5px 9px', borderRadius: '6px', cursor: 'pointer', flexShrink: 0 }}
                                  >
                                    Controls & {sCount} Probes ›
                                  </button>
                                </div>

                                {isGrowStructureType(selectedFacility.type) && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    <div style={{ fontSize: '10px', fontWeight: 700, color: '#475569' }}>
                                      Crop(s) Monitored (feeds Yield tab)
                                    </div>
                                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                      <input
                                        type="text"
                                        value={cropVal}
                                        onChange={(e) => {
                                          setCtrlCropDrafts((prev) => ({ ...prev, [key]: e.target.value }));
                                          setCtrlCropSaved((prev) => ({ ...prev, [key]: false }));
                                        }}
                                        placeholder="Type crop(s), e.g. Vine Tomatoes"
                                        style={{ flex: 1, minWidth: 0, padding: '6px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '11.5px' }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveCtrlCrop(key)}
                                        style={{ padding: '6px 11px', borderRadius: '6px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                      >
                                        Save
                                      </button>
                                    </div>
                                    {ctrlCropSaved[key] && (
                                      <div style={{ fontSize: '10px', fontWeight: 700, color: '#15803D' }}>
                                        Saved crop assignment & updated Yield.
                                      </div>
                                    )}
                                    {ctrlCropErrors[key] && (
                                      <div style={{ fontSize: '10px', fontWeight: 700, color: '#DC2626' }}>
                                        {ctrlCropErrors[key]}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    {isInfoOpen && (() => {
                      const isFolderOpen = busFoldersOpen[gw.id] ?? true;
                      const scanStamp = busScannedAt[gw.id];
                      const detectedUsb =
                        gatewayTelemetry && gatewayTelemetry.gatewayId.toLowerCase() === gw.id.toLowerCase()
                          ? (gatewayTelemetry.usbDevices || []).filter(
                              (u) =>
                                !gwDevices.some(
                                  (c) =>
                                    u.serial.toLowerCase() === c.serial.toLowerCase() ||
                                    u.port.toLowerCase() === (c.wifiSSID || '').toLowerCase()
                                )
                            )
                          : [];
                      return (
                      <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ backgroundColor: '#0F172A', borderRadius: '10px', border: '1px solid #334155', padding: '11px', color: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Wifi size={13} color="#34D399" />
                            <span style={{ fontSize: '12px', fontWeight: 800 }}>Link Information</span>
                          </div>
                          <div style={{ backgroundColor: '#1E293B', borderRadius: '7px', border: '1px solid #334155', padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '10.5px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                              <span style={{ color: '#94A3B8', fontWeight: 700 }}>Device Name</span>
                              <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#F8FAFC' }}>{gw.id}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                              <span style={{ color: '#94A3B8', fontWeight: 700 }}>Endpoint IP</span>
                              <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#34D399' }}>http://{gw.ip}:8080</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                              <span style={{ color: '#94A3B8', fontWeight: 700 }}>Model</span>
                              <span style={{ color: '#CBD5E1', fontWeight: 600 }}>Raspberry Pi 4B · USB/Modbus Bridge</span>
                            </div>
                          </div>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={async () => {
                                const nowTs = new Date().toTimeString().slice(0, 8);
                                setBusScannedAt((prev) => ({ ...prev, [gw.id]: nowTs }));
                                setBusFoldersOpen((prev) => ({ ...prev, [gw.id]: true }));
                                if (onScanGateway && routeMode !== 'DEMO') {
                                  const res = await onScanGateway();
                                  setGatewayLogs((prev) => [{ id: `gl-${Date.now()}`, pi: gw.id, ts: nowTs, level: res.ok ? 'OK' : 'WARN', msg: res.message }, ...prev]);
                                } else {
                                  setGatewayLogs((prev) => [{ id: `gl-${Date.now()}`, pi: gw.id, ts: nowTs, level: 'OK', msg: `USB / RS-485 bus scan completed on ${gw.id}` }, ...prev]);
                                }
                              }}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', padding: '7px 10px', borderRadius: '7px', border: 'none', backgroundColor: '#15803D', fontSize: '11px', fontWeight: 800, color: '#FFFFFF', cursor: 'pointer' }}
                            >
                              <RefreshCw size={11} /> Scan USB Bus
                            </button>
                          )}
                        </div>

                        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #CBD5E1', padding: '9px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                          <div
                            onClick={() => setBusFoldersOpen((prev) => ({ ...prev, [gw.id]: !isFolderOpen }))}
                            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                              {isFolderOpen ? <FolderOpen size={15} color="#15803D" /> : <Folder size={15} color="#475569" />}
                              <div>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#0F172A' }}>
                                  Connected Devices ({gwDevices.length + detectedUsb.length})
                                </div>
                                <div style={{ fontSize: '9.5px', color: '#64748B' }}>
                                  {scanStamp ? `USB Bus Scanned @ ${scanStamp}` : 'USB / RS-485 Bus Folder'}
                                </div>
                              </div>
                            </div>
                            <ChevronDown size={13} color="#475569" style={{ transform: `rotate(${isFolderOpen ? '180deg' : '0deg'})` }} />
                          </div>

                          {isFolderOpen && (
                            <div style={{ marginLeft: '6px', paddingLeft: '9px', borderLeft: '2px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                              {gwDevices.length === 0 && detectedUsb.length === 0 ? (
                                <div style={{ fontSize: '10.5px', color: '#64748B' }}>Folder empty — plug controller and tap Scan USB Bus.</div>
                              ) : (
                                <>
                                  {gwDevices.map((dev) => {
                                    const dk = dev.id || dev.serial;
                                    const dAttn = dev.status === 'ATTENTION' || unconfiguredSerials.includes(dev.serial);
                                    return (
                                      <div
                                        key={`fld-${dk}`}
                                        onClick={() => {
                                          setSelectedControllerKey(dk);
                                          navigateTo('controller_detail');
                                        }}
                                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', padding: '6px 8px', borderRadius: '7px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', cursor: 'pointer' }}
                                      >
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                          <div style={{ fontSize: '11px', fontWeight: 800, color: '#0F172A' }}>
                                            └ USB · {dev.model}
                                          </div>
                                          <div style={{ fontSize: '9.5px', fontFamily: 'monospace', color: '#64748B' }}>
                                            {dev.serial}
                                          </div>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                          {scanStamp && (
                                            <span style={{ fontSize: '9px', fontWeight: 800, backgroundColor: '#EFF6FF', color: '#1D4ED8', padding: '2px 5px', borderRadius: '999px' }}>VERIFIED</span>
                                          )}
                                          <span style={{ fontSize: '9px', fontWeight: 800, backgroundColor: dAttn ? '#FEF3C7' : '#DCFCE7', color: dAttn ? '#B45309' : '#15803D', padding: '2px 5px', borderRadius: '999px' }}>
                                            {dAttn ? 'ATTENTION' : 'ONLINE'}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                  {detectedUsb.map((u) => (
                                    <div key={`usb-${u.serial}-${u.port}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', padding: '6px 8px', borderRadius: '7px', border: '1px solid #6EE7B7', backgroundColor: '#ECFDF5' }}>
                                      <div style={{ minWidth: 0, flex: 1 }}>
                                        <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#065F46' }}>└ {u.port} · {u.model}</div>
                                        <div style={{ fontSize: '9.5px', fontFamily: 'monospace', color: '#047857' }}>{u.serial} · {u.status}</div>
                                      </div>
                                      <button type="button" onClick={() => navigateTo('link_controller')} style={{ backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', borderRadius: '5px', fontSize: '9.5px', fontWeight: 800, padding: '3px 7px', cursor: 'pointer', flexShrink: 0 }}>
                                        NEW · Link ›
                                      </button>
                                    </div>
                                  ))}
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {gwLogs.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#374151' }}>Connection Log ({gw.id})</div>
                            {gwLogs.map((l) => (
                              <div key={l.id} style={{ fontSize: '10px', paddingLeft: '6px', borderLeft: `2px solid ${l.level === 'WARN' ? '#D97706' : '#15803D'}`, color: '#334155' }}>
                                <strong>{l.ts}</strong> — {l.msg}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* ================= QR SCAN & LINK CONTROLLER ================= */}
        {activeScreen === 'link_controller' && selectedFacility && (
          <form onSubmit={handleLinkController} style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '19px', fontWeight: 800, color: '#111827', margin: 0 }}>Scan QR or Link Controller</h3>
              <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: '#DCFCE7', color: '#15803D', padding: '2px 8px', borderRadius: '4px' }}>QR SCAN</span>
            </div>
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input type="text" placeholder="AG-QR|serial=ID-8820-NZ|pi=IL-PI-01|port=USB-2" value={qrInput} onChange={(e) => setQrInput(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const m = /serial=([A-Za-z0-9_-]+)/i.exec(qrInput);
                    if (m) { setLinkSerial(m[1].toUpperCase()); setQrFeedback(`QR decoded: ${m[1].toUpperCase()}`); }
                  }}
                  style={{ flex: 1, padding: '8px', borderRadius: '8px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '11.5px', cursor: 'pointer' }}
                >
                  Decode QR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQrInput('AG-QR|serial=ID-8820-NZ|pi=IL-PI-01|port=USB-2');
                    setLinkSerial('ID-8820-NZ');
                    setQrFeedback('QR decoded: ID-8820-NZ');
                  }}
                  style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontWeight: 700, fontSize: '11.5px', cursor: 'pointer' }}
                >
                  Simulate QR Scan
                </button>
              </div>
              {qrFeedback && <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{qrFeedback}</div>}
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '14px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
              <select value={linkPiId} onChange={(e) => setLinkPiId(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }}>
                {gateways.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.id})</option>)}
              </select>
              <select value={linkPort} onChange={(e) => setLinkPort(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }}>
                <option value="USB-1">USB-1</option>
                <option value="USB-2">USB-2</option>
                <option value="Inline-1">Inline-1</option>
              </select>
              <select value={linkModel} onChange={(e) => setLinkModel(e.target.value as AttachedController['model'])} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }}>
                {CONTROLLER_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input type="text" value={linkSerial} onChange={(e) => setLinkSerial(e.target.value)} placeholder="Controller Serial" style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
              {isGrowStructureType(selectedFacility.type) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>
                    Crop(s) Monitored by This Controller *
                  </div>
                  <input
                    type="text"
                    value={linkCrop}
                    onChange={(e) => {
                      setLinkCrop(e.target.value);
                      setLinkCropErr(null);
                    }}
                    placeholder="Type any crop(s), e.g. Kangkung Hydro, Japanese Cucumber"
                    style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }}
                  />
                  {linkCropErr && (
                    <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#DC2626' }}>
                      {linkCropErr}
                    </div>
                  )}
                </div>
              )}
              <button type="submit" style={{ padding: '11px', borderRadius: '10px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}>
                Link Controller & Auto-Read Sensors
              </button>
            </div>
          </form>
        )}

        {/* ================= CONTROLLER DETAIL (CONTROLS ABOVE -> SENSORS BELOW) ================= */}
        {activeScreen === 'controller_detail' && selectedFacility && selectedController && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ backgroundColor: '#0F172A', borderRadius: '12px', padding: '12px', color: '#FFFFFF' }}>
              <div style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '2px' }}>{selectedFarm.name} › {selectedFacility.name}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ fontSize: '14px', fontWeight: 800, minWidth: 0, flex: '1 1 130px' }}>{selectedController.model}</span>
                <span style={{ fontSize: '11px', fontFamily: 'monospace', color: '#34D399' }}>{selectedController.serial}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                <span style={{ fontSize: '9.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', backgroundColor: isInterlockLocked ? '#FEE2E2' : '#065F46', color: isInterlockLocked ? '#DC2626' : '#34D399' }}>
                  {dosingMode === 'Off' ? 'LOCKED (OFF)' : isThresholdLocked ? 'ALARM LOCKOUT · PAUSED' : 'INTELLILINK SAFE'}
                </span>
                <button
                  onClick={() => setShowConfigWiring((v) => !v)}
                  style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '3px 8px', borderRadius: '6px', backgroundColor: '#1E293B', border: '1px solid #334155', color: '#FFFFFF', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                >
                  <Sliders size={11} color="#34D399" />
                  {showConfigWiring ? 'Hide Config' : 'Config & Schedules'}
                </button>
              </div>
            </div>

            {showConfigWiring && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #CBD5E1', padding: '12px', fontSize: '11px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '9px', overflow: 'hidden' }}>
                <div style={{ fontWeight: 800, color: '#0F172A' }}>Hardware Settings, Day/Night & Irrigation</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {(['Sequential', 'Proportional'] as const).map((p) => (
                    <button key={p} onClick={() => setDosingPattern(p)} style={{ flex: '1 1 100px', padding: '5px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: dosingPattern === p ? '#ECFDF5' : '#F8FAFC', color: dosingPattern === p ? '#15803D' : '#475569', fontWeight: 700, fontSize: '10.5px', cursor: 'pointer' }}>
                      {p}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <span>EC Limits: {alarmLimits.ecLow.toFixed(1)} – {alarmLimits.ecHigh.toFixed(1)} mS</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button onClick={() => setAlarmLimits((l) => ({ ...l, ecHigh: Number(Math.max(l.ecLow + 0.2, l.ecHigh - 0.1).toFixed(1)) }))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>-</button>
                    <button onClick={() => setAlarmLimits((l) => ({ ...l, ecHigh: Number(Math.min(5.0, l.ecHigh + 0.1).toFixed(1)) }))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>+</button>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <span>Mix Wait Between Doses: <strong>{doseIntervalSec}s</strong></span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button onClick={() => setDoseIntervalSec((s) => Math.max(30, s - 30))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>-30s</button>
                    <button onClick={() => setDoseIntervalSec((s) => Math.min(600, s + 30))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>+30s</button>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontWeight: 800, color: '#0F172A' }}>Day / Night Food & Grow-Light Cycle</div>
                  <div style={{ fontSize: '10.5px', color: '#475569' }}>
                    Lights On {dayNightCfg.dayStart} – {dayNightCfg.dayStop} · Night Food Target: <strong>{dayNightCfg.nightEcTarget.toFixed(1)} mS</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      <button onClick={() => setDayNightCfg((c) => ({ ...c, nightEcTarget: Number(Math.max(0.6, c.nightEcTarget - 0.1).toFixed(1)) }))} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>-Night EC</button>
                      <button onClick={() => setDayNightCfg((c) => ({ ...c, nightEcTarget: Number(Math.min(3.5, c.nightEcTarget + 0.1).toFixed(1)) }))} style={{ padding: '2px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>+Night EC</button>
                    </div>
                    <button
                      onClick={() => setDayNightCfg((c) => ({ ...c, freshWaterDilution: !c.freshWaterDilution }))}
                      style={{ padding: '3px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: dayNightCfg.freshWaterDilution ? '#DCFCE7' : '#F8FAFC', color: dayNightCfg.freshWaterDilution ? '#15803D' : '#475569', fontWeight: 700, fontSize: '10px', cursor: 'pointer' }}
                    >
                      Fresh Water Valve: {dayNightCfg.freshWaterDilution ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontWeight: 800, color: '#0F172A' }}>Watering Schedule (Irrigation Valves)</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {(['Single', 'Sequential', 'Independent'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setIrrigationCfg((c) => ({ ...c, mode: m }))}
                        style={{ flex: '1 1 70px', padding: '4px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: irrigationCfg.mode === m ? '#EFF6FF' : '#F8FAFC', color: irrigationCfg.mode === m ? '#0284C7' : '#475569', fontWeight: 700, fontSize: '10px', cursor: 'pointer' }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <span>Zones: <strong>{irrigationCfg.stations}</strong> · Run: <strong>{irrigationCfg.durationSec}s</strong></span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      <button onClick={() => setIrrigationCfg((c) => ({ ...c, stations: (c.stations % 4) + 1 }))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>Zone+</button>
                      <button onClick={() => setIrrigationCfg((c) => ({ ...c, durationSec: c.durationSec >= 180 ? 30 : c.durationSec + 30 }))} style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', cursor: 'pointer' }}>+30s</button>
                      <button
                        onClick={() => setIrrigationCfg((c) => ({ ...c, daytimeOnly: !c.daytimeOnly }))}
                        style={{ padding: '2px 7px', borderRadius: '4px', border: '1px solid #CBD5E1', backgroundColor: irrigationCfg.daytimeOnly ? '#DCFCE7' : '#F8FAFC', color: irrigationCfg.daytimeOnly ? '#15803D' : '#475569', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {irrigationCfg.daytimeOnly ? 'Day Only' : '24h'}
                      </button>
                    </div>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <button
                    onClick={() => setBuzzerMuted((m) => !m)}
                    style={{ flex: '1 1 110px', padding: '6px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: buzzerMuted ? '#FEF3C7' : '#F8FAFC', color: buzzerMuted ? '#92400E' : '#334155', fontWeight: 700, fontSize: '10.5px', cursor: 'pointer' }}
                  >
                    {buzzerMuted ? 'Box Buzzer Muted' : 'Mute Box Buzzer'}
                  </button>
                  <button
                    onClick={() => setCalibFeedback('2-pt pH calibration guide: Rinse probe -> 7.0 buffer -> 4.0 buffer -> EC 2.77 check.')}
                    style={{ flex: '1 1 110px', padding: '6px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', color: '#0F172A', fontWeight: 700, fontSize: '10.5px', cursor: 'pointer' }}
                  >
                    Calibrate Probes
                  </button>
                </div>
                {calibFeedback && <div style={{ fontSize: '10px', color: '#0284C7', fontWeight: 700 }}>{calibFeedback}</div>}
                <div style={{ fontFamily: 'monospace', fontSize: '10px', color: '#475569' }}>
                  OUT: Nutrient A, Nutrient B, Acid, Irrigation Valves (1–4)
                </div>
                <button
                  onClick={() => {
                    setUnconfiguredSerials((prev) => prev.filter((s) => s !== selectedController.serial));
                    setCalibFeedback(`Alarm limits saved & enabled on ${selectedController.serial}`);
                  }}
                  style={{ padding: '7px', borderRadius: '7px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}
                >
                  Save & Enable Alarm Limits
                </button>
                <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '6px', fontSize: '10px', color: '#64748B', fontFamily: 'monospace' }}>
                  Network Config: IP {selectedController.ipAddress} · RSSI {selectedController.rssi} dBm
                </div>
              </div>
            )}

            {/* Swipe Tabs Below Stat Card (Sensor Readings First <-> Controls & Dosing) */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '11px', border: '1px solid #CBD5E1', padding: '4px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => setCtrlDetailTab('sensors')}
                  style={{
                    flex: 1,
                    padding: '7px 6px',
                    borderRadius: '7px',
                    border: 'none',
                    borderBottom: ctrlDetailTab === 'sensors' ? '2px solid #34D399' : '2px solid transparent',
                    backgroundColor: ctrlDetailTab === 'sensors' ? '#0F172A' : '#F8FAFC',
                    color: ctrlDetailTab === 'sensors' ? '#FFFFFF' : '#475569',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Sensor Readings ({isWaitingForUsb ? '0 USB' : controllerSensors.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCtrlDetailTab('controls')}
                  style={{
                    flex: 1,
                    padding: '7px 6px',
                    borderRadius: '7px',
                    border: 'none',
                    borderBottom: ctrlDetailTab === 'controls' ? '2px solid #34D399' : '2px solid transparent',
                    backgroundColor: ctrlDetailTab === 'controls' ? '#0F172A' : '#F8FAFC',
                    color: ctrlDetailTab === 'controls' ? '#FFFFFF' : '#475569',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Controls & Dosing
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', paddingBottom: '1px' }}>
                <span style={{ width: ctrlDetailTab === 'sensors' ? '14px' : '5px', height: '3px', borderRadius: '2px', backgroundColor: ctrlDetailTab === 'sensors' ? '#15803D' : '#CBD5E1' }} />
                <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#64748B' }}>← Swipe left / right →</span>
                <span style={{ width: ctrlDetailTab === 'controls' ? '14px' : '5px', height: '3px', borderRadius: '2px', backgroundColor: ctrlDetailTab === 'controls' ? '#15803D' : '#CBD5E1' }} />
              </div>
            </div>

            <div
              data-testid="scada-ctrl-swipe-pane"
              onPointerDown={(e) => {
                ctrlSwipeRef.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerUp={(e) => {
                const start = ctrlSwipeRef.current;
                ctrlSwipeRef.current = null;
                if (!start) return;
                const dx = e.clientX - start.x;
                const dy = e.clientY - start.y;
                if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                  if (dx < 0) setCtrlDetailTab('controls');
                  else setCtrlDetailTab('sensors');
                }
              }}
              onTouchStart={(e) => {
                e.stopPropagation();
                const t = e.touches[0];
                if (t) ctrlSwipeRef.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                const start = ctrlSwipeRef.current;
                ctrlSwipeRef.current = null;
                if (!start) return;
                const t = e.changedTouches[0];
                if (!t) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                  if (dx < 0) setCtrlDetailTab('controls');
                  else setCtrlDetailTab('sensors');
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px', touchAction: 'pan-y' }}
            >
              {ctrlDetailTab === 'controls' && (
                <>
            <div>
              <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>Controller & Dosing Controls</h4>
              <div style={{ fontSize: '11px', color: '#6B7280' }}>Auto = feeds itself safely · Off = locks all pumps</div>
            </div>

            {isThresholdLocked && (
              <div style={{ backgroundColor: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '8px', padding: '9px', fontSize: '11px', fontWeight: 700, color: '#92400E' }}>
                Safety Lockout Active: Threshold exceeded — dosing paused automatically.
              </div>
            )}

            {pulseFeedback && (
              <div style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '8px', padding: '9px', fontSize: '11px', fontWeight: 700, color: '#065F46' }}>
                {pulseFeedback}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', backgroundColor: '#FFFFFF', padding: '10px 12px', borderRadius: '12px', border: '1px solid #E5E7EB' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#374151', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Lock size={13} /> Dosing Mode:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {(['Auto', 'Manual', 'Off'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setDosingMode(mode)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: 'none',
                      backgroundColor: dosingMode === mode ? (mode === 'Off' ? '#DC2626' : '#111827') : '#F3F4F6',
                      color: dosingMode === mode ? '#FFFFFF' : '#4B5563',
                    }}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', padding: '12px', borderRadius: '12px', border: '1px solid #E5E7EB', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#6B7280' }}>Plant Food Target (EC):</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button onClick={() => setTargetEC((prev) => Math.max(0.6, Number((prev - 0.1).toFixed(1))))} style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: '#F3F4F6', border: '1px solid #D1D5DB', fontWeight: 800, cursor: 'pointer' }}>-</button>
                  <strong style={{ color: '#15803D', fontSize: '13px' }}>{targetEC.toFixed(1)} mS</strong>
                  <button onClick={() => setTargetEC((prev) => Math.min(3.5, Number((prev + 0.1).toFixed(1))))} style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: '#F3F4F6', border: '1px solid #D1D5DB', fontWeight: 800, cursor: 'pointer' }}>+</button>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {stagePresets.map((st) => (
                  <button
                    key={st.label}
                    onClick={() => { setSelectedStage(st.label); setTargetEC(st.target); }}
                    style={{
                      flex: '1 1 56px',
                      padding: '5px 2px',
                      borderRadius: '6px',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: selectedStage === st.label ? '1px solid #15803D' : '1px solid #E5E7EB',
                      backgroundColor: selectedStage === st.label ? '#F0FDF4' : '#F9FAFB',
                      color: selectedStage === st.label ? '#15803D' : '#4B5563',
                    }}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
              {[
                { id: 'pump-nutrient-a', name: 'Nutrient A (NPK)' },
                { id: 'pump-nutrient-b', name: 'Nutrient B (Micro)' },
                { id: 'pump-acid', name: 'pH Down (Acid)' },
                { id: 'valve-irrigation-1', name: 'Irrigation Valve' },
              ].map((pump) => {
                const st = actuators[pump.id];
                const isAct = st?.status === 'ACTIVE' && Number(st?.remaining_seconds) > 0;
                return (
                  <div key={pump.id} style={{ backgroundColor: isAct ? '#F0FDF4' : '#FFFFFF', border: `1px solid ${isAct ? '#15803D' : '#E5E7EB'}`, borderRadius: '10px', padding: '10px' }}>
                    <div style={{ fontSize: '9.5px', color: '#6B7280', fontWeight: 700 }}>{pump.id.toUpperCase()}</div>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827', margin: '2px 0' }}>{pump.name}</div>
                    <button
                      onClick={() => requestPulse(pump.id, pump.name, 8)}
                      disabled={isAct}
                      style={{ marginTop: '4px', padding: '4px 8px', borderRadius: '6px', backgroundColor: isAct || isInterlockLocked ? '#CBD5E1' : '#111827', color: '#FFFFFF', border: 'none', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {isAct ? `RUNNING (${st?.remaining_seconds}s)` : 'Pulse 8s'}
                    </button>
                  </div>
                );
              })}
            </div>
            <div style={{ textAlign: 'center', fontSize: '10px', color: '#6B7280' }}>Last command: {lastDoseMsg}</div>
                </>
              )}

              {ctrlDetailTab === 'sensors' && (
                <>
            <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>
              Sensor Readings ({isWaitingForReadings ? '0 Live' : controllerSensors.length})
            </h4>

            {isWaitingForUsb && (
              <div style={{ backgroundColor: '#FFFBEB', border: '1px solid #F59E0B', borderRadius: '10px', padding: '10px', fontSize: '11px', color: '#92400E', fontWeight: 700 }}>
                Pi Connected ({gatewayTelemetry?.gatewayId}) · Waiting for IntelliDose / IntelliClimate USB cable (0 probes attached)
              </div>
            )}

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#6B7280', marginBottom: '2px' }}>PLANT FOOD STRENGTH (EC)</div>
              <div style={{ fontSize: '10px', color: isWaitingForReadings ? '#B45309' : '#15803D', fontWeight: 700, marginBottom: '4px' }}>
                {isWaitingForReadings
                  ? `Standby (${liveECDisplay} mS) · Waiting for live telemetry`
                  : rawEC < 1.2
                    ? 'Light Feed · Add nutrients if flowering'
                    : rawEC > 2.6
                      ? 'Too Strong · Dilute with fresh water'
                      : 'Balanced · Healthy food mix'}
              </div>
              <EcGauge ec={rawEC} target={targetEC} lowLimit={1.4} highLimit={2.4} statusColor="green" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB' }}>
                <div style={{ fontSize: '10.5px', color: '#6B7280', display: 'flex', alignItems: 'center', gap: '4px' }}><Droplet size={12} color="#0284C7" /> Water Balance (pH)</div>
                <div style={{ fontSize: '17px', fontWeight: 800, fontFamily: 'monospace' }}>{livePH}</div>
                <div style={{ fontSize: '9.5px', color: isWaitingForReadings ? '#92400E' : '#0284C7', fontWeight: 700 }}>
                  {isWaitingForReadings ? 'No live pH reading' : Number(livePH) < 5.4 ? 'Too Acidic' : Number(livePH) > 6.4 ? 'High · Needs pH Down' : 'Balanced · Roots drinking well'}
                </div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB' }}>
                <div style={{ fontSize: '10.5px', color: '#6B7280', display: 'flex', alignItems: 'center', gap: '4px' }}><Thermometer size={12} color="#D97706" /> Water Temp</div>
                <div style={{ fontSize: '17px', fontWeight: 800, fontFamily: 'monospace' }}>{isWaitingForReadings ? '--' : `${liveWaterTemp}°C`}</div>
                <div style={{ fontSize: '9.5px', color: '#475569', fontWeight: 600 }}>{isWaitingForReadings ? 'No live temp sensor' : 'Keep 18–22°C for oxygen'}</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>AIR TEMP</div>
                <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace' }}>{isWaitingForReadings ? '--' : `${liveTemp}°C`}</div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>LEAF DRINK (VPD)</div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#15803D', fontFamily: 'monospace' }}>{isWaitingForReadings ? '--' : `${liveVPD} kPa`}</div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>CO2</div>
                <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace' }}>{liveCO2}</div>
              </div>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10px', color: '#6B7280', fontWeight: 700 }}>ROOT WETNESS (VWC)</div>
              <div style={{ fontSize: '28px', fontWeight: 900, fontFamily: 'monospace' }}>{isWaitingForReadings ? '--' : `${liveVWC}%`}</div>
              <div style={{ fontSize: '10.5px', color: '#15803D', fontWeight: 600 }}>
                {isWaitingForReadings ? 'Waiting for live probe · Pore EC: --' : `${Number(liveVWC) < 35 ? 'Dry Root Zone · Water soon' : 'Ideal Moisture'} · Pore Water EC: ${livePoreEC} mS`}
              </div>
            </div>

            {controllerSensors.map((sensor) => (
              <div key={sensor.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E5E7EB', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827' }}>{sensor.name}</div>
                  <div style={{ fontSize: '10px', fontFamily: 'monospace', color: '#6B7280' }}>{sensor.pin} · {isWaitingForReadings ? 'STANDBY' : sensor.status}</div>
                </div>
                <div style={{ fontSize: '15px', fontWeight: 900, fontFamily: 'monospace', color: isWaitingForReadings ? '#64748B' : '#15803D' }}>
                  {isWaitingForReadings ? '--' : sensor.value} <span style={{ fontSize: '10.5px', color: '#6B7280' }}>{sensor.unit}</span>
                </div>
              </div>
            ))}
                </>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 4: ALARMS (CLEAN HEADER WORDING + FILTERED STATS + HISTORY) ================= */}
        {activeScreen === 'alarms' && (() => {
          const alarmFarmObj = farms.find((f) => f.id === alarmFarmId);
          const filteredHist = historicalAlarms.filter((h) => {
            const matchFarm = alarmFarmId === 'ALL' || !alarmFarmObj || h.farmName === alarmFarmObj.name;
            const matchTf = alarmTimeframe === '24H' ? h.tf === '24H' : true;
            return matchFarm && matchTf;
          });
          const lockCount = filteredHist.filter((h) => h.sev === 'CRITICAL').length;
          const resCount = filteredHist.filter((h) => h.res !== 'LOCKOUT').length;
          const missingAlarms: { farmId: string; farmName: string; structId: string; structName: string; serial: string; model: string }[] = [];
          farms
            .filter((f) => alarmFarmId === 'ALL' || f.id === alarmFarmId)
            .forEach((f) =>
              f.structures.forEach((st) =>
                ensureControllers(st).forEach((c) => {
                  if (unconfiguredSerials.includes(c.serial)) {
                    missingAlarms.push({ farmId: f.id, farmName: f.name, structId: st.id, structName: st.name, serial: c.serial, model: c.model });
                  }
                })
              )
            );
          const totalActive = active_alarms.length + missingAlarms.length;
          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '6px' }}>
                <div style={{ flex: '1 1 150px', minWidth: 0 }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#15803D', letterSpacing: '0.03em' }}>ALARMS & ALERTS</div>
                  <h3 style={{ fontSize: '19px', fontWeight: 800, color: '#111827', margin: 0 }}>{alarmFarmObj ? alarmFarmObj.name : 'All Farms'}</h3>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#334155', paddingTop: '4px', flexShrink: 0 }}>
                  {getTimeFilterLabel(alarmTimeframe)}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: '#6B7280' }}>{alarmTimeframe} Events</div>
                  <div style={{ fontSize: '16px', fontWeight: 800 }}>{filteredHist.length + totalActive}</div>
                </div>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: '#DC2626' }}>Lockouts</div>
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#DC2626' }}>{lockCount}</div>
                </div>
                <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: '#15803D' }}>Resolved</div>
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#15803D' }}>{resCount}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button onClick={() => setAlarmSubTab('active')} style={{ flex: 1, padding: '6px', borderRadius: '8px', border: `1px solid ${alarmSubTab === 'active' ? '#15803D' : '#CBD5E1'}`, backgroundColor: alarmSubTab === 'active' ? '#F0FDF4' : '#FFFFFF', color: alarmSubTab === 'active' ? '#15803D' : '#475569', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                  Active & Alerts ({totalActive})
                </button>
                <button onClick={() => setAlarmSubTab('history')} style={{ flex: 1, padding: '6px', borderRadius: '8px', border: `1px solid ${alarmSubTab === 'history' ? '#15803D' : '#CBD5E1'}`, backgroundColor: alarmSubTab === 'history' ? '#F0FDF4' : '#FFFFFF', color: alarmSubTab === 'history' ? '#15803D' : '#475569', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                  Historical Record ({filteredHist.length})
                </button>
              </div>

              {alarmSubTab === 'history' ? (
                filteredHist.map((h) => (
                  <div key={h.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E5E7EB', padding: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}>
                      <strong style={{ color: h.res === 'LOCKOUT' ? '#DC2626' : '#15803D' }}>{h.res}</strong>
                      <span style={{ color: '#6B7280' }}>{h.ts} · {h.dur}</span>
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 800, color: '#111827', marginTop: '3px' }}>{h.reason}</div>
                  </div>
                ))
              ) : (
                <>
                  {missingAlarms.map((m) => (
                    <div
                      key={m.serial}
                      onClick={() => {
                        autoOpenConfigRef.current = true;
                        setSelectedFarmId(m.farmId);
                        setSelectedFacilityId(m.structId);
                        setSelectedControllerKey(m.serial);
                        navigateTo('controller_detail');
                      }}
                      style={{ backgroundColor: '#FFFBEB', borderRadius: '12px', border: '1px solid #F59E0B', padding: '12px', cursor: 'pointer' }}
                    >
                      <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#B45309' }}>ATTENTION · ALARM NOT SET UP</div>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', marginTop: '2px' }}>{m.model} ({m.serial})</div>
                      <div style={{ fontSize: '11px', color: '#78350F' }}>{m.farmName} · {m.structName}</div>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D', marginTop: '4px' }}>Tap here to configure alarm limits ›</div>
                    </div>
                  ))}

                  {active_alarms.length === 0 && missingAlarms.length === 0 ? (
                    <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '20px 16px', textAlign: 'center' }}>
                      <CheckCircle size={32} color="#15803D" style={{ margin: '0 auto 6px auto' }} />
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#111827' }}>No Active Edge Alarms</div>
                    </div>
                  ) : (
                    active_alarms.map((alarm) => (
                      <div key={alarm.alarm_id} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #FCA5A5', padding: '12px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 800, color: '#DC2626' }}>{alarm.severity}</div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', margin: '4px 0' }}>{alarm.code}</div>
                        <div style={{ fontSize: '11.5px', color: '#4B5563', marginBottom: '8px' }}>{alarm.message}</div>
                        <button onClick={() => onAcknowledgeAlarm(alarm.alarm_id)} style={{ padding: '6px 12px', borderRadius: '6px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                          Acknowledge Alarm
                        </button>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>
          );
        })()}

        {/* ================= TAB 5: REAL USER PROFILE ================= */}
        {activeScreen === 'profile' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#111827' }}>My User Profile</div>
              <input type="text" value={profileName} onChange={(e) => setProfileName(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
              <input type="text" value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
              <input type="text" value={profileOrg} onChange={(e) => setProfileOrg(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
              <div style={{ display: 'flex', gap: '6px' }}>
                {(['°C', '°F'] as const).map((u) => (
                  <button key={u} onClick={() => setProfileTempUnit(u)} style={{ flex: 1, padding: '6px', borderRadius: '6px', border: `1px solid ${profileTempUnit === u ? '#15803D' : '#CBD5E1'}`, backgroundColor: profileTempUnit === u ? '#F0FDF4' : '#FFFFFF', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                    Temp {u}
                  </button>
                ))}
              </div>
              {profileSavedMsg && <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{profileSavedMsg}</div>}
              <button
                onClick={() => setProfileSavedMsg('User profile saved.')}
                style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
              >
                Save Profile & Preferences
              </button>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', cursor: 'pointer' }} onClick={() => setShowWalkthrough((v) => !v)}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A', minWidth: 0, flex: '1 1 160px' }}>On-Site Walkthrough (New Staff Guide)</span>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803D', flexShrink: 0 }}>{showWalkthrough ? 'Hide' : 'Open'}</span>
              </div>
              {showWalkthrough && (
                <div style={{ marginTop: '8px', fontSize: '11px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <div>• Tank Check: Ensure Nutrient A, Nutrient B, and pH Down jugs have liquid before switching Mode to Auto.</div>
                  <div>• Probes: Place black EC + glass pH probes in flowing water (not sitting dry on the floor).</div>
                  <div>• Daily Walk: Open Farms {'->'} pick Zone {'->'} green verdicts mean balanced feeding; amber alarms pause dosing safely.</div>
                </div>
              )}
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', cursor: 'pointer' }} onClick={() => setShowRecipeManual((v) => !v)}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#15803D', minWidth: 0, flex: '1 1 160px' }}>Recipe Manual (All Crop Libraries)</span>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803D', flexShrink: 0 }}>{showRecipeManual ? 'Hide' : 'Open'}</span>
              </div>
              {showRecipeManual && (
                <div style={{ marginTop: '8px', fontSize: '11px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div>• Tomatoes (Bloom): EC 2.4 · pH 5.8 · VPD 1.15</div>
                  <div>• Peppers & Cucumbers: EC 2.3 · pH 5.8 · VPD 1.10</div>
                  <div>• Strawberries (Peak): EC 1.8 · pH 5.7 · VPD 1.05</div>
                  <div>• Butter Lettuce (Veg): EC 1.5 · pH 5.8 · VPD 0.85</div>
                </div>
              )}
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#111827' }}>
                  Account Role: {userRole.toUpperCase()}
                </span>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', fontSize: '11px', fontWeight: 700, color: '#334155', cursor: 'pointer' }}
                  >
                    Sign Out
                  </button>
                )}
              </div>
              {sessionEmail && <div style={{ fontSize: '11px', color: '#64748B', fontFamily: 'monospace' }}>{sessionEmail}</div>}
              <div style={{ fontSize: '11px', color: '#334155' }}>
                Plan: <strong>{gatewayTelemetry?.license?.plan_tier || 'Commercial Pro'}</strong> ({gatewayTelemetry?.license?.contract_status || 'ACTIVE'}) · Software v{gatewayTelemetry?.license?.approved_version || '1.0.0'}
              </div>
            </div>

            {isSuperAdmin && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }} onClick={() => setShowTechLink((v) => !v)}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <ShieldCheck size={14} /> Superadmin · IntelliLink & Test Tools
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{showTechLink ? 'Hide' : 'Show'}</span>
                </div>
                {showTechLink && (
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div>
                      Route: <strong>{routeMode}</strong> · Status: <strong>{connectionStatus}</strong>
                      {activeHttpBase ? ` · ${activeHttpBase}` : ''}
                    </div>
                    {gatewayTelemetry && (
                      <div style={{ fontFamily: 'monospace', fontSize: '10.5px', color: '#0F172A' }}>
                        {gatewayTelemetry.gatewayId} · CPU {gatewayTelemetry.cpuTempC ?? '--'}°C · SCADA ({gatewayTelemetry.scadaClients}) · Mobile ({gatewayTelemetry.mobileClients})
                      </div>
                    )}
                    {onToggleTestTelemetry && routeMode !== 'DEMO' && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextOn = !gatewayTelemetry?.testGeneratorEnabled;
                            const res = await onToggleTestTelemetry({ enabled: nextOn });
                            setPhoneTestMsg(res.ok ? `Test Readings ${nextOn ? 'ON' : 'OFF'} (${res.testRowCount ?? 0} rows)` : (res.error || 'Failed'));
                          }}
                          style={{ flex: 1, padding: '6px 8px', borderRadius: '7px', border: 'none', backgroundColor: gatewayTelemetry?.testGeneratorEnabled ? '#B45309' : '#15803D', color: '#FFFFFF', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                        >
                          {gatewayTelemetry?.testGeneratorEnabled ? 'Test Readings: OFF' : 'Test Readings: ON'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await onToggleTestTelemetry({ clearTestData: true });
                            setPhoneTestMsg(res.ok ? 'Cleared test SQLite rows.' : (res.error || 'Failed'));
                          }}
                          style={{ padding: '6px 9px', borderRadius: '7px', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', color: '#DC2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Clear
                        </button>
                      </div>
                    )}
                    {onPingGateway && routeMode !== 'DEMO' && (
                      <button
                        type="button"
                        onClick={() => onPingGateway()}
                        style={{ padding: '6px 10px', borderRadius: '7px', border: '1px solid #15803D', backgroundColor: '#F0FDF4', color: '#15803D', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Ping Pi Gateway Now
                      </button>
                    )}
                    {onScanWifi && onConfigureWifi && routeMode === 'DIRECT_LAN' && (
                      <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 800, fontSize: '10.5px' }}>On-Site Pi Wi-Fi Setup</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await onScanWifi();
                              if (r.ok) setPhoneWifiNets(r.networks);
                              setPhoneTestMsg(r.ok ? `Found ${r.networks.length} Wi-Fi network(s)` : (r.error || 'Scan error'));
                            }}
                            style={{ fontSize: '10px', padding: '3px 7px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', cursor: 'pointer' }}
                          >
                            Scan Wi-Fi
                          </button>
                        </div>
                        {phoneWifiNets.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {phoneWifiNets.map((n) => (
                              <button key={n.ssid} type="button" onClick={() => setPhoneWifiSsid(n.ssid)} style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', backgroundColor: phoneWifiSsid === n.ssid ? '#DCFCE7' : '#FFFFFF', cursor: 'pointer' }}>
                                {n.ssid}
                              </button>
                            ))}
                          </div>
                        )}
                        <input type="text" value={phoneWifiSsid} onChange={(e) => setPhoneWifiSsid(e.target.value)} placeholder="2.4 GHz Wi-Fi SSID" style={{ padding: '6px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '11px' }} />
                        <input type="password" value={phoneWifiPass} onChange={(e) => setPhoneWifiPass(e.target.value)} placeholder="Wi-Fi Password" style={{ padding: '6px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '11px' }} />
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await onConfigureWifi(phoneWifiSsid, phoneWifiPass);
                            setPhoneTestMsg(r.ok ? (r.message || 'Saved Wi-Fi') : (r.error || 'Failed'));
                          }}
                          style={{ padding: '6px', borderRadius: '6px', border: 'none', backgroundColor: '#0F172A', color: '#FFFFFF', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Save Pi Wi-Fi
                        </button>
                      </div>
                    )}
                    {onUpdateLicense && routeMode !== 'DEMO' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await onUpdateLicense({ contract_status: 'UPGRADE_READY', approved_version: '1.1.0' });
                          setPhoneTestMsg(r.ok ? 'Approved v1.1.0 upgrade on gateway.' : (r.error || 'Failed'));
                        }}
                        style={{ padding: '6px 10px', borderRadius: '7px', border: '1px solid #0284C7', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Approve Software Upgrade (v1.1.0)
                      </button>
                    )}
                    {phoneTestMsg && <div style={{ color: '#15803D', fontWeight: 700 }}>{phoneTestMsg}</div>}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= ADD FARM / PLACE ================= */}
        {activeScreen === 'add_farm' && (
          <form onSubmit={handleCreateFarm} style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#111827', margin: 0 }}>Add Farm / Place</h3>
              <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: '#DCFCE7', color: '#15803D', padding: '2px 8px', borderRadius: '4px' }}>NEW FARM</span>
            </div>
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {addFarmError && <div style={{ color: '#DC2626', fontSize: '11.5px', fontWeight: 700 }}>{addFarmError}</div>}
              <input type="text" placeholder="Farm / Place Name" value={newFarmName} onChange={(e) => setNewFarmName(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <input type="text" placeholder="Place / Location" value={newFarmLocation} onChange={(e) => setNewFarmLocation(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <input type="text" placeholder="First Facility Name" value={newFarmFacilityName} onChange={(e) => setNewFarmFacilityName(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <button type="submit" style={{ padding: '11px', borderRadius: '10px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>Create Farm Estate</button>
            </div>
          </form>
        )}
      </div>

      {showAddFacForm && activeScreen === 'facilities' && (
        <div
          onClick={() => setShowAddFacForm(false)}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', zIndex: 60 }}
        >
          <form
            onSubmit={handleCreateFacility}
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #CBD5E1', padding: '16px', width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: 800, color: '#111827' }}>New Facility in {selectedFarm.name}</span>
              <button type="button" onClick={() => setShowAddFacForm(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Facility Name *</div>
            <input type="text" placeholder="e.g. Venlo Bay 03 · Nursery Expansion" value={newFacName} onChange={(e) => setNewFacName(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
            <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Facility Type</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {(['greenhouse', 'polyhouse', 'beds', 'silos'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewFacType(t)}
                  style={{
                    padding: '5px 9px',
                    borderRadius: '7px',
                    border: `1px solid ${newFacType === t ? '#15803D' : '#CBD5E1'}`,
                    backgroundColor: newFacType === t ? '#F0FDF4' : '#FFFFFF',
                    color: newFacType === t ? '#15803D' : '#374151',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {getStructureTypeLabel(t).split(' ')[0]}
                </button>
              ))}
            </div>
            <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151' }}>Zone</div>
            <input type="text" placeholder="e.g. Zone 03 · North Wing" value={newFacZone} onChange={(e) => setNewFacZone(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
            <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
              <button type="button" onClick={() => setShowAddFacForm(false)} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', backgroundColor: '#FFFFFF', color: '#374151', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" style={{ flex: 1, padding: '8px', borderRadius: '8px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Save Facility</button>
            </div>
          </form>
        </div>
      )}

      {showDeviceLinkSheet && activeScreen === 'controllers' && selectedFacility && (
        <div
          onClick={() => setShowDeviceLinkSheet(false)}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', zIndex: 60 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #CBD5E1', padding: '16px', width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: 800, color: '#111827' }}>Device Link Actions</span>
              <button type="button" onClick={() => setShowDeviceLinkSheet(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: '11px', color: '#6B7280' }}>{selectedFarm.name} › {selectedFacility.name}</div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setShowDeviceLinkSheet(false);
                  setGwPairError(null);
                  setShowPairGwModal(true);
                }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', borderRadius: '10px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
              >
                <Wifi size={14} /> Pair New IntelliLink (QR / IP)
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowDeviceLinkSheet(false);
                navigateTo('link_controller');
              }}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', borderRadius: '10px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
            >
              <Cpu size={14} /> Link Controller (IntelliDose / Climate)
            </button>
          </div>
        </div>
      )}

      {showPairGwModal && selectedFacility && (() => {
        const TEST_PI_IP = '10.60.23.237';
        const verifyAndPairGateway = async (rawSource: string) => {
          const raw = rawSource.trim();
          if (!raw) {
            setGwPairError('Enter a Pi IP or AG-GW QR string.');
            return;
          }
          if (raw.toUpperCase().startsWith('AG-QR|')) {
            setGwPairError('That is a Controller sticker (AG-QR). Enter an IntelliLink Pi IP or AG-GW QR.');
            return;
          }
          const idMatch = /(?:^|\|)id=([^|]+)/i.exec(raw);
          const lanMatch = /(?:^|\|)lan=([^|]+)/i.exec(raw);
          const rawTarget = (lanMatch?.[1] || raw).trim().replace(/\/+$/, '');
          const httpBase = /^https?:\/\//i.test(rawTarget)
            ? rawTarget
            : rawTarget.includes(':')
              ? `http://${rawTarget}`
              : `http://${rawTarget}:8080`;
          const gwId =
            idMatch?.[1]?.trim() ||
            (raw.includes('.') ? `intellilink-${raw.replace(/[^A-Za-z0-9]/g, '').slice(-6)}` : raw);
          const ip = httpBase.replace(/^https?:\/\//i, '').replace(/:\d+.*$/, '');

          setGwPairLoading(true);
          setGwPairError(null);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1600);
          try {
            const res = await fetch(`${httpBase}/api/status`, { signal: controller.signal });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            const data = (await res.json()) as { gateway_id?: string; relay_mode?: boolean; pi_relay_online?: boolean };
            if (data.relay_mode && data.pi_relay_online === false) {
              setGwPairError(`Connection failed: Relay at ${httpBase} reports Pi is offline.`);
              return;
            }
            const resolvedGwId = data.gateway_id || gwId;
            setGateways((prev) => {
              const idx = prev.findIndex((g) => g.id.toLowerCase() === resolvedGwId.toLowerCase());
              if (idx >= 0) {
                return prev.map((g, i) =>
                  i === idx
                    ? { ...g, ip: ip || g.ip, online: true, facilityIds: Array.from(new Set([...(g.facilityIds || []), selectedFacility.id])) }
                    : g
                );
              }
              return [
                ...prev,
                {
                  id: resolvedGwId,
                  name: `IntelliLink ${resolvedGwId}`,
                  farmId: selectedFarm.id,
                  ip: ip || '10.60.23.237',
                  facilityIds: [selectedFacility.id],
                  online: true,
                },
              ];
            });
            setGatewayLogs((prev) => [
              { id: `gl-${Date.now()}`, pi: resolvedGwId, ts: new Date().toTimeString().slice(0, 8), level: 'OK', msg: `Connected live to ${httpBase}` },
              ...prev,
            ]);
            setLinkPiId(resolvedGwId);
            setGwPairInput('');
            setShowPairGwModal(false);
          } catch {
            const httpsBlocked = typeof window !== 'undefined' && window.location?.protocol === 'https:' && httpBase.startsWith('http://');
            setGwPairError(
              httpsBlocked
                ? `Connection failed: Pi unreachable at ${httpBase} (HTTPS browser blocks local http:// LAN fetches — test on Android APK or localhost).`
                : `Connection failed: Pi unreachable at ${httpBase}. Verify Pi power, IP, and Wi-Fi.`
            );
          } finally {
            clearTimeout(timer);
            setGwPairLoading(false);
          }
        };

        return (
        <div
          onClick={() => { if (!gwPairLoading) setShowPairGwModal(false); }}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', zIndex: 62 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #CBD5E1', padding: '16px', width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '14px', fontWeight: 800, color: '#111827' }}>Pair IntelliLink Gateway</span>
              <button type="button" onClick={() => setShowPairGwModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={16} />
              </button>
            </div>
            <input
              type="text"
              value={gwPairInput}
              onChange={(e) => setGwPairInput(e.target.value)}
              placeholder="e.g. 10.60.23.237 or AG-GW|id=intellilink-qcil0321061|..."
              style={{ padding: '8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '11.5px', fontFamily: 'monospace' }}
            />
            {gwPairError && (
              <div style={{ backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '8px', padding: '8px', fontSize: '11px', fontWeight: 700, color: '#B91C1C' }}>
                {gwPairError}
              </div>
            )}
            <button
              type="button"
              disabled={gwPairLoading}
              onClick={() => { void verifyAndPairGateway(gwPairInput); }}
              style={{ padding: '10px', borderRadius: '10px', backgroundColor: gwPairLoading ? '#475569' : '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
            >
              {gwPairLoading ? 'Connecting to Pi IP...' : 'Apply QR / Connect'}
            </button>
            <button
              type="button"
              disabled={gwPairLoading}
              onClick={() => {
                setGwPairInput(TEST_PI_IP);
                setGwPairError(null);
              }}
              style={{ padding: '9px', borderRadius: '10px', backgroundColor: '#F0FDF4', color: '#15803D', border: '1px solid #15803D', fontWeight: 800, fontSize: '11.5px', cursor: 'pointer' }}
            >
              Fill Test Pi IP (10.60.23.237)
            </button>
          </div>
        </div>
        );
      })()}

      {showFilterModal && ['trends', 'yield', 'alarms'].includes(activeScreen) && (
        <div
          onClick={() => setShowFilterModal(false)}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', zIndex: 55 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #CBD5E1', padding: '14px', width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827' }}>Filter {SCREEN_LABELS[activeScreen]}</span>

            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151', marginBottom: '4px' }}>Farm</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {activeScreen === 'alarms' && (
                  <button onClick={() => setAlarmFarmId('ALL')} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${alarmFarmId === 'ALL' ? '#15803D' : '#CBD5E1'}`, backgroundColor: alarmFarmId === 'ALL' ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>
                    All Farms
                  </button>
                )}
                {farms.map((f, idx) => {
                  const act = activeScreen === 'alarms' ? alarmFarmId === f.id : selectedFarm.id === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => {
                        if (activeScreen === 'alarms') setAlarmFarmId(f.id);
                        else {
                          setSelectedFarmId(f.id);
                          onActiveFarmIndexChange?.(idx);
                          if (activeScreen === 'yield') setYieldCropFilter('ALL');
                        }
                      }}
                      style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${act ? '#15803D' : '#CBD5E1'}`, backgroundColor: act ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {f.name.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            {activeScreen === 'yield' && (
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151', marginBottom: '4px' }}>Product / Crop</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  <button onClick={() => setYieldCropFilter('ALL')} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${yieldCropFilter === 'ALL' ? '#15803D' : '#CBD5E1'}`, backgroundColor: yieldCropFilter === 'ALL' ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>
                    All Crops
                  </button>
                  {Array.from(
                    new Set([
                      ...selectedFarm.structures
                        .filter((s) => isGrowStructureType(s.type))
                        .flatMap((s) => [
                          s.crop,
                          ...(s.crops || []),
                          ...ensureControllers(s).flatMap((c) => [c.crop, ...(c.crops || [])]),
                        ])
                        .filter((c): c is string => Boolean(c && c.trim())),
                      ...yieldBatches.filter((b) => b.farmId === selectedFarm.id).map((b) => b.crop),
                    ])
                  ).map((c) => (
                    <button key={c} onClick={() => setYieldCropFilter(c)} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${yieldCropFilter === c ? '#15803D' : '#CBD5E1'}`, backgroundColor: yieldCropFilter === c ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#374151', marginBottom: '4px' }}>Time Window</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {STANDARD_TIME_FILTERS.map((opt) => {
                  const act = (activeScreen === 'trends' ? trendsTimeframe : activeScreen === 'yield' ? yieldPeriod : alarmTimeframe) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => {
                        if (activeScreen === 'trends') setTrendsTimeframe(opt.id);
                        else if (activeScreen === 'yield') setYieldPeriod(opt.id);
                        else setAlarmTimeframe(opt.id);
                      }}
                      style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${act ? '#15803D' : '#CBD5E1'}`, backgroundColor: act ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button onClick={() => setShowFilterModal(false)} style={{ padding: '9px', borderRadius: '8px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>
              Apply Filter
            </button>
          </div>
        </div>
      )}

      {/* Invisible Draggable Vertical Floating Container (Max 2 Buttons · Default Bottom-Right) */}
      {(isDeepScreen || ['farms', 'facilities', 'controllers', 'yield_crop', 'trends', 'yield', 'alarms'].includes(activeScreen)) && (
        <div
          data-testid="scada-floating-dock"
          onPointerDown={(e) => {
            e.stopPropagation();
            suppressDockClickRef.current = false;
            dockDragRef.current = { startX: e.clientX, startY: e.clientY, startRight: dockPos.right, startBottom: dockPos.bottom, moved: false };
          }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            right: `${dockPos.right}px`,
            bottom: `${dockPos.bottom}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
            backgroundColor: 'transparent',
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            zIndex: 45,
          }}
        >
          {isDeepScreen && (
            <button
              type="button"
              onClick={() => { if (!suppressDockClickRef.current) goBack(); }}
              aria-label={`Back to ${prevScreenLabel}`}
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '26px',
                backgroundColor: '#0F172A',
                border: '1px solid #334155',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.28)',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={22} color="#34D399" />
            </button>
          )}
          {!isDeepScreen && ['trends', 'yield', 'alarms'].includes(activeScreen) && (
            <button
              type="button"
              onClick={() => { if (!suppressDockClickRef.current) setShowFilterModal((v) => !v); }}
              aria-label="Filter view"
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '26px',
                backgroundColor: showFilterModal ? '#065F46' : '#0F172A',
                border: `1px solid ${showFilterModal ? '#34D399' : '#334155'}`,
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.28)',
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={21} color="#FFFFFF" />
            </button>
          )}
          {['farms', 'facilities', 'controllers', 'yield_crop'].includes(activeScreen) && (() => {
            const isOpen =
              (activeScreen === 'facilities' && showAddFacForm) ||
              (activeScreen === 'controllers' && showDeviceLinkSheet) ||
              (activeScreen === 'yield_crop' && showYieldCalc);
            const label =
              activeScreen === 'farms'
                ? 'Add Farm / Place'
                : activeScreen === 'facilities'
                  ? isOpen
                    ? 'Close Add Facility Form'
                    : 'Add Facility'
                  : activeScreen === 'controllers'
                    ? 'Device Link Actions'
                    : isOpen
                      ? 'Close Yield Form'
                      : 'Create Yield Record';
            const handleAddClick = () => {
              if (suppressDockClickRef.current) return;
              if (activeScreen === 'farms') {
                navigateTo('add_farm');
              } else if (activeScreen === 'facilities') {
                setShowAddFacForm((v) => !v);
              } else if (activeScreen === 'controllers') {
                setShowDeviceLinkSheet((v) => !v);
              } else if (activeScreen === 'yield_crop') {
                setShowYieldCalc((v) => {
                  const next = !v;
                  if (next) bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                  return next;
                });
              }
            };
            return (
              <button
                type="button"
                onClick={handleAddClick}
                aria-label={label}
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '26px',
                  backgroundColor: isOpen ? '#475569' : '#15803D',
                  border: `1px solid ${isOpen ? '#64748B' : '#166534'}`,
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.28)',
                  cursor: 'pointer',
                }}
              >
                {isOpen ? <X size={22} color="#FFFFFF" /> : activeScreen === 'controllers' ? <QrCode size={21} color="#FFFFFF" /> : <Plus size={23} color="#FFFFFF" />}
              </button>
            );
          })()}
        </div>
      )}

      {/* Bottom 5-Tab Bar */}
      <div style={{
        height: '54px',
        backgroundColor: '#FFFFFF',
        borderTop: '1px solid #E5E7EB',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-around',
        padding: '0 8px',
        fontSize: '10px',
        color: '#6B7280',
      }}>
        {[
          { id: 'trends', label: 'Trends', icon: <Activity size={17} />, match: ['trends'] },
          { id: 'yield', label: 'Yield', icon: <TrendingUp size={17} />, match: ['yield', 'yield_crop'] },
          {
            id: 'farms',
            label: 'Farms',
            icon: <Layers size={17} />,
            match: ['farms', 'facilities', 'controllers', 'controller_detail', 'add_farm', 'link_controller'],
          },
          { id: 'alarms', label: `Alarms (${active_alarms.length + unconfiguredSerials.length})`, icon: <Bell size={17} />, match: ['alarms'] },
          { id: 'profile', label: 'Profile', icon: <User size={17} />, match: ['profile'] },
        ].map((tab) => {
          const isAct = tab.match.includes(activeScreen);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchRootTab(tab.id as MobileScreen)}
              style={{
                background: 'none',
                border: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '3px',
                cursor: 'pointer',
                color: isAct ? '#15803D' : '#6B7280',
                fontWeight: isAct ? 700 : 500,
                flex: 1,
                textAlign: 'center',
                fontSize: '10px',
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {pendingPulse && (
        <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px', zIndex: 60 }}>
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', padding: '16px', width: '100%', border: '1px solid #CBD5E1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', fontWeight: 800, fontSize: '14px', color: '#111827' }}>
              <ShieldCheck size={18} color="#15803D" />
              Confirm Bounded Pump Pulse
            </div>
            <div style={{ fontSize: '12px', color: '#4B5563', marginBottom: '12px' }}>
              Pulse <strong>{pendingPulse.label}</strong> on <strong>{selectedController?.serial}</strong> for <strong>{pendingPulse.durationSec}s</strong>?
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => setPendingPulse(null)} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', backgroundColor: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Cancel</button>
              <button onClick={confirmPulse} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Confirm Pulse</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ height: '18px', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '110px', height: '4px', borderRadius: '999px', backgroundColor: '#1F2937' }} />
      </div>
    </div>
  );

  if (isStandaloneMobile) {
    return (
      <div style={{ width: '100%', height: '100vh', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column' }}>
        {phoneContent}
      </div>
    );
  }

  return (
    <div style={{
      padding: '24px 16px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      minHeight: 'calc(100vh - 60px)',
      backgroundColor: '#0F172A',
      background: 'radial-gradient(circle at 50% 20%, #1E293B 0%, #0F172A 100%)',
      overflowX: 'hidden',
      width: '100%',
      boxSizing: 'border-box',
    }}>
      <div style={{
        maxWidth: '740px',
        width: '100%',
        backgroundColor: '#1E293B',
        border: '1px solid #334155',
        borderRadius: '12px',
        padding: '12px 18px',
        marginBottom: '24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Smartphone size={15} color="#76b82a" />
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#F8FAFC' }}>Phone Simulator</span>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          {(['compact', 'standard', 'promax'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setSelectedPreset(p)}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                border: selectedPreset === p ? '1px solid #76b82a' : '1px solid #475569',
                backgroundColor: selectedPreset === p ? '#15803D' : '#0F172A',
                color: selectedPreset === p ? '#FFFFFF' : '#94A3B8',
              }}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '11px', color: '#94A3B8' }}>Scale:</span>
          <input type="range" min="70" max="105" value={zoomScale} onChange={(e) => setZoomScale(Number(e.target.value))} style={{ width: '90px', accentColor: '#76b82a', cursor: 'pointer' }} />
          <span style={{ fontSize: '11px', color: '#F8FAFC', fontFamily: 'monospace', width: '32px' }}>{zoomScale}%</span>
          <button onClick={() => { setZoomScale(95); setSelectedPreset('standard'); }} style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer' }}>
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      <div style={{ width: '100%', maxWidth: '100%', display: 'flex', justifyContent: 'center', overflow: 'hidden', paddingBottom: '40px' }}>
        <div style={{ zoom: zoomScale / 100, display: 'flex', justifyContent: 'center', maxWidth: '100%' }}>
          {phoneContent}
        </div>
      </div>
    </div>
  );
};
