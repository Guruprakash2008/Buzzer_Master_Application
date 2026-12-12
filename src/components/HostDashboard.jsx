import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  PlusCircle,
  Copy,
  Check,
  Users,
  Trophy,
  AlertTriangle,
  UserCheck,
  KeyRound,
  Share2,
  Loader2,
  Power,
  Sparkles,
  Clock,
} from 'lucide-react';
import { formatSupabaseError, requireSupabase, supabase } from '../lib/supabaseClient';
import { getActiveHostSessionId, saveActiveHostSessionId } from '../lib/sessionStorage';
import { useSessionRealtime } from '../hooks/useSessionRealtime';
import { playCountdownTick, playRoundStart, playWinnerFanfare } from '../lib/sound';
import { ConnectionBanner } from './ConnectionBanner';
import { RoundHistory } from './RoundHistory';

export function HostDashboard({ user, pendingInvite, onClearPendingInvite }) {
  const [mySessions, setMySessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(() => getActiveHostSessionId());
  const [loadingSessions, setLoadingSessions] = useState(true);

  const [newTitle, setNewTitle] = useState('BuzzMaster Live Challenge');
  const [hostName, setHostName] = useState(
    user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'Host'
  );

  const [cohostCode, setCohostCode] = useState(pendingInvite?.code || '');
  const [cohostToken, setCohostToken] = useState(pendingInvite?.invite || '');
  const [showCohostJoin, setShowCohostJoin] = useState(Boolean(pendingInvite));

  const [countdownOption, setCountdownOption] = useState(0);
  const [countdownLeft, setCountdownLeft] = useState(0);

  const [inviteData, setInviteData] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackSuccess, setFeedbackSuccess] = useState('');

  const presenceUser = useMemo(
    () => ({
      key: `host-${user.id}`,
      hostUserId: user.id,
      role: 'host',
    }),
    [user.id]
  );

  const {
    session,
    rounds,
    currentRound,
    currentWinner,
    participants,
    connectedCount,
    winners,
    hosts,
    warnings,
    connectionStatus,
    loading: sessionLoading,
    error: realtimeError,
  } = useSessionRealtime({
    sessionId: selectedSessionId,
    isHost: true,
    presenceUser,
  });

  const loadMySessions = useCallback(async () => {
    if (!supabase || !user?.id) return;
    setLoadingSessions(true);
    try {
      const { data, error } = await supabase
        .from('hosts')
        .select('session_id, role, sessions ( id, code, title, status, created_at )')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const list = (data || [])
        .map((row) => ({
          ...(row.sessions || {}),
          hostRole: row.role,
        }))
        .filter((s) => s.id);

      setMySessions(list);

      if (selectedSessionId && !list.some((s) => s.id === selectedSessionId)) {
        const fallbackId = list[0]?.id || null;
        setSelectedSessionId(fallbackId);
        saveActiveHostSessionId(fallbackId);
      } else if (!selectedSessionId && list.length > 0 && !pendingInvite) {
        const activeOrFirst = list.find((s) => s.status !== 'ended') || list[0];
        setSelectedSessionId(activeOrFirst.id);
        saveActiveHostSessionId(activeOrFirst.id);
      }
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, 'Could not load your host sessions'));
    } finally {
      setLoadingSessions(false);
    }
  }, [user?.id, selectedSessionId, pendingInvite]);

  useEffect(() => {
    loadMySessions();
  }, [loadMySessions]);

  // Auto-accept co-host invite if arrived via URL parameters
  const inviteProcessedRef = useRef(false);
  useEffect(() => {
    if (!pendingInvite || inviteProcessedRef.current) return;
    inviteProcessedRef.current = true;

    const acceptFromUrl = async () => {
      setActionLoading('accept_invite');
      setFeedbackError('');
      try {
        const sb = requireSupabase();
        const { data, error } = await sb.rpc('accept_host_invite', {
          p_session_code: pendingInvite.code,
          p_invite_token: pendingInvite.invite,
          p_host_name: hostName,
        });
        if (error) throw error;

        setSelectedSessionId(data.session.id);
        saveActiveHostSessionId(data.session.id);
        setShowCohostJoin(false);
        setFeedbackSuccess(`Joined session ${data.session.code} as an authorized co-host!`);
        onClearPendingInvite?.();
        await loadMySessions();
      } catch (err) {
        setFeedbackError(formatSupabaseError(err, 'Could not accept co-host invitation'));
      } finally {
        setActionLoading('');
      }
    };

    acceptFromUrl();
  }, [pendingInvite, hostName, onClearPendingInvite, loadMySessions]);

  // Sound cues when winner arrives or round turns live
  const prevWinnerIdRef = useRef(null);
  const prevRoundStatusRef = useRef(null);

  useEffect(() => {
    if (currentWinner?.id && currentWinner.id !== prevWinnerIdRef.current) {
      playWinnerFanfare();
    }
    prevWinnerIdRef.current = currentWinner?.id || null;
  }, [currentWinner?.id]);

  useEffect(() => {
    if (
      currentRound?.status === 'live' &&
      prevRoundStatusRef.current &&
      prevRoundStatusRef.current !== 'live'
    ) {
      playRoundStart();
    }
    prevRoundStatusRef.current = currentRound?.status || null;
  }, [currentRound?.status]);

  // Countdown tick & automatic transition to live
  const countdownActivatedRef = useRef(null);
  useEffect(() => {
    if (!currentRound || currentRound.status !== 'countdown' || !currentRound.countdown_ends_at) {
      setCountdownLeft(0);
      countdownActivatedRef.current = null;
      return;
    }

    let lastSecondTick = null;

    const updateTimer = async () => {
      const msLeft = new Date(currentRound.countdown_ends_at).getTime() - Date.now();
      const secs = Math.max(0, Math.ceil(msLeft / 1000));
      setCountdownLeft(secs);

      if (secs > 0 && secs !== lastSecondTick) {
        lastSecondTick = secs;
        playCountdownTick(secs === 1);
      }

      if (msLeft <= 0 && countdownActivatedRef.current !== currentRound.id) {
        countdownActivatedRef.current = currentRound.id;
        try {
          const sb = requireSupabase();
          await sb.rpc('host_control_round', {
            p_session_id: session.id,
            p_action: 'activate_countdown',
            p_countdown_seconds: 0,
          });
        } catch {
          // Another co-host or participant buzz may already have promoted it
        }
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 150);
    return () => clearInterval(interval);
  }, [currentRound, session?.id]);

  const handleCopy = async (label, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(''), 1800);
    } catch {
      setFeedbackError('Clipboard permission denied. Copy the text manually.');
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    setFeedbackError('');
    setFeedbackSuccess('');
    setActionLoading('create');

    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('create_buzz_session', {
        p_title: newTitle.trim() || 'BuzzMaster Live Session',
        p_host_name: hostName.trim(),
      });
      if (error) throw error;

      setInviteData(null);
      setSelectedSessionId(data.session.id);
      saveActiveHostSessionId(data.session.id);
      setFeedbackSuccess(`Session ${data.session.code} created! Share the code with players.`);
      await loadMySessions();
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, 'Failed to create session'));
    } finally {
      setActionLoading('');
    }
  };

  const handleAcceptCohostInvite = async (e) => {
    e.preventDefault();
    setFeedbackError('');
    setFeedbackSuccess('');
    setActionLoading('accept_invite');

    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('accept_host_invite', {
        p_session_code: cohostCode.trim().toUpperCase(),
        p_invite_token: cohostToken.trim().toUpperCase(),
        p_host_name: hostName.trim(),
      });
      if (error) throw error;

      setSelectedSessionId(data.session.id);
      saveActiveHostSessionId(data.session.id);
      setShowCohostJoin(false);
      setCohostCode('');
      setCohostToken('');
      setFeedbackSuccess(`Authorized as co-host for session ${data.session.code}.`);
      await loadMySessions();
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, 'Invalid or expired invite code'));
    } finally {
      setActionLoading('');
    }
  };

  const handleRoundControl = async (action) => {
    if (!session?.id) return;
    setFeedbackError('');
    setFeedbackSuccess('');
    setActionLoading(action);

    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('host_control_round', {
        p_session_id: session.id,
        p_action: action,
        p_countdown_seconds: action === 'start' ? Number(countdownOption) : 0,
      });
      if (error) throw error;
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, `Failed to execute "${action}"`));
    } finally {
      setActionLoading('');
    }
  };

  const handleGenerateInvite = async () => {
    if (!session?.id) return;
    setFeedbackError('');
    setActionLoading('invite');
    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('create_host_invite', {
        p_session_id: session.id,
        p_expires_minutes: 180,
      });
      if (error) throw error;
      setInviteData(data);
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, 'Failed to generate co-host invitation'));
    } finally {
      setActionLoading('');
    }
  };

  const handleEndSession = async () => {
    if (!session?.id) return;
    setFeedbackError('');
    setActionLoading('end_session');
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('end_buzz_session', {
        p_session_id: session.id,
      });
      if (error) throw error;
      setFeedbackSuccess('Session ended.');
      await loadMySessions();
    } catch (err) {
      setFeedbackError(formatSupabaseError(err, 'Failed to end session'));
    } finally {
      setActionLoading('');
    }
  };

  const shareJoinUrl = session
    ? `${window.location.origin}/?code=${session.code}`
    : '';
  const cohostInviteUrl =
    session && inviteData
      ? `${window.location.origin}/?code=${session.code}&invite=${inviteData.invite_token}`
      : '';

  const roundStatusPill = () => {
    const status = currentRound?.status || 'waiting';
    if (status === 'live') return <span className="pill pill-live">LIVE BUZZING</span>;
    if (status === 'countdown') return <span className="pill pill-countdown">COUNTDOWN {countdownLeft}s</span>;
    if (status === 'locked') return <span className="pill pill-locked">WINNER LOCKED</span>;
    if (status === 'stopped') return <span className="pill pill-stopped">STOPPED</span>;
    return <span className="pill pill-waiting">WAITING TO START</span>;
  };

  return (
    <div className="stack-col">
      <ConnectionBanner
        loading={loadingSessions && !session}
        error={realtimeError}
        connectionStatus={selectedSessionId ? connectionStatus : null}
      />

      {feedbackError && (
        <div className="alert alert-error">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>{feedbackError}</span>
        </div>
      )}

      {feedbackSuccess && (
        <div className="alert alert-success">
          <Check size={18} style={{ flexShrink: 0 }} />
          <span>{feedbackSuccess}</span>
        </div>
      )}

      {/* Session Creator / Switcher Bar */}
      <div className="glass-card">
        <div className="section-header" style={{ marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: '1.3rem' }}>Host Control Center</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: 2 }}>
              Create a new buzzer room, switch sessions, or join another host&apos;s room.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowCohostJoin((v) => !v)}
          >
            <KeyRound size={15} />
            <span>{showCohostJoin ? 'Hide Co-Host Join' : 'Join as Co-Host'}</span>
          </button>
        </div>

        <form
          onSubmit={handleCreateSession}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}
        >
          <div className="field-group" style={{ flex: '2 1 220px' }}>
            <label className="field-label" htmlFor="session-title-input">
              New Session Title
            </label>
            <input
              id="session-title-input"
              type="text"
              className="input"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Friday Trivia Night"
              maxLength={60}
            />
          </div>

          <div className="field-group" style={{ flex: '1 1 160px' }}>
            <label className="field-label" htmlFor="host-name-input">
              Your Host Name
            </label>
            <input
              id="host-name-input"
              type="text"
              className="input"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              maxLength={40}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={actionLoading === 'create'}
            style={{ height: 45 }}
          >
            {actionLoading === 'create' ? (
              <Loader2 size={16} className="spin" />
            ) : (
              <PlusCircle size={17} />
            )}
            <span>Create New Session</span>
          </button>

          {mySessions.length > 0 && (
            <div className="field-group" style={{ flex: '1 1 210px' }}>
              <label className="field-label" htmlFor="session-switcher">
                Your Sessions ({mySessions.length})
              </label>
              <select
                id="session-switcher"
                className="countdown-select"
                style={{ height: 45, width: '100%' }}
                value={selectedSessionId || ''}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedSessionId(id);
                  saveActiveHostSessionId(id);
                  setInviteData(null);
                }}
              >
                {mySessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.title} ({s.status})
                  </option>
                ))}
              </select>
            </div>
          )}
        </form>

        {showCohostJoin && (
          <form
            onSubmit={handleAcceptCohostInvite}
            style={{
              marginTop: 16,
              paddingTop: 16,
              borderTop: '1px solid rgba(148,163,184,0.16)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'flex-end',
            }}
          >
            <div className="field-group" style={{ flex: '1 1 150px' }}>
              <label className="field-label" htmlFor="cohost-code">
                Session Code
              </label>
              <input
                id="cohost-code"
                type="text"
                className="input mono"
                placeholder="K7M9P2"
                maxLength={6}
                value={cohostCode}
                onChange={(e) => setCohostCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field-group" style={{ flex: '2 1 210px' }}>
              <label className="field-label" htmlFor="cohost-token">
                Co-Host Invite Token
              </label>
              <input
                id="cohost-token"
                type="text"
                className="input mono"
                placeholder="Paste invite token"
                value={cohostToken}
                onChange={(e) => setCohostToken(e.target.value.toUpperCase())}
                required
              />
            </div>
            <button
              type="submit"
              className="btn btn-success"
              disabled={actionLoading === 'accept_invite'}
              style={{ height: 45 }}
            >
              {actionLoading === 'accept_invite' ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <UserCheck size={17} />
              )}
              <span>Accept Co-Host Invite</span>
            </button>
          </form>
        )}
      </div>

      {/* Active Session Dashboard */}
      {session ? (
        <>
          <div className="glass-card glass-card-highlight session-banner">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: '1.35rem' }}>{session.title}</h2>
                {roundStatusPill()}
                {session.status === 'ended' && (
                  <span className="pill pill-stopped">SESSION ENDED</span>
                )}
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: 4 }}>
                Round {currentRound?.round_number || 1} &bull; {connectedCount} online /{' '}
                {participants.length} total participants &bull; {hosts.length} authorized host
                {hosts.length === 1 ? '' : 's'}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="session-code-box">
                <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>CODE</span>
                <span className="session-code-value">{session.code}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleCopy('code', session.code)}
                  title="Copy session code"
                >
                  {copiedField === 'code' ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                </button>
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleCopy('link', shareJoinUrl)}
              >
                {copiedField === 'link' ? <Check size={15} color="#10b981" /> : <Share2 size={15} />}
                <span>{copiedField === 'link' ? 'Join Link Copied' : 'Copy Join Link'}</span>
              </button>
            </div>
          </div>

          <div className="dashboard-grid">
            {/* Left Column: Round Controls, Winner Spotlight, History */}
            <div className="stack-col">
              <div className="glass-card">
                <div className="section-header">
                  <h3 className="section-title">
                    <Sparkles size={18} color="#8b5cf6" />
                    <span>Round {currentRound?.round_number || 1} Controls</span>
                  </h3>
                  {roundStatusPill()}
                </div>

                {session.status === 'ended' ? (
                  <div className="alert alert-warning">
                    This session has ended. Create a new session above to start another game.
                  </div>
                ) : (
                  <>
                    <div className="control-bar" style={{ marginBottom: 16 }}>
                      <select
                        className="countdown-select"
                        aria-label="Countdown duration"
                        value={countdownOption}
                        onChange={(e) => setCountdownOption(Number(e.target.value))}
                        disabled={
                          currentRound?.status === 'live' ||
                          currentRound?.status === 'countdown'
                        }
                      >
                        <option value={0}>No Countdown (Instant)</option>
                        <option value={3}>3s Countdown</option>
                        <option value={5}>5s Countdown</option>
                        <option value={10}>10s Countdown</option>
                      </select>

                      <button
                        type="button"
                        className="btn btn-success"
                        disabled={
                          Boolean(actionLoading) ||
                          currentRound?.status === 'live' ||
                          currentRound?.status === 'countdown' ||
                          currentRound?.status === 'locked'
                        }
                        onClick={() => handleRoundControl('start')}
                      >
                        {actionLoading === 'start' ? (
                          <Loader2 size={16} className="spin" />
                        ) : (
                          <Play size={16} />
                        )}
                        <span>Start Round</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-warning"
                        disabled={
                          Boolean(actionLoading) ||
                          !['live', 'countdown', 'waiting'].includes(currentRound?.status)
                        }
                        onClick={() => handleRoundControl('stop')}
                      >
                        <Square size={15} />
                        <span>Stop Round</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={Boolean(actionLoading)}
                        onClick={() => handleRoundControl('reset')}
                        title="Clear current winner and reset this round so players can buzz again"
                      >
                        <RotateCcw size={15} />
                        <span>Reset Round</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={Boolean(actionLoading)}
                        onClick={() => handleRoundControl('new_round')}
                        title="Keep winner in Round History and advance to the next round"
                      >
                        <PlusCircle size={16} />
                        <span>New Round</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={Boolean(actionLoading)}
                        onClick={handleEndSession}
                        style={{ marginLeft: 'auto' }}
                      >
                        <Power size={14} />
                        <span>End Session</span>
                      </button>
                    </div>

                    {/* Live Round Status Display */}
                    {currentRound?.status === 'countdown' && (
                      <div
                        style={{
                          textAlign: 'center',
                          padding: '18px 12px',
                          background: 'rgba(245, 158, 11, 0.08)',
                          borderRadius: 14,
                          border: '1px solid rgba(245, 158, 11, 0.3)',
                        }}
                      >
                        <p style={{ color: '#fcd34d', fontWeight: 600, marginBottom: 6 }}>
                          Buzzers unlock in...
                        </p>
                        <div className="countdown-number">{countdownLeft}</div>
                      </div>
                    )}

                    {currentRound?.status === 'live' && !currentWinner && (
                      <div className="alert alert-success">
                        <Sparkles size={18} />
                        <div>
                          <strong>Round is LIVE!</strong> Waiting for the first participant to buzz.
                        </div>
                      </div>
                    )}

                    {currentWinner && (
                      <div className="winner-spotlight">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                          <div
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: 14,
                              background: 'rgba(16, 185, 129, 0.25)',
                              display: 'grid',
                              placeItems: 'center',
                            }}
                          >
                            <Trophy size={24} color="#34d399" />
                          </div>
                          <div>
                            <div
                              style={{
                                fontSize: '0.78rem',
                                textTransform: 'uppercase',
                                letterSpacing: '0.1em',
                                color: '#6ee7b7',
                                fontWeight: 700,
                              }}
                            >
                              First Buzz Winner — Round {currentRound?.round_number}
                            </div>
                            <div style={{ fontSize: '1.45rem', fontWeight: 800 }}>
                              {currentWinner.participant_name}
                            </div>
                          </div>
                        </div>

                        {currentWinner.reaction_ms != null && (
                          <span className="pill pill-live mono" style={{ fontSize: '0.88rem' }}>
                            <Clock size={14} />
                            {currentWinner.reaction_ms} ms
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              <RoundHistory
                rounds={rounds}
                winners={winners}
                currentRoundId={currentRound?.id}
              />
            </div>

            {/* Right Column: Participants, Warnings, Multiple Hosts */}
            <div className="stack-col">
              {/* Participants Roster */}
              <div className="glass-card">
                <div className="section-header">
                  <h3 className="section-title">
                    <Users size={18} color="#06b6d4" />
                    <span>Participants</span>
                  </h3>
                  <span className="pill pill-live">
                    {connectedCount} Online / {participants.length} Joined
                  </span>
                </div>

                {participants.length === 0 ? (
                  <div className="empty-state">
                    Waiting for players to join with code <strong className="mono">{session.code}</strong>...
                  </div>
                ) : (
                  <div className="list-stack">
                    {participants.map((p) => {
                      const isWinner = currentWinner?.participant_id === p.id;
                      return (
                        <div
                          key={p.id}
                          className={`participant-row ${isWinner ? 'is-winner' : ''} ${
                            p.warning_count > 0 ? 'has-warning' : ''
                          }`}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span
                              className={`status-dot ${p.effectiveOnline ? 'online' : 'offline'}`}
                              title={p.effectiveOnline ? 'Online' : 'Offline'}
                            />
                            <div>
                              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span>{p.name}</span>
                                {isWinner && <Trophy size={14} color="#10b981" />}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {p.effectiveOnline ? 'Connected' : 'Offline'}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {p.warning_count > 0 && (
                              <span
                                className="pill pill-countdown"
                                title="Tab switch / focus loss warnings during live rounds"
                              >
                                <AlertTriangle size={12} />
                                {p.warning_count} tab warn{p.warning_count === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {warnings.length > 0 && (
                  <div
                    style={{
                      marginTop: 14,
                      paddingTop: 12,
                      borderTop: '1px solid rgba(148,163,184,0.14)',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.78rem',
                        color: '#fcd34d',
                        fontWeight: 600,
                        marginBottom: 8,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <AlertTriangle size={14} />
                      <span>Recent Tab-Switch Alerts</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 110, overflowY: 'auto' }}>
                      {warnings.slice(0, 6).map((w) => (
                        <div
                          key={w.id}
                          style={{
                            fontSize: '0.78rem',
                            color: 'var(--text-secondary)',
                            display: 'flex',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span>
                            <strong>{w.participant_name}</strong> switched tab/focus (
                            {w.event_type === 'visibility_hidden' ? 'tab hidden' : 'window blur'})
                          </span>
                          <span className="mono" style={{ color: 'var(--text-muted)' }}>
                            {new Date(w.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Multiple Hosts Panel */}
              <div className="glass-card">
                <div className="section-header">
                  <h3 className="section-title">
                    <UserCheck size={18} color="#8b5cf6" />
                    <span>Authorized Hosts ({hosts.length})</span>
                  </h3>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleGenerateInvite}
                    disabled={actionLoading === 'invite' || session.status === 'ended'}
                  >
                    {actionLoading === 'invite' ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <KeyRound size={14} />
                    )}
                    <span>Invite Co-Host</span>
                  </button>
                </div>

                {inviteData && (
                  <div
                    className="alert alert-info"
                    style={{ marginBottom: 14, flexDirection: 'column', gap: 8 }}
                  >
                    <div style={{ fontWeight: 600 }}>Co-Host Invitation Ready</div>
                    <div style={{ fontSize: '0.84rem' }}>
                      Token: <code className="mono">{inviteData.invite_token}</code> (Session:{' '}
                      <code className="mono">{session.code}</code>)
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleCopy('invite_token', inviteData.invite_token)}
                      >
                        {copiedField === 'invite_token' ? 'Token Copied!' : 'Copy Token'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleCopy('invite_url', cohostInviteUrl)}
                      >
                        {copiedField === 'invite_url' ? 'Invite Link Copied!' : 'Copy Co-Host Link'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="list-stack" style={{ maxHeight: 200 }}>
                  {hosts.map((h) => (
                    <div key={h.id} className="participant-row">
                      <div>
                        <div style={{ fontWeight: 600 }}>{h.display_name}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {h.email || 'Authorized Host'}
                        </div>
                      </div>
                      <span className={`pill ${h.role === 'owner' ? 'pill-locked' : 'pill-waiting'}`}>
                        {h.role === 'owner' ? 'Owner' : 'Co-Host'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        !loadingSessions &&
        !sessionLoading && (
          <div className="glass-card empty-state">
            Create a buzzer session above or accept a co-host invite to open your live host
            dashboard.
          </div>
        )
      )}
    </div>
  );
}
