import { useEffect, useState } from 'react';

const secondsLeft = (endIso) =>
  endIso ? Math.max(0, Math.round((new Date(endIso).getTime() - Date.now()) / 1000)) : 0;

// seconds left until endIso, updates every second.
// kept inside the screen that shows the timer so the whole app doesn't re-render
export function useCountdown(endIso, { paused = false } = {}) {
  const [seconds, setSeconds] = useState(() => secondsLeft(endIso));
  useEffect(() => {
    setSeconds(secondsLeft(endIso));
    if (paused || !endIso) return undefined;
    const timer = setInterval(() => {
      const next = secondsLeft(endIso);
      setSeconds(next);
      if (next === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [endIso, paused]);
  return seconds;
}
