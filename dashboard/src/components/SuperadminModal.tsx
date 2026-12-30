import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Wifi,
  X,
} from 'lucide-react';
import {
  loadApprovedAccounts,
  saveApprovedAccounts,
  type ApprovedAccountRecord,
  type AppRole,
} from '../types/auth';
import type { GatewayHardwareTelemetry, GatewayLicenseInfo } from '../hooks/useFarmWebSocket';

interface SuperadminModalProps {
  isOpen: boolean;
  onClose: () => void;
  gatewayTelemetry: GatewayHardwareTelemetry | null;
  routeMode: 'DIRECT_LAN' | 'CLOUD_RELAY' | 'DEMO';
  onToggleTestTelemetry: (opts: {
    enabled?: boolean;
    clearTestData?: boolean;
  }) => Promise<{ ok: boolean; testGeneratorEnabled?: boolean; testRowCount?: number; error?: string }>;
  onScanWifi: () => Promise<{
    ok: boolean;
    networks: Array<{ ssid: string; signal_dbm?: number | null; encrypted?: boolean }>;
    error?: string;
  }>;
  onConfigureWifi: (ssid: string, password: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onUpdateLicense: (patch: Partial<GatewayLicenseInfo>) => Promise<{ ok: boolean; license?: GatewayLicenseInfo; error?: string }>;
}

export const SuperadminModal: React.FC<SuperadminModalProps> = ({
  isOpen,
  onClose,
  gatewayTelemetry,
  routeMode,
  onToggleTestTelemetry,
  onScanWifi,
  onConfigureWifi,
  onUpdateLicense,
}) => {
  const [activeTab, setActiveTab] = useState<'testgen' | 'wifi' | 'license' | 'users'>('testgen');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Wi-Fi Commissioning State
  const [wifiList, setWifiList] = useState<Array<{ ssid: string; signal_dbm?: number | null; encrypted?: boolean }>>([]);
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');

  // Contract / License State
  const [clientOrg, setClientOrg] = useState('Highlands Commercial Glasshouses');
  const [planTier, setPlanTier] = useState('Commercial Pro');
  const [contractStatus, setContractStatus] = useState<'ACTIVE' | 'PAUSED' | 'UPGRADE_READY'>('ACTIVE');
  const [maxControllers, setMaxControllers] = useState(6);
  const [approvedVersion, setApprovedVersion] = useState('1.0.0');

  // Client / Role Approval Registry
  const [accounts, setAccounts] = useState<ApprovedAccountRecord[]>(() => loadApprovedAccounts());
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newOrg, setNewOrg] = useState('');
  const [newRole, setNewRole] = useState<AppRole>('customer');

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setErrMsg(null);
    if (gatewayTelemetry?.license) {
      setClientOrg(gatewayTelemetry.license.client_org || 'Highlands Commercial Glasshouses');
      setPlanTier(gatewayTelemetry.license.plan_tier || 'Commercial Pro');
      const rawStatus = (gatewayTelemetry.license.contract_status || 'ACTIVE').toUpperCase();
      setContractStatus(
        rawStatus === 'PAUSED' || rawStatus === 'UPGRADE_READY' ? rawStatus : 'ACTIVE'
      );
      setMaxControllers(Number(gatewayTelemetry.license.max_controllers || 6));
      setApprovedVersion(gatewayTelemetry.license.approved_version || '1.0.0');
    }
  }, [isOpen, gatewayTelemetry?.license]);

  if (!isOpen) return null;

  const isTestOn = Boolean(gatewayTelemetry?.testGeneratorEnabled);
  const testRows = gatewayTelemetry?.testRowCount ?? 0;
  const maxTestRows = gatewayTelemetry?.maxTestRows ?? 2000;
  const isConnected = routeMode !== 'DEMO';

  const handleToggleTest = async (enabled: boolean) => {
    setBusy(true);
    setErrMsg(null);
    setFeedback(null);
    const res = await onToggleTestTelemetry({ enabled });
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Failed to toggle test reading generator.');
      return;
    }
    setFeedback(
      enabled
        ? `Test Readings ON — Pi is writing 5s readings to SQLite FIFO (${res.testRowCount ?? 0}/${maxTestRows} rows).`
        : 'Test Readings OFF — Pi returned to USB Standby.'
    );
  };

  const handleClearTest = async () => {
    setBusy(true);
    setErrMsg(null);
    setFeedback(null);
    const res = await onToggleTestTelemetry({ clearTestData: true });
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Failed to clear test readings.');
      return;
    }
    setFeedback('Cleared all TEST_GENERATOR rows from SQLite FIFO.');
  };

  const handleScanWifi = async () => {
    setBusy(true);
    setErrMsg(null);
    setFeedback(null);
    const res = await onScanWifi();
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Wi-Fi scan failed.');
      return;
    }
    setWifiList(res.networks);
    setFeedback(`Found ${res.networks.length} nearby 2.4 GHz network(s).`);
  };

  const handleSaveWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wifiSsid.trim()) {
      setErrMsg('Select or enter a 2.4 GHz Wi-Fi SSID.');
      return;
    }
    setBusy(true);
    setErrMsg(null);
    setFeedback(null);
    const res = await onConfigureWifi(wifiSsid.trim(), wifiPass);
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Failed to save Wi-Fi config.');
      return;
    }
    setWifiPass('');
    setFeedback(res.message || `Saved Wi-Fi "${wifiSsid.trim()}" on Pi.`);
  };

  const handleSaveLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg(null);
    setFeedback(null);
    const res = await onUpdateLicense({
      client_org: clientOrg.trim() || 'Highlands Commercial Glasshouses',
      plan_tier: planTier,
      contract_status: contractStatus,
      max_controllers: maxControllers,
      approved_version: approvedVersion.trim() || '1.0.0',
    });
    setBusy(false);
    if (!res.ok) {
      setErrMsg(res.error || 'Failed to save license to Pi gateway.');
      return;
    }
    setFeedback('Saved client contract, controller slots, and approved upgrade version to gateway.');
  };

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrMsg('Enter a valid email address to approve.');
      return;
    }
    const next: ApprovedAccountRecord[] = [
      ...accounts.filter((a) => a.email.toLowerCase() !== cleanEmail),
      {
        email: cleanEmail,
        fullName: newName.trim() || 'Site Operator',
        organization: newOrg.trim() || clientOrg,
        role: newRole,
        approved: true,
        planTier,
        assignedFarm: newOrg.trim() || clientOrg,
      },
    ];
    setAccounts(next);
    saveApprovedAccounts(next);
    setNewEmail('');
    setNewName('');
    setNewOrg('');
    setErrMsg(null);
    setFeedback(`Approved ${cleanEmail} as ${newRole.toUpperCase()}.`);
  };

  const toggleRole = (email: string) => {
    if (email.toLowerCase() === 'admin@autogrow.com') return;
    const next: ApprovedAccountRecord[] = accounts.map((a) =>
      a.email.toLowerCase() === email.toLowerCase()
        ? { ...a, role: a.role === 'superadmin' ? 'customer' : 'superadmin' }
        : a
    );
    setAccounts(next);
    saveApprovedAccounts(next);
  };

  const toggleApproval = (email: string) => {
    if (email.toLowerCase() === 'admin@autogrow.com') return;
    const next = accounts.map((a) =>
      a.email.toLowerCase() === email.toLowerCase() ? { ...a, approved: !a.approved } : a
    );
    setAccounts(next);
    saveApprovedAccounts(next);
  };

  return (
    <div
      data-testid="superadmin-console-modal"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 135,
        padding: '20px',
      }}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          maxWidth: '640px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          border: '1px solid #CBD5E1',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '15px 20px',
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={17} color="#34D399" />
            <span style={{ fontSize: '15px', fontWeight: 800 }}>
              Superadmin Commissioning, Upgrades & Approvals
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Sub-Navigation */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            padding: '12px 16px',
            backgroundColor: '#F8FAFC',
            borderBottom: '1px solid #E2E8F0',
            flexWrap: 'wrap',
          }}
        >
          {[
            { id: 'testgen', label: 'Test Readings (SQLite)', icon: <Activity size={13} /> },
            { id: 'wifi', label: 'On-Site Wi-Fi Setup', icon: <Wifi size={13} /> },
            { id: 'license', label: 'Contract & Upgrades', icon: <Database size={13} /> },
            { id: 'users', label: 'User Approvals', icon: <UserCheck size={13} /> },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`superadmin-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id as typeof activeTab);
                  setErrMsg(null);
                  setFeedback(null);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '7px',
                  border: active ? '1px solid #15803D' : '1px solid #CBD5E1',
                  backgroundColor: active ? '#F0FDF4' : '#FFFFFF',
                  color: active ? '#15803D' : '#334155',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {!isConnected && activeTab !== 'users' && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FCD34D',
                color: '#92400E',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              Gateway not linked yet. Open <strong>Gateway Link Settings</strong> and enter the Pi IP (e.g. <code>http://127.0.0.1:8080</code> or Pi IP) to use live gateway tools.
            </div>
          )}

          {errMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FCA5A5',
                color: '#B91C1C',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              {errMsg}
            </div>
          )}

          {feedback && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                backgroundColor: '#F0FDF4',
                border: '1px solid #86EFAC',
                color: '#15803D',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              {feedback}
            </div>
          )}

          {activeTab === 'testgen' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: '12.5px', color: '#334155', lineHeight: 1.5 }}>
                When no physical sensors are plugged into the Pi yet, switch <strong>Test Readings ON</strong> so the Pi writes real 5-second EC/pH/VPD/VWC samples into its <strong>SQLite FIFO ring buffer</strong> (capped at <code>{maxTestRows}</code> rows; auto-turns OFF if USB hardware attaches or after 30 min).
              </div>

              <div
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#0F172A' }}>
                    Stream Status:{' '}
                    <span style={{ color: isTestOn ? '#D97706' : '#15803D' }}>
                      {isTestOn ? 'TEST GENERATOR ACTIVE' : gatewayTelemetry?.controllerAttached ? 'USB HARDWARE LIVE' : 'STANDBY (OFF)'}
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#64748B', fontFamily: 'monospace', marginTop: '2px' }}>
                    SQLite FIFO Test Rows: {testRows} / {maxTestRows} · Live USB Rows: {gatewayTelemetry?.liveRowCount ?? 0}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    data-testid="superadmin-toggle-test-btn"
                    disabled={busy || !isConnected}
                    onClick={() => void handleToggleTest(!isTestOn)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: isTestOn ? '#B45309' : '#15803D',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: busy || !isConnected ? 'not-allowed' : 'pointer',
                      opacity: busy || !isConnected ? 0.6 : 1,
                    }}
                  >
                    {isTestOn ? 'Turn Test Readings OFF' : 'Turn Test Readings ON'}
                  </button>
                  <button
                    type="button"
                    data-testid="superadmin-clear-test-btn"
                    disabled={busy || !isConnected}
                    onClick={() => void handleClearTest()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid #FCA5A5',
                      backgroundColor: '#FEF2F2',
                      color: '#DC2626',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: busy || !isConnected ? 'not-allowed' : 'pointer',
                      opacity: busy || !isConnected ? 0.6 : 1,
                    }}
                  >
                    <Trash2 size={13} />
                    <span>Clear Test Data</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'wifi' && (
            <form onSubmit={handleSaveWifi} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: '12px', color: '#334155', fontWeight: 700 }}>
                  On-Site Farm Wi-Fi Commissioning (2.4 GHz, zero SSH)
                </div>
                <button
                  type="button"
                  disabled={busy || !isConnected}
                  onClick={() => void handleScanWifi()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 10px',
                    borderRadius: '7px',
                    border: '1px solid #CBD5E1',
                    backgroundColor: '#F8FAFC',
                    color: '#0F172A',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <RefreshCw size={12} />
                  <span>Scan Wi-Fi</span>
                </button>
              </div>

              {wifiList.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {wifiList.map((net) => (
                    <button
                      key={net.ssid}
                      type="button"
                      onClick={() => setWifiSsid(net.ssid)}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '6px',
                        border: wifiSsid === net.ssid ? '1px solid #15803D' : '1px solid #CBD5E1',
                        backgroundColor: wifiSsid === net.ssid ? '#F0FDF4' : '#FFFFFF',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {net.ssid} {net.signal_dbm != null ? `(${net.signal_dbm} dBm)` : ''}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Farm Router SSID (2.4 GHz)
                </label>
                <input
                  type="text"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                  placeholder="e.g. Highlands_Greenhouse_2.4G"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Wi-Fi Password
                </label>
                <input
                  type="password"
                  value={wifiPass}
                  onChange={(e) => setWifiPass(e.target.value)}
                  placeholder="Router WPA2 password"
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px' }}
                />
              </div>

              <button
                type="submit"
                disabled={busy || !isConnected}
                style={{
                  padding: '9px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: busy || !isConnected ? 'not-allowed' : 'pointer',
                  opacity: busy || !isConnected ? 0.6 : 1,
                }}
              >
                Save Wi-Fi Credentials to Pi
              </button>
            </form>
          )}

          {activeTab === 'license' && (
            <form onSubmit={handleSaveLicense} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Customer Farm Organization
                </label>
                <input
                  type="text"
                  value={clientOrg}
                  onChange={(e) => setClientOrg(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Contract Tier
                  </label>
                  <select
                    value={planTier}
                    onChange={(e) => setPlanTier(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', backgroundColor: '#FFFFFF' }}
                  >
                    <option value="Starter Single-Bay">Starter Single-Bay</option>
                    <option value="Commercial Pro">Commercial Pro</option>
                    <option value="Enterprise Multi-Farm">Enterprise Multi-Farm</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Contract / Update Status
                  </label>
                  <select
                    value={contractStatus}
                    onChange={(e) => setContractStatus(e.target.value as typeof contractStatus)}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', backgroundColor: '#FFFFFF' }}
                  >
                    <option value="ACTIVE">ACTIVE (Paid & Current)</option>
                    <option value="UPGRADE_READY">UPGRADE_READY (Approve Release)</option>
                    <option value="PAUSED">PAUSED (Lock New Upgrades)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Licensed Controller Slots
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={maxControllers}
                    onChange={(e) => setMaxControllers(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Approved Software Version
                  </label>
                  <input
                    type="text"
                    value={approvedVersion}
                    onChange={(e) => setApprovedVersion(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', fontFamily: 'monospace' }}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !isConnected}
                style={{
                  padding: '9px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#15803D',
                  color: '#FFFFFF',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: busy || !isConnected ? 'not-allowed' : 'pointer',
                  opacity: busy || !isConnected ? 0.6 : 1,
                }}
              >
                Push Contract & Upgrade Entitlement to Gateway
              </button>
            </form>
          )}

          {activeTab === 'users' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                Approve which emails are Customers vs. Admins/Installers for SCADA & Phone access.
              </div>
              <form onSubmit={handleAddAccount} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="client@farm.com"
                  style={{ padding: '7px 9px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Full Name"
                  style={{ padding: '7px 9px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
                <input
                  type="text"
                  value={newOrg}
                  onChange={(e) => setNewOrg(e.target.value)}
                  placeholder="Assigned Farm"
                  style={{ padding: '7px 9px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
                <div style={{ display: 'flex', gap: '6px' }}>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as AppRole)}
                    style={{ flex: 1, padding: '7px 9px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', backgroundColor: '#FFFFFF' }}
                  >
                    <option value="customer">Customer</option>
                    <option value="superadmin">Superadmin</option>
                  </select>
                  <button
                    type="submit"
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#15803D',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Approve
                  </button>
                </div>
              </form>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {accounts.map((acc) => (
                  <div
                    key={acc.email}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      backgroundColor: '#F8FAFC',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 800, color: '#0F172A' }}>
                        {acc.fullName} · <span style={{ fontFamily: 'monospace' }}>{acc.email}</span>
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#64748B' }}>
                        {acc.assignedFarm} · {acc.approved ? 'APPROVED' : 'SUSPENDED'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => toggleRole(acc.email)}
                        style={{
                          padding: '4px 8px',
                          borderRadius: '5px',
                          border: '1px solid #CBD5E1',
                          backgroundColor: acc.role === 'superadmin' ? '#064E3B' : '#FFFFFF',
                          color: acc.role === 'superadmin' ? '#34D399' : '#334155',
                          fontSize: '10.5px',
                          fontWeight: 800,
                          cursor: acc.email === 'admin@autogrow.com' ? 'default' : 'pointer',
                        }}
                      >
                        {acc.role.toUpperCase()}
                      </button>
                      {acc.email !== 'admin@autogrow.com' && (
                        <button
                          type="button"
                          onClick={() => toggleApproval(acc.email)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '3px',
                            padding: '4px 8px',
                            borderRadius: '5px',
                            border: '1px solid #CBD5E1',
                            backgroundColor: acc.approved ? '#F0FDF4' : '#FEF2F2',
                            color: acc.approved ? '#15803D' : '#DC2626',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <CheckCircle2 size={11} />
                          <span>{acc.approved ? 'Active' : 'Revoked'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
