// Portrait (phone) detection for the table screen. Moved unchanged from Table.tsx in the cleanup round.
import { useEffect, useState } from 'preact/hooks';

export function usePortrait() {
  const q = () => window.innerHeight > window.innerWidth;
  const [p, setP] = useState(q());
  useEffect(() => {
    const f = () => setP(q());
    window.addEventListener('resize', f);
    window.addEventListener('orientationchange', f);
    // Hardening (CI run 49396045327 job 8: a 390x844 phone stayed on the landscape layout, bet pills off screen): a missed
    // or late resize event must not leave the old orientation. Also listen to the orientation media query and to size
    // changes of the root element, and re-check every second.
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(orientation: portrait)') : null;
    mq?.addEventListener?.('change', f);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(f) : null;
    ro?.observe(document.documentElement);
    const iv = window.setInterval(f, 1000);
    f(); // a resize / rotation between the first render and this effect would otherwise be missed for good (the page stayed in the old layout)
    return () => {
      window.removeEventListener('resize', f);
      window.removeEventListener('orientationchange', f);
      mq?.removeEventListener?.('change', f);
      ro?.disconnect();
      window.clearInterval(iv);
    };
  }, []);
  // Every render (including the 1 s tick) uses the orientation measured now, from the same viewport size the bet layout
  // measures, so the class and the pill positions cannot disagree for longer than one render.
  const now = q();
  if (now !== p) queueMicrotask(() => setP(q()));
  return now;
}
