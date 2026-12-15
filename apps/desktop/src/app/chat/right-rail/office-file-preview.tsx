import { fileUrlToNativePath } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { PageLoader } from '@/components/page-loader'
import { useI18n } from '@/i18n'
import { DesktopFileMissingError, desktopFsCacheKey, isDesktopFsRemoteMode, revealDesktopPath } from '@/lib/desktop-fs'
import { downloadGatewayFileWithFeedback } from '@/lib/media'
import type { OfficePreviewResult } from '@/lib/office-convert'
import { OFFICE_PREVIEW_MAX_BYTES, type OfficePreviewKind } from '@/lib/preview-file-target'
import { notifyError } from '@/store/notifications'
import { markPreviewTabMissing, type PreviewTarget } from '@/store/preview'
import { $connection } from '@/store/session'

import { OfficePreviewBody } from './office-preview-content'
import { PreviewEmptyState } from './preview-file'
import { resolveBinaryPreviewDataUrl } from './preview-file-watch'

interface OfficeFilePreviewProps {
  autoReloadKey?: number
  format: OfficePreviewKind
  onClose?: () => void
  reloadKey: number
  sessionId?: string
  target: PreviewTarget
}

type OfficeFileState = OfficePreviewResult | { readError: string } | { missing: true } | null

export function OfficeFilePreview({
  autoReloadKey = 0,
  format,
  onClose,
  reloadKey,
  sessionId,
  target
}: OfficeFilePreviewProps) {
  const { t } = useI18n()
  const scope = desktopFsCacheKey(useStore($connection))
  const { byteSize, dataUrl, label, path, url } = target
  const filePath = path || fileUrlToNativePath(url) || url
  const knownTooLarge = (byteSize ?? 0) > OFFICE_PREVIEW_MAX_BYTES
  const [state, setState] = useState<OfficeFileState>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const refresh = reloadKey > 0 || autoReloadKey > 0

    async function load() {
      if (knownTooLarge && !refresh) {
        setState({ error: 'tooLarge' })
        return
      }

      setState(null)

      try {
        const bytes = await resolveBinaryPreviewDataUrl(filePath, dataUrl, refresh, sessionId)
        const { renderOfficePreview } = await import('@/lib/office-preview')
        const result = await renderOfficePreview({ dataUrl: bytes, kind: format }, signal)

        if (!signal.aborted) {
          setState(result)
        }
      } catch (error) {
        if (signal.aborted) {
          return
        }

        if (error instanceof DesktopFileMissingError) {
          markPreviewTabMissing(url)
          setState({ missing: true })
        } else {
          setState({ readError: error instanceof Error ? error.message : String(error) })
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [autoReloadKey, dataUrl, filePath, format, knownTooLarge, reloadKey, scope, sessionId, url])

  if (!state) {
    return <PageLoader label={t.preview.loading} />
  }

  if ('content' in state) {
    return <OfficePreviewBody content={state.content} label={label} />
  }

  if ('missing' in state) {
    return <PreviewEmptyState body={t.preview.missingBody(label)} title={t.preview.missingTitle} tone="warning" />
  }

  const close = onClose ? { label: t.common.close, onClick: onClose } : undefined
  const fileAction =
    !isDesktopFsRemoteMode() && window.hermesDesktop?.revealPath
      ? {
          label: t.fileMenu.revealFileManager,
          onClick: () => void revealDesktopPath(filePath).catch(error => notifyError(error, t.preview.unavailable))
        }
      : window.hermesDesktop?.saveGatewayFile
        ? {
            label: t.fileMenu.download,
            onClick: () => void downloadGatewayFileWithFeedback(filePath, { sessionId, suggestedName: label })
          }
        : undefined
  const errors = {
    invalid: t.preview.officeUnreadable,
    timedOut: t.preview.officeTimedOut,
    tooLarge: t.preview.officeTooLarge
  }

  return (
    <PreviewEmptyState
      body={'readError' in state ? state.readError : errors[state.error]}
      primaryAction={fileAction || close}
      secondaryAction={fileAction ? close : undefined}
      title={t.preview.unavailable}
    />
  )
}
