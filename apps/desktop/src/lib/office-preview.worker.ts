import { convertOfficePreview, type OfficePreviewRequest } from './office-convert'

self.onmessage = async ({ data }: MessageEvent<OfficePreviewRequest>) => {
  self.postMessage(await convertOfficePreview(data))
}
