import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Bell,
  Smartphone,
  Activity,
  Cpu,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  Sparkles,
  TrendingUp,
  Sliders,
  Plus,
  Trash2,
  Power,
  AlertTriangle,
  X
} from 'lucide-react';
import { FarmDigitalTwinMap, TileStructure, FARMS_DATA, FarmLocationData, ensureControllers } from './FarmDigitalTwinMap';
import { ExecutiveAnalyticsDashboard } from './ExecutiveAnalyticsDashboard';
import { FarmOutputAnalytics } from './FarmOutputAnalytics';
import { DoseSuggestions } from './DoseSuggestions';
import { ActuatorMatrix } from './ActuatorMatrix';
import { AlarmsFeed } from './AlarmsFeed';
import type { ZoneSetpoint, ActuatorState, AlarmEvent } from '@autogrow/shared';
import { IntelliLinkQrModal } from './IntelliLinkQrModal';
import { SuperadminModal } from './SuperadminModal';
import type {
  DiscoveredGateway,
  GatewayHardwareTelemetry,
  GatewayLicenseInfo,
  GatewayRouteMode,
  ScadaBestRecipeInfo,
  ScadaCropCycle,
  ScadaYieldBatch,
  TelemetryHistoryPoint,
} from '../hooks/useFarmWebSocket';
import type { AppSession } from '../types/auth';

interface FarmOSControlCenterProps {
  session?: AppSession | null;
  onSignOut?: () => void;
  farms?: FarmLocationData[];
  onFarmsChange?: React.Dispatch<React.SetStateAction<FarmLocationData[]>>;
  activeFarmIndex?: number;
  onActiveFarmIndexChange?: (idx: number) => void;
  metrics: Record<string, number>;
  telemetryHistory?: Record<string, TelemetryHistoryPoint[]>;
  cropCycles?: ScadaCropCycle[];
  yieldBatches?: ScadaYieldBatch[];
  bestYieldByCrop?: Record<string, ScadaBestRecipeInfo>;
  actuators: Record<string, ActuatorState>;
  active_alarms: AlarmEvent[];
  setpoint: ZoneSetpoint | null;
  connectionStatus: 'CONNECTED' | 'CONNECTING' | 'OFFLINE';
  routeMode?: GatewayRouteMode;
  activeHttpBase?: string;
  lanUrl?: string;
  cloudUrl?: string;
  selectedGatewayId?: string;
  discoveredGateways?: DiscoveredGateway[];
  linkNotice?: string | null;
  gatewayTelemetry?: GatewayHardwareTelemetry | null;
  onConfigureGateways?: (lanUrl: string, cloudUrl: string, gatewayId?: string) => Promise<void>;
  onDiscoverGateways?: (cloudBaseOverride?: string) => Promise<{ ok: boolean; gateways: DiscoveredGateway[]; error?: string }>;
  onSelectDiscoveredGateway?: (gw: DiscoveredGateway) => Promise<void>;
  onResetToDemo?: () => void;
  onScanUsbBus?: () => Promise<{ ok: boolean; message: string }>;
  onSendPing?: (message?: string) => Promise<boolean>;
  onEmitTestAlarm?: () => Promise<boolean>;
  onToggleTestTelemetry?: (opts: { enabled?: boolean; clearTestData?: boolean }) => Promise<{ ok: boolean; testGeneratorEnabled?: boolean; testRowCount?: number; error?: string }>;
  onRecordYieldBatch?: (payload: Record<string, unknown>) => Promise<{ ok: boolean; batch?: ScadaYieldBatch; error?: string }>;
  onApplyWinningYieldRecipe?: (batch: ScadaYieldBatch) => Promise<boolean>;
  onScanWifi?: () => Promise<{ ok: boolean; networks: Array<{ ssid: string; signal_dbm?: number | null; encrypted?: boolean }>; error?: string }>;
  onConfigureWifi?: (ssid: string, password: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onUpdateLicense?: (patch: Partial<GatewayLicenseInfo>) => Promise<{ ok: boolean; license?: GatewayLicenseInfo; error?: string }>;
  onToggleViewMode: (mode: 'mobile' | 'desktop') => void;
  onOpenSetpoints: () => void;
  onTriggerCommand: (actuatorId: string, durationSec: number) => Promise<boolean>;
  onSaveSetpoint: (newSetpoint: ZoneSetpoint) => Promise<void>;
  onAcknowledgeAlarm: (alarmId: string) => Promise<void>;
}

export const FarmOSControlCenter: React.FC<FarmOSControlCenterProps> = ({
  session = null,
  onSignOut,
  farms: controlledFarms,
  onFarmsChange,
  activeFarmIndex: controlledFarmIndex,
  onActiveFarmIndexChange,
  metrics: _metrics,
  telemetryHistory = {},
  cropCycles = [],
  yieldBatches = [],
  bestYieldByCrop = {},
  actuators,
  active_alarms,
  setpoint,
  connectionStatus,
  routeMode = 'DEMO',
  activeHttpBase = '',
  lanUrl = '',
  cloudUrl = '',
  selectedGatewayId = '',
  discoveredGateways = [],
  linkNotice = null,
  gatewayTelemetry = null,
  onConfigureGateways,
  onDiscoverGateways,
  onSelectDiscoveredGateway,
  onResetToDemo,
  onScanUsbBus,
  onSendPing,
  onEmitTestAlarm,
  onToggleTestTelemetry,
  onRecordYieldBatch,
  onApplyWinningYieldRecipe,
  onScanWifi,
  onConfigureWifi,
  onUpdateLicense,
  onToggleViewMode,
  onOpenSetpoints,
  onTriggerCommand,
  onSaveSetpoint,
  onAcknowledgeAlarm
}) => {
  const isSuperAdmin = !session || session.role === 'superadmin';
  // Navigation tabs (Unified: Overview is combined with 3D map)
  const [navTab, setNavTab] = useState<'map' | 'controllers' | 'harvest' | 'analytics'>('map');
  const [selectedStruct, setSelectedStruct] = useState<TileStructure | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Multi-Farm Location State (Growers with multiple farms)
  const [internalFarms, setInternalFarms] = useState<FarmLocationData[]>(() =>
    FARMS_DATA.map((f) => ({ ...f, isActive: true }))
  );
  const [internalFarmIndex, setInternalFarmIndex] = useState<number>(0);
  const farms = controlledFarms ?? internalFarms;
  const setFarms = onFarmsChange ?? setInternalFarms;
  const currentFarmIndex = controlledFarmIndex ?? internalFarmIndex;
  const setCurrentFarmIndex = onActiveFarmIndexChange ?? setInternalFarmIndex;
  const [isFarmDropdownOpen, setIsFarmDropdownOpen] = useState<boolean>(false);
  const farmDropdownRef = useRef<HTMLDivElement | null>(null);
  const currentFarm = farms[currentFarmIndex] || farms[0];

  const [farmActionToast, setFarmActionToast] = useState<string | null>(null);
  const showFarmToast = (msg: string) => {
    setFarmActionToast(msg);
    setTimeout(() => setFarmActionToast(null), 2600);
  };

  // Add Farm Modal State
  const [isAddFarmModalOpen, setIsAddFarmModalOpen] = useState<boolean>(false);
  const [newFarmName, setNewFarmName] = useState<string>('');
  const [newFarmLocation, setNewFarmLocation] = useState<string>('');
  const [newFarmCrop, setNewFarmCrop] = useState<string>('');
  const [newFarmCols, setNewFarmCols] = useState<number>(12);
  const [newFarmRows, setNewFarmRows] = useState<number>(10);
  const [newFarmPreset, setNewFarmPreset] = useState<'starter' | 'minimal'>('starter');
  const [addFarmError, setAddFarmError] = useState<string | null>(null);

  // Delete Farm Validation Modal State
  const [isDeleteFarmModalOpen, setIsDeleteFarmModalOpen] = useState<boolean>(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState<string>('');
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // IntelliLink Gateway Link Modal, QR Sticker Modal & Live Action Feedback
  const [isGatewayModalOpen, setIsGatewayModalOpen] = useState<boolean>(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);
  const [isSuperadminModalOpen, setIsSuperadminModalOpen] = useState<boolean>(false);
  const [draftLanUrl, setDraftLanUrl] = useState<string>(lanUrl || 'http://10.60.23.237:8080');
  const [draftCloudUrl, setDraftCloudUrl] = useState<string>(cloudUrl || '');
  const [draftGwId, setDraftGwId] = useState<string>(selectedGatewayId || '');
  const [gatewayActionMsg, setGatewayActionMsg] = useState<string | null>(null);
  const [discoveryNotice, setDiscoveryNotice] = useState<string | null>(null);

  const openGatewayModal = () => {
    setDraftLanUrl(lanUrl || 'http://10.60.23.237:8080');
    setDraftCloudUrl(cloudUrl || '');
    setDraftGwId(selectedGatewayId || gatewayTelemetry?.gatewayId || '');
    setDiscoveryNotice(null);
    setIsGatewayModalOpen(true);
  };

  const handleSaveGatewayConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onConfigureGateways) {
      await onConfigureGateways(draftLanUrl, draftCloudUrl, draftGwId);
    }
    setIsGatewayModalOpen(false);
    showFarmToast('Gateway endpoints updated — connecting...');
  };

