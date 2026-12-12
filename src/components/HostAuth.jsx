import { useState } from 'react';
import { Lock, Mail, User, ArrowLeft, ShieldCheck, Loader2 } from 'lucide-react';
import { formatSupabaseError, requireSupabase } from '../lib/supabaseClient';

export function HostAuth({ onBack, onAuthSuccess, pendingInvite }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hostName, setHostName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!cleanEmail || password.length < 6) {
      setError('Enter a valid email and a password of at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const sb = requireSupabase();
      if (mode === 'signup') {
        const { data, error: signUpError } = await sb.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              display_name: hostName.trim() || cleanEmail.split('@')[0],
            },
          },
        });
        if (signUpError) throw signUpError;

        if (!data.session) {
          setInfo(
            'Account created! Check your email inbox to confirm your address, then sign in.'
          );
          setMode('signin');
          return;
        }
        onAuthSuccess(data.session.user);
      } else {
        const { data, error: signInError } = await sb.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) throw signInError;
        onAuthSuccess(data.user);
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'Authentication failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-card auth-card">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={onBack}
        style={{ marginBottom: 16 }}
      >
        <ArrowLeft size={15} />
        <span>Back to Home</span>
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <ShieldCheck size={24} color="#8b5cf6" />
        <h2 style={{ fontSize: '1.45rem' }}>Host Authentication</h2>
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', marginBottom: 18 }}>
        {pendingInvite
          ? `Sign in or create a host account to join session ${pendingInvite.code} as an authorized co-host.`
          : 'Sign in with your Supabase host account to create, manage, or co-host live buzzer sessions.'}
      </p>

      <div className="tab-switch">
        <button
          type="button"
          className={`tab-btn ${mode === 'signin' ? 'active' : ''}`}
          onClick={() => {
            setMode('signin');
            setError('');
            setInfo('');
          }}
        >
          Sign In
        </button>
        <button
          type="button"
          className={`tab-btn ${mode === 'signup' ? 'active' : ''}`}
          onClick={() => {
            setMode('signup');
            setError('');
            setInfo('');
          }}
        >
          Create Host Account
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}
      {info && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          {info}
        </div>
      )}

      <form onSubmit={handleSubmit} className="stack-col" style={{ gap: 14 }}>
        {mode === 'signup' && (
          <div className="field-group">
            <label className="field-label" htmlFor="host-display-name">
              Host Display Name
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="host-display-name"
                type="text"
                className="input"
                placeholder="e.g. QuizMaster Alex"
                value={hostName}
                onChange={(e) => setHostName(e.target.value)}
                maxLength={40}
              />
            </div>
          </div>
        )}

        <div className="field-group">
          <label className="field-label" htmlFor="host-email">
            <Mail size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Email Address
          </label>
          <input
            id="host-email"
            type="email"
            className="input"
            placeholder="host@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="host-password">
            <Lock size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Password
          </label>
          <input
            id="host-password"
            type="password"
            className="input"
            placeholder="Minimum 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          />
        </div>

        <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
          {loading ? (
            <>
              <Loader2 size={18} className="spin" />
              <span>{mode === 'signup' ? 'Creating Account...' : 'Signing In...'}</span>
            </>
          ) : (
            <>
              <User size={18} />
              <span>{mode === 'signup' ? 'Create Host Account' : 'Sign In as Host'}</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
