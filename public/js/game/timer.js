// Countdown and hourglass.

export function createTimer({ seconds, onDone, label }) {
  const svg = document.querySelector('.get-hourglass svg');
  const SAND_DURATION = 180; // dur of the <animate> elements in game.ejs
  // Scrubbed instead of played, so the sand stays right after bonus time is added.
  svg?.pauseAnimations();
  svg?.setCurrentTime(0);

  let total = seconds;
  let startedAt = null;
  let finished = false;
  let handle = null;

  const format = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const elapsed = () => (startedAt === null ? 0 : (performance.now() - startedAt) / 1000);
  const remaining = () => Math.max(0, total - elapsed());

  function tick() {
    const left = remaining();
    if (label) label.textContent = format(Math.ceil(left));
    svg?.setCurrentTime(Math.min(SAND_DURATION - 0.01, (SAND_DURATION * elapsed()) / total));
    if (left <= 0 && !finished) {
      finished = true;
      clearInterval(handle);
      onDone?.();
    }
  }
  if (label) label.textContent = format(total);

  return {
    start() {
      if (startedAt !== null) return;
      startedAt = performance.now();
      handle = setInterval(tick, 250);
      tick();
    },
    addTime(extra) {
      if (finished) return;
      total += extra;
      tick();
    },
    get remaining() { return remaining(); },
    get finished() { return finished; },
  };
}
