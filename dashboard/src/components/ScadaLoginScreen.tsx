import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck, UserCheck, Zap } from 'lucide-react';
import {
  authenticateScadaUser,
  ENABLE_DEV_QUICK_LOGIN,
  quickEnterDevSession,
  type AppSession,
} from '../types/auth';

interface ScadaLoginScreenProps {
  onSignedIn: (session: AppSession) => void;
}

export const ScadaLoginScreen: React.FC<ScadaLoginScreenProps> = ({ onSignedIn }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await authenticateScadaUser(email, password);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSignedIn(res.session);
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#0F172A',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        color: '#F8FAFC',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '14px',
          padding: '28px',
          boxShadow: '0 24px 48px rgba(2, 6, 23, 0.55)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: '#10B981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#0F172A',
              fontWeight: 900,
              fontSize: '18px',
            }}
          >
            A
          </div>
          <div>
            <div style={{ fontSize: '17px', fontWeight: 800, letterSpacing: '-0.02em' }}>
              Autogrow SCADA Console
            </div>
            <div style={{ fontSize: '11.5px', color: '#94A3B8', fontFamily: 'monospace' }}>
              CEA Operations & IntelliLink Access
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {error && (
            <div
              data-testid="login-error-banner"
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                backgroundColor: 'rgba(220, 38, 38, 0.14)',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                color: '#FCA5A5',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#CBD5E1', marginBottom: '5px' }}>
              Work Email
            </label>
            <div style={{ position: 'relative' }}>
              <Mail size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '11px' }} />
              <input
                type="email"
                data-testid="login-email-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="grower@greenhouse.com"
                autoComplete="email"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '9px 12px 9px 32px',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  backgroundColor: '#0F172A',
                  color: '#F8FAFC',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#CBD5E1', marginBottom: '5px' }}>
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <Lock size={14} color="#64748B" style={{ position: 'absolute', left: '10px', top: '11px' }} />
              <input
                type="password"
                data-testid="login-password-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter account password"
                autoComplete="current-password"
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '9px 12px 9px 32px',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  backgroundColor: '#0F172A',
                  color: '#F8FAFC',
                  fontSize: '13px',
                  outline: 'none',
                }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            data-testid="login-submit-btn"
            style={{
              marginTop: '4px',
              padding: '10px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#10B981',
              color: '#0F172A',
              fontSize: '13px',
              fontWeight: 800,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? 'Verifying Credentials...' : 'Sign In'}
          </button>
        </form>

        {ENABLE_DEV_QUICK_LOGIN && (
          <div
            data-testid="dev-quick-login-box"
            style={{
              borderTop: '1px solid #334155',
              paddingTop: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px', fontWeight: 800, color: '#FBBF24', fontFamily: 'monospace' }}>
              <Zap size={12} />
              <span>DEV TESTING FAST LOGIN (REMOVE IN PROD BUILD)</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                data-testid="dev-login-customer-btn"
                onClick={() => onSignedIn(quickEnterDevSession('customer'))}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  backgroundColor: '#0F172A',
                  color: '#E2E8F0',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <UserCheck size={13} color="#34D399" />
                <span>Customer User</span>
              </button>
              <button
                type="button"
                data-testid="dev-login-superadmin-btn"
                onClick={() => onSignedIn(quickEnterDevSession('superadmin'))}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid #10B981',
                  backgroundColor: '#064E3B',
                  color: '#D1FAE5',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <ShieldCheck size={13} color="#34D399" />
                <span>Superadmin</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
