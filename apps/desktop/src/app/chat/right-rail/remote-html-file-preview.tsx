import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { PreviewDocumentFrame } from '@/components/ui/preview-document-frame'
import { useI18n } from '@/i18n'
import { interactiveRemoteHtmlDocument } from '@/lib/local-preview'
import { isBrowserHostedDesktop } from '@/lib/platform'

interface RemoteHtmlFilePreviewProps {
  dataUrl?: string
  staticDocument: string
  title: string
}

export function RemoteHtmlFilePreview({ dataUrl, staticDocument, title }: RemoteHtmlFilePreviewProps) {
  const { t } = useI18n()
  const [approvedDataUrl, setApprovedDataUrl] = useState<string>()
  const hosted = isBrowserHostedDesktop()
  const interactiveDocument = useMemo(
    () => (hosted && dataUrl ? interactiveRemoteHtmlDocument(dataUrl) : null),
    [dataUrl, hosted]
  )
  const active = Boolean(interactiveDocument && approvedDataUrl === dataUrl)

  return (
    <div className="absolute inset-0 flex flex-col">
      {interactiveDocument && (
        <div className="flex shrink-0 justify-end border-b border-border bg-background px-2 py-1">
          <Button
            onClick={() => setApprovedDataUrl(active ? undefined : dataUrl)}
            size="sm"
            type="button"
            variant="outline"
          >
            {active ? t.preview.showStaticHtml : t.preview.runInteractiveHtml}
          </Button>
        </div>
      )}
      <PreviewDocumentFrame
        className="min-h-0 w-full flex-1 border-0 bg-white"
        referrerPolicy="no-referrer"
        sandbox={active ? 'allow-scripts' : ''}
        srcDoc={active ? (interactiveDocument ?? '') : staticDocument}
        title={title}
      />
    </div>
  )
}
