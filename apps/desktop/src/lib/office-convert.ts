import { convertDocx } from './docx-convert'
import { OfficePreviewTooLargeError, readOfficeArchive } from './office-archive'
import { convertPptx, type PreviewSlide } from './pptx-convert'
import type { OfficePreviewKind } from './preview-file-target'
import { convertXlsx, type PreviewWorksheet } from './xlsx-convert'

export type OfficePreviewContent =
  | { kind: 'docx'; html: string }
  | { kind: 'pptx'; slides: PreviewSlide[] }
  | { kind: 'xlsx'; sheets: PreviewWorksheet[] }
export type OfficePreviewError = 'invalid' | 'tooLarge' | 'timedOut'
export type OfficePreviewResult = { content: OfficePreviewContent } | { error: OfficePreviewError }

export interface OfficePreviewRequest {
  kind: OfficePreviewKind
  dataUrl: string
}

export async function convertOfficePreview({ dataUrl, kind }: OfficePreviewRequest): Promise<OfficePreviewResult> {
  try {
    const parts = readOfficeArchive(dataUrl)

    switch (kind) {
      case 'docx':
        return { content: { kind, html: await convertDocx(parts) } }
      case 'pptx':
        return { content: { kind, slides: convertPptx(parts) } }
      case 'xlsx':
        return { content: { kind, sheets: convertXlsx(parts) } }
    }
  } catch (error) {
    return { error: error instanceof OfficePreviewTooLargeError ? 'tooLarge' : 'invalid' }
  }
}
