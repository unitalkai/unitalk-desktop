import { DOMParser } from '@xmldom/xmldom'
import { strFromU8, unzipSync } from 'fflate'

import { OFFICE_PREVIEW_MAX_BYTES } from './preview-file-target'

const MAX_EXPANDED_BYTES = 32 * 1024 * 1024
const MAX_XML_PART_BYTES = 8 * 1024 * 1024
const MAX_PARTS = 1024
export const RASTER_IMAGE_TYPE = /^image\/(?:png|jpeg|gif|bmp|webp)$/i

export class OfficePreviewTooLargeError extends Error {}
export type OfficeParts = Record<string, Uint8Array>

export function readOfficeArchive(dataUrl: string): OfficeParts {
  const comma = dataUrl.indexOf(',')

  if (comma < 0 || !/^data:[^,]*;base64$/i.test(dataUrl.slice(0, comma))) {
    throw new Error('Expected a base64 document')
  }

  const payload = dataUrl.slice(comma + 1)

  if (payload.length > Math.ceil(OFFICE_PREVIEW_MAX_BYTES / 3) * 4) {
    throw new OfficePreviewTooLargeError()
  }

  const raw = atob(payload)

  if (raw.length > OFFICE_PREVIEW_MAX_BYTES) {
    throw new OfficePreviewTooLargeError()
  }

  if (raw.length < 22 || !raw.startsWith('PK\x03\x04')) {
    throw new Error('Expected an Office document archive')
  }

  const bytes = new Uint8Array(raw.length)

  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index)
  }

  const names = new Set<string>()
  let expandedBytes = 0
  const parts = unzipSync(bytes, {
    filter: ({ compression, name, originalSize, size }) => {
      if (names.size >= MAX_PARTS) {
        throw new OfficePreviewTooLargeError()
      }

      if (
        names.has(name) ||
        name.startsWith('/') ||
        name.includes('\\') ||
        name.split('/').includes('..') ||
        name === '__proto__' ||
        size > bytes.length ||
        (compression === 0 && size !== originalSize)
      ) {
        throw new Error('Invalid Office document archive entry')
      }

      names.add(name)
      expandedBytes += originalSize

      if (expandedBytes > MAX_EXPANDED_BYTES || (/\.(?:xml|rels)$/i.test(name) && originalSize > MAX_XML_PART_BYTES)) {
        throw new OfficePreviewTooLargeError()
      }

      return true
    }
  })

  if (!parts['[Content_Types].xml'] || !parts['_rels/.rels']) {
    throw new Error('Missing Office document package metadata')
  }

  return parts
}

export function readOfficeXml(parts: OfficeParts, path: string): Element | undefined {
  if (!Object.hasOwn(parts, path)) {
    return undefined
  }

  const xml = strFromU8(parts[path])
  const root = new DOMParser({
    errorHandler: {
      warning: () => {},
      error: message => {
        throw new Error(message)
      },
      fatalError: message => {
        throw new Error(message)
      }
    }
  }).parseFromString(xml, 'application/xml').documentElement

  return root ?? undefined
}

export function elements(parent: Element | undefined, name?: string): Element[] {
  if (!parent) {
    return []
  }

  return Array.from(parent.childNodes).filter(
    (node): node is Element => node.nodeType === 1 && (!name || (node as Element).localName === name)
  )
}

export function element(parent: Element | undefined, name: string): Element | undefined {
  return elements(parent, name)[0]
}

export function relationshipId(node: Element, name = 'id'): string {
  return (
    Array.from(node.attributes).find(
      attribute => attribute.localName === name && attribute.namespaceURI?.endsWith('/relationships')
    )?.value ?? ''
  )
}

interface OfficeRelationship {
  id: string
  path: string
  type: string
}

export function officeRelationships(parts: OfficeParts, path: string): OfficeRelationship[] {
  const slash = path.lastIndexOf('/') + 1
  const root = readOfficeXml(parts, `${path.slice(0, slash)}_rels/${path.slice(slash)}.rels`)
  const base = new URL(path.split('/').map(encodeURIComponent).join('/'), 'https://office.invalid/')

  return elements(root, 'Relationship').flatMap(relation => {
    const target = relation.getAttribute('Target')

    if (!target || relation.getAttribute('TargetMode') === 'External') {
      return []
    }

    const url = new URL(target, base)
    const part = decodeURIComponent(url.pathname.slice(1))

    return url.origin === base.origin && Object.hasOwn(parts, part)
      ? [
          {
            id: relation.getAttribute('Id') ?? '',
            path: part,
            type: relation.getAttribute('Type')?.split('/').pop() ?? ''
          }
        ]
      : []
  })
}

export function officeRootPart(parts: OfficeParts, name: string): { path: string; root: Element } {
  const path = officeRelationships(parts, '').find(relation => relation.type === 'officeDocument')?.path
  const root = path ? readOfficeXml(parts, path) : undefined

  if (!path || root?.localName !== name) {
    throw new Error(`Missing Office ${name}`)
  }

  return { path, root }
}
