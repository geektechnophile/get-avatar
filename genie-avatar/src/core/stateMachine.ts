import type { Conversation, Posture } from './protocol';
/** Conversation is one axis; emotion, gesture and posture run in parallel with it. */
const NEXT: Record<Conversation, Conversation[]> = {
  idle: ['listening', 'thinking', 'speaking'],
  listening: ['idle', 'thinking', 'speaking'],
  thinking: ['idle', 'listening', 'speaking'],
  speaking: ['idle', 'listening', 'thinking'],
};
/** Asleep or mid-spin: hand gestures are refused. */
export const gestureAllowed = (p: Posture) => p !== 'sleeping' && p !== 'bending' && p !== 'turning';

export interface Rejection { at: number; what: string }
export class StateMachine {
  conversation: Conversation = 'idle';
  rejected: Rejection[] = [];
  constructor(private now: () => number = () => 0) {}
  go(to: Conversation, posture: Posture): boolean {
    if (to === this.conversation) return true;
    if (!NEXT[this.conversation].includes(to)) return this.reject(`${this.conversation} -> ${to}`);
    if (posture === 'sleeping' && to !== 'idle') return this.reject(`${to} while sleeping`);
    this.conversation = to; return true;
  }
  reject(what: string) { this.rejected.push({ at: this.now(), what }); if (this.rejected.length > 50) this.rejected.shift(); return false; }
}
