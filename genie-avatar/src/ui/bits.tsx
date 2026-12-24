import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { AvatarController } from '../core/controller';
const P: Record<string, string> = {
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7', send: 'M4 12 20 4l-5 16-3.5-6.5L4 12Zm7.500 1.500L20 4', chat: 'M4.500 5.500h15v10.500h-8.500L7 19.500V16H4.500z', stop: 'M7 7h10v10H7z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500H4ZM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500H4ZM16 9.500l5 5M21 9.500l-5 5', close: 'M6 6l12 12M18 6 6 18',
};
export const Icon = ({ n, fill }: { n: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="22" height="22" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[n]} /></svg>;
/** The spoken sentence, with the current word marked. */
export function Caption({ ctl }: { ctl: AvatarController }) {
  const c = useStore(ctl.store, v => v.caption), on = useStore(ctl.store, v => v.settings.captions), [i, set] = useState(-1);
  useEffect(() => { set(-1); if (!c) return; const t = setInterval(() => { const x = ctl.speechTime; let k = -1; c.words.forEach((w, n) => { if (x >= w[1] - .03) k = n; }); set(k); }, 60); return () => clearInterval(t); }, [c, ctl]);
  if (!c || !on) return null; let n = -1;
  return <p className="caption">{c.text.split(/(\s+)/).map((w, k) => { if (/[A-Za-z']/.test(w)) n++; return <span key={k} className={/[A-Za-z']/.test(w) && n <= i ? 'said' : undefined}>{w}</span>; })}</p>;
}
