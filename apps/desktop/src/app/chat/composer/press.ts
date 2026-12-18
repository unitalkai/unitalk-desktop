import { hostHas } from '@/lib/host-capabilities'

/**
 * Keep the composer editor focused through a browser-host mouse press on a control.
 *
 * Preventing the mousedown default stops the blur that closes the on-screen keyboard and reflows
 * the composer before the click lands. Touch taps on the browser host are activated from touchend
 * in touch-tap-activation.ts (iPhone Safari drops the synthetic click); Native Desktop keeps the
 * press's blur, which closes open completion lists and clears an unfinished IME composition.
 */
export function keepEditorFocus(event: { preventDefault: () => void }) {
  if (hostHas('keepFocusOnPress')) {
    event.preventDefault()
  }
}
