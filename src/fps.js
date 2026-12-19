// Counts how many frames per second we actually process (not the camera rate).
export function createFpsMeter(windowMs = 1000) {
  const times = [];
  return {
    tick(now) {
      times.push(now);
      while (times.length && now - times[0] > windowMs) times.shift();
    },
    get fps() {
      if (times.length < 2) return 0;
      const span = times[times.length - 1] - times[0];
      return span > 0 ? Math.round(((times.length - 1) * 1000) / span) : 0;
    },
  };
}