  const handleDiscoverModalClick = async () => {
    if (!onDiscoverGateways) return;
    setDiscoveryNotice('Querying Cloud Relay (/api/gateways)...');
    const res = await onDiscoverGateways(draftCloudUrl || cloudUrl);
    if (res.ok) {
      setDiscoveryNotice(
        res.gateways.length > 0
          ? `Discovered ${res.gateways.length} IntelliLink unit(s) via Cloud Check-in.`
          : 'Cloud Relay reachable, but 0 IntelliLink units checked in yet.'
      );
    } else {
      setDiscoveryNotice(res.error || 'Discovery failed.');
    }
  };

  const handleScanUsbClick = async () => {
    if (!onScanUsbBus) return;
    const res = await onScanUsbBus();
    setGatewayActionMsg(res.message);
    setTimeout(() => setGatewayActionMsg(null), 4000);
  };

  const handlePingClick = async () => {
    if (!onSendPing) return;
    const ok = await onSendPing();
    setGatewayActionMsg(ok ? 'Ping sent to Pi — waiting for WebSocket echo...' : 'Ping failed: connect to a live Pi Gateway first.');
    setTimeout(() => setGatewayActionMsg(null), 4000);
  };

  const handleTestAlarmClick = async () => {
    if (!onEmitTestAlarm) return;
    const ok = await onEmitTestAlarm();
    setGatewayActionMsg(ok ? 'Test Alarm pushed through Pi to SCADA & Mobile.' : 'Connect to a live Pi Gateway first.');
    setTimeout(() => setGatewayActionMsg(null), 4000);
  };

  const formatUptime = (sec?: number | null) => {
    if (typeof sec !== 'number' || sec < 0) return '--';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  const handleOpenAddFarm = () => {
    setNewFarmName('');
    setNewFarmLocation('');
    setNewFarmCrop('');
    setNewFarmCols(12);
    setNewFarmRows(10);
    setNewFarmPreset('starter');
    setAddFarmError(null);
    setIsAddFarmModalOpen(true);
  };

  const handleCreateFarm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFarmName.trim();
    const cleanLoc = newFarmLocation.trim();
    const cleanCrop = newFarmCrop.trim();

    if (!cleanName || cleanName.length < 3) {
      setAddFarmError('Please enter a farm estate name (at least 3 characters).');
      return;
    }
    if (!cleanLoc) {
      setAddFarmError('Please enter a farm location / region.');
      return;
    }
    if (!cleanCrop) {
      setAddFarmError('Please enter the primary crop grown at this estate.');
      return;
    }
    if (newFarmCols < 6 || newFarmCols > 30 || newFarmRows < 6 || newFarmRows > 24) {
      setAddFarmError('Grid size must be between 6–30 columns and 6–24 rows.');
      return;
    }
    if (farms.some((f) => f.name.toLowerCase() === cleanName.toLowerCase())) {
      setAddFarmError('A farm estate with this name already exists.');
      return;
    }

    const idSuffix = Date.now().toString().slice(-4);
    const starterStructures: TileStructure[] =
      newFarmPreset === 'starter'
        ? [
            {
              id: `gh-${idSuffix}`,
              name: 'Venlo Bay 01 · Starter Glasshouse',
              type: 'greenhouse',
              tileX: 1,
              tileY: 1,
              wTiles: 4,
              hTiles: 3,
              rotation: 0,
              zone: 'Zone 01',
              crop: cleanCrop,
              crops: [],
              controller: {
                model: 'Autogrow EC Mini',
                serial: '',
                firmware: 'Standby',
                wifiSSID: '',
                rssi: 0,
                ipAddress: '',
                status: 'ONLINE',
                doseCountHour: 0,
                doseCountTotal: 0
              },
              controllers: [],
              metrics: { ec: 0, targetEc: 0, ph: 0, targetPh: 0, vpd: 0, vwc: 0, waterTemp: 0 },
              pumps: { pumpA: 'IDLE', pumpB: 'IDLE', acid: 'IDLE' }
            }
          ]
        : [];

    const createdFarm: FarmLocationData = {
      id: `farm-${idSuffix}`,
      name: cleanName,
      location: cleanLoc,
      tag: 'Commercial SCADA Estate',
      isActive: true,
      gridCols: newFarmCols,
      gridRows: newFarmRows,
      structures: starterStructures,
      stats: {
        totalAreaSqM: newFarmCols * newFarmRows * 50,
        activeControllers: 0,
        crop: cleanCrop || 'Clean Start · No Crops Yet',
        avgEc: '--',
        status: 'ALL ONLINE'
      }
    };

    const nextFarms = [...farms, createdFarm];
    setFarms(nextFarms);
    setCurrentFarmIndex(nextFarms.length - 1);
    setIsAddFarmModalOpen(false);
    showFarmToast(`Added new farm estate "${cleanName}"`);
  };

