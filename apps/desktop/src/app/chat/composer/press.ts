import { hostHas } from '@/lib/host-capabilities'

/**
 * Keep the composer editor focused through a control press on the browser host.
 *
 * iOS fires mousedown after touchend, and its default blurs the focused editor, closes the
 * on-screen keyboard and reflows the composer before the click lands — so the first tap on a
 * composer control is lost and a second tap is needed. Preventing the mousedown default keeps the
 * editor focused for the click. Native Desktop keeps the press's blur, which closes open
 * completion lists and clears an unfinished IME composition.
 */
export function keepEditorFocus(event: { preventDefault: () => void }) {
  if (hostHas('keepFocusOnPress')) {
    event.preventDefault()
  }
}
