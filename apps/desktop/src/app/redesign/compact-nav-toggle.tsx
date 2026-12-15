import { TitlebarIcon } from '@/app/shell/titlebar-icon'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** The compact mobile header's one nav trigger: the same hamburger as the chat header, opening the
 *  left rail/sidebar sheet. Shared so every page keeps the same glyph and control geometry. */
export function CompactNavButton({
  className,
  dataSlot,
  expanded,
  label,
  onClick
}: {
  className?: string
  dataSlot: string
  expanded: boolean
  label: string
  onClick: () => void
}) {
  return (
    <Tip label={label} placement="toolbar">
      <Button
        aria-expanded={expanded}
        aria-label={label}
        className={cn('portal-chrome-button', className)}
        data-slot={dataSlot}
        onClick={onClick}
        onPointerDown={event => event.stopPropagation()}
        size="icon-titlebar"
        type="button"
        variant="ghost"
      >
        <TitlebarIcon name="menu" />
      </Button>
    </Tip>
  )
}
