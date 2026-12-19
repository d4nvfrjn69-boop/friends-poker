import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { placeToasts } from './ui/toastplace.ts';
import { S } from '../../shared/strings.ts';
import { useStore, set } from './store.ts';
import { useArt } from './ui/art.ts';
import { setStylePlayer } from './ui/style.ts';
import { AgeGate, Signup, Lobby, Legal } from './ui/Screens.tsx';
import { TableScreen } from './ui/Table.tsx';
import { ShopScreen, CheckoutSheet } from './ui/Shop.tsx';
import { AvatarPicker } from './ui/AvatarPicker.tsx';

function Toasts() {
  const st = useStore();
  const box = useRef<HTMLDivElement>(null);
  const shown = !!(st.error || st.notice);
  useLayoutEffect(() => {
    if (!shown || !box.current) return;
    const el = box.current;
    const place = () => placeToasts(el);
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [shown, st.error?.at, st.notice?.at, st.route]);
  useEffect(() => {
    if (!st.error && !st.notice) return;
    const i = setTimeout(() => set({ error: null, notice: null }), 4000);
    return () => clearTimeout(i);
  }, [st.error?.at, st.notice?.at]);
  return (
    <div class="toasts" aria-live="polite" ref={box}>
      {st.error && (
        <div class="toast bad" data-testid="toast-error" data-code={st.error.code}>
          {S.errors[st.error.code] ?? S.errors.serverError}
        </div>
      )}
      {st.notice && (
        <div class="toast ok" data-testid="toast-notice">
          {st.notice.code === 'dailyClaimed' ? S.dailyClaimed(st.notice.amount ?? 0) : st.notice.code === 'capped' ? S.capped(st.notice.amount ?? 0) : st.notice.code === 'reported' ? S.reported : st.notice.code === 'settingsSaved' ? S.settingsSaved : st.notice.code === 'sngPaused' ? S.sng.pausedToast : ''}
        </div>
      )}
    </div>
  );
}

export function App() {
  const st = useStore();
  useArt();
  const pid = st.me?.id;
  useEffect(() => {
    if (pid) setStylePlayer(pid);
  }, [pid]);
  const r = st.route;
  let body;
  if (r.name === 'legal') body = <Legal page={r.page} />;
  else if (!st.ageOk) body = <AgeGate />;
  else if (st.needSignup && !st.me) body = <Signup />;
  else if (r.name === 'table' || r.name === 'invite') body = st.table ? <TableScreen /> : r.name === 'invite' ? <div class="center-msg">{st.pending ? S.requestSent : S.inviteJoining}</div> : <TableScreen />;
  else if (r.name === 'shop') body = <ShopScreen />;
  else if (r.name === 'avatar') body = <AvatarPicker />;
  else body = <Lobby />;
  return (
    <>
      {/* A11y: skip link, invisible (opacity 0) until it gets keyboard focus. Jumps to the screen's main landmark. */}
      <a
        class="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          const m = document.querySelector<HTMLElement>('main, [role="main"]');
          if (!m) return;
          if (!m.hasAttribute('tabindex')) m.setAttribute('tabindex', '-1');
          m.focus({ preventScroll: true });
        }}
      >
        {S.skipToMain}
      </a>
      {body}
      <CheckoutSheet />
      <Toasts />
    </>
  );
}
