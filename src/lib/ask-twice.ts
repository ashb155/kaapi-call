const TOO_FAST = 700; // a double tap, or a finger that bounced
const FORGET = 5000;

/** For a button that deletes: the first tap asks, a second unhurried one acts. Fast tapping never acts. */
export function askTwice(act: () => void, changed: () => void) {
  let asking = false;
  let lastTap = 0;
  let timer: ReturnType<typeof setTimeout>;
  const set = (now: boolean) => {
    clearTimeout(timer);
    if (now) timer = setTimeout(() => set(false), FORGET);
    if (now === asking) return;
    asking = now;
    changed();
  };
  return {
    get asking() {
      return asking;
    },
    tap() {
      const hurried = Math.abs(Date.now() - lastTap) < TOO_FAST;
      lastTap = Date.now();
      if (!asking) return set(true);
      if (hurried) return;
      set(false);
      act();
    },
    /** What it would delete has changed, or has left the screen. */
    forget() {
      set(false);
    },
  };
}
