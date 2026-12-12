import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';
import { isSoundMuted, setSoundMuted } from './lib/sound';
import {
  clearActiveParticipantSession,
  getActiveParticipantSession,
} from './lib/sessionStorage';
import { Header } from './components/Header';
import { HomePage } from './components/HomePage';
import { HostAuth } from './components/HostAuth';
import { HostDashboard } from './components/HostDashboard';
import { JoinSession } from './components/JoinSession';
import { ParticipantDashboard } from './components/ParticipantDashboard';
import { ConnectionBanner } from './components/ConnectionBanner';

function parseUrlParams() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code')?.trim().toUpperCase() || '';
  const invite = params.get('invite')?.trim().toUpperCase() || '';
  return { code, invite };
}

export function App() {
  const initialParams = parseUrlParams();

  const [view, setView] = useState(() => {
    if (initialParams.code && initialParams.invite) return 'host-auth';
    if (initialParams.code) return 'join';
    const savedParticipant = getActiveParticipantSession();
    if (savedParticipant?.sessionId && savedParticipant?.participantId) {
      return 'participant-dashboard';
    }
    return 'home';
  });

  const [joinCode, setJoinCode] = useState(initialParams.code || '');
  const [pendingInvite, setPendingInvite] = useState(
    initialParams.code && initialParams.invite
      ? { code: initialParams.code, invite: initialParams.invite }
      : null
  );
  const [authUser, setAuthUser] = useState(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [participantSession, setParticipantSession] = useState(() => getActiveParticipantSession());
  const [muted, setMuted] = useState(() => isSoundMuted());

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const user = data?.session?.user || null;
      setAuthUser(user);
      setAuthReady(true);
      if (user && initialParams.code && initialParams.invite) {
        setView('host-dashboard');
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user || null;
      setAuthUser(user);
      if (!user) {
        setView((prev) => (prev === 'host-dashboard' ? 'host-auth' : prev));
      }
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, [initialParams.code, initialParams.invite]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const handleGoHome = () => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setPendingInvite(null);
    setView('home');
  };

  const handleCreateSessionClick = () => {
    if (authUser) {
      setView('host-dashboard');
    } else {
      setView('host-auth');
    }
  };

  const handleJoinSessionClick = (prefillCode = '') => {
    setJoinCode(prefillCode);
    setView('join');
  };

  const handleHostSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAuthUser(null);
    setView('home');
  };

  const handleLeaveParticipant = () => {
    clearActiveParticipantSession();
    setParticipantSession(null);
    setView('home');
  };

  return (
    <div className="app-shell">
      <Header
        onGoHome={handleGoHome}
        showHomeButton={view !== 'home'}
        muted={muted}
        onToggleMute={handleToggleMute}
        userEmail={authUser?.email || null}
        onSignOut={authUser ? handleHostSignOut : null}
      />

      <main className="main-container">
        {!isSupabaseConfigured && view === 'home' && <ConnectionBanner />}

        {view === 'home' && (
          <HomePage
            onCreateSession={handleCreateSessionClick}
            onJoinSession={handleJoinSessionClick}
          />
        )}

        {view === 'host-auth' && (
          <HostAuth
            onBack={handleGoHome}
            pendingInvite={pendingInvite}
            onAuthSuccess={(user) => {
              setAuthUser(user);
              setView('host-dashboard');
            }}
          />
        )}

        {view === 'host-dashboard' && authReady && authUser && (
          <HostDashboard
            user={authUser}
            pendingInvite={pendingInvite}
            onClearPendingInvite={() => {
              setPendingInvite(null);
              if (typeof window !== 'undefined' && window.location.search) {
                window.history.replaceState({}, '', window.location.pathname);
              }
            }}
          />
        )}

        {view === 'join' && (
          <JoinSession
            initialCode={joinCode}
            onBack={handleGoHome}
            onJoined={(sessionData) => {
              setParticipantSession(sessionData);
              setView('participant-dashboard');
            }}
          />
        )}

        {view === 'participant-dashboard' && participantSession && (
          <ParticipantDashboard
            participantSession={participantSession}
            onLeave={handleLeaveParticipant}
          />
        )}
      </main>
    </div>
  );
}

export default App;
