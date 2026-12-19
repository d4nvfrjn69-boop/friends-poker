// The hero's seat and the emote / quick-chat buttons. Moved unchanged from Table.tsx in the cleanup round.
import { useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { ITEM } from '../../../shared/catalog.ts';
import { send } from '../store.ts';
import { Card, ItemArt } from './bits.tsx';
import { art } from './art.ts';
import { QUICK_CHAT_IDS } from '../../../shared/quickchat.ts';
import { winCards } from './winflash.ts';
import { holeKey } from './cardanim.ts';
import { QuickChatBubble, SeatTag, SeatStack } from './seats.tsx';

export function Hero({ t }: { t: any }) {
  const s = t.seats[t.me.seat];
  if (!s) return null;
  return (
    <div class="hero">
      <img class="hero-back" src={art('player_back')} alt="" draggable={false} />
      <div class="hero-cards" data-testid="my-cards">
        {s.cards?.map((c: string, i: number) => <Card c={c} size="xl" key={c} ck={holeKey(s.seat, i)} hi={!!s.bestCards?.includes(c)} neon={!!winCards(t).hole.get(s.seat)?.has(c)} />)}
      </div>
      <div class="hero-tag">
        <QuickChatBubble seat={s.seat} place="hero" />
        <SeatTag s={s} t={t} me={true} />
      </div>
      <SeatStack s={s} t={t} />
    </div>
  );
}

export function EmoteBar({ owned }: { owned: string[] }) {
  const [open, setOpen] = useState(false);
  const emotes = owned.filter((id) => ITEM.get(id)?.slot === 'emote');
  return (
    <div class="emote-bar">
      <button class="btn icon round" data-testid="emote-toggle" aria-label={S.reactions} onClick={() => setOpen(!open)}>
        ☺
      </button>
      {open && (
        <div class="emote-pop">
          {emotes.map((id) => (
            <button
              key={id}
              class="btn icon emote-btn"
              data-testid={`emote-${id}`}
              aria-label={S.items[id]}
              onClick={() => {
                send({ t: 'emote', item: id });
                setOpen(false);
              }}
            >
              <ItemArt id={id} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Quick-chat button: opens the fixed phrase list. Sends the phrase id only (no free text). */
export function QuickChatBar() {
  const [open, setOpen] = useState(false);
  return (
    <div class="qc-bar">
      <button class="btn icon round" data-testid="qc-toggle" aria-label={S.quickChatTitle} aria-expanded={open} onClick={() => setOpen(!open)}>
        ❝
      </button>
      {open && (
        <div class="qc-pop" data-testid="qc-pop" role="menu" aria-label={S.quickChatTitle}>
          {QUICK_CHAT_IDS.map((id) => (
            <button
              key={id}
              class="btn qc-phrase"
              role="menuitem"
              data-testid={`qc-${id}`}
              onClick={() => {
                send({ t: 'quickChat', id });
                setOpen(false);
              }}
            >
              {S.quickChat[id]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
