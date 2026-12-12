import { AlertTriangle, WifiOff, Loader2 } from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabaseClient';

export function ConnectionBanner({ loading, error, connectionStatus }) {
  if (!isSupabaseConfigured) {
    return (
      <div className="alert alert-warning" style={{ marginBottom: 20 }}>
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Supabase environment variables missing.</strong> Copy{' '}
          <code>.env.example</code> to <code>.env</code>, set{' '}
          <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, and run{' '}
          <code>supabase/schema.sql</code> in your Supabase SQL Editor.
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error" style={{ marginBottom: 20 }}>
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>{error}</div>
      </div>
    );
  }

  if (connectionStatus && connectionStatus !== 'SUBSCRIBED' && connectionStatus !== 'CONNECTING') {
    return (
      <div className="alert alert-warning" style={{ marginBottom: 20 }}>
        <WifiOff size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          Realtime connection interrupted ({connectionStatus}). Attempting automatic reconnect...
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="alert alert-info" style={{ marginBottom: 20 }}>
        <Loader2 size={18} className="spin" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>Syncing live session state...</div>
      </div>
    );
  }

  return null;
}
