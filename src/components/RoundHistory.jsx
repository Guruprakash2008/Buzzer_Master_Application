import { Trophy, Clock, History } from 'lucide-react';

export function RoundHistory({ rounds = [], winners = [], currentRoundId = null }) {
  const winnerByRound = new Map(winners.map((w) => [w.round_id, w]));

  const pastOrCompletedRounds = [...rounds]
    .filter((r) => r.id !== currentRoundId || winnerByRound.has(r.id) || r.status === 'stopped')
    .sort((a, b) => b.round_number - a.round_number);

  return (
    <div className="glass-card">
      <div className="section-header">
        <h3 className="section-title">
          <History size={18} color="#38bdf8" />
          <span>Round History &amp; Previous Winners</span>
        </h3>
        <span className="pill pill-neutral">{winners.length} Won</span>
      </div>

      {pastOrCompletedRounds.length === 0 ? (
        <div className="empty-state">
          Completed rounds and winners will appear here as the game progresses.
        </div>
      ) : (
        <div className="list-stack" style={{ maxHeight: 280 }}>
          {pastOrCompletedRounds.map((round) => {
            const winner = winnerByRound.get(round.id);
            return (
              <div key={round.id} className="participant-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="pill pill-neutral mono">R{round.round_number}</span>
                  <div>
                    {winner ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <Trophy size={15} color="#10b981" />
                        <span>{winner.participant_name}</span>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                        No winner ({round.status})
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {winner?.reaction_ms != null && (
                    <span className="pill pill-live mono" style={{ fontSize: '0.75rem' }}>
                      <Clock size={12} />
                      {winner.reaction_ms} ms
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
