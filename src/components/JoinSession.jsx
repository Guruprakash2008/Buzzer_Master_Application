import { useEffect, useState } from 'react';
import { ArrowLeft, Loader2, UserPlus } from 'lucide-react';
import { formatSupabaseError, requireSupabase } from '../lib/supabaseClient';
import {
  generateClientToken,
  getStoredParticipantForCode,
  saveParticipantSession,
} from '../lib/sessionStorage';

export function JoinSession({ initialCode = '', onBack, onJoined }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const clean = code.trim().toUpperCase();
    if (clean.length === 6) {
      const existing = getStoredParticipantForCode(clean);
      if (existing?.name && !name) {
        setName(existing.name);
      }
    }
  }, [code, name]);

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');

    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim().replace(/\s+/g, ' ');

    if (cleanCode.length !== 6) {
      setError('Enter the 6-character session code shared by your host.');
      return;
    }

    if (cleanName.length < 2 || cleanName.length > 32) {
      setError('Your display name must be between 2 and 32 characters.');
      return;
    }

    setLoading(true);
    try {
      const sb = requireSupabase();
      const stored = getStoredParticipantForCode(cleanCode);
      const clientToken = stored?.clientToken || generateClientToken();

      const { data, error: rpcError } = await sb.rpc('join_buzz_session', {
        p_session_code: cleanCode,
        p_name: cleanName,
        p_client_token: clientToken,
      });

      if (rpcError) throw rpcError;

      const participantSession = {
        sessionId: data.session.id,
        sessionCode: data.session.code,
        sessionTitle: data.session.title,
        participantId: data.participant.id,
        name: data.participant.name,
        clientToken,
      };

      saveParticipantSession(participantSession);
      onJoined(participantSession);
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to join session'));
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
        <UserPlus size={24} color="#06b6d4" />
        <h2 style={{ fontSize: '1.45rem' }}>Join Live Session</h2>
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', marginBottom: 20 }}>
        Enter the session code from your host and pick your player name to enter the waiting room.
      </p>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      <form onSubmit={handleJoin} className="stack-col" style={{ gap: 16 }}>
        <div className="field-group">
          <label className="field-label" htmlFor="join-session-code">
            Session Code
          </label>
          <input
            id="join-session-code"
            type="text"
            className="input input-code"
            placeholder="K7M9P2"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            required
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="join-player-name">
            Your Name
          </label>
          <input
            id="join-player-name"
            type="text"
            className="input"
            placeholder="e.g. Jordan"
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
          {loading ? (
            <>
              <Loader2 size={18} className="spin" />
              <span>Joining Room...</span>
            </>
          ) : (
            <>
              <UserPlus size={18} />
              <span>Enter Waiting Room</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
