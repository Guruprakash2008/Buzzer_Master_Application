import { useEffect, useRef, useState } from 'react';

/**
 * Monitors browser tab visibility and window focus during live rounds.
 * Note: Standard web browsers cannot completely prevent OS-level app switching;
 * this hook detects switches via visibilitychange / blur / focus and notifies
 * both the participant and host in real time.
 */
export function useTabSwitchDetector({ enabled, onTabSwitch }) {
  const [isFocused, setIsFocused] = useState(
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const [localWarnings, setLocalWarnings] = useState(0);
  const [lastWarningAt, setLastWarningAt] = useState(null);
  const lastTriggeredRef = useRef(0);
  const callbackRef = useRef(onTabSwitch);

  useEffect(() => {
    callbackRef.current = onTabSwitch;
  }, [onTabSwitch]);

  useEffect(() => {
    if (!enabled) {
      setIsFocused(typeof document !== 'undefined' ? !document.hidden : true);
      return;
    }

    const triggerWarning = (eventType) => {
      const now = Date.now();
      // Debounce rapid visibilitychange + window.blur pairs fired together
      if (now - lastTriggeredRef.current < 1200) {
        return;
      }
      lastTriggeredRef.current = now;
      setLocalWarnings((prev) => prev + 1);
      setLastWarningAt(new Date(now));
      callbackRef.current?.(eventType);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsFocused(false);
        triggerWarning('visibility_hidden');
      } else {
        setIsFocused(true);
      }
    };

    const handleBlur = () => {
      setIsFocused(false);
      triggerWarning('window_blur');
    };

    const handleFocus = () => {
      if (!document.hidden) {
        setIsFocused(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [enabled]);

  return {
    isFocused,
    localWarnings,
    lastWarningAt,
  };
}