  const handleToggleFarmActive = () => {
    const nextActive = currentFarm.isActive === false;
    setFarms((prev) =>
      prev.map((f, idx) => (idx === currentFarmIndex ? { ...f, isActive: nextActive } : f))
    );
    setIsDeleteFarmModalOpen(false);
    showFarmToast(
      nextActive
        ? `Activated "${currentFarm.name}" — telemetry online`
        : `Deactivated "${currentFarm.name}" — set to standby`
    );
  };

  const handleOpenDeleteFarm = () => {
    setDeleteConfirmText('');
    setDeleteConfirmChecked(false);
    setDeleteError(null);
    setIsDeleteFarmModalOpen(true);
  };

  const handleConfirmDeleteFarm = () => {
    if (farms.length <= 1) {
      setDeleteError('Validation failed: at least one farm estate must remain configured in Farm SCADA.');
      return;
    }
    if (deleteConfirmText.trim() !== currentFarm.name) {
      setDeleteError(`Validation failed: type "${currentFarm.name}" exactly to confirm deletion.`);
      return;
    }
    if (!deleteConfirmChecked) {
      setDeleteError('Validation failed: please check the confirmation box before deleting.');
      return;
    }

    const removedName = currentFarm.name;
    const nextFarms = farms.filter((_, idx) => idx !== currentFarmIndex);
    setFarms(nextFarms);
    setCurrentFarmIndex(Math.max(0, Math.min(currentFarmIndex, nextFarms.length - 1)));
    setIsDeleteFarmModalOpen(false);
    showFarmToast(`Deleted farm estate "${removedName}"`);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (farmDropdownRef.current && !farmDropdownRef.current.contains(e.target as Node)) {
        setIsFarmDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#F8FAFC', color: '#0F172A', display: 'flex' }}>

      {/* 1. Collapsible Left SCADA Management Sidebar */}
      <aside style={{
        width: isSidebarOpen ? '260px' : '64px',
        backgroundColor: '#0F172A',
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        transition: 'width 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
        borderRight: '1px solid #1E293B',
        flexShrink: 0,
        minHeight: '100vh',
        zIndex: 60
      }}>
        {/* Sidebar Header */}
        <div style={{
          padding: '16px',
          borderBottom: '1px solid #1E293B',
          display: 'flex',
          alignItems: 'center',
          justifyContent: isSidebarOpen ? 'space-between' : 'center',
          height: '61px'
        }}>
          {isSidebarOpen ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                color: '#0F172A',
                fontSize: '16px'
              }}>
                A
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em' }}>
                  Autogrow SCADA
                </div>
                <div style={{ fontSize: '10px', color: '#94A3B8', fontFamily: 'monospace' }}>
                  MULTI-FARM SUITE
                </div>
              </div>
            </div>
          ) : (
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: '#10B981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
              color: '#0F172A',
              fontSize: '16px'
            }}>
              A
            </div>
          )}

          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            style={{
              background: 'none',
              border: 'none',
              color: '#94A3B8',
              cursor: 'pointer',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title={isSidebarOpen ? 'Collapse Sidebar' : 'Expand Sidebar'}
          >
            {isSidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>

        {/* Sidebar Menu Links (Unified without redundancy) */}
        <div style={{ padding: isSidebarOpen ? '16px 12px' : '16px 8px', display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          {isSidebarOpen && (
            <div style={{ fontSize: '10px', fontWeight: 800, color: '#64748B', padding: '0 8px 6px', letterSpacing: '0.05em' }}>
              SCADA MODULES
            </div>
          )}

          {[
            { id: 'map', label: 'Farm Overview (3D Twin)', icon: <Activity size={16} /> },
            { id: 'controllers', label: 'Hardware & Sensors', icon: <Cpu size={16} /> },
            { id: 'harvest', label: 'Farm Yield Output', icon: <TrendingUp size={16} /> },
            { id: 'analytics', label: 'AI Dosing Engine', icon: <Sparkles size={16} /> }
          ].map(item => {
            const isActive = navTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setNavTab(item.id as any)}
                title={!isSidebarOpen ? item.label : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  width: '100%',
                  padding: isSidebarOpen ? '9px 12px' : '9px',
                  justifyContent: isSidebarOpen ? 'flex-start' : 'center',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: isActive ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
                  color: isActive ? '#34D399' : '#94A3B8',
                  fontSize: '12px',
                  fontWeight: isActive ? 800 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ color: isActive ? '#34D399' : '#94A3B8' }}>{item.icon}</div>
                {isSidebarOpen && <span>{item.label}</span>}
              </button>
            );
          })}
        </div>

        {/* Sidebar Footer Widget */}
        <div style={{
          padding: isSidebarOpen ? '16px' : '12px 6px',
          borderTop: '1px solid #1E293B',
          backgroundColor: '#0B1120'
        }}>
          {isSidebarOpen ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#FFFFFF' }}>
                  {routeMode === 'DIRECT_LAN' ? 'ON-SITE DIRECT' : routeMode === 'CLOUD_RELAY' ? 'CLOUD RELAY' : 'DEMO ENGINE'}
                </span>
                <span style={{
                  fontSize: '9px',
                  fontWeight: 800,
                  fontFamily: 'monospace',
                  color: connectionStatus === 'CONNECTED' ? '#34D399' : connectionStatus === 'CONNECTING' ? '#FBBF24' : '#F87171',
                  backgroundColor: connectionStatus === 'CONNECTED' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                  padding: '1px 5px',
                  borderRadius: '4px'
                }}>
                  {connectionStatus}
                </span>
              </div>
              <div style={{ fontSize: '10px', color: '#94A3B8', marginBottom: '8px', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                {routeMode === 'DEMO'
                  ? 'Demo Preview · No Pi Linked'
                  : `${gatewayTelemetry?.gatewayId || activeHttpBase || 'intellilink'} · CPU ${gatewayTelemetry?.cpuTempC ?? '--'}°C`}
              </div>
              {isSuperAdmin && (
                <button
                  onClick={openGatewayModal}
                  data-testid="configure-gateway-btn"
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '7px',
                    marginBottom: '6px',
                    backgroundColor: '#0F172A',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#E2E8F0',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Cpu size={13} color="#34D399" />
                  <span>Gateway Link Settings</span>
                </button>
              )}
              <button
                onClick={() => onToggleViewMode('mobile')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '7px',
                  backgroundColor: '#1E293B',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  color: '#FFFFFF',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <Smartphone size={13} color="#10B981" />
                <span>Mobile App View</span>
              </button>
            </div>
          ) : (
            <button
              onClick={() => onToggleViewMode('mobile')}
              title="Switch to Mobile App View"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '8px',
                backgroundColor: '#1E293B',
                border: 'none',
                borderRadius: '6px',
                color: '#10B981',
                cursor: 'pointer'
              }}
            >
              <Smartphone size={16} />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflowX: 'hidden' }}>

        {/* 2. Top Header Navigation Bar (Clean & Centered Search) */}
        <header style={{
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          padding: '12px 24px',
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          position: 'sticky',
          top: 0,
          zIndex: 50,
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
        }}>
          {/* Left spacer to keep center search perfectly centered */}
          <div />

          {/* Center Search Bar */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: '#F1F5F9',
            padding: '7px 16px',
            borderRadius: '8px',
            border: '1px solid #E2E8F0',
            width: '320px'
          }}>
            <Search size={15} color="#94A3B8" />
            <input
              type="text"
              placeholder="Search farm..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                fontSize: '13px',
                color: '#0F172A',
                outline: 'none',
                width: '100%'
              }}
            />
          </div>

          {/* Right Action Tools: Mobile App View, Setpoints, Bell (Alerts), Profile */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '12px' }}>
            {/* Toggle to Pocket Mobile App Mode */}
            <button
              onClick={() => onToggleViewMode('mobile')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                backgroundColor: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer',
                transition: 'background 0.15s ease'
              }}
            >
              <Smartphone size={14} color="#10B981" />
              <span>Mobile App View</span>
            </button>

            {/* Setpoints Button */}
            <button
              onClick={onOpenSetpoints}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #CBD5E1',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 700,
                color: '#0F172A',
                cursor: 'pointer'
              }}
            >
              <Sliders size={13} color="#10B981" />
              <span>Setpoints</span>
            </button>

            {/* Notification Bell */}
            <div style={{ position: 'relative', cursor: 'pointer' }} title="Alerts & Notifications">
              <div style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                backgroundColor: '#F1F5F9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Bell size={16} color="#475569" />
              </div>
              <div style={{
                position: 'absolute',
                top: '6px',
                right: '6px',
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: '#EF4444',
                border: '2px solid #FFFFFF'
              }} />
            </div>

            {/* Role Badge + User Account + Sign Out */}
            {session && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span
                  data-testid="scada-role-badge"
                  style={{
                    padding: '4px 9px',
                    borderRadius: '6px',
                    fontSize: '10.5px',
                    fontWeight: 800,
                    fontFamily: 'monospace',
                    backgroundColor: isSuperAdmin ? '#064E3B' : '#F1F5F9',
                    color: isSuperAdmin ? '#34D399' : '#334155',
                    border: isSuperAdmin ? '1px solid #10B981' : '1px solid #CBD5E1',
                  }}
                >
                  {isSuperAdmin ? 'SUPERADMIN' : 'CUSTOMER'}
                </span>
                {onSignOut && (
                  <button
                    type="button"
                    data-testid="scada-signout-btn"
                    onClick={onSignOut}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '6px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      color: '#334155',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Sign Out
                  </button>
                )}
              </div>
            )}

            {/* User Profile Avatar */}
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                backgroundColor: '#E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '13px',
                color: '#475569',
                cursor: 'pointer'
              }}
              title={session ? `${session.fullName} (${session.email})` : 'User Account (AG)'}
            >
              {isSuperAdmin ? 'SA' : 'CU'}
            </div>
          </div>
        </header>

        {/* 3. Hero Header Sub-Bar with Multi-Farm Quick Switcher */}
        <section style={{
          padding: '16px 24px',
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px'
        }}>
          <div ref={farmDropdownRef} style={{ position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: '22px', fontWeight: 800, color: currentFarm.isActive === false ? '#64748B' : '#0F172A', margin: 0, letterSpacing: '-0.03em' }}>
                {currentFarm.name}
              </h1>
              {/* Icon-Only Arrow Dropdown Button to Change Farm */}
              <button
                onClick={() => setIsFarmDropdownOpen((prev) => !prev)}
                title="Switch Farm Location"
                aria-label="Switch Farm Location"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '28px',
                  height: '28px',
                  backgroundColor: isFarmDropdownOpen ? '#0F172A' : '#F8FAFC',
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  color: isFarmDropdownOpen ? '#FFFFFF' : '#0F172A',
                  transition: 'all 0.15s ease'
                }}
              >
                <ChevronDown
                  size={16}
                  style={{
                    transform: isFarmDropdownOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 0.15s ease'
                  }}
                />
              </button>
              {currentFarm.isActive === false && (
                <span
                  data-testid="farm-deactivated-badge"
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    fontFamily: 'monospace',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    backgroundColor: '#FEF3C7',
                    color: '#B45309',
                    border: '1px solid #FDE68A'
                  }}
                >
                  DEACTIVATED
                </span>
              )}
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748B' }}>
              {currentFarm.location} · {currentFarm.gridCols}×{currentFarm.gridRows} Grid · {currentFarm.stats.activeControllers} Connected Controllers · {currentFarm.stats.crop}
            </p>

            {/* Farm Switcher Dropdown Menu */}
            {isFarmDropdownOpen && (
              <div style={{
                position: 'absolute',
                top: '40px',
                left: 0,
                minWidth: '350px',
                backgroundColor: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #CBD5E1',
                boxShadow: '0 16px 32px -8px rgba(15, 23, 42, 0.18)',
                padding: '6px',
                zIndex: 80
              }}>
                {farms.map((farm, idx) => {
                  const isSelected = idx === currentFarmIndex;
                  const isFarmOnline = farm.isActive !== false;
                  return (
                    <button
                      key={farm.id}
                      onClick={() => {
                        setCurrentFarmIndex(idx);
                        setIsFarmDropdownOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '9px 12px',
                        backgroundColor: isSelected ? '#F1F5F9' : 'transparent',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background-color 0.12s ease',
                        opacity: isFarmOnline ? 1 : 0.72
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>
                            {farm.name}
                          </span>
                          {!isFarmOnline && (
                            <span style={{ fontSize: '9px', fontWeight: 800, fontFamily: 'monospace', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#FEF3C7', color: '#B45309' }}>
                              DEACTIVATED
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                          {farm.location} · {farm.gridCols}×{farm.gridRows} · {farm.stats.crop}
                        </div>
                      </div>
                      {isSelected && <Check size={15} color="#10B981" style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top-Right Farm Estate Management Buttons: Add Farm, Deactivate/Activate, Delete Farm */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {farmActionToast && (
              <span style={{
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: '#10B981',
                color: '#FFFFFF',
                fontSize: '11.5px',
                fontWeight: 700
              }}>
                {farmActionToast}
              </span>
            )}

            <button
              onClick={handleOpenAddFarm}
              data-testid="add-farm-btn"
              title="Add New Farm Estate"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                backgroundColor: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Plus size={14} color="#10B981" />
              <span>Add Farm</span>
            </button>

            <button
              onClick={handleToggleFarmActive}
              data-testid="toggle-farm-active-btn"
              title={currentFarm.isActive === false ? 'Reactivate this farm estate' : 'Deactivate this farm estate'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                backgroundColor: currentFarm.isActive === false ? '#10B981' : '#F8FAFC',
                color: currentFarm.isActive === false ? '#FFFFFF' : '#475569',
                border: currentFarm.isActive === false ? 'none' : '1px solid #CBD5E1',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Power size={14} color={currentFarm.isActive === false ? '#FFFFFF' : '#D97706'} />
              <span>{currentFarm.isActive === false ? 'Activate' : 'Deactivate'}</span>
            </button>

            <button
              onClick={handleOpenDeleteFarm}
              data-testid="delete-farm-btn"
              title="Delete Farm Estate (requires validation)"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                backgroundColor: '#FEF2F2',
                color: '#DC2626',
                border: '1px solid #FECACA',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Trash2 size={14} />
              <span>Delete</span>
            </button>
          </div>
        </section>

        {/* 4. Main Dashboard Body */}
        <main style={{ flex: 1, padding: '24px', maxWidth: '1600px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Hardware-Grounded Live IntelliLink Status & Peer Presence Strip */}
          <section
            data-testid="intellilink-gateway-bar"
            style={{
              backgroundColor: '#0F172A',
              border: '1px solid #334155',
              borderRadius: '10px',
              padding: '12px 16px',
              color: '#E2E8F0',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '260px', flex: '1 1 420px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  data-testid="gateway-route-pill"
                  style={{
                    fontSize: '10.5px',
                    fontWeight: 800,
                    fontFamily: 'monospace',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: `1px solid ${connectionStatus === 'OFFLINE'
                      ? '#DC2626'
                      : routeMode === 'CLOUD_RELAY'
                        ? '#0284C7'
                        : routeMode === 'DIRECT_LAN'
                          ? '#10B981'
                          : '#475569'
                      }`,
                    color:
                      connectionStatus === 'OFFLINE'
                        ? '#FCA5A5'
                        : routeMode === 'CLOUD_RELAY'
                          ? '#38BDF8'
                          : routeMode === 'DIRECT_LAN'
                            ? '#34D399'
                            : '#CBD5E1',
                    backgroundColor: '#1E293B'
                  }}
                >
                  {connectionStatus === 'OFFLINE'
                    ? 'OFFLINE · PI UNREACHABLE'
                    : routeMode === 'DIRECT_LAN'
                      ? `ON-SITE DIRECT · PI ${connectionStatus}`
                      : routeMode === 'CLOUD_RELAY'
                        ? `CLOUD SERVER · ${connectionStatus}`
                        : 'DEMO PREVIEW (NO GATEWAY LINKED)'}
                </span>

                {isSuperAdmin && routeMode !== 'DEMO' && gatewayTelemetry && (
                  <span style={{ fontSize: '11px', fontFamily: 'monospace', color: '#CBD5E1' }}>
                    {gatewayTelemetry.gatewayId}
                    {gatewayTelemetry.wifiSsid ? ` · Wi-Fi ${gatewayTelemetry.wifiSsid}${gatewayTelemetry.wifiRssiDbm != null ? ` (${gatewayTelemetry.wifiRssiDbm} dBm)` : ''}` : ''}
                    {gatewayTelemetry.lanUrl ? ` · ${gatewayTelemetry.lanUrl}` : ''}
                    {` · CPU ${gatewayTelemetry.cpuTempC ?? '--'}°C · Up ${formatUptime(gatewayTelemetry.osUptimeSeconds)} · RAM ${gatewayTelemetry.memFreeMb ?? '--'} MB`}
                  </span>
                )}
              {!isSuperAdmin && gatewayTelemetry?.license && (
                <span style={{ fontSize: '11px', fontFamily: 'monospace', color: '#CBD5E1' }}>
                  Plan: {gatewayTelemetry.license.plan_tier} ({gatewayTelemetry.license.contract_status}) · Verified v{gatewayTelemetry.license.approved_version}
                </span>
              )}
              </div>

              {isSuperAdmin && discoveredGateways && discoveredGateways.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '10px', fontFamily: 'monospace', color: '#64748B', fontWeight: 700 }}>
                    FLEET GATEWAYS:
                  </span>
                  {discoveredGateways.map((gw) => {
                    const isActiveGw =
                      (gatewayTelemetry?.gatewayId && gw.gatewayId === gatewayTelemetry.gatewayId) ||
                      (selectedGatewayId && gw.gatewayId === selectedGatewayId);
                    return (
                      <button
                        key={gw.gatewayId}
                        type="button"
                        data-testid={`switch-gateway-${gw.gatewayId}`}
                        onClick={() => {
                          if (onSelectDiscoveredGateway) void onSelectDiscoveredGateway(gw);
                        }}
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          border: `1px solid ${isActiveGw ? '#10B981' : '#334155'}`,
                          backgroundColor: isActiveGw ? '#064E3B' : '#1E293B',
                          color: isActiveGw ? '#34D399' : '#CBD5E1',
                          fontSize: '10px',
                          fontFamily: 'monospace',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {gw.gatewayId} ({gw.lanIp || 'cloud'})
                      </button>
                    );
                  })}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '11px', fontFamily: 'monospace', color: '#94A3B8' }}>
                <span>
                  USB:{' '}
                  <strong style={{ color: gatewayTelemetry?.controllerAttached ? '#34D399' : '#FBBF24' }}>
                    {routeMode === 'DEMO'
                      ? 'Demo Simulated'
                      : gatewayTelemetry?.controllerAttached
                        ? `${gatewayTelemetry.usbDevices.map((d) => d.port).join(', ')} Detected`
                        : '0 Controllers Attached (-- Wait USB)'}
                  </strong>
                </span>
                {routeMode !== 'DEMO' && gatewayTelemetry && (
                  <span>
                    Peers:{' '}
                    <strong style={{ color: '#F8FAFC' }}>
                      SCADA ({gatewayTelemetry.scadaClients}) · Mobile App ({gatewayTelemetry.mobileClients})
                    </strong>
                  </span>
                )}
                {gatewayTelemetry?.lastCommand && (
                  <span>
                    Last Cmd:{' '}
                    <strong style={{ color: '#34D399' }}>
                      {gatewayTelemetry.lastCommand.actuator_id} ({gatewayTelemetry.lastCommand.duration_sec}s) by {gatewayTelemetry.lastCommand.issued_by}
                    </strong>
                  </span>
                )}
                {gatewayTelemetry?.lastPing && (
                  <span>
                    Last Ping:{' '}
                    <strong style={{ color: '#38BDF8' }}>
                      #{gatewayTelemetry.lastPing.id}: {gatewayTelemetry.lastPing.message} ({gatewayTelemetry.lastPing.source})
                    </strong>
                  </span>
                )}
              </div>

              {(linkNotice || gatewayActionMsg) && (
                <div style={{ fontSize: '11px', color: gatewayActionMsg ? '#34D399' : '#FBBF24', fontFamily: 'monospace' }}>
                  {gatewayActionMsg || linkNotice}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {isSuperAdmin && routeMode !== 'DEMO' && (
                <>
                  <button
                    type="button"
                    onClick={handleScanUsbClick}
                    data-testid="scada-scan-usb-btn"
                    style={{ padding: '6px 10px', borderRadius: '6px', backgroundColor: '#1E293B', border: '1px solid #334155', color: '#E2E8F0', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Scan USB
                  </button>
                  <button
                    type="button"
                    onClick={handlePingClick}
                    data-testid="scada-ping-pi-btn"
                    style={{ padding: '6px 10px', borderRadius: '6px', backgroundColor: '#1E293B', border: '1px solid #334155', color: '#38BDF8', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Ping Pi
                  </button>
                  <button
                    type="button"
                    onClick={handleTestAlarmClick}
                    data-testid="scada-test-alarm-btn"
                    style={{ padding: '6px 10px', borderRadius: '6px', backgroundColor: '#1E293B', border: '1px solid #334155', color: '#FBBF24', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Test Alarm
                  </button>
                </>
              )}
              {isSuperAdmin && (
                <>
                  <button
                    type="button"
                    data-testid="scada-open-superadmin-btn"
                    onClick={() => setIsSuperadminModalOpen(true)}
                    style={{ padding: '6px 11px', borderRadius: '6px', backgroundColor: '#064E3B', border: '1px solid #10B981', color: '#D1FAE5', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Superadmin Tools
                  </button>
                  <button
                    type="button"
                    data-testid="scada-open-qr-sticker-btn"
                    onClick={() => setIsQrModalOpen(true)}
                    style={{ padding: '6px 10px', borderRadius: '6px', backgroundColor: '#1E293B', border: '1px solid #334155', color: '#F8FAFC', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    QR Sticker
                  </button>
                  <button
                    type="button"
                    onClick={openGatewayModal}
                    style={{ padding: '6px 12px', borderRadius: '6px', backgroundColor: '#15803D', border: '1px solid #10B981', color: '#FFFFFF', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {routeMode === 'DEMO' ? 'Connect to Pi' : 'Gateway Link'}
                  </button>
                </>
              )}
            </div>
          </section>

          {gatewayTelemetry?.testGeneratorEnabled && (
            <div
              data-testid="scada-test-telemetry-banner"
              style={{
                backgroundColor: '#FFFBEB',
                border: '1px solid #F59E0B',
                borderRadius: '8px',
                padding: '9px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                fontSize: '12px',
                fontWeight: 700,
                color: '#92400E',
              }}
            >
              <span>
                TEST DATA GENERATOR ACTIVE · Live EC/pH/VPD stored in SQLite FIFO ({gatewayTelemetry.testRowCount ?? 0}/{gatewayTelemetry.maxTestRows ?? 2000} rows) · Not Physical Sensors
              </span>
              {isSuperAdmin && onToggleTestTelemetry && (
                <button
                  type="button"
                  onClick={() => void onToggleTestTelemetry({ enabled: false })}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: '1px solid #D97706',
                    backgroundColor: '#FFFFFF',
                    color: '#92400E',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Stop Test Stream
                </button>
              )}
            </div>
          )}

          {navTab === 'map' && (
            <>
              {/* 3D Farm Digital Twin Map with 1x1 Isometric Tile Grid, FarmVille Resizing & Multi-Farm Controls */}
              <FarmDigitalTwinMap
                farms={farms}
                activeFarmIndex={currentFarmIndex}
                onFarmChange={(idx) => setCurrentFarmIndex(idx)}
                onSelectStructure={(struct) => setSelectedStruct(struct)}
                selectedStructureId={selectedStruct?.id}
                onTriggerDose={onTriggerCommand}
                onSaveStructures={(farmId, updatedStructures, cols, rows) => {
                  setFarms((prev) =>
                    prev.map((f) =>
                      f.id === farmId
                        ? {
                          ...f,
                          gridCols: cols,
                          gridRows: rows,
                          structures: updatedStructures,
                          stats: {
                            ...f.stats,
                            totalAreaSqM: cols * rows * 40,
                            activeControllers: updatedStructures.reduce(
                              (sum, s) => sum + ensureControllers(s).length,
                              0
                            )
                          }
                        }
                        : f
                    )
                  );
                }}
              />

              {/* Executive Sensor Analytics & Crop Production Forecast (Divided by Location) */}
              <ExecutiveAnalyticsDashboard
                farm={currentFarm}
                onOpenControllersTab={() => setNavTab('controllers')}
                onOpenHarvestTab={() => setNavTab('harvest')}
              />
            </>
          )}

          {navTab === 'controllers' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '24px'
              }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '12px',
                  padding: '14px 16px',
                  borderRadius: '10px',
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  marginBottom: '18px'
                }}>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#34D399', fontFamily: 'monospace' }}>
                      INTELLILINK RASPBERRY PI GATEWAY · {routeMode}
                    </div>
                    <h2 style={{ fontSize: '17px', fontWeight: 800, margin: '4px 0 2px 0' }}>
                      Hardware Fleet · {currentFarm.name}
                    </h2>
                    <div style={{ fontSize: '12px', color: '#94A3B8' }}>
                      {routeMode !== 'DEMO' && gatewayTelemetry && !gatewayTelemetry.controllerAttached
                        ? 'Gateway reachable — 0 USB controllers plugged in (/dev/ttyACM* standby).'
                        : 'Live USB/Inline controller inventory bridged via Edge Engine.'}
                    </div>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 800, fontFamily: 'monospace', padding: '4px 10px', borderRadius: '6px', backgroundColor: 'rgba(16, 185, 129, 0.18)', color: '#34D399' }}>
                    {connectionStatus}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                  {(() => {
                    const fleetItems = currentFarm.structures.flatMap((struct) =>
                      ensureControllers(struct).map((c, idx) => ({ struct, c, idx }))
                    );
                    if (fleetItems.length === 0) {
                      return (
                        <div style={{
                          padding: '20px',
                          borderRadius: '10px',
                          border: '1px dashed #CBD5E1',
                          backgroundColor: '#F8FAFC',
                          color: '#475569',
                          fontSize: '12.5px',
                          textAlign: 'center'
                        }}>
                          <strong>No controllers attached to {currentFarm.name} yet.</strong>
                          <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '4px' }}>
                            Add a facility and pair an IntelliLink / controller in Phone App Preview, or toggle Test Readings ON below to verify live Pi telemetry.
                          </div>
                        </div>
                      );
                    }
                    return fleetItems.map(({ struct, c, idx }) => {
                      const isAttn = c.status === 'ATTENTION';
                      const noUsb =
                        routeMode !== 'DEMO' &&
                        gatewayTelemetry &&
                        !gatewayTelemetry.controllerAttached &&
                        !gatewayTelemetry.testGeneratorEnabled;
                      const isDemoFarm = currentFarm.id === 'farm-cameron-01';
                      const hasLiveStream = Boolean(
                        gatewayTelemetry?.testGeneratorEnabled || gatewayTelemetry?.controllerAttached
                      );
                      const hasValidEc = isDemoFarm || hasLiveStream || struct.metrics.ec > 0;
                      const displayEc =
                        hasLiveStream && typeof _metrics.ec === 'number'
                          ? _metrics.ec
                          : struct.metrics.ec;
                      return (
                        <div key={`${struct.id}-${c.id || c.serial}-${idx}`} style={{ padding: '16px', borderRadius: '8px', border: `1px solid ${isAttn ? '#FCD34D' : '#E2E8F0'}`, backgroundColor: isAttn ? '#FFFBEB' : '#F8FAFC' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                            <span style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>{c.model}</span>
                            <span style={{ fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', color: noUsb || !hasValidEc ? '#B45309' : isAttn ? '#B45309' : '#10B981' }}>
                              {noUsb ? 'USB STANDBY' : gatewayTelemetry?.testGeneratorEnabled ? 'TEST STREAM' : !hasValidEc ? 'NO READINGS YET' : isAttn ? 'ALARM LOCKOUT (ATTENTION)' : c.status}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748B', marginBottom: '4px' }}>Facility: <strong>{struct.name}</strong> ({struct.zone})</div>
                          <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#64748B' }}>Serial: {c.serial} · IP: {c.ipAddress || '--'} · Bridge: {c.wifiSSID || '--'}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px', paddingTop: '8px', borderTop: '1px solid #E2E8F0', fontSize: '11px' }}>
                            <span>Signal: <strong>{c.rssi} dBm</strong> · {noUsb || !hasValidEc ? '0 Live Probes' : `${c.sensors?.length || 4} Probes`}</span>
                            <span>Live EC: <strong style={{ color: noUsb || !hasValidEc ? '#B45309' : '#10B981' }}>{noUsb || !hasValidEc ? '-- mS' : `${displayEc.toFixed(2)} mS`}</strong></span>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>

                {routeMode !== 'DEMO' && (
                  <div
                    data-testid="scada-sqlite-history-card"
                    style={{
                      marginTop: '18px',
                      padding: '16px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#F8FAFC',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F172A' }}>
                          Pi SQLite Ring Buffer History (Live Stored Samples)
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748B', fontFamily: 'monospace' }}>
                          Test rows stored: {gatewayTelemetry?.testRowCount ?? 0} / {gatewayTelemetry?.maxTestRows ?? 2000} · Hardware rows: {gatewayTelemetry?.liveRowCount ?? 0}
                        </div>
                      </div>
                      {isSuperAdmin && onToggleTestTelemetry && (
                        <button
                          type="button"
                          onClick={() => void onToggleTestTelemetry({ enabled: !gatewayTelemetry?.testGeneratorEnabled })}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '7px',
                            border: 'none',
                            backgroundColor: gatewayTelemetry?.testGeneratorEnabled ? '#B45309' : '#15803D',
                            color: '#FFFFFF',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {gatewayTelemetry?.testGeneratorEnabled ? 'Turn Test Readings OFF' : 'Turn Test Readings ON'}
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                      {(['ec', 'ph', 'vpd', 'vwc'] as const).map((mk) => {
                        const pts = telemetryHistory[mk] || [];
                        const latest = pts.length > 0 ? pts[pts.length - 1] : null;
                        return (
                          <div key={mk} style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                            <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748B', fontFamily: 'monospace' }}>
                              {mk.toUpperCase()} ({pts.length} pts)
                            </div>
                            <div style={{ fontSize: '18px', fontWeight: 900, color: '#0F172A', marginTop: '2px' }}>
                              {latest ? latest.value.toFixed(mk === 'vwc' ? 1 : 2) : '--'}
                            </div>
                            <div style={{ fontSize: '10px', color: '#64748B', fontFamily: 'monospace', marginTop: '2px' }}>
                              {latest ? `${latest.source} @ ${latest.recorded_at.slice(11, 19)}` : 'No stored rows yet'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <ActuatorMatrix actuators={actuators} onTriggerCommand={onTriggerCommand} />
              <AlarmsFeed alarms={active_alarms} onAcknowledgeAlarm={onAcknowledgeAlarm} />
            </div>
          )}

          {navTab === 'harvest' && (
            <FarmOutputAnalytics
              liveCycles={cropCycles}
              liveBatches={yieldBatches}
              bestByCrop={bestYieldByCrop}
              isConnectedGateway={routeMode !== 'DEMO' && Boolean(activeHttpBase)}
              onRecordBatch={onRecordYieldBatch}
              onApplyWinningRecipe={onApplyWinningYieldRecipe}
            />
          )}

          {navTab === 'analytics' && (
            <DoseSuggestions currentSetpoint={setpoint} onApplySetpoints={onSaveSetpoint} />
          )}
        </main>
      </div>

      {/* Add New Farm Estate Modal */}
      {isAddFarmModalOpen && (
        <div
          data-testid="add-farm-modal"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 120,
            padding: '20px'
          }}
        >
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '14px',
            maxWidth: '460px',
            width: '100%',
            border: '1px solid #CBD5E1',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            overflow: 'hidden'
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '16px 20px',
              backgroundColor: '#0F172A',
              color: '#FFFFFF'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={16} color="#10B981" />
                <span style={{ fontSize: '15px', fontWeight: 800 }}>Add New Farm Estate</span>
              </div>
              <button
                onClick={() => setIsAddFarmModalOpen(false)}
                style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateFarm} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {addFarmError && (
                <div style={{
                  padding: '8px 12px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '8px',
                  color: '#DC2626',
                  fontSize: '12px',
                  fontWeight: 600
                }}>
                  {addFarmError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Farm Estate Name *
                </label>
                <input
                  type="text"
                  value={newFarmName}
                  onChange={(e) => setNewFarmName(e.target.value)}
                  placeholder="e.g. Johor Commercial Hydroponics"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Location / Region *
                </label>
                <input
                  type="text"
                  value={newFarmLocation}
                  onChange={(e) => setNewFarmLocation(e.target.value)}
                  placeholder="e.g. Kluang, Johor"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Primary Crop *
                </label>
                <input
                  type="text"
                  value={newFarmCrop}
                  onChange={(e) => setNewFarmCrop(e.target.value)}
                  placeholder="e.g. Butterhead Lettuce & Sweet Basil"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Grid Width (6–30)
                  </label>
                  <input
                    type="number"
                    min={6}
                    max={30}
                    value={newFarmCols}
                    onChange={(e) => setNewFarmCols(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Grid Length (6–24)
                  </label>
                  <input
                    type="number"
                    min={6}
                    max={24}
                    value={newFarmRows}
                    onChange={(e) => setNewFarmRows(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Initial Layout Template
                </label>
                <select
                  value={newFarmPreset}
                  onChange={(e) => setNewFarmPreset(e.target.value as 'starter' | 'minimal')}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', backgroundColor: '#FFFFFF' }}
                >
                  <option value="starter">Starter Commercial Setup (Glasshouse + Packhouse)</option>
                  <option value="minimal">Minimal Logistics Hub (Packhouse only)</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsAddFarmModalOpen(false)}
                  style={{ padding: '8px 14px', backgroundColor: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="confirm-add-farm-btn"
                  style={{ padding: '8px 16px', backgroundColor: '#10B981', color: '#FFFFFF', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                >
                  Create Farm Estate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Farm Validation Modal */}
      {isDeleteFarmModalOpen && (
        <div
          data-testid="delete-farm-modal"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 120,
            padding: '20px'
          }}
        >
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '14px',
            maxWidth: '460px',
            width: '100%',
            border: '1px solid #FCA5A5',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#FEE2E2', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={20} color="#DC2626" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: '#0F172A' }}>
                  Validate Farm Deletion
                </h3>
                <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                  {currentFarm.name} · {currentFarm.stats.activeControllers} connected controllers
                </div>
              </div>
            </div>

            {currentFarm.isActive !== false && (
              <div style={{
                padding: '10px 12px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                borderRadius: '8px',
                fontSize: '11.5px',
                color: '#92400E',
                marginBottom: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span>This farm is currently <strong>ONLINE</strong>. Consider deactivating it instead to preserve telemetry history.</span>
                <button
                  type="button"
                  onClick={handleToggleFarmActive}
                  style={{
                    padding: '5px 10px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #F59E0B',
                    borderRadius: '6px',
                    color: '#B45309',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Deactivate Instead
                </button>
              </div>
            )}

            {deleteError && (
              <div
                data-testid="delete-farm-validation-error"
                style={{
                  padding: '8px 12px',
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '8px',
                  color: '#DC2626',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '12px'
                }}
              >
                {deleteError}
              </div>
            )}

            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                Type <strong>{currentFarm.name}</strong> to confirm permanent deletion:
              </label>
              <input
                type="text"
                data-testid="delete-confirm-name-input"
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  if (deleteError) setDeleteError(null);
                }}
                placeholder={currentFarm.name}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '13px', outline: 'none' }}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '11.5px', color: '#475569', marginBottom: '18px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                data-testid="delete-confirm-checkbox"
                checked={deleteConfirmChecked}
                onChange={(e) => {
                  setDeleteConfirmChecked(e.target.checked);
                  if (deleteError) setDeleteError(null);
                }}
                style={{ marginTop: '2px', accentColor: '#DC2626' }}
              />
              <span>I understand this will permanently disconnect {currentFarm.stats.activeControllers} controllers and remove the 3D layout.</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setIsDeleteFarmModalOpen(false)}
                style={{ padding: '8px 14px', backgroundColor: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-delete-farm-btn"
                onClick={handleConfirmDeleteFarm}
                style={{
                  padding: '8px 16px',
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Delete Farm Permanently
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Configure Dual-Mode IntelliLink Gateway Modal */}
      {isGatewayModalOpen && (
        <div
          data-testid="gateway-config-modal"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 130,
            padding: '20px'
          }}
        >
          <form
            onSubmit={handleSaveGatewayConfig}
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '12px',
              maxWidth: '480px',
              width: '100%',
              border: '1px solid #CBD5E1',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>
                IntelliLink Dual-Mode Connection
              </h3>
              <button type="button" onClick={() => setIsGatewayModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: '#475569' }}>
              On-Site Direct LAN is tried first (~1s). If unreachable, SCADA automatically falls back to your Cloud Server URL.
            </p>
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                1. On-Site Direct Pi URL (Same Wi-Fi / Hotspot)
              </label>
              <input
                type="text"
                data-testid="gateway-lan-input"
                value={draftLanUrl}
                onChange={(e) => setDraftLanUrl(e.target.value)}
                placeholder="http://10.60.23.237:8080"
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', fontFamily: 'monospace' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                2. Off-Site Cloud Server / Relay URL (Optional)
              </label>
              <input
                type="text"
                data-testid="gateway-cloud-input"
                value={draftCloudUrl}
                onChange={(e) => setDraftCloudUrl(e.target.value)}
                placeholder="http://10.60.23.229:8090 or https://api.autogrow.my"
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', fontFamily: 'monospace' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setDraftLanUrl('http://10.60.23.237:8080')}
                style={{ padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#F8FAFC', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
              >
                Use Pi 10.60.23.237:8080
              </button>
              {onDiscoverGateways && (
                <button
                  type="button"
                  data-testid="scada-discover-gateways-btn"
                  onClick={handleDiscoverModalClick}
                  style={{ padding: '5px 8px', borderRadius: '5px', border: '1px solid #0284C7', backgroundColor: '#F0F9FF', color: '#0369A1', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Auto-Discover via Cloud
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (onResetToDemo) onResetToDemo();
                  setIsGatewayModalOpen(false);
                }}
                style={{ padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1', backgroundColor: '#FEF2F2', color: '#DC2626', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
              >
                Disconnect (Demo Mode)
              </button>
            </div>
            {discoveryNotice && (
              <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#0369A1', backgroundColor: '#F0F9FF', padding: '6px 8px', borderRadius: '6px', border: '1px solid #BAE6FD' }}>
                {discoveryNotice}
              </div>
            )}
            {discoveredGateways && discoveredGateways.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', border: '1px solid #E2E8F0', borderRadius: '6px', padding: '8px', backgroundColor: '#F8FAFC' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#334155' }}>
                  DISCOVERED INTELLILINK UNITS (CLICK TO AUTO-FILL)
                </div>
                {discoveredGateways.map((gw) => (
                  <button
                    key={gw.gatewayId}
                    type="button"
                    data-testid={`discovered-gw-${gw.gatewayId}`}
                    onClick={() => {
                      setDraftGwId(gw.gatewayId);
                      if (gw.lanUrl) setDraftLanUrl(gw.lanUrl);
                      else if (gw.mdnsUrl) setDraftLanUrl(gw.mdnsUrl);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '6px 8px',
                      borderRadius: '5px',
                      border: `1px solid ${draftGwId === gw.gatewayId ? '#15803D' : '#CBD5E1'}`,
                      backgroundColor: draftGwId === gw.gatewayId ? '#F0FDF4' : '#FFFFFF',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      cursor: 'pointer',
                    }}
                  >
                    <strong>{gw.gatewayId}</strong> · {gw.lanUrl || gw.mdnsUrl || 'Cloud Relay Only'}
                    {gw.wifiSsid ? ` · Wi-Fi ${gw.wifiSsid}` : ''}
                    {gw.cpuTempC != null ? ` · ${gw.cpuTempC}°C` : ''}
                  </button>
                ))}
              </div>
            )}
            <button
              type="submit"
              data-testid="save-gateway-config-btn"
              style={{ padding: '10px', borderRadius: '8px', border: 'none', backgroundColor: '#0F172A', color: '#FFFFFF', fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}
            >
              Save &amp; Connect Gateway
            </button>
          </form>
        </div>
      )}

      <IntelliLinkQrModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        initialGatewayId={gatewayTelemetry?.gatewayId || selectedGatewayId || 'intellilink-qcil0321061'}
        initialHardwareUid={gatewayTelemetry?.hardwareUid || '258b62dce9fdef989d52817c9d29ad3d'}
        initialMdnsHost={gatewayTelemetry?.mdnsHost || `${gatewayTelemetry?.gatewayId || selectedGatewayId || 'intellilink-qcil0321061'}.local`}
        initialLanUrl={gatewayTelemetry?.lanUrl || lanUrl || 'http://10.60.23.237:8080'}
        initialCloudUrl={cloudUrl}
        initialWifiSsid={gatewayTelemetry?.wifiSsid}
      />

      {isSuperAdmin && (
        <SuperadminModal
          isOpen={isSuperadminModalOpen}
          onClose={() => setIsSuperadminModalOpen(false)}
          gatewayTelemetry={gatewayTelemetry}
          routeMode={routeMode}
          onToggleTestTelemetry={
            onToggleTestTelemetry || (async () => ({ ok: false, error: 'Not wired.' }))
          }
          onScanWifi={
            onScanWifi || (async () => ({ ok: false, networks: [], error: 'Not wired.' }))
          }
          onConfigureWifi={
            onConfigureWifi || (async () => ({ ok: false, error: 'Not wired.' }))
          }
          onUpdateLicense={
            onUpdateLicense || (async () => ({ ok: false, error: 'Not wired.' }))
          }
        />
      )}
    </div>
  );
};
