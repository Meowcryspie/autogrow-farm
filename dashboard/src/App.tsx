import { useState, useEffect } from 'react';
import { PhoneAppView } from './components/PhoneAppView';
import { FarmOSControlCenter } from './components/FarmOSControlCenter';
import { FARMS_DATA, type FarmLocationData } from './components/FarmDigitalTwinMap';
import { SetpointsModal } from './components/SetpointsModal';
import { ScadaLoginScreen } from './components/ScadaLoginScreen';
import { useFarmWebSocket } from './hooks/useFarmWebSocket';
import { loadScadaSession, saveScadaSession, type AppSession } from './types/auth';
import type { ZoneSetpoint } from '@autogrow/shared';

export default function App() {
  const [session, setSession] = useState<AppSession | null>(() => loadScadaSession());

  const {
    metrics,
    telemetryHistory,
    cropCycles,
    yieldBatches,
    bestYieldByCrop,
    actuators,
    active_alarms,
    setpoint,
    connectionStatus,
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
    recordYieldBatch,
    applyWinningYieldRecipe,
    scanWifiNetworks,
    configureWifi,
    updateLicense
  } = useFarmWebSocket();

  const [farms, setFarms] = useState<FarmLocationData[]>(() =>
    FARMS_DATA.map((f) => ({ ...f, isActive: true }))
  );
  const [currentFarmIndex, setCurrentFarmIndex] = useState<number>(0);
  const [isSetpointsOpen, setIsSetpointsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'mobile' | 'desktop'>('desktop');
  const [isMobileScreen, setIsMobileScreen] = useState(false);

  useEffect(() => {
    const checkWidth = () => {
      setIsMobileScreen(window.innerWidth < 800);
    };
    checkWidth();
    window.addEventListener('resize', checkWidth);
    return () => window.removeEventListener('resize', checkWidth);
  }, []);

  const withGatewayUrl = (path: string) => {
    const q = routeMode === 'CLOUD_RELAY' && selectedGatewayId ? `?gatewayId=${encodeURIComponent(selectedGatewayId)}` : '';
    return `${activeHttpBase}${path}${q}`;
  };

  // Trigger manual actuator override with UUID, expiry, and bounded duration
  const handleTriggerCommand = async (actuatorId: string, durationSec: number): Promise<boolean> => {
    if (routeMode === 'DEMO' || !activeHttpBase) {
      return true;
    }
    const now = Date.now();
    const payload = {
      command_id: crypto.randomUUID ? crypto.randomUUID() : 'cmd-' + Math.random().toString(36).substring(2, 9),
      farm_id: 'farm-akl-001',
      zone_id: 'zone-1',
      actuator_id: actuatorId,
      action: 'RUN_TIMED',
      duration_sec: durationSec,
      issued_by: 'web-scada-operator',
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 10000).toISOString()
    };

    try {
      const res = await fetch(withGatewayUrl('/api/commands'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (e) {
      console.error('[Command Send Failed]', e);
      return false;
    }
  };

  // Acknowledge Alarm
  const handleAcknowledgeAlarm = async (alarmId: string) => {
    if (routeMode === 'DEMO' || !activeHttpBase) {
      return;
    }
    try {
      await fetch(withGatewayUrl(`/api/alarms/${encodeURIComponent(alarmId)}/ack`), { method: 'POST' });
    } catch (e) {
      console.error('[Ack Alarm Failed]', e);
    }
  };

  // Save Setpoints
  const handleSaveSetpoint = async (newSetpoint: ZoneSetpoint) => {
    if (routeMode === 'DEMO' || !activeHttpBase) {
      return;
    }
    try {
      await fetch(withGatewayUrl('/api/setpoints'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSetpoint)
      });
    } catch (e) {
      console.error('[Save Setpoints Failed]', e);
    }
  };

  const handleSignOut = () => {
    saveScadaSession(null);
    setSession(null);
  };

  if (!session) {
    return <ScadaLoginScreen onSignedIn={setSession} />;
  }

  if (isMobileScreen) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF' }}>
        <PhoneAppView
          farms={farms}
          onFarmsChange={setFarms}
          activeFarmIndex={currentFarmIndex}
          onActiveFarmIndexChange={setCurrentFarmIndex}
          metrics={metrics}
          telemetryHistory={telemetryHistory}
          actuators={actuators}
          active_alarms={active_alarms}
          setpoint={setpoint}
          connectionStatus={connectionStatus}
          routeMode={routeMode}
          activeHttpBase={activeHttpBase}
          gatewayTelemetry={gatewayTelemetry}
          userRole={session.role}
          sessionEmail={session.email}
          onSignOut={handleSignOut}
          onScanGateway={scanUsbBus}
          onPingGateway={() => sendPing('Ping from SCADA Mobile View')}
          onToggleTestTelemetry={toggleTestTelemetry}
          onScanWifi={scanWifiNetworks}
          onConfigureWifi={configureWifi}
          onUpdateLicense={updateLicense}
          onTriggerCommand={handleTriggerCommand}
          onAcknowledgeAlarm={handleAcknowledgeAlarm}
          isStandaloneMobile={true}
        />
        <SetpointsModal
          isOpen={isSetpointsOpen}
          onClose={() => setIsSetpointsOpen(false)}
          setpoint={setpoint}
          onSaveSetpoint={handleSaveSetpoint}
        />
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#F8FAFC' }}>
      {viewMode === 'mobile' ? (
        <main style={{ padding: '24px', maxWidth: '1440px', margin: '0 auto' }}>
          <div style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              onClick={() => setViewMode('desktop')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 16px',
                backgroundColor: '#0F172A',
                color: '#FFFFFF',
                borderRadius: '8px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              ← Back to FarmOS 3D Digital Twin Map
            </button>
            <span style={{ fontSize: '12px', color: '#64748B' }}>
              Autogrow Mobile App v3.0 Preview Mode · {session.role.toUpperCase()}
            </span>
          </div>

          <PhoneAppView
            farms={farms}
            onFarmsChange={setFarms}
            activeFarmIndex={currentFarmIndex}
            onActiveFarmIndexChange={setCurrentFarmIndex}
            metrics={metrics}
            telemetryHistory={telemetryHistory}
            actuators={actuators}
            active_alarms={active_alarms}
            setpoint={setpoint}
            connectionStatus={connectionStatus}
            routeMode={routeMode}
            activeHttpBase={activeHttpBase}
            gatewayTelemetry={gatewayTelemetry}
            userRole={session.role}
            sessionEmail={session.email}
            onSignOut={handleSignOut}
            onScanGateway={scanUsbBus}
            onPingGateway={() => sendPing('Ping from SCADA Mobile View')}
            onToggleTestTelemetry={toggleTestTelemetry}
            onScanWifi={scanWifiNetworks}
            onConfigureWifi={configureWifi}
            onUpdateLicense={updateLicense}
            onTriggerCommand={handleTriggerCommand}
            onAcknowledgeAlarm={handleAcknowledgeAlarm}
            isStandaloneMobile={false}
          />
        </main>
      ) : (
        <FarmOSControlCenter
          session={session}
          onSignOut={handleSignOut}
          farms={farms}
          onFarmsChange={setFarms}
          activeFarmIndex={currentFarmIndex}
          onActiveFarmIndexChange={setCurrentFarmIndex}
          metrics={metrics}
          telemetryHistory={telemetryHistory}
          cropCycles={cropCycles}
          yieldBatches={yieldBatches}
          bestYieldByCrop={bestYieldByCrop}
          actuators={actuators}
          active_alarms={active_alarms}
          setpoint={setpoint}
          connectionStatus={connectionStatus}
          routeMode={routeMode}
          activeHttpBase={activeHttpBase}
          lanUrl={lanUrl}
          cloudUrl={cloudUrl}
          selectedGatewayId={selectedGatewayId}
          discoveredGateways={discoveredGateways}
          linkNotice={linkNotice}
          gatewayTelemetry={gatewayTelemetry}
          onConfigureGateways={configureGateways}
          onDiscoverGateways={discoverGateways}
          onSelectDiscoveredGateway={selectDiscoveredGateway}
          onResetToDemo={resetToDemo}
          onScanUsbBus={scanUsbBus}
          onSendPing={sendPing}
          onEmitTestAlarm={emitTestAlarm}
          onToggleTestTelemetry={toggleTestTelemetry}
          onRecordYieldBatch={recordYieldBatch}
          onApplyWinningYieldRecipe={applyWinningYieldRecipe}
          onScanWifi={scanWifiNetworks}
          onConfigureWifi={configureWifi}
          onUpdateLicense={updateLicense}
          onToggleViewMode={setViewMode}
          onOpenSetpoints={() => setIsSetpointsOpen(true)}
          onTriggerCommand={handleTriggerCommand}
          onSaveSetpoint={handleSaveSetpoint}
          onAcknowledgeAlarm={handleAcknowledgeAlarm}
        />
      )}

      <SetpointsModal
        isOpen={isSetpointsOpen}
        onClose={() => setIsSetpointsOpen(false)}
        setpoint={setpoint}
        onSaveSetpoint={handleSaveSetpoint}
      />
    </div>
  );
}
