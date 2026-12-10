export type SpringConfig = {
  damping: number;
  stiffness: number;
  mass: number;
};

// Mirrors applemusic-like-lyrics/packages/core/src/lyric-player/base/spring.ts
const SLOW_STIFFNESS = 90;
const SLOW_DAMPING = 15;
const MEDIUM_STIFFNESS = 140;
const MEDIUM_DAMPING = 22;
const MIN_INTERVAL = 100;
const MAX_INTERVAL = 800;
const MIN_STIFFNESS = 170;
const MAX_STIFFNESS = 220;
const DAMPING_MULTIPLIER = 2.2;
const INTERVAL_EXPONENT = 0.2;

export function getPosYSpringConfig(
  isSeeking: boolean,
  intervalMs?: number,
  isEndOfSong = false,
): SpringConfig {
  if (isSeeking) {
    return { mass: 1, stiffness: SLOW_STIFFNESS, damping: SLOW_DAMPING };
  }
  if (isEndOfSong) {
    return { mass: 1, stiffness: MEDIUM_STIFFNESS, damping: MEDIUM_DAMPING };
  }
  if (intervalMs == null) {
    return { mass: 1, stiffness: SLOW_STIFFNESS, damping: SLOW_DAMPING };
  }
  const clampedInterval = Math.min(Math.max(intervalMs, MIN_INTERVAL), MAX_INTERVAL);
  let ratio = 1 - (clampedInterval - MIN_INTERVAL) / (MAX_INTERVAL - MIN_INTERVAL);
  ratio = Math.pow(ratio, INTERVAL_EXPONENT);
  const targetStiffness = MIN_STIFFNESS + ratio * (MAX_STIFFNESS - MIN_STIFFNESS);
  const targetDamping = Math.sqrt(targetStiffness) * DAMPING_MULTIPLIER;
  return { mass: 1, stiffness: targetStiffness, damping: targetDamping };
}

export function getStaggerDelayMs(index: number, currentIndex: number, baseMs = 50): number {
  if (index <= currentIndex) {
    // lines above/current: small stagger by distance
    const dist = Math.max(0, currentIndex - index);
    return Math.min(dist, 4) * (baseMs * 0.4);
  }
  // lines below: cascading delay, decaying
  const dist = index - currentIndex;
  let delay = 0;
  let step = baseMs;
  for (let i = 0; i < dist; i++) {
    delay += step;
    step = step / 1.05;
  }
  return Math.min(delay, 500);
}
