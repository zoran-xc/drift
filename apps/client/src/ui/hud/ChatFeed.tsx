import { localizeServerText } from '../../i18n/server-text.js';
import { t } from '../../i18n/language.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatBroadcastPayload } from '@drift/shared';
import { sendChatMessage } from '../../net/room-client.js';

/** 消息在画面停留时长；超时后整行淡出，聊天区无消息时完全不渲染。 */
const LINE_TTL_MS = 9000;
const MAX_LINES = 6;

interface ChatFeedProps {
  messages: readonly ChatBroadcastPayload[];
  open: boolean;
  onClose: () => void;
}

export function ChatFeed({ messages, open, onClose }: ChatFeedProps) {
  const [now, setNow] = useState(() => Date.now());
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visible = open
    ? messages.slice(-MAX_LINES * 2)
    : messages.filter((m) => now - m.timestamp < LINE_TTL_MS).slice(-MAX_LINES);

  // 仅在有存活消息时计时，空闲时零开销
  useEffect(() => {
    if (open || visible.length === 0) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [open, visible.length]);

  useEffect(() => setNow(Date.now()), [messages]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!open && visible.length === 0) return null;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (input.trim()) sendChatMessage(input);
    setInput('');
    onClose();
  }

  return (
    <div className={`hud-chat${open ? ' is-open' : ''}`}>
      <ul className="hud-chat-lines">
        {visible.map((m) => {
          const age = now - m.timestamp;
          const fading = !open && age > LINE_TTL_MS - 1500;
          return (
            <li key={m.id} className={`hud-chat-line${fading ? ' is-fading' : ''}${m.userId === 'system' ? ' is-system' : ''}`}>
              {m.userId !== 'system' && <b>{m.userId === 'drift-local-developer' ? t('本地海员') : m.username}</b>}
              <span>{m.userId === 'system' ? localizeServerText(m.text) : m.text}</span>
            </li>
          );
        })}
      </ul>
      {open && (
        <form className="hud-chat-form" onSubmit={submit}>
          <input
            ref={inputRef}
            value={input}
            maxLength={200}
            placeholder={t("说点什么…")}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
        </form>
      )}
    </div>
  );
}
