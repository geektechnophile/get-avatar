/** Values that change every frame. Plain objects on purpose: writing here never re-renders React. */
export const live = {
  pointer: { x: 0, y: 0, active: false },
  /** Written by GSAP ScrollTrigger, read by the camera and the particles. az and el in degrees. */
  scroll: { az: 0, el: 1, dist: 4.3, y: 0, side: .62, scatter: 0, progress: 0 },
  /** Turned by dragging, in degrees, on top of the scroll position. goal: a side to glide to.
   *  auto: the 360° constructor's cinematic turntable. zoom: distance multiplier (see core/view360). */
  orbit: { yaw: 0, pitch: 0, speed: 0, held: false, goal: null as number | null, auto: false, zoom: 1 },
  /** How far the genie itself has turned toward the viewer. Radians. */
  turn: 0,
  /** Igloo transitions (plain numbers, written by GSAP/DOM, read by the post pass):
   *  introAt: ms timestamp the opening started (0 = not yet). kick: scroll-velocity
   *  chromatic-aberration envelope, decays in the post pass. cutT/cutLine: the diagonal
   *  ice-crack scene cut (cutLine -2 = inactive). wake: first-scroll scatter pulse. */
  introAt: 0, kick: 0, cutT: 0, cutLine: -2, wake: 0,
  fps: 0, particles: 0, frame: 0, source: 'none', calls: 0, triangles: 0,
};
