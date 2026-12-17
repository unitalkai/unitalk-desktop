import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { iconSize, Loader2, Square } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ACTIVE_ICON_BTN, GHOST_ICON_BTN } from './control-classes'
import { keepEditorFocus } from './press'
import type { ChatBarState, VoiceStatus } from './types'

/**
 * The redesigned composer's direct voice-dictation toggle, beside the mic menu
 * and the start-conversation wave. One press starts dictation; the same press
 * stops it, and the icon plus active state say which it is: a stop square while
 * recording, a spinner while transcribing, the mic otherwise.
 *
 * The mic menu keeps its own dictation row for the folded layouts.
 */
export function DictateButton({
  disabled,
  state,
  voiceStatus,
  onDictate
}: {
  disabled: boolean
  state: ChatBarState
  voiceStatus: VoiceStatus
  onDictate: () => void
}) {
  const { t } = useI18n()
  const c = t.composer
  const dictating = state.voice.active || voiceStatus !== 'idle'

  const label =
    voiceStatus === 'recording'
      ? c.stopDictation
      : voiceStatus === 'transcribing'
        ? c.transcribingDictation
        : c.voiceDictation

  return (
    <Tip label={label} placement="control">
      <Button
        aria-label={label}
        className={cn(GHOST_ICON_BTN, 'p-0', dictating && ACTIVE_ICON_BTN)}
        disabled={disabled || !state.voice.enabled || voiceStatus === 'transcribing'}
        onClick={() => {
          triggerHaptic(dictating ? 'close' : 'open')
          onDictate()
        }}
        onMouseDown={keepEditorFocus}
        size="icon"
        type="button"
        variant="ghost"
      >
        {voiceStatus === 'recording' ? (
          <Square className={cn('fill-current', iconSize.xs)} />
        ) : voiceStatus === 'transcribing' ? (
          <Loader2 className={cn('animate-spin', iconSize.sm)} />
        ) : (
          <Codicon name="mic" size="0.875rem" />
        )}
      </Button>
    </Tip>
  )
}
