import { useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { CATALOG } from '../../../shared/catalog.ts';
import { send, useStore, navigate } from '../store.ts';
import { Badge, ItemArt } from './bits.tsx';
import { art } from './art.ts';

type Tab = 'characters' | 'frames' | 'emotes';

export function AvatarPicker() {
  const st = useStore();
  const me = st.me;
  const [tab, setTab] = useState<Tab>('characters');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (!me) return <div class="center-msg">{S.connecting}</div>;
  const owned: string[] = me.locker.owned;
  const av = avatar ?? me.locker.equipped.avatar;
  const fr = frame ?? me.locker.equipped.frame;
  const nm = name ?? me.name;
  const chars = CATALOG.filter((i) => i.slot === 'avatar');
  const frames = CATALOG.filter((i) => i.slot === 'frame');
  const emotes = CATALOG.filter((i) => i.slot === 'emote');
  const badges = owned.filter((id) => id.startsWith('badge_'));
  const save = () => {
    if (av !== me.locker.equipped.avatar) send({ t: 'equip', item: av });
    if (fr !== me.locker.equipped.frame) send({ t: 'equip', item: fr });
    if (nm.trim() !== me.name) send({ t: 'rename', name: nm.trim() });
    setSaved(true);
  };
  const tile = (id: string, sel: boolean, onPick: () => void, big = false) => {
    const has = owned.includes(id);
    return (
      <button key={id} class={'pick' + (sel ? ' sel' : '') + (has ? '' : ' lockd') + (big ? ' big' : '')} data-testid={`pick-${id}`} aria-pressed={sel} aria-label={S.items[id]} onClick={() => (has ? onPick() : navigate('/shop'))}>
        <ItemArt id={id} />
        <span class="pick-name">{S.items[id]}</span>
        {!has && (
          <span class="lock" aria-label={S.shopLocked}>
            🔒
          </span>
        )}
      </button>
    );
  };
  return (
    <div class="picker" role="main" data-testid="avatar-picker">
      <header class="topbar">
        <button class="btn ghost" onClick={() => (history.length > 1 ? history.back() : navigate('/'))}>
          {S.back}
        </button>
        <h1>{S.avatarTitle}</h1>
        <Badge />
      </header>
      <div class="picker-body">
        <section class="pedestal-side">
          <div class="pedestal-char" data-frame={fr}>
            {art(av) ? <img src={art(av)} alt={S.items[av]} /> : null}
          </div>
          <div class="pedestal" />
          <label class="field">
            {S.nicknamePlaceholder}
            <input value={nm} maxLength={16} autoComplete="off" name="nickname" data-testid="picker-name" onInput={(e) => (setName((e.target as HTMLInputElement).value), setSaved(false))} />
          </label>
          {badges.length > 0 && (
            <div class="row">
              <span class="dim small">{S.badges}:</span>
              {badges.map((b) => (
                <ItemArt id={b} key={b} cls="tiny" />
              ))}
            </div>
          )}
        </section>
        <section class="picker-side">
          <div class="tabs" role="tablist">
            {(['characters', 'frames', 'emotes'] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} class={'tab' + (tab === t ? ' on' : '')} data-testid={`tab-${t}`} onClick={() => setTab(t)}>
                {t === 'characters' ? S.tabCharacters : t === 'frames' ? S.tabFrames : S.tabEmotes}
              </button>
            ))}
          </div>
          {tab === 'characters' && (
            <>
              <div class="pick-grid">{chars.filter((c) => c.starter).map((c) => tile(c.id, av === c.id, () => (setAvatar(c.id), setSaved(false))))}</div>
              <div class="pick-row">{chars.filter((c) => !c.starter).map((c) => tile(c.id, av === c.id, () => (setAvatar(c.id), setSaved(false))))}</div>
            </>
          )}
          {(tab === 'characters' || tab === 'frames') && (
            <>
              <h3>{S.tabFrames}</h3>
              <div class="pick-row frames">{frames.map((f) => tile(f.id, fr === f.id, () => (setFrame(f.id), setSaved(false))))}</div>
            </>
          )}
          {tab === 'emotes' && <div class="pick-grid">{emotes.map((e) => tile(e.id, false, () => {}))}</div>}
          <button class="btn primary big save" data-testid="picker-save" onClick={save}>
            {saved ? S.saved : S.save}
          </button>
        </section>
      </div>
    </div>
  );
}
