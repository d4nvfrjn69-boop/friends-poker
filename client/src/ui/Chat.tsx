import { useEffect, useRef, useState } from 'preact/hooks';
import { S } from '../../../shared/strings.ts';
import { send, useStore, toggleMute } from '../store.ts';
import { Modal } from './bits.tsx';

export function ChatPanel({ t, onClose }: { t: any; onClose: () => void }) {
  const st = useStore();
  const [text, setText] = useState('');
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [st.chat.length]);
  const items = st.chat.filter((c) => !st.blocks.includes(c.playerId) && !st.muted.includes(c.playerId));
  const submit = (e: Event) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return;
    send({ t: 'chat', text: v });
    setText('');
  };
  return (
    <Modal title={S.chat} onClose={onClose} testid="chat">
      <div class="chat-list" ref={list} data-testid="chat-list">
        {items.length === 0 && <p class="dim">{S.chatEmpty}</p>}
        {items.map((c) => (
          <div class="chat-item" key={c.id}>
            <button class="chat-name" onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}>
              {c.name}
              {c.host && <span class="chat-host" data-testid="chat-host"> {S.host}</span>}
              <span class="chat-id"> #{c.playerId.slice(0, 4)}</span>
            </button>
            <span class="chat-text">{c.text}</span>
            {menuFor === c.id && c.playerId !== st.me?.id && (
              <div class="chat-actions">
                <button class="btn small" onClick={() => toggleMute(c.playerId)}>
                  {st.muted.includes(c.playerId) ? S.unmute : S.mute}
                </button>
                <button class="btn small" data-testid="chat-block" onClick={() => send({ t: 'block', playerId: c.playerId, on: true })}>
                  {S.block}
                </button>
                <button class="btn small" data-testid="chat-report" onClick={() => (send({ t: 'report', chatId: c.id }), setMenuFor(null))}>
                  {S.report}
                </button>
                {t.isHost && (
                  <button class="btn small danger" data-testid="chat-remove" onClick={() => send({ t: 'chatRemove', id: c.id })}>
                    {S.remove}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <form class="chat-form" onSubmit={submit}>
        <input value={text} maxLength={200} placeholder={S.chatPlaceholder} aria-label={S.chatPlaceholder} autoComplete="off" name="chatMessage" data-testid="chat-input" onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        <button class="btn primary" data-testid="chat-send">
          {S.send}
        </button>
      </form>
    </Modal>
  );
}
