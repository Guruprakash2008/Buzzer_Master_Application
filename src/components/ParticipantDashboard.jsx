import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Zap,
  Trophy,
  AlertTriangle,
  Users,
  Clock,
  CheckCircle2,
  Hourglass,
  LogOut,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { formatSupabaseError, requireSupabase, supabase } from '../lib/supabaseClient';
import { useSessionRealtime } from '../hooks/useSessionRealtime';
import { useTabSwitchDetector } from '../hooks/useTabSwitchDetector';
import {
  playBuzzerPress,
  playCountdownTick,
  playRoundStart,
  playWarningTone,
  playWinnerFanfare,
} from '../lib/sound';
import { ConnectionBanner } from './ConnectionBanner';
import { RoundHistory } from './RoundHistory';

export function ParticipantDashboard({ participantSession, onLeave }) {
  const { sessionId, sessionCode, participantId, name, clientToken } = participantSession;

  const [buzzedRoundIds, setBuzzedRoundIds] = useState(() => new Set());
  const [submittingBuzz, setSubmittingBuzz] = useState(false);
  const [buzzFeedback, setBuzzFeedback] = useState(null); // { type, message }
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [tabWarningBanner, setTabWarningBanner] = useState('');
  const [actionError, setActionError] = useState('');

  const presenceUser = useMemo(
    () => ({
      key: `participant-${participantId}`,
      participantId,
      name,
      role: 'participant',
    }),
    [participantId, name]
  );

  const {
    session,
    rounds,
    currentRound,
    currentWinner,
    participants,
    connectedCount,
    winners,
    connectionStatus,
    loading,
    error: realtimeError,
  } = useSessionRealtime({
    sessionId,
    isHost: false,
    presenceUser,
  });

  const selfRecord = useMemo(
    () => participants.find((p) => p.id === participantId) || null,
    [participants, participantId]
  );

  // Check if this participant already attempted this round in DB (e.g. after page refresh)
  useEffect(() => {
    if (!supabase || !currentRound?.id || !participantId) return;
    let cancelled = false;

    const checkAttempt = async () => {
      const { data } = await supabase
        .from('buzzer_attempts')
        .select('id, accepted_as_winner')
        .eq('round_id', currentRound.id)
        .eq('participant_id', participantId)
        .maybeSingle();

      if (!cancelled && data) {
        setBuzzedRoundIds((prev) => new Set(prev).add(currentRound.id));
      }
    };

    checkAttempt();
    return () => {
      cancelled = true;
    };
  }, [currentRound?.id, participantId]);

  // Clear local buzz lock when host resets a round back to waiting without a winner
  const prevRoundStateRef = useRef({ id: null, status: null });
  useEffect(() => {
    if (!currentRound) return;
    const prev = prevRoundStateRef.current;

    if (
      prev.id === currentRound.id &&
      currentRound.status === 'waiting' &&
      !currentWinner
    ) {
      setBuzzedRoundIds((set) => {
        if (!set.has(currentRound.id)) return set;
        const next = new Set(set);
        next.delete(currentRound.id);
        return next;
      });
      setBuzzFeedback(null);
    }

    if (prev.id !== currentRound.id) {
      setBuzzFeedback(null);
    }

    if (currentRound.status === 'live' && prev.status && prev.status !== 'live') {
      playRoundStart();
    }

    prevRoundStateRef.current = { id: currentRound.id, status: currentRound.status };
  }, [currentRound, currentWinner]);

  // Winner announcement sound
  const prevWinnerIdRef = useRef(null);
  useEffect(() => {
    if (currentWinner?.id && currentWinner.id !== prevWinnerIdRef.current) {
      playWinnerFanfare();
    }
    prevWinnerIdRef.current = currentWinner?.id || null;
  }, [currentWinner?.id]);

  // Mark online on mount, offline on unmount / page unload
  useEffect(() => {
    if (!supabase || !participantId || !clientToken) return;

    supabase.rpc('update_participant_status', {
      p_participant_id: participantId,
      p_client_token: clientToken,
      p_is_online: true,
    });

    const handleBeforeUnload = () => {
      supabase.rpc('update_participant_status', {
        p_participant_id: participantId,
        p_client_token: clientToken,
        p_is_online: false,
      });
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      supabase.rpc('update_participant_status', {
        p_participant_id: participantId,
        p_client_token: clientToken,
        p_is_online: false,
      });
    };
  }, [participantId, clientToken]);

  // Countdown tick timer
  useEffect(() => {
    if (!currentRound || currentRound.status !== 'countdown' || !currentRound.countdown_ends_at) {
      setCountdownLeft(0);
      return;
    }

    let lastTick = null;
    const tick = () => {
      const msLeft = new Date(currentRound.countdown_ends_at).getTime() - Date.now();
      const secs = Math.max(0, Math.ceil(msLeft / 1000));
      setCountdownLeft(secs);
      if (secs > 0 && secs !== lastTick) {
        lastTick = secs;
        playCountdownTick(secs === 1);
      }
    };

    tick();
    const timer = setInterval(tick, 150);
    return () => clearInterval(timer);
  }, [currentRound]);

  // Tab switching detection during live / countdown rounds (before winner is locked)
  const isRoundLiveOrCountdown =
    Boolean(currentRound) &&
    ['live', 'countdown'].includes(currentRound.status) &&
    !currentWinner &&
    session?.status !== 'ended';

  const handleTabSwitch = useCallback(
    async (eventType) => {
      playWarningTone();
      setTabWarningBanner(
        'Warning: You switched tabs or left the BuzzMaster window during a live round! This warning has been reported to the host.'
      );

      try {
        const sb = requireSupabase();
        await sb.rpc('record_tab_switch', {
          p_session_id: sessionId,
          p_round_id: currentRound?.id || null,
          p_participant_id: participantId,
          p_client_token: clientToken,
          p_event_type: eventType,
        });
      } catch {
        // Non-fatal if warning fails to persist during transient disconnect
      }
    },
    [sessionId, currentRound?.id, participantId, clientToken]
  );

  const { localWarnings } = useTabSwitchDetector({
    enabled: isRoundLiveOrCountdown,
    onTabSwitch: handleTabSwitch,
  });

  const hasBuzzedThisRound = Boolean(currentRound?.id && buzzedRoundIds.has(currentRound.id));
  const isWinnerSelf = Boolean(currentWinner && currentWinner.participant_id === participantId);

  const canBuzz =
    Boolean(currentRound) &&
    session?.status !== 'ended' &&
    !currentWinner &&
    !hasBuzzedThisRound &&
    !submittingBuzz &&
    (currentRound.status === 'live' ||
      (currentRound.status === 'countdown' && countdownLeft === 0));

  const handleBuzz = useCallback(async () => {
    if (!canBuzz || !currentRound?.id) return;

    setSubmittingBuzz(true);
    setActionError('');
    playBuzzerPress();

    try {
      const sb = requireSupabase();
      const { data, error } = await sb.rpc('submit_buzz', {
        p_session_id: sessionId,
        p_round_id: currentRound.id,
        p_participant_id: participantId,
        p_client_token: clientToken,
      });

      if (error) throw error;

      setBuzzedRoundIds((prev) => new Set(prev).add(currentRound.id));

      if (data?.is_winner) {
        setBuzzFeedback({
          type: 'success',
          message: `Buzz accepted! You were FIRST in ${data.winner?.reaction_ms ?? 0} ms!`,
        });
      } else if (data?.reason === 'already_won') {
        setBuzzFeedback({
          type: 'info',
          message: `Too late — ${data.winner?.participant_name || 'another player'} buzzed first!`,
        });
      } else if (data?.reason === 'already_buzzed') {
        setBuzzFeedback({
          type: 'info',
          message: 'You already buzzed in this round.',
        });
      } else {
        setBuzzFeedback({
          type: 'info',
          message: 'Round is not accepting buzzes right now.',
        });
      }
    } catch (err) {
      setActionError(formatSupabaseError(err, 'Failed to submit buzz. Check your connection.'));
    } finally {
      setSubmittingBuzz(false);
    }
  }, [canBuzz, currentRound?.id, sessionId, participantId, clientToken]);

  // Allow Spacebar shortcut to press BUZZ quickly on desktop
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = document.activeElement?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (canBuzz) {
          e.preventDefault();
          handleBuzz();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canBuzz, handleBuzz]);

  const warningCount = Math.max(selfRecord?.warning_count || 0, localWarnings);

  return (
    <div className="stack-col">
      <ConnectionBanner
        loading={loading}
        error={realtimeError}
        connectionStatus={connectionStatus}
      />

      {actionError && (
        <div className="alert alert-error">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <span>{actionError}</span>
        </div>
      )}

      {tabWarningBanner && (
        <div className="alert alert-warning">
          <ShieldAlert size={19} style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1 }}>
            <strong>Tab Switch Detected ({warningCount} total):</strong> {tabWarningBanner}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTabWarningBanner('')}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Session Header Banner */}
      <div className="glass-card glass-card-highlight session-banner">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '1.3rem' }}>{session?.title || 'BuzzMaster Room'}</h2>
            <span className="pill pill-neutral mono">CODE: {sessionCode}</span>
            <span className="pill pill-waiting">Player: {name}</span>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: 4 }}>
            Round {currentRound?.round_number || 1} &bull; {connectedCount} connected participant
            {connectedCount === 1 ? '' : 's'}
            {warningCount > 0 ? ` • ${warningCount} tab warning${warningCount === 1 ? '' : 's'}` : ''}
          </p>
        </div>

        <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
          <LogOut size={15} />
          <span>Leave Room</span>
        </button>
      </div>

      <div className="dashboard-grid">
        {/* Main Buzzer Stage */}
        <div className="stack-col">
          <div className="glass-card buzzer-stage">
            {session?.status === 'ended' ? (
              <div className="stack-col" style={{ alignItems: 'center', gap: 12 }}>
                <span className="pill pill-stopped">SESSION ENDED</span>
                <h3 style={{ fontSize: '1.45rem' }}>Thanks for playing!</h3>
                <p style={{ color: 'var(--text-secondary)' }}>
                  The host has closed this session. Check the Round History below for final winners.
                </p>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: 8 }}>
                  {currentRound?.status === 'live' && !currentWinner && (
                    <span className="pill pill-live">ROUND {currentRound.round_number} IS LIVE!</span>
                  )}
                  {currentRound?.status === 'countdown' && (
                    <span className="pill pill-countdown">GET READY — COUNTDOWN</span>
                  )}
                  {(!currentRound || currentRound.status === 'waiting') && (
                    <span className="pill pill-waiting">
                      <Hourglass size={13} />
                      WAITING ROOM — ROUND {currentRound?.round_number || 1}
                    </span>
                  )}
                  {currentRound?.status === 'stopped' && !currentWinner && (
                    <span className="pill pill-stopped">ROUND PAUSED / STOPPED</span>
                  )}
                  {currentWinner && (
                    <span className="pill pill-locked">
                      <Trophy size={13} />
                      ROUND {currentRound?.round_number} LOCKED
                    </span>
                  )}
                </div>

                {currentRound?.status === 'countdown' && countdownLeft > 0 ? (
                  <div style={{ margin: '26px 0' }}>
                    <div className="countdown-number">{countdownLeft}</div>
                    <p style={{ color: '#fcd34d', marginTop: 10, fontWeight: 600 }}>
                      Buzzer unlocks when countdown hits zero!
                    </p>
                  </div>
                ) : (
                  <div className="buzzer-wrapper">
                    <div className={`buzzer-ring ${canBuzz ? 'active' : ''}`} />
                    <button
                      type="button"
                      className={`buzz-button ${isWinnerSelf ? 'winner-self' : ''}`}
                      disabled={!canBuzz}
                      onClick={handleBuzz}
                      aria-label="Buzz now"
                    >
                      {submittingBuzz ? (
                        <Loader2 size={38} className="spin" />
                      ) : isWinnerSelf ? (
                        <>
                          <CheckCircle2 size={40} />
                          <span style={{ fontSize: '1.35rem' }}>FIRST!</span>
                        </>
                      ) : (
                        <>
                          <Zap size={38} strokeWidth={2.5} />
                          <span>BUZZ</span>
                          <span className="buzz-subtext">
                            {canBuzz
                              ? 'Tap or Space'
                              : hasBuzzedThisRound
                              ? 'Locked'
                              : currentWinner
                              ? 'Claimed'
                              : 'Standby'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {buzzFeedback && (
                  <div
                    className={`alert ${
                      buzzFeedback.type === 'success' ? 'alert-success' : 'alert-info'
                    }`}
                    style={{ maxWidth: 440, width: '100%', justifyContent: 'center' }}
                  >
                    <span>{buzzFeedback.message}</span>
                  </div>
                )}

                {currentWinner && (
                  <div
                    className="winner-spotlight"
                    style={{ width: '100%', maxWidth: 480, marginTop: 14, textAlign: 'left' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Trophy size={26} color="#34d399" />
                      <div>
                        <div style={{ fontSize: '0.76rem', color: '#6ee7b7', fontWeight: 700 }}>
                          {isWinnerSelf ? 'YOU WON THIS ROUND!' : 'ROUND WINNER'}
                        </div>
                        <div style={{ fontSize: '1.3rem', fontWeight: 800 }}>
                          {currentWinner.participant_name}
                        </div>
                      </div>
                    </div>
                    {currentWinner.reaction_ms != null && (
                      <span className="pill pill-live mono">
                        <Clock size={13} />
                        {currentWinner.reaction_ms} ms
                      </span>
                    )}
                  </div>
                )}

                {!currentWinner && currentRound?.status === 'waiting' && (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', maxWidth: 380 }}>
                    You&apos;re in the waiting room. Keep this tab open and focused — the BUZZ
                    button lights up as soon as the host starts the round.
                  </p>
                )}

                <p
                  style={{
                    color: 'var(--text-muted)',
                    fontSize: '0.76rem',
                    marginTop: 18,
                    maxWidth: 460,
                  }}
                >
                  Fair-play monitor: switching tabs or leaving the browser window during a live
                  round logs a warning to the host. (Browsers detect focus changes but cannot
                  restrict OS-level app switching.)
                </p>
              </>
            )}
          </div>

          <RoundHistory
            rounds={rounds}
            winners={winners}
            currentRoundId={currentRound?.id}
          />
        </div>

        {/* Connected Players List */}
        <div className="glass-card">
          <div className="section-header">
            <h3 className="section-title">
              <Users size={18} color="#06b6d4" />
              <span>Connected Players</span>
            </h3>
            <span className="pill pill-live">{connectedCount} Online</span>
          </div>

          {participants.length === 0 ? (
            <div className="empty-state">Loading participants...</div>
          ) : (
            <div className="list-stack">
              {participants.map((p) => {
                const isSelf = p.id === participantId;
                const isWinner = currentWinner?.participant_id === p.id;
                return (
                  <div
                    key={p.id}
                    className={`participant-row ${isWinner ? 'is-winner' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        className={`status-dot ${p.effectiveOnline ? 'online' : 'offline'}`}
                      />
                      <span style={{ fontWeight: isSelf ? 700 : 500 }}>
                        {p.name} {isSelf && '(You)'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {isWinner && (
                        <span className="pill pill-live">
                          <Trophy size={12} />
                          Winner
                        </span>
                      )}
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {p.effectiveOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
