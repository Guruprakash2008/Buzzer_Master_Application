import { Volume2, VolumeX, Zap, Wifi, WifiOff, Loader2, LogOut, Home } from 'lucide-react';

export function Header({
  onGoHome,
  showHomeButton = false,
  muted,
  onToggleMute,
  connectionStatus,
  userEmail,
  onSignOut,
}) {
  const renderConnectionPill = () => {
    if (!connectionStatus) return null;
    if (connectionStatus === 'SUBSCRIBED') {
      return (
        <span className="pill pill-live" title="Realtime connected">
          <Wifi size={14} />
          Live Sync
        </span>
      );
    }
    if (connectionStatus === 'CONNECTING') {
      return (
        <span className="pill pill-waiting" title="Connecting to Realtime">
          <Loader2 size={14} className="spin" />
          Connecting
        </span>
      );
    }
    return (
      <span className="pill pill-stopped" title={`Realtime status: ${connectionStatus}`}>
        <WifiOff size={14} />
        Reconnecting
      </span>
    );
  };

  return (
    <header className="app-header">
      <div className="header-inner">
        <button
          type="button"
          className="brand-button"
          onClick={onGoHome}
          aria-label="Go to BuzzMaster Home"
        >
          <span className="brand-logo-badge">
            <Zap size={20} strokeWidth={2.5} />
          </span>
          <span className="brand-text">BuzzMaster</span>
        </button>

        <div className="header-actions">
          {renderConnectionPill()}

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            title={muted ? 'Sound Muted (click to enable)' : 'Sound Enabled (click to mute)'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            <span>{muted ? 'Muted' : 'Sound'}</span>
          </button>

          {userEmail && (
            <span className="pill pill-neutral" title={`Signed in as ${userEmail}`}>
              {userEmail}
            </span>
          )}

          {showHomeButton && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onGoHome}>
              <Home size={15} />
              <span>Home</span>
            </button>
          )}

          {onSignOut && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onSignOut}>
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
