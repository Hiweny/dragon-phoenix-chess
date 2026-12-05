import { useEffect, useRef, useState } from 'react';

export interface ChatMsg {
  id: string;
  role: 'me' | 'other' | 'system';
  text: string;
  name?: string;
  time?: string;
}

interface Props {
  messages: ChatMsg[];
  onSend: (text: string) => void;
  disabled?: boolean;
  busy?: boolean;
  placeholder?: string;
  height?: string;
}

export function ChatBox({ messages, onSend, disabled, busy, placeholder, height }: Props) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText('');
  };

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef} style={height ? { maxHeight: height } : undefined}>
        {messages.length === 0 && (
          <div className="msg sys">
            <div className="bubble">{placeholder || '对局中随时可以说话'}</div>
          </div>
        )}
        {messages.map((m) => (
          <div className={`msg ${m.role === 'me' ? 'me' : m.role === 'system' ? 'sys' : ''}`} key={m.id}>
            {m.role !== 'system' && m.name && <div className="msg-name">{m.name}</div>}
            <div className="bubble">{m.text}</div>
            {m.role !== 'system' && m.time && <div className="msg-time">{m.time}</div>}
          </div>
        ))}
        {busy && (
          <div className="msg">
            <div className="bubble" style={{ opacity: 0.6 }}>
              正在回应…
            </div>
          </div>
        )}
      </div>
      <div className="chat-input">
        <input
          className="input"
          value={text}
          placeholder="说点什么…"
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') send();
          }}
        />
        <button className="btn btn-sm" onClick={send} disabled={disabled || !text.trim()}>
          发送
        </button>
      </div>
    </div>
  );
}
