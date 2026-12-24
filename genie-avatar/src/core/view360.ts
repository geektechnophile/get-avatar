/**
 * 360° view constructor behaviour, without any graphics.
 *
 * The six presets are the turnaround angles of block 06 ("Front, Back, Side &
 * 360° Consistency": 0°, 45°, 90°, 270°, 135°, 180°) of the 3D reconstruction
 * spec in ../../assets/fitme_mascot_3d_reconstruction_spec.html. The camera
 * azimuth is the scroll chapter azimuth plus the user's orbit yaw, both in
 * degrees; positive azimuth puts the camera on the figure's left side, which
 * is how src/ui/Journey.tsx has always labelled its side buttons.
 */
export interface ViewPreset { deg: number; label: string }
export const VIEW360: readonly ViewPreset[] = [
  { deg: 0, label: 'Front' },
  { deg: 45, label: 'Front-left' },
  { deg: 90, label: 'Left side' },
  { deg: 135, label: 'Back-left' },
  { deg: 180, label: 'Back' },
  { deg: 270, label: 'Right side' },
];
/** Cinematic turntable speed at full motion: one revolution in 18 seconds. */
export const TURNTABLE_DPS = 20;
/** Zoom is a multiplier on the scroll-chosen distance. */
export const ZOOM_MIN = .62, ZOOM_MAX = 1.55;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
/** How close to the authored front the camera must be before the genie turns to face it while speaking. */
export const HOME_ARC = 45;

export const normalize360 = (deg: number) => ((deg % 360) + 360) % 360;
/** -180..180, the short way round. */
export const wrap180 = (deg: number) => { const n = normalize360(deg); return n > 180 ? n - 360 : n; };
export const isHomeView = (totalDeg: number) => Math.abs(wrap180(totalDeg)) <= HOME_ARC;
export function nearestPreset(deg: number, tolerance = 8): ViewPreset | null {
  const d = normalize360(deg);
  let best: ViewPreset | null = null, bestDist = tolerance;
  for (const p of VIEW360) { const dist = Math.abs(wrap180(d - p.deg)); if (dist <= bestDist) { best = p; bestDist = dist; } }
  return best;
}
/**
 * The orbit yaw that puts the camera at `deg` given the current scroll azimuth,
 * choosing the equivalent angle nearest the yaw we already have, so the camera
 * glides the short way and never unwinds a full turn. This is the rule the
 * Journey side buttons used inline; it now lives here so the constructor and
 * the scroll chapters share it.
 */
export function goalFor(currentYaw: number, deg: number, scrollAz: number): number {
  const want = deg - scrollAz;
  return want + 360 * Math.round((currentYaw - want) / 360);
}
/** One turntable step. A drag (held) or a glide to a preset (goal set) pauses the spin. */
export function turntableStep(yaw: number, dt: number, motionFactor: number, held: boolean, goal: number | null): number {
  if (held || goal !== null) return yaw;
  return yaw + TURNTABLE_DPS * motionFactor * dt;
}
