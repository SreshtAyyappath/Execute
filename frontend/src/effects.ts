import type { Effect } from "./types/task";
export type DisplayEffect = Effect | "stationary";
export function completionClass(effect: DisplayEffect) {
  return effect === "fire" || effect === "strike" || effect === "stationary"
    ? effect
    : "";
}
export const effects = {
  explosion: { opacity: 0, transition: { delay: 2.52, duration: 0.08 } },
  fire: { opacity: 0, transition: { delay: 1.38, duration: 0.24 } },
  stationary: { opacity: 0, transition: { delay: 0.65, duration: 0 } },
  instant: { opacity: 0, transition: { duration: 0 } },
  fade: { opacity: 0, transition: { duration: 0.5 } },
  strike: { opacity: 0, transition: { delay: 0.55, duration: 0.28 } },
} satisfies Record<DisplayEffect, unknown>;
export function isSwipe(dx: number, dy: number, width: number) {
  return dx >= Math.max(72, Math.min(145, width * 0.3)) && Math.abs(dy) < 32;
}
