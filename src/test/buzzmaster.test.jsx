import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { HomePage } from '../components/HomePage';
import { ParticipantDashboard } from '../components/ParticipantDashboard';
import { HostDashboard } from '../components/HostDashboard';
import { JoinSession } from '../components/JoinSession';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockRemoveChannel = vi.fn();

const mockSessionData = {
  id: 'sess-1',
  code: 'K7M9P2',
  title: 'Championship Round',
  status: 'active',
  current_round_id: 'round-1',
};

let realtimeState = {
  session: mockSessionData,
  rounds: [{ id: 'round-1', session_id: 'sess-1', round_number: 1, status: 'live' }],
  currentRound: { id: 'round-1', session_id: 'sess-1', round_number: 1, status: 'live' },
  currentWinner: null,
  participants: [
    { id: 'p-1', session_id: 'sess-1', name: 'Alice', effectiveOnline: true, warning_count: 0 },
    { id: 'p-2', session_id: 'sess-1', name: 'Bob', effectiveOnline: true, warning_count: 0 },
  ],
  connectedCount: 2,
  winners: [],
  hosts: [
    { id: 'h-1', user_id: 'u-1', display_name: 'Host One', email: 'h1@test.com', role: 'owner' },
    { id: 'h-2', user_id: 'u-2', display_name: 'CoHost Two', email: 'h2@test.com', role: 'cohost' },
  ],
  warnings: [],
  connectionStatus: 'SUBSCRIBED',
  loading: false,
  error: '',
  refresh: vi.fn(),
};

vi.mock('../lib/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args) => mockRpc(...args),
    from: (...args) => mockFrom(...args),
    removeChannel: (...args) => mockRemoveChannel(...args),
  },
  requireSupabase: () => ({
    rpc: (...args) => mockRpc(...args),
    from: (...args) => mockFrom(...args),
  }),
  formatSupabaseError: (err, fallback) => err?.message || fallback,
}));

vi.mock('../hooks/useSessionRealtime', () => ({
  useSessionRealtime: () => realtimeState,
}));

