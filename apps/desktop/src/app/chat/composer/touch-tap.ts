/** A tap, not a scroll, drag or long press (which iOS hands to selection). */
export const TAP_MAX_MOVE_PX = 10
export const TAP_MAX_MS = 500

export interface TapPoint {
  clientX: number
  clientY: number
}

export interface TapStart {
  at: number
  x: number
  y: number
}

export const stillAt = (from: { x: number; y: number }, touch: TapPoint) =>
  Math.hypot(touch.clientX - from.x, touch.clientY - from.y) <= TAP_MAX_MOVE_PX

export const isStillTap = (began: TapStart, touch: TapPoint, at: number) =>
  stillAt(began, touch) && at - began.at <= TAP_MAX_MS
