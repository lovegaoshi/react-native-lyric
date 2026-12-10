import { useEffect, useState, useCallback } from "react";
import type { Dispatch, SetStateAction } from "react";

export interface UseTimerReturn {
  currentMillisecond: number;
  setCurrentMillisecond: Dispatch<SetStateAction<number>>;
  reset: () => void;
  paused: boolean;
  play: () => void;
  pause: () => void;
}

function useTimer(speed: number = 1): UseTimerReturn {
  const [paused, setPaused] = useState(false);
  const play = useCallback(() => setPaused(false), []);
  const pause = useCallback(() => setPaused(true), []);

  const [currentMillisecond, setCurrentMillisecond] = useState(20000);
  const reset = useCallback(() => setCurrentMillisecond(0), []);

  useEffect(() => {
    if (!paused) {
      let last = Date.now();
      const timer = setInterval(() => {
        const now = Date.now();
        setCurrentMillisecond((cm) => cm + (now - last) * speed);
        last = now;
      }, 97);
      return () => clearInterval(timer);
    }
  }, [paused, speed]);

  return {
    currentMillisecond,
    setCurrentMillisecond,
    reset,
    paused,
    play,
    pause,
  };
}

export default useTimer;
