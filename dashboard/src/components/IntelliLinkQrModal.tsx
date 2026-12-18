import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Printer, QrCode, X } from 'lucide-react';

export interface IntelliLinkQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialGatewayId?: string;
  initialHardwareUid?: string;
  initialMdnsHost?: string;
  initialLanUrl?: string;
  initialCloudUrl?: string;
  initialWifiSsid?: string;
  initialSetupApSsid?: string;
}

export const IntelliLinkQrModal: React.FC<IntelliLinkQrModalProps> = ({
  isOpen,
  onClose,
  initialGatewayId,
  initialHardwareUid,
  initialMdnsHost,
  initialLanUrl,
  initialCloudUrl,
  initialWifiSsid,
  initialSetupApSsid,
}) => {
  const defaultId = initialGatewayId || 'intellilink-qcil0321061';
  const [gatewayId, setGatewayId] = useState(defaultId);
  const [hardwareUid, setHardwareUid] = useState(
    initialHardwareUid || '258b62dce9fdef989d52817c9d29ad3d'
  );
  const [mdnsHost, setMdnsHost] = useState(
    initialMdnsHost || `${defaultId}.local`
  );
  const [lanUrl, setLanUrl] = useState(
    initialLanUrl || 'http://10.60.23.237:8080'
  );
  const [cloudUrl, setCloudUrl] = useState(initialCloudUrl || '');
  const [setupApSsid, setSetupApSsid] = useState(
    initialSetupApSsid || `IntelliLink-Setup-${defaultId.slice(-3)}`
  );
  const [setupApPw, setSetupApPw] = useState('raspberry');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const id = initialGatewayId || 'intellilink-qcil0321061';
    setGatewayId(id);
    setHardwareUid(initialHardwareUid || '258b62dce9fdef989d52817c9d29ad3d');
    setMdnsHost(initialMdnsHost || `${id}.local`);
    setLanUrl(initialLanUrl || 'http://10.60.23.237:8080');
    setCloudUrl(initialCloudUrl || '');
    setSetupApSsid(initialSetupApSsid || `IntelliLink-Setup-${id.slice(-3)}`);
  }, [isOpen, initialGatewayId, initialHardwareUid, initialMdnsHost, initialLanUrl, initialCloudUrl, initialSetupApSsid]);

  const payload = useMemo(() => {
    const parts = ['AG-GW', `id=${gatewayId.trim()}`];
    if (hardwareUid.trim()) parts.push(`uid=${hardwareUid.trim()}`);
    if (mdnsHost.trim()) parts.push(`mdns=${mdnsHost.trim()}`);
    if (lanUrl.trim()) parts.push(`lan=${lanUrl.trim().replace(/\/+$/, '')}`);
    if (cloudUrl.trim()) parts.push(`cloud=${cloudUrl.trim().replace(/\/+$/, '')}`);
    if (setupApSsid.trim()) parts.push(`ap=${setupApSsid.trim()}`);
    if (setupApPw.trim()) parts.push(`pw=${setupApPw.trim()}`);
    return parts.join('|');
  }, [gatewayId, hardwareUid, mdnsHost, lanUrl, cloudUrl, setupApSsid, setupApPw]);

  const qrMatrix = useMemo(() => {
    try {
      const code = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const size = code.modules.size;
      const cells: Array<{ x: number; y: number }> = [];
      for (let row = 0; row < size; row += 1) {
        for (let col = 0; col < size; col += 1) {
          if (code.modules.get(row, col)) {
            cells.push({ x: col, y: row });
          }
        }
      }
      return { size, cells };
    } catch {
      return { size: 21, cells: [] as Array<{ x: number; y: number }> };
    }
  }, [payload]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const margin = 4;
  const vb = qrMatrix.size + margin * 2;

  return (
    <div
      data-testid="scada-qr-sticker-modal"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 140,
        padding: '20px',
      }}
    >
      <div
        style={{
          backgroundColor: '#0F172A',
          border: '1px solid #334155',
          borderRadius: '12px',
          maxWidth: '680px',
          width: '100%',
          color: '#F8FAFC',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #1E293B', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <QrCode size={18} color="#34D399" />
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800 }}>
                IntelliLink Hardware Box Sticker & QR Claim Label
              </h3>
              <div style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>
                Scan from Autogrow Mobile App Camera · {initialWifiSsid ? `Wi-Fi ${initialWifiSsid}` : 'Dual-Route LAN + Cloud Provisioning'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', alignItems: 'start' }}>
          {/* Left: Physical Box Label Preview */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              color: '#0F172A',
              borderRadius: '10px',
              border: '1px solid #CBD5E1',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 800, fontFamily: 'monospace', borderBottom: '1px solid #E2E8F0', paddingBottom: '6px' }}>
              <span>AUTOGROW EDGE BRIDGE</span>
              <span>{gatewayId}</span>
            </div>

            <svg
              data-testid="scada-qr-svg"
              viewBox={`0 0 ${vb} ${vb}`}
              width={184}
              height={184}
              role="img"
              aria-label={`QR Sticker for ${gatewayId}`}
              style={{ display: 'block', backgroundColor: '#FFFFFF' }}
            >
              <rect x={0} y={0} width={vb} height={vb} fill="#FFFFFF" />
              {qrMatrix.cells.map((c, idx) => (
                <rect
                  key={idx}
                  x={c.x + margin}
                  y={c.y + margin}
                  width={1}
                  height={1}
                  fill="#0F172A"
                />
              ))}
            </svg>

            <div style={{ width: '100%', fontSize: '10px', fontFamily: 'monospace', color: '#334155', lineHeight: 1.45, borderTop: '1px solid #E2E8F0', paddingTop: '8px' }}>
              <div><strong>UID:</strong> {hardwareUid || '--'}</div>
              <div><strong>mDNS:</strong> http://{mdnsHost}:8080</div>
              <div><strong>LAN:</strong> {lanUrl}</div>
              <div><strong>Setup AP:</strong> {setupApSsid}</div>
            </div>
          </div>

          {/* Right: Sticker Parameters */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                Gateway Host / ID
              </label>
              <input
                type="text"
                value={gatewayId}
                onChange={(e) => setGatewayId(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '12px', fontFamily: 'monospace' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                mDNS Hostname (.local)
              </label>
              <input
                type="text"
                value={mdnsHost}
                onChange={(e) => setMdnsHost(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '12px', fontFamily: 'monospace' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                Known LAN URL
              </label>
              <input
                type="text"
                value={lanUrl}
                onChange={(e) => setLanUrl(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '12px', fontFamily: 'monospace' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                Cloud Relay URL (Optional)
              </label>
              <input
                type="text"
                value={cloudUrl}
                onChange={(e) => setCloudUrl(e.target.value)}
                placeholder="http://your-cloud-server:8090"
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '12px', fontFamily: 'monospace' }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                  Fallback AP SSID
                </label>
                <input
                  type="text"
                  value={setupApSsid}
                  onChange={(e) => setSetupApSsid(e.target.value)}
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '11.5px', fontFamily: 'monospace' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                  AP / Hardware Secret
                </label>
                <input
                  type="text"
                  value={setupApPw}
                  onChange={(e) => setSetupApPw(e.target.value)}
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontSize: '11.5px', fontFamily: 'monospace' }}
                />
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', marginBottom: '3px' }}>
                Canonical AG-GW String (Copyable for Testing)
              </label>
              <div
                data-testid="scada-qr-raw-payload"
                style={{
                  padding: '7px 8px',
                  borderRadius: '6px',
                  border: '1px solid #334155',
                  backgroundColor: '#020617',
                  color: '#34D399',
                  fontSize: '10.5px',
                  fontFamily: 'monospace',
                  wordBreak: 'break-all',
                }}
              >
                {payload}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={handleCopy}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: '1px solid #334155',
                  backgroundColor: '#1E293B',
                  color: '#F8FAFC',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={14} color="#34D399" /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy QR Payload'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#15803D',
                  color: '#FFFFFF',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Printer size={14} />
                Print Label
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
