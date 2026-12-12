import { useState } from 'react';
import { Zap, ShieldCheck, Users, Radio, ArrowRight, Play, UserPlus } from 'lucide-react';

export function HomePage({ onCreateSession, onJoinSession }) {
  const [quickCode, setQuickCode] = useState('');

  const handleQuickJoin = (e) => {
    e.preventDefault();
    const cleaned = quickCode.trim().toUpperCase();
    onJoinSession(cleaned);
  };

  return (
    <section className="hero-section">
      <div className="brand-logo-lg" aria-hidden="true">
        <Zap size={34} strokeWidth={2.5} />
      </div>

      <h1 className="hero-title">BuzzMaster</h1>
      <p className="hero-subtitle">
        Fastest Finger First – Real-Time Buzzer Challenge. Built for live quizzes,
        competitions, and classrooms across any device.
      </p>

      <div className="hero-actions">
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={onCreateSession}
        >
          <Play size={19} />
          <span>Create Session</span>
        </button>

        <button
          type="button"
          className="btn btn-secondary btn-lg"
          onClick={() => onJoinSession('')}
        >
          <UserPlus size={19} />
          <span>Join Session</span>
        </button>
      </div>

      <div className="glass-card" style={{ maxWidth: 480, margin: '0 auto 38px' }}>
        <form onSubmit={handleQuickJoin} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="input mono"
            placeholder="ENTER CODE (E.G. K7M9P2)"
            maxLength={6}
            value={quickCode}
            onChange={(e) => setQuickCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            aria-label="Quick session code"
            style={{ flex: '1 1 200px', textTransform: 'uppercase', letterSpacing: '0.12em' }}
          />
          <button type="submit" className="btn btn-primary" style={{ flex: '0 0 auto' }}>
            <span>Quick Join</span>
            <ArrowRight size={16} />
          </button>
        </form>
      </div>

      <div className="feature-grid">
        <div className="feature-card">
          <div className="feature-icon">
            <Zap size={20} />
          </div>
          <h3 style={{ fontSize: '1.02rem', marginBottom: 6 }}>Atomic First-Buzz Lock</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            PostgreSQL row locking and unique round winner constraints guarantee strictly one
            winner per round, even on simultaneous taps.
          </p>
        </div>

        <div className="feature-card">
          <div className="feature-icon">
            <Radio size={20} />
          </div>
          <h3 style={{ fontSize: '1.02rem', marginBottom: 6 }}>Instant Realtime Sync</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            Powered by Supabase Realtime &amp; Presence so hosts and players see round status,
            winners, and online counts immediately.
          </p>
        </div>

        <div className="feature-card">
          <div className="feature-icon">
            <Users size={20} />
          </div>
          <h3 style={{ fontSize: '1.02rem', marginBottom: 6 }}>Multi-Host Control</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            Invite authenticated co-hosts with secure invite links so multiple moderators can
            start, stop, and reset rounds together.
          </p>
        </div>

        <div className="feature-card">
          <div className="feature-icon">
            <ShieldCheck size={20} />
          </div>
          <h3 style={{ fontSize: '1.02rem', marginBottom: 6 }}>Tab-Switch Monitoring</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.5 }}>
            Detects tab switches and window blur during live rounds, warning participants and
            logging counts for hosts in real time.
          </p>
        </div>
      </div>
    </section>
  );
}
