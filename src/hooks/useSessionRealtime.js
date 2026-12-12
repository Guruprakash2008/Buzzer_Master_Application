import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatSupabaseError, supabase } from '../lib/supabaseClient';

function upsertById(list, item, sortFn) {
  if (!item?.id) return list;
  const idx = list.findIndex((entry) => entry.id === item.id);
  const next = idx >= 0 ? list.map((entry, i) => (i === idx ? item : entry)) : [...list, item];
  return sortFn ? [...next].sort(sortFn) : next;
}

function removeById(list, id) {
  if (!id) return list;
  return list.filter((entry) => entry.id !== id);
}

const sortRounds = (a, b) => a.round_number - b.round_number;
const sortParticipants = (a, b) => new Date(a.joined_at) - new Date(b.joined_at);
const sortWinners = (a, b) => new Date(b.buzzed_at) - new Date(a.buzzed_at);
const sortWarnings = (a, b) => new Date(b.created_at) - new Date(a.created_at);

export function useSessionRealtime({ sessionId, isHost = false, presenceUser = null }) {
  const [session, setSession] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [winners, setWinners] = useState([]);
  const [hosts, setHosts] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [presenceOnlineIds, setPresenceOnlineIds] = useState([]);
  const [presenceSynced, setPresenceSynced] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('CONNECTING');
  const [loading, setLoading] = useState(Boolean(sessionId));
  const [error, setError] = useState('');

  const presenceUserRef = useRef(presenceUser);
  useEffect(() => {
    presenceUserRef.current = presenceUser;
  }, [presenceUser]);

  const fetchSnapshot = useCallback(async () => {
    if (!supabase || !sessionId) return;

    try {
      const queries = [
        supabase.from('sessions').select('*').eq('id', sessionId).single(),
        supabase.from('rounds').select('*').eq('session_id', sessionId).order('round_number', { ascending: true }),
        supabase.from('participants').select('*').eq('session_id', sessionId).order('joined_at', { ascending: true }),
        supabase.from('buzzer_winners').select('*').eq('session_id', sessionId).order('buzzed_at', { ascending: false }),
      ];

      if (isHost) {
        queries.push(
          supabase.from('hosts').select('*').eq('session_id', sessionId).order('created_at', { ascending: true }),
          supabase
            .from('tab_switch_warnings')
            .select('*')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: false })
            .limit(40)
        );
      }

      const results = await Promise.all(queries);
      const [sessionRes, roundsRes, participantsRes, winnersRes, hostsRes, warningsRes] = results;

      if (sessionRes.error) throw sessionRes.error;
      if (roundsRes.error) throw roundsRes.error;
      if (participantsRes.error) throw participantsRes.error;
      if (winnersRes.error) throw winnersRes.error;

      setSession(sessionRes.data);
      setRounds(roundsRes.data || []);
      setParticipants(participantsRes.data || []);
      setWinners(winnersRes.data || []);

      if (isHost) {
        if (!hostsRes?.error) setHosts(hostsRes?.data || []);
        if (!warningsRes?.error) setWarnings(warningsRes?.data || []);
      }

      setError('');
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to load session data'));
    } finally {
      setLoading(false);
    }
  }, [sessionId, isHost]);

  useEffect(() => {
    if (!supabase || !sessionId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setPresenceSynced(false);
    setConnectionStatus('CONNECTING');
    fetchSnapshot();

    const channel = supabase.channel(`buzz-session:${sessionId}`, {
      config: {
        presence: {
          key: presenceUserRef.current?.key || `viewer-${Math.random().toString(36).slice(2, 9)}`,
        },
      },
    });

    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sessions', filter: `id=eq.${sessionId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setSession(null);
          } else if (payload.new) {
            setSession(payload.new);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rounds', filter: `session_id=eq.${sessionId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setRounds((prev) => removeById(prev, payload.old?.id));
          } else if (payload.new) {
            setRounds((prev) => upsertById(prev, payload.new, sortRounds));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'participants', filter: `session_id=eq.${sessionId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setParticipants((prev) => removeById(prev, payload.old?.id));
          } else if (payload.new) {
            setParticipants((prev) => upsertById(prev, payload.new, sortParticipants));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buzzer_winners', filter: `session_id=eq.${sessionId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setWinners((prev) => removeById(prev, payload.old?.id));
          } else if (payload.new) {
            setWinners((prev) => upsertById(prev, payload.new, sortWinners));
          }
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const online = [];
        Object.values(state).forEach((entries) => {
          entries.forEach((entry) => {
            if (entry?.participantId) {
              online.push(entry.participantId);
            }
          });
        });
        setPresenceOnlineIds([...new Set(online)]);
        setPresenceSynced(true);
      });

    if (isHost) {
      channel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'hosts', filter: `session_id=eq.${sessionId}` },
          (payload) => {
            if (payload.eventType === 'DELETE') {
              setHosts((prev) => removeById(prev, payload.old?.id));
            } else if (payload.new) {
              setHosts((prev) => upsertById(prev, payload.new));
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'tab_switch_warnings', filter: `session_id=eq.${sessionId}` },
          (payload) => {
            if (payload.new) {
              setWarnings((prev) => upsertById(prev, payload.new, sortWarnings).slice(0, 40));
            }
          }
        );
    }

    channel.subscribe(async (status) => {
      if (cancelled) return;
      setConnectionStatus(status);
      if (status === 'SUBSCRIBED') {
        fetchSnapshot();
        if (presenceUserRef.current) {
          try {
            await channel.track({
              ...presenceUserRef.current,
              onlineAt: new Date().toISOString(),
            });
          } catch {
            // Presence tracking error does not block gameplay
          }
        }
      }
    });

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [sessionId, isHost, fetchSnapshot]);

  const currentRound = useMemo(() => {
    if (!rounds.length) return null;
    if (session?.current_round_id) {
      const found = rounds.find((r) => r.id === session.current_round_id);
      if (found) return found;
    }
    return rounds[rounds.length - 1];
  }, [rounds, session?.current_round_id]);

  const currentWinner = useMemo(() => {
    if (!currentRound) return null;
    return winners.find((w) => w.round_id === currentRound.id) || null;
  }, [winners, currentRound]);

  const enrichedParticipants = useMemo(() => {
    const onlineSet = new Set(presenceOnlineIds);
    return participants.map((p) => ({
      ...p,
      effectiveOnline: presenceSynced ? onlineSet.has(p.id) : p.is_online,
      presenceOnline: onlineSet.has(p.id),
    }));
  }, [participants, presenceOnlineIds, presenceSynced]);

  const connectedCount = useMemo(
    () => enrichedParticipants.filter((p) => p.effectiveOnline).length,
    [enrichedParticipants]
  );

  return {
    session,
    rounds,
    currentRound,
    currentWinner,
    participants: enrichedParticipants,
    connectedCount,
    winners,
    hosts,
    warnings,
    connectionStatus,
    loading,
    error,
    refresh: fetchSnapshot,
  };
}
