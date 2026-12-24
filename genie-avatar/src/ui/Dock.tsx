'use client';
import { useEffect, useRef, useState } from 'react';
import type { Session } from '../platform/session';
import { useUI } from '../state/ui';
import { Caption, Icon } from './bits';
import { statusText, useKeys, useMic, useView } from './hooks';
export function Status({ s }: { s: Session }) {
  const v = useView(s.ctl, v => ({ link: v.link, conversation: v.conversation, posture: v.posture })), set = useUI(u => u.set), [mic, setMic] = useState(s.mic.state); useEffect(() => { const t = setInterval(() => setMic(s.mic.state), 250); return () => clearInterval(t); }, [s]);
  return <header className="bar"><p className="who"><span className="brand"><strong>{s.config.assistantName}</strong><span className="copyline">// Copyright © 2026<br />{s.config.assistantName}, Inc.<br />All Rights Reserved.</span></span><span role="status" data-state={v.link !== 'online' ? 'off' : v.conversation}>{statusText(v, mic)}</span></p><div><div className="manifesto-block"><a className="manifesto" href="#scene-ice">Manifesto</a><p>Our mission is to build the next generation of consumer brands at the intersection of Community, AI, and crypto.</p></div><button className="icon" aria-label="Settings" onClick={() => set({ settings: true })}><Icon n="gear" /></button></div></header>;
}
/** Igloo's opt-in sound switch, bottom-left: never starts on its own. */
export function SoundToggle({ s }: { s: Session }) {
  const muted = useView(s.ctl, v => v.settings.muted);
  return <button type="button" className="soundtoggle" aria-pressed={muted} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => s.ctl.setSettings({ muted: !muted })}>Sound: {muted ? 'Off' : 'On'}</button>;
}
export function Chat({ s }: { s: Session }) {
  const { messages, partial, conversation } = useView(s.ctl, v => ({ messages: v.messages, partial: v.partial, conversation: v.conversation })), open = useUI(u => u.chat), set = useUI(u => u.set), log = useRef<HTMLDivElement>(null), name = s.config.assistantName; useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, open, conversation]);
  useEffect(() => { if (!open) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !s.ctl.busy) set({ chat: false }); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [open, set, s]);
  return <aside id="chat" className="chat" data-open={open} inert={!open} aria-label="Conversation" data-lenis-prevent><header><h2>Conversation</h2><button className="icon" aria-label="Close conversation" onClick={() => set({ chat: false })}><Icon n="close" /></button></header>
    <div className="log" ref={log} role="log" tabIndex={0} aria-label="Messages">{!messages.length && <p className="empty">Nothing said yet. What you type or say will appear here.</p>}
      {messages.map(m => <div key={m.id} className={`msg ${m.who}`}><span className="sr">{m.who === 'you' ? 'You said: ' : `${name} said: `}</span><p>{m.text}</p>{m.sample && <small>Sample phrase. The demo does not recognise real speech.</small>}{m.stopped && <small>Stopped</small>}</div>)}
      {partial && <div className="msg you partial"><p>{partial}</p></div>}{conversation === 'thinking' && <div className="msg avatar wait" aria-hidden><p><i /><i /><i /></p></div>}</div></aside>;
}
export function Dock({ s }: { s: Session }) {
  const { conversation, notice } = useView(s.ctl, v => ({ conversation: v.conversation, notice: v.notice })), mic = useMic(s), [text, setText] = useState(''), chat = useUI(u => u.chat), set = useUI(u => u.set), name = s.config.assistantName, busy = conversation === 'speaking' || conversation === 'thinking'; useKeys(s, mic);
  return <section className="dock" aria-label="Talk to the assistant" data-state={conversation}><Caption ctl={s.ctl} />
    {notice && <div className={`notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}><span>{notice.text}</span><button className="icon" aria-label="Dismiss" onClick={() => s.ctl.dismiss()}><Icon n="close" /></button></div>}
    <form className="composer" onSubmit={e => { e.preventDefault(); if (text.trim()) { s.ctl.say(text); setText(''); } }}>
      <button type="button" className={`micb ${mic.live ? 'live' : ''}`} aria-pressed={mic.live} aria-label={mic.live ? 'Stop microphone' : mic.mode === 'hold' ? 'Hold or tap to talk' : 'Turn microphone on'} title={mic.mode === 'hold' ? 'Hold or tap to talk (Space)' : 'Microphone'} onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); mic.down(); } }} onPointerUp={mic.up} onPointerCancel={mic.up} onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); mic.down(); } }} onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); mic.up(); } }} onContextMenu={e => e.preventDefault()}><Icon n="mic" /></button>
      <input value={text} onChange={e => setText(e.target.value)} placeholder={mic.live ? 'Microphone is on' : `Message ${name}`} aria-label={`Message ${name}`} autoComplete="off" enterKeyHint="send" maxLength={1000} />
      {busy && !text.trim() ? <button type="button" className="send stop" onClick={() => s.ctl.cancel('button')} aria-label="Stop reply" title="Stop (Esc)"><Icon n="stop" fill /></button> : <button className="send" disabled={!text.trim()} aria-label="Send"><Icon n="send" /></button>}
      <button type="button" className="icon log-btn" aria-expanded={chat} aria-controls="chat" aria-label={chat ? 'Close conversation' : 'Open conversation'} onClick={() => set({ chat: !chat })}><Icon n="chat" /></button>
    </form></section>;
}
