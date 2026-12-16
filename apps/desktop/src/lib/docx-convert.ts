import { zipSync } from 'fflate'
import mammoth from 'mammoth'

import { docxHeadingColorStyleMap } from './docx-heading-colors'
import { type OfficeParts, OfficePreviewTooLargeError, RASTER_IMAGE_TYPE } from './office-archive'
import { OFFICE_PREVIEW_MAX_BYTES } from './preview-file-target'

export async function convertDocx(parts: OfficeParts): Promise<string> {
  // Mammoth only sees the bounded archive. Its browser and Node entry points
  // use different names for the same input.
  const arrayBuffer = zipSync(parts, { level: 0 }).buffer
  const input = { arrayBuffer, buffer: arrayBuffer }
  let imageCharacters = 0
  const { value } = await mammoth.convertToHtml(input, {
    convertImage: mammoth.images.imgElement(async image => {
      if (!RASTER_IMAGE_TYPE.test(image.contentType) || imageCharacters >= OFFICE_PREVIEW_MAX_BYTES) {
        throw new Error('Image is unavailable in the Word preview')
      }

      const encoded = await image.readAsBase64String()
      imageCharacters += encoded.length

      if (imageCharacters > OFFICE_PREVIEW_MAX_BYTES) {
        throw new Error('Image exceeds the Word preview size limit')
      }

      return { src: `data:${image.contentType};base64,${encoded}` }
    }),
    externalFileAccess: false,
    includeEmbeddedStyleMap: false,
    styleMap: ["highlight[color='yellow'] => mark", ...docxHeadingColorStyleMap(parts)]
  })

  if (value.length > 20 * 1024 * 1024) {
    throw new OfficePreviewTooLargeError()
  }

  return value
}
