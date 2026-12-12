const PARTICIPANT_PREFIX = 'buzzmaster_participant_';
const ACTIVE_PARTICIPANT_KEY = 'buzzmaster_active_participant';
const ACTIVE_HOST_SESSION_KEY = 'buzzmaster_active_host_session';

export function generateClientToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bm-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

export function getStoredParticipantForCode(sessionCode) {
  if (!sessionCode) return null;
  try {
    const raw = localStorage.getItem(`${PARTICIPANT_PREFIX}${sessionCode.toUpperCase()}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveParticipantSession(data) {
  if (!data?.sessionCode) return;
  const code = data.sessionCode.toUpperCase();
  const payload = { ...data, sessionCode: code };
  try {
    localStorage.setItem(`${PARTICIPANT_PREFIX}${code}`, JSON.stringify(payload));
    localStorage.setItem(ACTIVE_PARTICIPANT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function getActiveParticipantSession() {
  try {
    const raw = localStorage.getItem(ACTIVE_PARTICIPANT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearActiveParticipantSession() {
  try {
    localStorage.removeItem(ACTIVE_PARTICIPANT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveActiveHostSessionId(sessionId) {
  try {
    if (sessionId) {
      localStorage.setItem(ACTIVE_HOST_SESSION_KEY, sessionId);
    } else {
      localStorage.removeItem(ACTIVE_HOST_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveHostSessionId() {
  try {
    return localStorage.getItem(ACTIVE_HOST_SESSION_KEY);
  } catch {
    return null;
  }
}