describe('BuzzMaster Application', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    realtimeState = {
      ...realtimeState,
      rounds: [{ id: 'round-1', session_id: 'sess-1', round_number: 1, status: 'live' }],
      currentRound: { id: 'round-1', session_id: 'sess-1', round_number: 1, status: 'live' },
      currentWinner: null,
      winners: [],
    };

    mockFrom.mockImplementation((table) => {
      if (table === 'buzzer_attempts') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve({ data: null, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'hosts') {
        return {
          select: () => ({
            eq: () => ({
              order: () =>
                Promise.resolve({
                  data: [
                    {
                      session_id: 'sess-1',
                      role: 'owner',
                      sessions: mockSessionData,
                    },
                  ],
                  error: null,
                }),
            }),
          }),
        };
      }
      return { select: vi.fn() };
    });

    mockRpc.mockResolvedValue({ data: null, error: null });
  });

  it('renders HomePage with title, description, and main action buttons', () => {
    const onCreate = vi.fn();
    const onJoin = vi.fn();

    render(<HomePage onCreateSession={onCreate} onJoinSession={onJoin} />);

    expect(screen.getByText('BuzzMaster')).toBeInTheDocument();
    expect(
      screen.getByText(/Fastest Finger First – Real-Time Buzzer Challenge/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Session/i }));
    expect(onCreate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Join Session/i }));
    expect(onJoin).toHaveBeenCalledTimes(1);
  });

  it('disables BUZZ button in waiting room and enables it when round is live', () => {
    realtimeState.currentRound = { id: 'round-1', round_number: 1, status: 'waiting' };

    const { rerender } = render(
      <ParticipantDashboard
        participantSession={{
          sessionId: 'sess-1',
          sessionCode: 'K7M9P2',
          participantId: 'p-1',
          name: 'Alice',
          clientToken: 'token-alice-1234',
        }}
        onLeave={vi.fn()}
      />
    );

    const buzzBtn = screen.getByRole('button', { name: /Buzz now/i });
    expect(buzzBtn).toBeDisabled();

    realtimeState.currentRound = { id: 'round-1', round_number: 1, status: 'live' };
    rerender(
      <ParticipantDashboard
        participantSession={{
          sessionId: 'sess-1',
          sessionCode: 'K7M9P2',
          participantId: 'p-1',
          name: 'Alice',
          clientToken: 'token-alice-1234',
        }}
        onLeave={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /Buzz now/i })).toBeEnabled();
  });

  it('enforces single winner on simultaneous buzz attempts and prevents double-buzzing', async () => {
    let winnerClaimed = false;
    mockRpc.mockImplementation((fn, params) => {
      if (fn === 'submit_buzz') {
        if (!winnerClaimed) {
          winnerClaimed = true;
          return Promise.resolve({
            data: {
              accepted: true,
              is_winner: true,
              reason: 'winner',
              winner: {
                id: 'w-1',
                round_id: 'round-1',
                participant_id: params.p_participant_id,
                participant_name: params.p_participant_id === 'p-1' ? 'Alice' : 'Bob',
                reaction_ms: 142,
              },
            },
            error: null,
          });
        }
        return Promise.resolve({
          data: {
            accepted: false,
            is_winner: false,
            reason: 'already_won',
            winner: {
              id: 'w-1',
              round_id: 'round-1',
              participant_id: 'p-1',
              participant_name: 'Alice',
              reaction_ms: 142,
            },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const p1 = render(
      <ParticipantDashboard
        participantSession={{
          sessionId: 'sess-1',
          sessionCode: 'K7M9P2',
          participantId: 'p-1',
          name: 'Alice',
          clientToken: 'token-alice-1234',
        }}
        onLeave={vi.fn()}
      />
    );

    const p2 = render(
      <ParticipantDashboard
        participantSession={{
          sessionId: 'sess-1',
          sessionCode: 'K7M9P2',
          participantId: 'p-2',
          name: 'Bob',
          clientToken: 'token-bob-5678',
        }}
        onLeave={vi.fn()}
      />
    );

    const buzzButtons = screen.getAllByRole('button', { name: /Buzz now/i });
    expect(buzzButtons).toHaveLength(2);

    // Simulate near-simultaneous buzz presses
    await act(async () => {
      fireEvent.click(buzzButtons[0]);
      fireEvent.click(buzzButtons[1]);
    });

    await waitFor(() => {
      expect(screen.getByText(/Buzz accepted! You were FIRST/i)).toBeInTheDocument();
      expect(screen.getByText(/Too late — Alice buzzed first!/i)).toBeInTheDocument();
    });

    // Both buttons are now locked for this round (cannot buzz again)
    buzzButtons.forEach((btn) => expect(btn).toBeDisabled());

    p1.unmount();
    p2.unmount();
  });

  it('detects tab switching during a live round and reports warning', async () => {
    render(
      <ParticipantDashboard
        participantSession={{
          sessionId: 'sess-1',
          sessionCode: 'K7M9P2',
          participantId: 'p-1',
          name: 'Alice',
          clientToken: 'token-alice-1234',
        }}
        onLeave={vi.fn()}
      />
    );

    await act(async () => {
      window.dispatchEvent(new Event('blur'));
    });

    await waitFor(() => {
      expect(screen.getByText(/Tab Switch Detected/i)).toBeInTheDocument();
      expect(mockRpc).toHaveBeenCalledWith('record_tab_switch', {
        p_session_id: 'sess-1',
        p_round_id: 'round-1',
        p_participant_id: 'p-1',
        p_client_token: 'token-alice-1234',
        p_event_type: 'window_blur',
      });
    });
  });

  it('renders HostDashboard with multiple hosts, participants, and round controls', async () => {
    localStorage.setItem('buzzmaster_active_host_session', 'sess-1');

    render(
      <HostDashboard
        user={{ id: 'u-1', email: 'h1@test.com', user_metadata: { display_name: 'Host One' } }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Championship Round')).toBeInTheDocument();
      expect(screen.getByText('Authorized Hosts (2)')).toBeInTheDocument();
      expect(screen.getByText('Host One')).toBeInTheDocument();
      expect(screen.getByText('CoHost Two')).toBeInTheDocument();
      expect(screen.getByText('Alice')).toBeInTheDocument();
      expect(screen.getByText('Bob')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reset Round/i }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('host_control_round', {
        p_session_id: 'sess-1',
        p_action: 'reset',
        p_countdown_seconds: 0,
      });
    });
  });

  it('allows participants to buzz again when host resets the round', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: null }); // update_participant_status
    mockRpc.mockResolvedValueOnce({
      data: {
        accepted: true,
        is_winner: true,
        reason: 'winner',
        winner: {
          id: 'w-1',
          round_id: 'round-1',
          participant_id: 'p-1',
          participant_name: 'Alice',
          reaction_ms: 95,
        },
      },
      error: null,
    });

    const participantProps = {
      participantSession: {
        sessionId: 'sess-1',
        sessionCode: 'K7M9P2',
        participantId: 'p-1',
        name: 'Alice',
        clientToken: 'token-alice-1234',
      },
      onLeave: vi.fn(),
    };

    const { rerender } = render(<ParticipantDashboard {...participantProps} />);

    const buzzBtn = screen.getByRole('button', { name: /Buzz now/i });
    await act(async () => {
      fireEvent.click(buzzBtn);
    });

    await waitFor(() => {
      expect(buzzBtn).toBeDisabled();
    });

    // Host resets the round back to waiting (no winner), then starts it live again
    realtimeState.currentRound = { id: 'round-1', round_number: 1, status: 'waiting' };
    realtimeState.currentWinner = null;
    rerender(<ParticipantDashboard {...participantProps} />);

    realtimeState.currentRound = { id: 'round-1', round_number: 1, status: 'live' };
    rerender(<ParticipantDashboard {...participantProps} />);

    expect(screen.getByRole('button', { name: /Buzz now/i })).toBeEnabled();
  });

  it('JoinSession validates input and shows duplicate-name error from server', async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'The name "Alice" is already taken in this session. Choose a different name.' },
    });

    render(<JoinSession initialCode="K7M9P2" onBack={vi.fn()} onJoined={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/Your Name/i), { target: { value: 'Alice' } });
    fireEvent.click(screen.getByRole('button', { name: /Enter Waiting Room/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/The name "Alice" is already taken in this session/i)
      ).toBeInTheDocument();
    });
  });
});
