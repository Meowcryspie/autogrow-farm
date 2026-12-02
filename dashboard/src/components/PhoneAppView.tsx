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
  GripVertical,
} from 'lucide-react';
import type { ActuatorState, AlarmEvent, ZoneSetpoint } from '@autogrow/shared';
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

const WebFarmDesignLogo: React.FC<{ structures: TileStructure[]; unconfiguredSerials: Set<string> }> = ({
  structures,
  unconfiguredSerials,
}) => {
  const w = 320;
  const h = 126;
  const items = structures.map((s, idx) => ({
    id: s.id,
    type: s.type,
    x: s.tileX ?? (idx % 3) * 5 + 1,
    y: s.tileY ?? Math.floor(idx / 3) * 4 + 1,
    wt: s.wTiles ?? 4,
    ht: s.hTiles ?? 3,
    attn: ensureControllers(s).some((c) => c.status === 'ATTENTION' || unconfiguredSerials.has(c.serial)),
  }));
  const minX = items.length > 0 ? Math.min(...items.map((n) => n.x)) : 0;
  const minY = items.length > 0 ? Math.min(...items.map((n) => n.y)) : 0;
  const maxX = items.length > 0 ? Math.max(...items.map((n) => n.x + n.wt)) : 12;
  const maxY = items.length > 0 ? Math.max(...items.map((n) => n.y + n.ht)) : 8;
  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  const scale = Math.min((w - 32) / spanX, (h - 24) / spanY);
  const ox = (w - spanX * scale) / 2;
  const oy = (h - spanY * scale) / 2;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '100%', display: 'block' }} preserveAspectRatio="xMidYMid meet">
      <rect x="0" y="0" width={w} height={h} fill="#0F172A" />
      {[0.25, 0.5, 0.75].map((r) => (
        <line key={`gx-${r}`} x1={w * r} y1="0" x2={w * r} y2={h} stroke="#1E293B" strokeWidth="0.8" />
      ))}
      {[0.33, 0.66].map((r) => (
        <line key={`gy-${r}`} x1="0" y1={h * r} x2={w} y2={h * r} stroke="#1E293B" strokeWidth="0.8" />
      ))}
      {items.map((it) => {
        const rx = ox + (it.x - minX) * scale;
        const ry = oy + (it.y - minY) * scale;
        const rw = Math.max(12, it.wt * scale - 2);
        const rh = Math.max(10, it.ht * scale - 2);
        const stroke = it.attn ? '#F59E0B' : '#34D399';
        if (it.type === 'silos' || it.type === 'water_tank') {
          const rTank = Math.min(rw / 4.4, rh / 2.3);
          return (
            <g key={it.id}>
              <rect x={rx} y={ry} width={rw} height={rh} rx="4" fill="#1E293B" stroke={it.attn ? '#F59E0B' : '#38BDF8'} strokeWidth="1.1" />
              <circle cx={rx + rw * 0.33} cy={ry + rh / 2} r={rTank} fill="#0EA5E9" stroke="#BAE6FD" strokeWidth="0.9" />
              <circle cx={rx + rw * 0.68} cy={ry + rh / 2} r={rTank} fill="#0284C7" stroke="#BAE6FD" strokeWidth="0.9" />
            </g>
          );
        }
        if (it.type === 'beds') {
          return (
            <g key={it.id}>
              <rect x={rx} y={ry} width={rw} height={rh} rx="3" fill="#143322" stroke={it.attn ? '#F59E0B' : '#4ADE80'} strokeWidth="1.1" />
              {[0.3, 0.5, 0.7].map((f) => <line key={f} x1={rx + 3} y1={ry + rh * f} x2={rx + rw - 3} y2={ry + rh * f} stroke="#4ADE80" strokeWidth="1.2" />)}
            </g>
          );
        }
        if (it.type === 'headhouse') {
          return <rect key={it.id} x={rx} y={ry} width={rw} height={rh} rx="3" fill="#334155" stroke={it.attn ? '#F59E0B' : '#94A3B8'} strokeWidth="1.1" />;
        }
        if (it.type === 'polyhouse') {
          return (
            <g key={it.id}>
              <rect x={rx} y={ry} width={rw} height={rh} rx="6" fill="#164E63" stroke={it.attn ? '#F59E0B' : '#38BDF8'} strokeWidth="1.1" />
              {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={rx + rw * f} y1={ry + 2} x2={rx + rw * f} y2={ry + rh - 2} stroke="#7DD3FC" strokeWidth="0.8" />)}
            </g>
          );
        }
        return (
          <g key={it.id}>
            <rect x={rx} y={ry} width={rw} height={rh} rx="3" fill="#14532D" stroke={stroke} strokeWidth="1.1" />
            <line x1={rx + 2} y1={ry + rh * 0.5} x2={rx + rw - 2} y2={ry + rh * 0.5} stroke="#A7F3D0" strokeWidth="1.1" />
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
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  onTriggerCommand: (actuatorId: string, durationSec: number) => Promise<boolean>;
  onAcknowledgeAlarm: (alarmId: string) => Promise<void>;
  isStandaloneMobile?: boolean;
}

type MobileScreen =
  | 'trends'
  | 'yield'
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
  actuators,
  active_alarms,
  setpoint,
  connectionStatus,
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
    farms: 'Farms',
    alarms: 'Alarms',
    profile: 'Profile',
    facilities: 'Facilities',
    controllers: 'Controllers',
    controller_detail: 'Controller',
    add_farm: 'New Farm',
    link_controller: 'Link Controller',
  };
  const FALLBACK_PARENTS: Partial<Record<MobileScreen, MobileScreen>> = {
    add_farm: 'farms',
    facilities: 'farms',
    controllers: 'facilities',
    link_controller: 'controllers',
    controller_detail: 'controllers',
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

  useEffect(() => {
    setShowAddFacForm(false);
    setShowYieldCalc(false);
    setShowDockQuickFilter(false);
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeScreen]);

  const [selectedPreset, setSelectedPreset] = useState<'compact' | 'standard' | 'promax'>('standard');
  const [zoomScale, setZoomScale] = useState<number>(95);

  // Farm CRUD & Rename
  const [newFarmName, setNewFarmName] = useState('');
  const [newFarmLocation, setNewFarmLocation] = useState('');
  const [newFarmCrop, setNewFarmCrop] = useState('');
  const [newFarmFacilityName, setNewFarmFacilityName] = useState('Venlo Bay 01 · Starter Glasshouse');
  const [addFarmError, setAddFarmError] = useState<string | null>(null);
  const [editingFarmId, setEditingFarmId] = useState<string | null>(null);
  const [draftFarmName, setDraftFarmName] = useState('');

  // Facility CRUD & Rename
  const [showAddFacForm, setShowAddFacForm] = useState(false);
  const [newFacName, setNewFacName] = useState('');
  const [newFacCrop, setNewFacCrop] = useState('');
  const [editingFacId, setEditingFacId] = useState<string | null>(null);
  const [draftFacName, setDraftFacName] = useState('');

  // Controller QR Link & Rename
  const [qrInput, setQrInput] = useState('');
  const [qrFeedback, setQrFeedback] = useState<string | null>(null);
  const [linkModel, setLinkModel] = useState<AttachedController['model']>('IntelliDose Hub');
  const [linkSerial, setLinkSerial] = useState('ID-7104-NZ');
  const [linkPiId, setLinkPiId] = useState('IL-PI-01');
  const [linkPort, setLinkPort] = useState('USB-1');

  // Gateways & Trends/Logs/Tasks/Alarms History
  const [gateways] = useState(() =>
    farms.map((f, i) => ({ id: `IL-PI-0${i + 1}`, name: `IntelliLink Gateway #0${i + 1}`, farmId: f.id, ip: `192.168.${10 + i * 10}.2` }))
  );
  const [trendsTimeframe, setTrendsTimeframe] = useState<'24H' | '7D'>('24H');
  const [expandedCtrlId, setExpandedCtrlId] = useState<string | null>(null);
  const [yieldCropFilter, setYieldCropFilter] = useState<string>('ALL');
  const [yieldPeriod, setYieldPeriod] = useState<'Month' | 'Quarter' | 'Year'>('Month');
  const [showRecipeManual, setShowRecipeManual] = useState(false);
  const [gatewayLogs, setGatewayLogs] = useState([
    { id: 'gl-1', pi: 'IL-PI-01', ts: '08:42', level: 'OK', msg: 'TLS heartbeat OK · polling serial channels' },
    { id: 'gl-2', pi: 'IL-PI-01', ts: '08:39', level: 'WARN', msg: 'Inline-1 threshold lockout triggered' },
  ]);
  const [siteTasks, setSiteTasks] = useState([
    { id: 'st-1', title: 'Calibrate Glass pH Electrode (4.0/7.0)', due: 'Due in 3 days', done: false },
    { id: 'st-2', title: 'Top up Nutrient Stock Tank A', due: 'Completed 07:30', done: true },
  ]);
  const [appliedRecipeMsg, setAppliedRecipeMsg] = useState<string | null>(null);
  const [alarmSubTab, setAlarmSubTab] = useState<'active' | 'history'>('active');
  const [alarmTimeframe, setAlarmTimeframe] = useState<'24H' | '7D'>('24H');
  const historicalAlarms = [
    { id: 'h-1', tf: '24H', sev: 'CRITICAL', res: 'LOCKOUT', ts: 'Today 07:42', reason: 'ID-4402-MY · EC 1.48 < 1.6 mS', dur: '14m' },
    { id: 'h-2', tf: '24H', sev: 'WARNING', res: 'AUTO-CLEARED', ts: 'Today 05:18', reason: 'AG-8841-NZ · pH 6.45 > 6.4', dur: '8m' },
    { id: 'h-3', tf: '7D', sev: 'CRITICAL', res: 'LOCKOUT', ts: '3d ago 14:11', reason: 'AG-8840-NZ · pH 7.00 > 6.4', dur: '35m' },
  ];

  // Yield Calculator & Harvest Batches CRUD
  const daysAgoIso = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().split('T')[0];
  };
  const [yieldBatches, setYieldBatches] = useState([
    { id: 'b-03', batchCode: '2026-B03-TOM', farmId: 'farm-cameron-01', date: daysAgoIso(10), crop: 'Vine Tomatoes (Campari F1)', totalKg: 15300, areaSqM: 250, yieldDensity: 61.2, gradeAPercent: 95.4 },
    { id: 'b-03b', batchCode: '2026-B02-TOM', farmId: 'farm-cameron-01', date: daysAgoIso(24), crop: 'Vine Tomatoes (Campari F1)', totalKg: 14450, areaSqM: 250, yieldDensity: 57.8, gradeAPercent: 93.8 },
    { id: 'b-06', batchCode: '2026-B06-PEP', farmId: 'farm-cameron-01', date: daysAgoIso(14), crop: 'Snack Peppers & Cucumbers', totalKg: 9720, areaSqM: 180, yieldDensity: 54.0, gradeAPercent: 94.6 },
    { id: 'b-04', batchCode: '2026-B04-STR', farmId: 'farm-genting-02', date: daysAgoIso(12), crop: 'Albion Everbearing Strawberries', totalKg: 8420, areaSqM: 200, yieldDensity: 42.1, gradeAPercent: 94.0 },
  ]);
  const [collapsedYieldGraphs, setCollapsedYieldGraphs] = useState<Record<string, boolean>>({});
  const [unconfiguredSerials, setUnconfiguredSerials] = useState<string[]>(['AG-8842-NZ']);
  const [fabSide, setFabSide] = useState<'right' | 'left'>('right');
  const [showDockQuickFilter, setShowDockQuickFilter] = useState(false);
  const [dockSideToast, setDockSideToast] = useState<string | null>(null);
  const dockHoldTimerRef = useRef<number | null>(null);
  const autoOpenConfigRef = useRef(false);
  const [showYieldCalc, setShowYieldCalc] = useState(false);
  const [yCrop, setYCrop] = useState('Crisphead Lettuce');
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

  const rawEC =
    connectionStatus === 'CONNECTED' && metrics.ec !== undefined
      ? metrics.ec
      : selectedFacility?.metrics.ec ?? 1.82;
  const livePH =
    connectionStatus === 'CONNECTED' && metrics.ph !== undefined
      ? metrics.ph.toFixed(2)
      : (selectedFacility?.metrics.ph ?? 5.85).toFixed(2);
  const liveTemp = metrics.temp_air !== undefined ? metrics.temp_air.toFixed(1) : '22.4';
  const liveWaterTemp =
    connectionStatus === 'CONNECTED' && metrics.temp_water !== undefined
      ? metrics.temp_water.toFixed(1)
      : (selectedFacility?.metrics.waterTemp ?? 21.0).toFixed(1);
  const liveVPD =
    connectionStatus === 'CONNECTED' && metrics.vpd !== undefined
      ? metrics.vpd.toFixed(2)
      : (selectedFacility?.metrics.vpd ?? 1.15).toFixed(2);
  const liveCO2 = metrics.co2 !== undefined ? Math.round(metrics.co2) : 780;
  const liveVWC =
    connectionStatus === 'CONNECTED' && metrics.vwc !== undefined
      ? metrics.vwc.toFixed(1)
      : (selectedFacility?.metrics.vwc ?? 64.5).toFixed(1);
  const livePoreEC =
    metrics.rootzone_pore_ec !== undefined
      ? metrics.rootzone_pore_ec.toFixed(2)
      : (rawEC + 0.25).toFixed(2);

  const isThresholdLocked =
    alarmLimits.autoLockout &&
    (selectedController?.status === 'ATTENTION' ||
      (rawEC > 0 && (rawEC < alarmLimits.ecLow || rawEC > alarmLimits.ecHigh)) ||
      Number(livePH) < alarmLimits.phLow ||
      Number(livePH) > alarmLimits.phHigh);
  const isInterlockLocked = dosingMode === 'Off' || isThresholdLocked;

  const attentionCount = farms.reduce(
    (sum, f) =>
      sum +
      f.structures.filter((s) =>
        ensureControllers(s).some((c) => c.status === 'ATTENTION')
      ).length,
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
    }
    navigateTo('facilities');
  };

  const handleCreateFarm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFarmName.trim();
    const cleanLoc = newFarmLocation.trim();
    const cleanCrop = newFarmCrop.trim();
    if (cleanName.length < 3 || !cleanLoc || !cleanCrop) {
      setAddFarmError('Enter Farm Name, Location, and Primary Crop.');
      return;
    }
    const idSuffix = Date.now().toString().slice(-4);
    const createdStruct: TileStructure = {
      id: `fac-${idSuffix}`,
      name: newFarmFacilityName.trim() || 'Venlo Bay 01 · Starter Glasshouse',
      type: 'greenhouse',
      tileX: 1,
      tileY: 1,
      wTiles: 4,
      hTiles: 3,
      rotation: 0,
      zone: 'Zone 01',
      crop: cleanCrop,
      controller: {
        id: `ID-${idSuffix}-NZ`,
        model: 'IntelliDose Hub',
        serial: `ID-${idSuffix}-NZ`,
        firmware: 'v5.0-Rev3',
        wifiSSID: `${cleanName.split(' ')[0]}_SCADA`,
        rssi: -48,
        ipAddress: '192.168.50.21',
        status: 'ONLINE',
        doseCountHour: 18,
        doseCountTotal: 120,
      },
      metrics: { ec: 2.0, targetEc: 2.0, ph: 5.8, targetPh: 5.8, vpd: 1.05, vwc: 66.0, waterTemp: 20.4 },
      pumps: { pumpA: 'IDLE', pumpB: 'IDLE', acid: 'IDLE' },
    };

    const newFarm: FarmLocationData = {
      id: `farm-${idSuffix}`,
      name: cleanName,
      location: cleanLoc,
      tag: 'Commercial SCADA Estate',
      isActive: true,
      gridCols: 12,
      gridRows: 10,
      structures: [createdStruct],
      stats: {
        totalAreaSqM: 4800,
        activeControllers: 1,
        crop: cleanCrop,
        avgEc: '2.00 mS',
        status: 'ALL ONLINE',
      },
    };

    const nextFarms = [...farms, newFarm];
    setFarms(nextFarms);
    setSelectedFarmId(newFarm.id);
    onActiveFarmIndexChange?.(nextFarms.length - 1);
    setSelectedFacilityId(createdStruct.id);
    setSelectedControllerKey(createdStruct.controller.serial);
    setNewFarmName('');
    setNewFarmLocation('');
    setNewFarmCrop('');
    setAddFarmError(null);
    replaceCurrentScreen('facilities');
  };

  const handleCreateFacility = (e: React.FormEvent) => {
    e.preventDefault();
    if (newFacName.trim().length < 2) return;
    const idSuffix = Date.now().toString().slice(-4);
    const createdStruct: TileStructure = {
      id: `fac-${idSuffix}`,
      name: newFacName.trim(),
      type: 'greenhouse',
      tileX: 1,
      tileY: 1,
      wTiles: 4,
      hTiles: 3,
      rotation: 0,
      zone: 'New Bay',
      crop: newFacCrop.trim() || selectedFarm.stats.crop,
      controller: {
        id: `ID-${idSuffix}-MY`,
        model: 'IntelliDose Hub',
        serial: `ID-${idSuffix}-MY`,
        firmware: 'v5.0-Rev3',
        wifiSSID: 'Autogrow_Edge_WiFi',
        rssi: -50,
        ipAddress: '192.168.50.30',
        status: 'ONLINE',
        doseCountHour: 12,
        doseCountTotal: 60,
      },
      metrics: { ec: 1.9, targetEc: 1.9, ph: 5.8, targetPh: 5.8, vpd: 1.05, vwc: 65.0, waterTemp: 20.4 },
      pumps: { pumpA: 'IDLE', pumpB: 'IDLE', acid: 'IDLE' },
    };
    setFarms((prev) =>
      prev.map((f) =>
        f.id === selectedFarm.id ? { ...f, structures: [...f.structures, createdStruct] } : f
      )
    );
    setNewFacName('');
    setShowAddFacForm(false);
    setSelectedFacilityId(createdStruct.id);
    setSelectedControllerKey(createdStruct.controller.serial);
    navigateTo('controllers');
  };

  const handleLinkController = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacility) return;
    const cleanSerial = linkSerial.trim().toUpperCase();
    if (cleanSerial.length < 3) return;
    const newCtrlId = `${cleanSerial}-${Date.now().toString().slice(-3)}`;
    setFarms((prev) =>
      prev.map((farm) => {
        if (farm.id !== selectedFarm.id) return farm;
        const updatedStructures = farm.structures.map((struct) => {
          if (struct.id !== selectedFacility.id) return struct;
          const ctrls = ensureControllers(struct);
          const newCtrl: AttachedController = {
            id: newCtrlId,
            model: linkModel,
            serial: cleanSerial,
            firmware: 'v5.0-Rev3',
            wifiSSID: `${linkPiId} (${linkPort})`,
            rssi: -46,
            ipAddress: `192.168.10.${60 + ctrls.length}`,
            status: 'ONLINE',
            doseCountHour: 0,
            doseCountTotal: 0,
            sensors: [
              { id: `${newCtrlId}-s1`, name: 'EC Substrate Probe', type: 'ec', value: struct.metrics.ec || 2.0, unit: 'mS/cm', pin: 'AN-01', status: 'NORMAL' },
              { id: `${newCtrlId}-s2`, name: 'Glass pH Electrode', type: 'ph', value: struct.metrics.ph || 5.8, unit: 'pH', pin: 'AN-02', status: 'NORMAL' },
              { id: `${newCtrlId}-s3`, name: 'Air Temp & VPD Sensor', type: 'vpd', value: struct.metrics.vpd || 1.1, unit: 'kPa', pin: 'I2C-1', status: 'NORMAL' },
            ],
          };
          return { ...struct, controllers: [...ctrls, newCtrl] };
        });
        return { ...farm, structures: updatedStructures };
      })
    );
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
        {activeScreen === 'trends' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#111827', margin: 0 }}>Trends & Link Health</h3>
                <div style={{ fontSize: '11px', color: '#6B7280' }}>Farm-Specific EC · pH · VPD</div>
              </div>
              <div style={{ display: 'flex', backgroundColor: '#E5E7EB', borderRadius: '999px', padding: '3px' }}>
                {(['24H', '7D'] as const).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTrendsTimeframe(tf)}
                    style={{ padding: '4px 10px', borderRadius: '999px', border: 'none', backgroundColor: trendsTimeframe === tf ? '#0F172A' : 'transparent', color: trendsTimeframe === tf ? '#FFFFFF' : '#4B5563', fontSize: '10.5px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <select
              value={selectedFarm.id}
              onChange={(e) => {
                const idx = farms.findIndex((f) => f.id === e.target.value);
                setSelectedFarmId(e.target.value);
                if (idx >= 0) onActiveFarmIndexChange?.(idx);
              }}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '12px', fontWeight: 700, color: '#111827' }}
            >
              {farms.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>

            {[
              { title: 'Plant Food Strength (EC)', val: `${rawEC.toFixed(2)} mS/cm`, band: 'Healthy mix target: 1.4 – 2.6 mS', color: '#15803D', min: 1.4, max: 2.6, unit: 'mS', vals: trendsTimeframe === '24H' ? [rawEC - 0.14, rawEC - 0.08, rawEC - 0.02, rawEC + 0.06, rawEC + 0.03, rawEC - 0.04, rawEC] : [rawEC - 0.22, rawEC - 0.12, rawEC + 0.08, rawEC + 0.14, rawEC - 0.06, rawEC + 0.02, rawEC] },
              { title: 'Water Acidity Balance (pH)', val: `${livePH} pH`, band: 'Root absorption safe band: 5.5 – 6.2 pH', color: '#0284C7', min: 5.5, max: 6.2, unit: 'pH', vals: trendsTimeframe === '24H' ? [Number(livePH) - 0.1, Number(livePH) - 0.04, Number(livePH) + 0.05, Number(livePH) + 0.11, Number(livePH) + 0.04, Number(livePH) - 0.02, Number(livePH)] : [Number(livePH) - 0.16, Number(livePH) - 0.06, Number(livePH) + 0.14, 6.26, Number(livePH) - 0.05, Number(livePH) + 0.03, Number(livePH)] },
              { title: 'Leaf Drink Rate (VPD)', val: `${liveVPD} kPa`, band: 'Optimal transpiration pull: 0.8 – 1.2 kPa', color: '#D97706', min: 0.8, max: 1.2, unit: 'kPa', vals: trendsTimeframe === '24H' ? [Number(liveVPD) - 0.18, Number(liveVPD) - 0.06, Number(liveVPD) + 0.14, Number(liveVPD) + 0.2, Number(liveVPD) + 0.08, Number(liveVPD) - 0.03, Number(liveVPD)] : [Number(liveVPD) - 0.12, Number(liveVPD) + 0.08, 1.26, Number(liveVPD) - 0.05, Number(liveVPD) + 0.1, Number(liveVPD) + 0.02, Number(liveVPD)] },
            ].map((ch) => (
              <div key={ch.title} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '10px 12px', overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827' }}>{ch.title}</span>
                  <span style={{ fontSize: '13px', fontWeight: 900, color: ch.color }}>{ch.val}</span>
                </div>
                <div style={{ fontSize: '10px', color: '#6B7280', marginBottom: '2px' }}>{ch.band}</div>
                <WebTrendChart values={ch.vals} safeMin={ch.min} safeMax={ch.max} color={ch.color} unit={ch.unit} labels={trendsTimeframe === '24H' ? ['00:00', '08:00', '16:00', 'Now'] : ['7d', '5d', '2d', 'Today']} />
              </div>
            ))}

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Activity size={14} color="#15803D" /> IntelliLink Port Connections
              </div>
              <div style={{ fontSize: '10.5px', color: '#6B7280' }}>Attached devices by USB/Inline port (IP hidden inside Config)</div>
              {gateways.filter((g) => g.farmId === selectedFarm.id || gateways.length <= 1).map((gw) => {
                const farmObj = farms.find((f) => f.id === gw.farmId) || selectedFarm;
                return (
                  <div key={gw.id} style={{ border: '1px solid #E5E7EB', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '8px', fontSize: '11px' }}>
                    <div style={{ fontWeight: 800, color: '#111827' }}>{gw.name} ({gw.id})</div>
                    <div
                      onClick={() => {
                        if (farmObj?.structures[0]) {
                          setSelectedFarmId(farmObj.id);
                          setSelectedFacilityId(farmObj.structures[0].id);
                          navigateTo('controllers');
                        }
                      }}
                      style={{ color: '#15803D', fontWeight: 700, marginTop: '3px', paddingLeft: '8px', borderLeft: '2px solid #15803D', cursor: 'pointer' }}
                    >
                      └─ USB-1/2 ──▶ {farmObj.structures[0]?.controller.serial || 'Active'} ({farmObj.structures[0]?.name.split('·')[0].trim()}) · Inspect ›
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 2: YIELD CALCULATOR & LOG CRUD (GROUPED BY CROP) ================= */}
        {activeScreen === 'yield' && (() => {
          const farmYieldBatches = yieldBatches.filter((b) => b.farmId === selectedFarm.id);
          const cropOpts = Array.from(new Set([...selectedFarm.structures.filter((s) => s.metrics.ec > 0).map((s) => s.crop), ...farmYieldBatches.map((b) => b.crop)]));
          const periodCheck = (iso: string) => {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return true;
            const age = Math.max(0, (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
            if (yieldPeriod === 'Month') return age <= 35;
            if (yieldPeriod === 'Quarter') return age <= 95;
            return age <= 370;
          };
          const periodBatches = farmYieldBatches.filter((b) => periodCheck(b.date));
          const cropListRaw = yieldCropFilter === 'ALL'
            ? Array.from(new Set([...periodBatches.map((b) => b.crop), ...farmYieldBatches.map((b) => b.crop)]))
            : [yieldCropFilter];
          const cropList = cropListRaw.length > 0 ? cropListRaw : cropOpts.slice(0, 1);

          return (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#111827', margin: 0 }}>Farm Yield & Calculator</h3>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px', overflow: 'hidden' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
                <select value={selectedFarm.id} onChange={(e) => { setSelectedFarmId(e.target.value); setYieldCropFilter('ALL'); }} style={{ width: '100%', minWidth: 0, padding: '7px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '11.5px', fontWeight: 700, textOverflow: 'ellipsis' }}>
                  {farms.map((f) => <option key={f.id} value={f.id}>{f.name.split(' ')[0]}</option>)}
                </select>
                <select value={yieldCropFilter} onChange={(e) => setYieldCropFilter(e.target.value)} style={{ width: '100%', minWidth: 0, padding: '7px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '11.5px', fontWeight: 700, textOverflow: 'ellipsis' }}>
                  <option value="ALL">All Crops</option>
                  {cropOpts.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                {(['Month', 'Quarter', 'Year'] as const).map((p) => (
                  <button key={p} onClick={() => setYieldPeriod(p)} style={{ flex: 1, padding: '5px', borderRadius: '7px', border: `1px solid ${yieldPeriod === p ? '#15803D' : '#CBD5E1'}`, backgroundColor: yieldPeriod === p ? '#F0FDF4' : '#FFFFFF', color: yieldPeriod === p ? '#15803D' : '#475569', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>{p}</button>
                ))}
              </div>
            </div>

            {showYieldCalc && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input type="text" placeholder="Crop Name" value={yCrop} onChange={(e) => setYCrop(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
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
                    if (kg <= 0 || !yCrop.trim()) return;
                    setYieldBatches((prev) => [{
                      id: `b-${Date.now()}`,
                      batchCode: `2026-B0${prev.length + 1}`,
                      farmId: selectedFarm.id,
                      date: daysAgoIso(0),
                      crop: yCrop.trim(),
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
            )}

            {cropList.map((cropName) => {
              const items = periodBatches.filter((b) => b.crop.toLowerCase() === cropName.toLowerCase());
              const totalKgCrop = items.reduce((s, x) => s + x.totalKg, 0);
              const meanDens = items.length > 0 ? items.reduce((s, x) => s + x.yieldDensity, 0) / items.length : 38.0;
              const meanGradeA = items.length > 0 ? (items.reduce((s, x) => s + x.gradeAPercent, 0) / items.length).toFixed(1) : '0.0';
              const isCollapsed = Boolean(collapsedYieldGraphs[cropName]);
              const series = items.length >= 2 ? [...items].reverse().map((x) => x.yieldDensity) : [meanDens * 0.86, meanDens * 0.93, meanDens];
              const cLabels = items.length >= 2 ? [...items].reverse().map((x) => x.date.slice(5)) : (yieldPeriod === 'Month' ? ['W1', 'W2', 'Now'] : ['P1', 'P2', 'Now']);

              return (
                <div key={cropName} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <div style={{ minWidth: 0, flex: '1 1 130px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827' }}>{cropName}</div>
                      <div style={{ fontSize: '10.5px', color: '#6B7280' }}>{items.length} records ({yieldPeriod})</div>
                    </div>
                    <button
                      onClick={() => setCollapsedYieldGraphs((p) => ({ ...p, [cropName]: !p[cropName] }))}
                      style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10.5px', fontWeight: 700, color: '#15803D', cursor: 'pointer' }}
                    >
                      {isCollapsed ? 'Show Graph' : 'Hide Graph'}
                    </button>
                  </div>

                  {!isCollapsed && (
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
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }}>
                    <div style={{ backgroundColor: '#F8FAFC', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                      <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Total</div>
                      <div style={{ fontSize: '13px', fontWeight: 800 }}>{totalKgCrop >= 1000 ? `${(totalKgCrop / 1000).toFixed(1)}t` : `${totalKgCrop} kg`}</div>
                    </div>
                    <div style={{ backgroundColor: '#F8FAFC', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                      <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Density</div>
                      <div style={{ fontSize: '13px', fontWeight: 800 }}>{meanDens.toFixed(1)}</div>
                    </div>
                    <div style={{ backgroundColor: '#F8FAFC', padding: '6px', borderRadius: '8px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                      <div style={{ fontSize: '9.5px', color: '#6B7280' }}>Grade A</div>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#15803D' }}>{meanGradeA}%</div>
                    </div>
                  </div>

                  {items.map((item) => (
                    <div key={item.id} style={{ border: '1px solid #E5E7EB', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#111827' }}>{item.batchCode} · {item.date}</span>
                        <button onClick={() => setYieldBatches((prev) => prev.filter((b) => b.id !== item.id))} style={{ background: 'none', border: 'none', color: '#DC2626', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>Delete</button>
                      </div>
                      <div style={{ fontSize: '11px', color: '#4B5563' }}>{item.totalKg} kg ({item.areaSqM} m²) · {item.yieldDensity} kg/m² · <strong style={{ color: '#15803D' }}>{item.gradeAPercent}% Gr A</strong></div>
                    </div>
                  ))}
                </div>
              );
            })}

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#111827', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Sparkles size={14} color="#15803D" /> AI Crop Feeding Recipes
              </div>
              {appliedRecipeMsg && <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{appliedRecipeMsg}</div>}
              {[
                { crop: 'Vine Tomatoes · Bloom', ec: 2.4, ph: 5.8, vpd: 1.15 },
                { crop: 'Albion Strawberries · Peak', ec: 1.8, ph: 5.7, vpd: 1.05 },
              ].map((rec) => (
                <div key={rec.crop} style={{ border: '1px solid #E5E7EB', backgroundColor: '#F8FAFC', borderRadius: '8px', padding: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
          </div>
          );
        })()}

        {/* ================= TAB 3 (DEFAULT MAIN): MY FARMS + RENAME/DELETE ================= */}
        {activeScreen === 'farms' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                <h3 style={{ fontSize: '24px', fontWeight: 800, color: '#111827', margin: '0 0 2px 0', letterSpacing: '-0.02em' }}>
                  My farms
                </h3>
                <div style={{ fontSize: '11.5px', color: '#15803D', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#15803D', flexShrink: 0 }} />
                  IntelliLink Telemetry Active
                </div>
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
                <div style={{ backgroundColor: '#DCFCE7', color: '#15803D', fontSize: '11px', fontWeight: 700, padding: '4px 10px', borderRadius: '999px' }}>
                  {connectionStatus === 'CONNECTED' ? 'LIVE EDGE' : 'SAFE DEMO'}
                </div>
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
              const hasUnconfigured = farm.structures.some((st) => ensureControllers(st).some((c) => unconfSet.has(c.serial)));
              const hasAttn = farm.structures.some((st) => ensureControllers(st).some((c) => c.status === 'ATTENTION' || unconfSet.has(c.serial)));
              const isEd = editingFarmId === farm.id;
              return (
                <div key={farm.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid #E5E7EB', padding: '14px', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflow: 'hidden' }}>
                  {/* Unclickable fixed-size dynamic blueprint derived from Console Web design */}
                  <div style={{ width: '100%', height: '126px', borderRadius: '10px', overflow: 'hidden', border: '1px solid #1E293B', marginBottom: '8px', pointerEvents: 'none' }}>
                    <WebFarmDesignLogo structures={farm.structures} unconfiguredSerials={unconfSet} />
                  </div>
                  <div onClick={() => handleOpenFarm(farm.id, idx)} style={{ cursor: 'pointer' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: hasAttn ? '#FEF3C7' : '#DCFCE7', color: hasAttn ? '#B45309' : '#15803D', padding: '2px 8px', borderRadius: '4px' }}>
                          {hasAttn ? 'ATTENTION' : 'ALL ONLINE'}
                        </span>
                        {hasUnconfigured && <span style={{ fontSize: '10px', fontWeight: 700, color: '#B45309' }}>Alarm not set</span>}
                      </div>
                      <span style={{ fontSize: '11px', color: '#6B7280' }}>{farm.location}</span>
                    </div>
                    <h4 style={{ fontSize: '15.5px', fontWeight: 800, color: '#111827', margin: '0 0 2px 0' }}>{farm.name}</h4>
                    <div style={{ fontSize: '11px', color: '#6B7280', marginBottom: '6px' }}>{farm.stats.crop}</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '11.5px', color: '#4B5563', borderTop: '1px solid #F3F4F6', paddingTop: '8px' }}>
                    <span>{farm.structures.length} Facilities · {ctrlCount} Ctrl</span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        onClick={() => {
                          setEditingFarmId(isEd ? null : farm.id);
                          setDraftFarmName(farm.name);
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
                      <input type="text" value={draftFarmName} onChange={(e) => setDraftFarmName(e.target.value)} style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => {
                            if (draftFarmName.trim().length < 3) return;
                            setFarms((prev) => prev.map((f) => (f.id === farm.id ? { ...f, name: draftFarmName.trim() } : f)));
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
        {activeScreen === 'facilities' && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#111827', margin: 0, flex: '1 1 150px', minWidth: 0 }}>{selectedFarm.name}</h3>
                <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: '#DCFCE7', color: '#15803D', padding: '2px 8px', borderRadius: '4px', flexShrink: 0 }}>FACILITIES</span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#6B7280' }}>{selectedFarm.location} · {selectedFarm.structures.length} Facilities</div>
            </div>

            {showAddFacForm && (
              <form onSubmit={handleCreateFacility} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input type="text" placeholder="Facility Name (e.g. Venlo Bay 03)" value={newFacName} onChange={(e) => setNewFacName(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
                <input type="text" placeholder="Crop / Usage" value={newFacCrop} onChange={(e) => setNewFacCrop(e.target.value)} style={{ padding: '8px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12px' }} />
                <button type="submit" style={{ padding: '9px', borderRadius: '8px', backgroundColor: '#111827', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>Save Facility</button>
              </form>
            )}

            {selectedFarm.structures.map((struct) => {
              const ctrls = ensureControllers(struct);
              const isAlert = ctrls.some((c) => c.status === 'ATTENTION');
              const isUnconf = ctrls.some((c) => unconfiguredSerials.includes(c.serial));
              const isAttn = isAlert || isUnconf;
              const isEd = editingFacId === struct.id;
              return (
                <div key={struct.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px' }}>
                  <div
                    onClick={() => {
                      setSelectedFacilityId(struct.id);
                      setSelectedControllerKey(ctrls[0]?.id || ctrls[0]?.serial || '');
                      navigateTo('controllers');
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#111827', flex: 1, minWidth: 120 }}>{struct.name}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        {isAlert && <span style={{ fontSize: '9.5px', fontWeight: 800, backgroundColor: '#FEF3C7', color: '#B45309', padding: '2px 6px', borderRadius: '999px' }}>1 ALERT</span>}
                        {isUnconf && <span style={{ fontSize: '9.5px', fontWeight: 800, backgroundColor: '#FEF3C7', color: '#B45309', padding: '2px 6px', borderRadius: '999px' }}>ATTENTION · ALARM NOT SET</span>}
                        <span style={{ fontSize: '12px', fontWeight: 800, fontFamily: 'monospace', color: isAttn ? '#D97706' : '#15803D' }}>{struct.metrics.ec.toFixed(2)} mS</span>
                      </div>
                    </div>
                    <div style={{ fontSize: '11px', color: '#6B7280', marginBottom: '8px' }}>{getStructureTypeLabel(struct.type)} · {struct.crop}</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #F3F4F6', paddingTop: '6px' }}>
                    <button
                      onClick={() => {
                        setEditingFacId(isEd ? null : struct.id);
                        setDraftFacName(struct.name);
                      }}
                      style={{ padding: '2px 7px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {isEd ? 'Close' : 'Edit'}
                    </button>
                    <button
                      onClick={() => {
                        setSelectedFacilityId(struct.id);
                        setSelectedControllerKey(ctrls[0]?.id || ctrls[0]?.serial || '');
                        navigateTo('controllers');
                      }}
                      style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', padding: '2px 8px', borderRadius: '5px', cursor: 'pointer' }}
                    >
                      {ctrls.length} Ctrl ›
                    </button>
                  </div>
                  {isEd && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <input type="text" value={draftFacName} onChange={(e) => setDraftFacName(e.target.value)} style={{ padding: '7px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '12px' }} />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => {
                            if (draftFacName.trim().length < 2) return;
                            setFarms((prev) =>
                              prev.map((f) =>
                                f.id === selectedFarm.id
                                  ? { ...f, structures: f.structures.map((st) => (st.id === struct.id ? { ...st, name: draftFacName.trim() } : st)) }
                                  : f
                              )
                            );
                            setEditingFacId(null);
                          }}
                          style={{ flex: 1, padding: '7px', borderRadius: '6px', border: 'none', backgroundColor: '#15803D', color: '#FFFFFF', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Save Rename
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
        )}

        {/* ================= CONTROLLERS ================= */}
        {activeScreen === 'controllers' && selectedFacility && (
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#111827', margin: 0, flex: '1 1 140px', minWidth: 0 }}>Controllers</h3>
                <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: '#DCFCE7', color: '#15803D', padding: '2px 8px', borderRadius: '4px', flexShrink: 0 }}>CONTROLLERS</span>
              </div>
              <div style={{ fontSize: '11px', color: '#6B7280' }}>{selectedFarm.name} › {selectedFacility.name}</div>
            </div>

            {facilityControllers.length === 0 && (
              <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                <QrCode size={18} color="#15803D" />
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#111827' }}>Tap + below to Scan QR & Link Controller</div>
              </div>
            )}

            {facilityControllers.map((ctrl) => {
              const key = ctrl.id || ctrl.serial;
              const isUnconf = unconfiguredSerials.includes(ctrl.serial);
              const isAttn = ctrl.status === 'ATTENTION' || isUnconf;
              const sCount = ctrl.sensors?.length || 0;
              const isExp = expandedCtrlId === key;
              return (
                <div
                  key={key}
                  style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px' }}
                >
                  <div
                    onClick={() => setExpandedCtrlId(isExp ? null : key)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                      <span style={{ fontSize: '14px', fontWeight: 800, color: '#111827', minWidth: 0, flex: '1 1 130px' }}>{ctrl.model}</span>
                      <span style={{ fontSize: '10px', fontWeight: 800, backgroundColor: isAttn ? '#FEF3C7' : '#DCFCE7', color: isAttn ? '#B45309' : '#15803D', padding: '2px 7px', borderRadius: '4px' }}>{isAttn ? 'ATTENTION' : ctrl.status}</span>
                    </div>
                    <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#6B7280', marginBottom: '4px', wordBreak: 'break-word' }}>Serial: {ctrl.serial} · IntelliLink Port Bridged</div>
                    {isUnconf && <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#B45309', marginBottom: '4px' }}>Alarm not set · Open Controls to set alarm thresholds</div>}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', borderTop: '1px solid #F3F4F6', paddingTop: '6px' }}>
                    <span style={{ fontSize: '10.5px', fontFamily: 'monospace', color: '#4B5563' }}>USB Port · RSSI {ctrl.rssi} dBm</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedControllerKey(key);
                        navigateTo('controller_detail');
                      }}
                      style={{ backgroundColor: '#0F172A', color: '#34D399', border: 'none', fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', padding: '3px 8px', borderRadius: '5px', cursor: 'pointer' }}
                    >
                      Controls & {sCount} Probes ›
                    </button>
                  </div>

                  {isExp && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #E5E7EB', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ backgroundColor: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', padding: '8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                          <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#111827' }}>IntelliLink · IL-PI-01</span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            <button
                              onClick={() => setGatewayLogs((prev) => [{ id: `gl-${Date.now()}`, pi: 'IL-PI-01', ts: 'Now', level: 'OK', msg: `Re-scanned ${ctrl.serial} · probes nominal` }, ...prev])}
                              style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '2px 6px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10px', fontWeight: 700, color: '#15803D', cursor: 'pointer' }}
                            >
                              <RefreshCw size={10} /> Re-scan Pi
                            </button>
                            <button
                              onClick={() => navigateTo('link_controller')}
                              style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '2px 6px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#FFFFFF', fontSize: '10px', fontWeight: 700, color: '#111827', cursor: 'pointer' }}
                            >
                              <QrCode size={10} /> Scan
                            </button>
                          </div>
                        </div>
                        {gatewayLogs.slice(0, 2).map((l) => (
                          <div key={l.id} style={{ fontSize: '10px', paddingLeft: '6px', borderLeft: `2px solid ${l.level === 'WARN' ? '#D97706' : '#15803D'}`, color: '#334155' }}>
                            <strong>{l.ts}</strong> — {l.msg}
                          </div>
                        ))}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#111827' }}>Tasks for {ctrl.serial}</div>
                        {siteTasks.map((t) => (
                          <div
                            key={t.id}
                            onClick={() => setSiteTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}
                            style={{ fontSize: '11px', color: t.done ? '#9CA3AF' : '#111827', textDecoration: t.done ? 'line-through' : 'none', cursor: 'pointer', display: 'flex', justifyContent: 'space-between' }}
                          >
                            <span>{t.done ? '☑' : '☐'} {t.title}</span>
                            <span style={{ fontSize: '9.5px', color: '#6B7280' }}>{t.due}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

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

            <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#111827', margin: '6px 0 0 0' }}>
              Sensor Readings ({controllerSensors.length})
            </h4>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#6B7280', marginBottom: '2px' }}>PLANT FOOD STRENGTH (EC)</div>
              <div style={{ fontSize: '10px', color: '#15803D', fontWeight: 700, marginBottom: '4px' }}>
                {rawEC < 1.2 ? 'Light Feed · Add nutrients if flowering' : rawEC > 2.6 ? 'Too Strong · Dilute with fresh water' : 'Balanced · Healthy food mix'}
              </div>
              <EcGauge ec={rawEC} target={targetEC} lowLimit={1.4} highLimit={2.4} statusColor="green" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB' }}>
                <div style={{ fontSize: '10.5px', color: '#6B7280', display: 'flex', alignItems: 'center', gap: '4px' }}><Droplet size={12} color="#0284C7" /> Water Balance (pH)</div>
                <div style={{ fontSize: '17px', fontWeight: 800, fontFamily: 'monospace' }}>{livePH}</div>
                <div style={{ fontSize: '9.5px', color: '#0284C7', fontWeight: 700 }}>
                  {Number(livePH) < 5.4 ? 'Too Acidic' : Number(livePH) > 6.4 ? 'High · Needs pH Down' : 'Balanced · Roots drinking well'}
                </div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB' }}>
                <div style={{ fontSize: '10.5px', color: '#6B7280', display: 'flex', alignItems: 'center', gap: '4px' }}><Thermometer size={12} color="#D97706" /> Water Temp</div>
                <div style={{ fontSize: '17px', fontWeight: 800, fontFamily: 'monospace' }}>{liveWaterTemp}°C</div>
                <div style={{ fontSize: '9.5px', color: '#475569', fontWeight: 600 }}>Keep 18–22°C for oxygen</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>AIR TEMP</div>
                <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace' }}>{liveTemp}°C</div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>LEAF DRINK (VPD)</div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#15803D', fontFamily: 'monospace' }}>{liveVPD} kPa</div>
              </div>
              <div style={{ backgroundColor: '#FFFFFF', padding: '8px', borderRadius: '10px', border: '1px solid #E5E7EB', textAlign: 'center' }}>
                <div style={{ fontSize: '9px', color: '#6B7280', fontWeight: 700 }}>CO2</div>
                <div style={{ fontSize: '14px', fontWeight: 800, fontFamily: 'monospace' }}>{liveCO2}</div>
              </div>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E5E7EB', padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '10px', color: '#6B7280', fontWeight: 700 }}>ROOT WETNESS (VWC)</div>
              <div style={{ fontSize: '28px', fontWeight: 900, fontFamily: 'monospace' }}>{liveVWC}%</div>
              <div style={{ fontSize: '10.5px', color: '#15803D', fontWeight: 600 }}>
                {Number(liveVWC) < 35 ? 'Dry Root Zone · Water soon' : 'Ideal Moisture'} · Pore Water EC: {livePoreEC} mS
              </div>
            </div>

            {controllerSensors.map((sensor) => (
              <div key={sensor.id} style={{ backgroundColor: '#FFFFFF', borderRadius: '10px', border: '1px solid #E5E7EB', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#111827' }}>{sensor.name}</div>
                  <div style={{ fontSize: '10px', fontFamily: 'monospace', color: '#6B7280' }}>{sensor.pin} · {sensor.status}</div>
                </div>
                <div style={{ fontSize: '15px', fontWeight: 900, fontFamily: 'monospace', color: '#15803D' }}>
                  {sensor.value} <span style={{ fontSize: '10.5px', color: '#6B7280' }}>{sensor.unit}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ================= TAB 4: ALARMS (ACTIVE, HISTORY & UNCONFIGURED ALERTS) ================= */}
        {activeScreen === 'alarms' && (() => {
          const filteredHist = historicalAlarms.filter((h) => (alarmTimeframe === '24H' ? h.tf === '24H' : true));
          const lockCount = filteredHist.filter((h) => h.sev === 'CRITICAL').length;
          const resCount = filteredHist.filter((h) => h.res !== 'LOCKOUT').length;
          const missingAlarms: { farmId: string; farmName: string; structId: string; structName: string; serial: string; model: string }[] = [];
          farms.forEach((f) => f.structures.forEach((st) => ensureControllers(st).forEach((c) => {
            if (unconfiguredSerials.includes(c.serial)) {
              missingAlarms.push({ farmId: f.id, farmName: f.name, structId: st.id, structName: st.name, serial: c.serial, model: c.model });
            }
          })));
          const totalActive = active_alarms.length + missingAlarms.length;
          return (
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <div style={{ flex: '1 1 150px', minWidth: 0 }}>
                  <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#111827', margin: 0 }}>Alarms & Alerts</h3>
                  <div style={{ fontSize: '11.5px', color: '#6B7280' }}>Active lockouts, history & unconfigured devices</div>
                </div>
                <span style={{ fontSize: '10px', fontWeight: 700, backgroundColor: totalActive > 0 ? '#FEE2E2' : '#DCFCE7', color: totalActive > 0 ? '#DC2626' : '#15803D', padding: '2px 8px', borderRadius: '4px' }}>
                  {totalActive > 0 ? `${totalActive} ALERTS` : 'ALL CLEAR'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                {(['24H', '7D'] as const).map((tf) => (
                  <button key={tf} onClick={() => setAlarmTimeframe(tf)} style={{ flex: 1, padding: '6px', borderRadius: '8px', border: `1px solid ${alarmTimeframe === tf ? '#15803D' : '#CBD5E1'}`, backgroundColor: alarmTimeframe === tf ? '#F0FDF4' : '#FFFFFF', color: alarmTimeframe === tf ? '#15803D' : '#475569', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                    {tf === '24H' ? 'Last 24 Hours' : 'Last 7 Days'}
                  </button>
                ))}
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

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '14px', border: '1px solid #E5E7EB', padding: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }} onClick={() => setShowTechLink((v) => !v)}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#374151', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <ShieldCheck size={14} /> Advanced · Site Technician Server Link
                </span>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>{showTechLink ? 'Hide' : 'Show'}</span>
              </div>
              {showTechLink && (
                <div style={{ marginTop: '8px', fontSize: '11px', color: '#6B7280' }}>
                  Edge Status: {connectionStatus}. Standalone APK enforces HTTPS/Private LAN TLS policy.
                </div>
              )}
            </div>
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
              <input type="text" placeholder="Location" value={newFarmLocation} onChange={(e) => setNewFarmLocation(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <input type="text" placeholder="Primary Crop" value={newFarmCrop} onChange={(e) => setNewFarmCrop(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <input type="text" placeholder="First Facility Name" value={newFarmFacilityName} onChange={(e) => setNewFarmFacilityName(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #D1D5DB', fontSize: '12.5px' }} />
              <button type="submit" style={{ padding: '11px', borderRadius: '10px', backgroundColor: '#15803D', color: '#FFFFFF', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}>Create Farm Estate</button>
            </div>
          </form>
        )}
      </div>

      {dockSideToast && (
        <div style={{ position: 'absolute', bottom: '126px', left: '50%', transform: 'translateX(-50%)', backgroundColor: '#0F172A', color: '#34D399', border: '1px solid #334155', padding: '5px 10px', borderRadius: '999px', fontSize: '10px', fontWeight: 700, zIndex: 55, whiteSpace: 'nowrap' }}>
          {dockSideToast}
        </div>
      )}

      {showDockQuickFilter && ['trends', 'yield', 'alarms'].includes(activeScreen) && (
        <div
          style={{
            position: 'absolute',
            bottom: '126px',
            right: fabSide === 'right' ? '14px' : undefined,
            left: fabSide === 'left' ? '14px' : undefined,
            width: '215px',
            backgroundColor: '#FFFFFF',
            borderRadius: '12px',
            border: '1px solid #15803D',
            padding: '10px',
            boxShadow: '0 8px 20px rgba(15,23,42,0.18)',
            zIndex: 48,
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 800, color: '#111827', marginBottom: '6px' }}>Quick Filter</div>
          <div style={{ display: 'flex', gap: '4px' }}>
            {activeScreen === 'yield'
              ? (['Month', 'Quarter', 'Year'] as const).map((p) => (
                  <button key={p} onClick={() => setYieldPeriod(p)} style={{ flex: 1, padding: '4px', borderRadius: '6px', border: `1px solid ${yieldPeriod === p ? '#15803D' : '#CBD5E1'}`, backgroundColor: yieldPeriod === p ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>{p}</button>
                ))
              : (['24H', '7D'] as const).map((tf) => {
                  const act = activeScreen === 'trends' ? trendsTimeframe === tf : alarmTimeframe === tf;
                  return (
                    <button key={tf} onClick={() => (activeScreen === 'trends' ? setTrendsTimeframe(tf) : setAlarmTimeframe(tf))} style={{ flex: 1, padding: '4px', borderRadius: '6px', border: `1px solid ${act ? '#15803D' : '#CBD5E1'}`, backgroundColor: act ? '#F0FDF4' : '#FFFFFF', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>{tf}</button>
                  );
                })}
          </div>
        </div>
      )}

      {/* Grouped Floating Dock (Filter + Back + Add together · Long-press to move Left/Right) */}
      {(isDeepScreen || ['farms', 'facilities', 'controllers', 'yield', 'trends', 'alarms'].includes(activeScreen)) && (
        <div
          onMouseDown={() => {
            if (dockHoldTimerRef.current) window.clearTimeout(dockHoldTimerRef.current);
            dockHoldTimerRef.current = window.setTimeout(() => {
              setFabSide((prev) => {
                const next = prev === 'right' ? 'left' : 'right';
                setDockSideToast(`Dock moved to ${next === 'left' ? 'Left' : 'Right'}`);
                window.setTimeout(() => setDockSideToast(null), 1800);
                return next;
              });
            }, 450);
          }}
          onMouseUp={() => { if (dockHoldTimerRef.current) window.clearTimeout(dockHoldTimerRef.current); }}
          onMouseLeave={() => { if (dockHoldTimerRef.current) window.clearTimeout(dockHoldTimerRef.current); }}
          onTouchStart={() => {
            if (dockHoldTimerRef.current) window.clearTimeout(dockHoldTimerRef.current);
            dockHoldTimerRef.current = window.setTimeout(() => {
              setFabSide((prev) => (prev === 'right' ? 'left' : 'right'));
            }, 450);
          }}
          onTouchEnd={() => { if (dockHoldTimerRef.current) window.clearTimeout(dockHoldTimerRef.current); }}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            position: 'absolute',
            right: fabSide === 'right' ? '14px' : undefined,
            left: fabSide === 'left' ? '14px' : undefined,
            bottom: '68px',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 6px',
            borderRadius: '16px',
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            border: '1px solid #334155',
            boxShadow: '0 6px 16px rgba(15, 23, 42, 0.28)',
            zIndex: 45,
          }}
        >
          <span title="Long press to move left/right" style={{ color: '#94A3B8', display: 'flex', alignItems: 'center', padding: '0 2px', cursor: 'grab' }}>
            <GripVertical size={13} />
          </span>
          {isDeepScreen && (
            <button
              type="button"
              onClick={goBack}
              aria-label={`Back to ${prevScreenLabel}`}
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                backgroundColor: '#1E293B',
                border: '1px solid #334155',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={18} color="#34D399" />
            </button>
          )}
          {['trends', 'yield', 'alarms'].includes(activeScreen) && (
            <button
              type="button"
              onClick={() => setShowDockQuickFilter((v) => !v)}
              aria-label="Filter view"
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '11px',
                backgroundColor: showDockQuickFilter ? '#065F46' : '#1E293B',
                border: `1px solid ${showDockQuickFilter ? '#34D399' : '#334155'}`,
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={16} color="#FFFFFF" />
            </button>
          )}
          {['farms', 'facilities', 'controllers', 'yield'].includes(activeScreen) && (() => {
            const isOpen =
              (activeScreen === 'facilities' && showAddFacForm) ||
              (activeScreen === 'yield' && showYieldCalc);
            const label =
              activeScreen === 'farms'
                ? 'Add Farm / Place'
                : activeScreen === 'facilities'
                  ? isOpen
                    ? 'Close Add Facility Form'
                    : 'Add Facility'
                  : activeScreen === 'controllers'
                    ? 'Scan QR / Link Controller'
                    : isOpen
                      ? 'Close Harvest Calculator'
                      : 'Record Harvest Batch';
            const handleAddClick = () => {
              if (activeScreen === 'farms') {
                navigateTo('add_farm');
              } else if (activeScreen === 'facilities') {
                setShowAddFacForm((v) => {
                  const next = !v;
                  if (next) bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                  return next;
                });
              } else if (activeScreen === 'controllers') {
                navigateTo('link_controller');
              } else if (activeScreen === 'yield') {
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
                  width: '38px',
                  height: '38px',
                  borderRadius: '11px',
                  backgroundColor: isOpen ? '#475569' : '#15803D',
                  border: `1px solid ${isOpen ? '#64748B' : '#166534'}`,
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                {isOpen ? <X size={17} color="#FFFFFF" /> : activeScreen === 'controllers' ? <QrCode size={17} color="#FFFFFF" /> : <Plus size={18} color="#FFFFFF" />}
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
          { id: 'yield', label: 'Yield', icon: <TrendingUp size={17} />, match: ['yield'] },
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
