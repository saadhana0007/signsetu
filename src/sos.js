// SOS: the HELP sign starts an emergency alert with the user's location.
// THIS IS A SIMULATION. Nothing is sent: no SMS, no call, no network request.
// The screen shows the message that a real version would send, clearly labelled.

export const SOS_COUNTDOWN_S = 5; // time to cancel an accidental HELP

/** Get the location once. Resolves { lat, lon, accuracy } or rejects with a readable reason. */
export function getLocation(geo = globalThis.navigator?.geolocation, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (!geo) return reject(new Error('This device has no location service.'));
    geo.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) =>
        reject(
          new Error(
            err.code === 1 ? 'Location permission denied.' : err.code === 3 ? 'Location timed out.' : 'Location unavailable.',
          ),
        ),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}

/** The alert text a real version would send. location may be null (unavailable). */
export function buildSosMessage({ location, reason = '', time = new Date() }) {
  const when = time.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const lines = ['[SIMULATION] SignSetu SOS', 'உதவி தேவை! A deaf SignSetu user needs help.'];
  let mapUrl = null;
  if (location) {
    const lat = location.lat.toFixed(5);
    const lon = location.lon.toFixed(5);
    mapUrl = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
    lines.push(`Location: ${lat}, ${lon} (±${Math.round(location.accuracy)} m)`, `Map: ${mapUrl}`);
  } else {
    lines.push(`Location: not available${reason ? ` (${reason})` : ''}`);
  }
  lines.push(`Time: ${when}`);
  return { text: lines.join('\n'), mapUrl };
}

/** Count down once per second. Returns cancel(). onTick(secondsLeft), onDone() at 0. */
// (Wrapped in arrows: browsers throw "Illegal invocation" if setInterval is called as a method of another object.)
const realTimer = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) };

export function startCountdown(seconds, onTick, onDone, timer = realTimer) {
  let left = seconds;
  onTick(left);
  const id = timer.set(() => {
    left--;
    onTick(left);
    if (left <= 0) {
      timer.clear(id);
      onDone();
    }
  }, 1000);
  return () => timer.clear(id);
}
