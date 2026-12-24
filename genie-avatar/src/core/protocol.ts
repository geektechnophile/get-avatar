/** Avatar event contract v1. The real backend and the hardcoded one both speak exactly this. */
export const PROTOCOL_VERSION = 1;
export const EMOTIONS = ['neutral', 'happy', 'sad', 'excited', 'angry', 'confused', 'laughing', 'curious', 'empathetic', 'surprised'] as const;
export const POSTURES = ['standing', 'sitting', 'sleeping', 'walking', 'leaning', 'bending', 'turning'] as const;
export const GESTURES = ['wave', 'openPalms', 'handOnHip', 'offerRight', 'offerLeft', 'handOnHeart', 'shrug', 'countThree', 'beatBoth', 'beatRight', 'pointViewer', 'raiseFinger', 'coverMouth', 'celebrate', 'fists', 'chop', 'explain', 'pointUp', 'pointRight', 'disagree', 'agree', 'bigSize', 'weigh', 'stopPalm', 'pinch', 'chinTouch', 'bow', 'stretch', 'cupEar', 'crossArms'] as const;
export const VISEMES = ['sil', 'MBP', 'FV', 'TH', 'DD', 'SS', 'SH', 'KK', 'RR', 'EE', 'EH', 'AA', 'OH', 'UU'] as const;
export type Emotion = typeof EMOTIONS[number];
export type Posture = typeof POSTURES[number];
export type Gesture = typeof GESTURES[number];
export type Viseme = typeof VISEMES[number];
export type Conversation = 'idle' | 'listening' | 'thinking' | 'speaking';

export const SMOKE_ENERGY_MAX = 2.5;
const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Agent/backend display names for moods, mapped onto the canonical ten. */
const EMOTION_ALIASES: Record<string, Emotion> = {};
for (const [names, e] of [
  ['confident confidentsmile friendly friendlysmile joyful joy cheerful pleased glad', 'happy'],
  ['calm serene relaxed peaceful', 'neutral'],
  ['enthusiastic energetic thrilled pumped', 'excited'],
  ['giggling laughingsmile', 'laughing'],
  ['concerned caring warm sympathetic supportive kind', 'empathetic'],
  ['worried unsure uncertain thinking thoughtful', 'curious'],
  ['shocked amazed astonished', 'surprised'],
  ['down gloomy unhappy', 'sad'],
  ['mad frustrated annoyed', 'angry'],
] as [string, Emotion][]) for (const n of names.split(' ')) EMOTION_ALIASES[n] = e;
export function normalizeEmotion(v: unknown): Emotion | null {
  if (typeof v !== 'string') return null;
  const k = squash(v);
  return (EMOTIONS as readonly string[]).includes(k) ? k as Emotion : EMOTION_ALIASES[k] ?? null;
}
/** Agent/backend display names for gestures, mapped onto the canonical thirty (snake_case becomes camelCase first). */
const GESTURE_ALIASES: Record<string, Gesture> = {};
for (const [names, g] of [
  ['openpalmexplain openpalm openpalmsgesture explainwithhands', 'explain'],
  ['wavehand raisehand', 'wave'],
  ['clap clapping applaud', 'celebrate'],
  ['handonheart', 'handOnHeart'],
  ['shrugshoulders', 'shrug'],
  ['pointatviewer', 'pointViewer'],
  ['bowdown', 'bow'],
  ['nodhead', 'agree'],
  ['shakehead', 'disagree'],
  ['thumbsup', 'raiseFinger'],
  ['cupear', 'cupEar'],
] as [string, Gesture][]) for (const n of names.split(' ')) GESTURE_ALIASES[n] = g;
export function normalizeGesture(v: unknown): Gesture | null {
  if (typeof v !== 'string') return null;
  if ((GESTURES as readonly string[]).includes(v)) return v as Gesture;
  const camel = v.replace(/[-_ ]+([a-zA-Z])/g, (_, c: string) => c.toUpperCase()).replace(/^[A-Z]/, c => c.toLowerCase());
  if ((GESTURES as readonly string[]).includes(camel)) return camel as Gesture;
  return GESTURE_ALIASES[squash(v)] ?? null;
}
export interface SpeechSegment {
  replyId: string; index: number; text: string;
  /** Relative or absolute URL of the audio. Null means no audio: the avatar mimes from the timings and shows captions. */
  audioUrl: string | null;
  duration: number;
  /** [viseme, start, end] in seconds from the start of the audio. Empty = use volume instead. */
  visemes: [Viseme, number, number][];
  words: [string, number, number][];
  emotion: Emotion; intensity: number;
  gesture?: { name: Gesture; word: number };
  /** 0..SMOKE_ENERGY_MAX (1 = normal): boosts curl-noise speed, shell reach and bloom while speaking/thinking. Decays back to 1 when speech stops. */
  smokeEnergy?: number;
}
/** One whole agent turn in a single message (see the agent_turn contract in docs/BACKEND_CONTRACT.md). Canonical names only; src/backend/WebSocketBackend.ts translates snake_case agent fields into this. */
export interface AgentTurn {
  replyId: string; index: number; text: string;
  audioUrl: string | null; duration: number;
  visemes?: [Viseme, number, number][];
  wordTimestamps?: [string, number, number][];
  emotion: Emotion; intensity: number;
  bodyGesture?: Gesture;
  smokeEnergy?: number;
}
export type ServerEventBody =
  | { type: 'session'; payload: { conversation: Conversation; posture: Posture; emotion: Emotion; brain: string } }
  | { type: 'conversation'; payload: { state: Conversation } }
  | { type: 'transcript'; payload: { text: string; final: boolean; sample?: boolean } }
  | { type: 'speech'; payload: SpeechSegment }
  | { type: 'replyEnd'; payload: { replyId: string; cancelled: boolean } }
  | { type: 'emotion'; payload: { emotion: Emotion; intensity: number; smokeEnergy?: number } }
  | { type: 'agent_turn'; payload: AgentTurn }
  | { type: 'gesture'; payload: { name: Gesture } }
  | { type: 'posture'; payload: { posture: Posture } }
  | { type: 'error'; payload: { code: string; message: string; recoverable: boolean } };
export type ServerEvent = ServerEventBody & { v: number; sessionId: string; seq: number; ts: number };

export type ClientCommand =
  | { type: 'userText'; text: string }
  | { type: 'userSpeechStart' }
  /** The audio is optional: a backend that captures the microphone itself ignores it. */
  | { type: 'userSpeechEnd'; durationMs: number; audio?: { mime: string; base64: string } }
  | { type: 'cancel'; reason: 'voice' | 'button' | 'keyboard' }
  | { type: 'playback'; replyId: string; index: number; phase: 'started' | 'finished' }
  | { type: 'clearData' };

export type Link = 'connecting' | 'online' | 'offline';
/** Everything the UI needs from a backend. Replace the implementation, not the UI. */
export interface AvatarBackend {
  readonly name: string;
  connect(): void;
  disconnect(): void;
  send(cmd: ClientCommand): void;
  onEvent(fn: (e: ServerEvent) => void): () => void;
  onLink(fn: (s: Link) => void): () => void;
}

const has = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CONV = ['idle', 'listening', 'thinking', 'speaking'];

/** Returns a problem description, or null when the event is valid. */
export function checkEvent(e: unknown): string | null {
  if (!isObj(e)) return 'not an object';
  if (e.v !== PROTOCOL_VERSION) return `unsupported version ${String(e.v)}`;
  if (typeof e.sessionId !== 'string' || !num(e.seq) || !num(e.ts)) return 'bad envelope';
  const p = e.payload; if (!isObj(p)) return 'missing payload';
  const timeline = (a: unknown, names?: readonly string[]) => Array.isArray(a) && a.every(x => Array.isArray(x) && x.length === 3 && typeof x[0] === 'string' && (!names || names.includes(x[0])) && num(x[1]) && num(x[2]) && x[2] >= x[1]);
  const energy = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= SMOKE_ENERGY_MAX);
  switch (e.type) {
    case 'session': return has(CONV, p.conversation) && has(POSTURES, p.posture) && has(EMOTIONS, p.emotion) ? null : 'bad session';
    case 'conversation': return has(CONV, p.state) ? null : 'bad conversation state';
    case 'transcript': return typeof p.text === 'string' && typeof p.final === 'boolean' ? null : 'bad transcript';
    case 'speech': {
      if (typeof p.replyId !== 'string' || !num(p.index) || typeof p.text !== 'string' || !num(p.duration)) return 'bad speech';
      if (p.audioUrl !== null && typeof p.audioUrl !== 'string') return 'bad audioUrl';
      if (!timeline(p.visemes, VISEMES)) return 'bad visemes';
      if (!timeline(p.words)) return 'bad words';
      if (!has(EMOTIONS, p.emotion) || !num(p.intensity)) return 'bad emotion';
      if (p.gesture !== undefined && !(isObj(p.gesture) && has(GESTURES, p.gesture.name) && num(p.gesture.word))) return 'bad gesture';
      return energy(p.smokeEnergy) ? null : 'bad smokeEnergy';
    }
    case 'replyEnd': return typeof p.replyId === 'string' && typeof p.cancelled === 'boolean' ? null : 'bad replyEnd';
    case 'emotion': return has(EMOTIONS, p.emotion) && num(p.intensity) && energy(p.smokeEnergy) ? null : 'bad emotion';
    case 'agent_turn': {
      if (typeof p.text !== 'string' || !has(EMOTIONS, p.emotion) || !num(p.intensity)) return 'bad agent_turn';
      if (typeof p.replyId !== 'string' || !num(p.index)) return 'bad reply';
      if (p.audioUrl !== null && typeof p.audioUrl !== 'string') return 'bad audioUrl';
      if (!num(p.duration) || (p.duration as number) <= 0) return 'bad duration';
      if (p.visemes !== undefined && !timeline(p.visemes, VISEMES)) return 'bad visemes';
      if (p.wordTimestamps !== undefined && !timeline(p.wordTimestamps)) return 'bad wordTimestamps';
      if (p.bodyGesture !== undefined && !has(GESTURES, p.bodyGesture)) return 'bad bodyGesture';
      return energy(p.smokeEnergy) ? null : 'bad smokeEnergy';
    }
    case 'gesture': return has(GESTURES, p.name) ? null : 'bad gesture';
    case 'posture': return has(POSTURES, p.posture) ? null : 'bad posture';
    case 'error': return typeof p.code === 'string' && typeof p.message === 'string' ? null : 'bad error';
    default: return `unknown type ${String(e.type)}`;
  }
}
