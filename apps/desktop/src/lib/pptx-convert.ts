import { strFromU8 } from 'fflate'

import {
  element,
  elements,
  type OfficeParts,
  OfficePreviewTooLargeError,
  officeRelationships,
  officeRootPart,
  readOfficeXml,
  relationshipId
} from './office-archive'

interface SlideBox {
  x: number
  y: number
  width: number
  height: number
}

interface SlideParagraph {
  text: string
  fontSize?: number
  bold: boolean
}

export interface SlideShape {
  box: SlideBox
  image?: string
  imageAlt?: string
  paragraphs?: SlideParagraph[]
  fill?: string
}

export interface PreviewSlide {
  width: number
  height: number
  background?: string
  shapes: SlideShape[]
}

const IMAGE_MIME: Record<string, string> = {
  bmp: 'bmp',
  gif: 'gif',
  jpeg: 'jpeg',
  jpg: 'jpeg',
  png: 'png',
  webp: 'webp'
}
const MAX_IMAGE_CHARACTERS = 20 * 1024 * 1024

function shapeBox(shape: Element | undefined): SlideBox | undefined {
  const transform = element(element(shape, 'spPr'), 'xfrm')
  const offset = element(transform, 'off')
  const extent = element(transform, 'ext')
  const x = Number(offset?.getAttribute('x'))
  const y = Number(offset?.getAttribute('y'))
  const width = Number(extent?.getAttribute('cx'))
  const height = Number(extent?.getAttribute('cy'))

  return Number.isFinite(x) &&
    Number.isFinite(y) &&
    width > 0 &&
    height > 0 &&
    Number.isFinite(width) &&
    Number.isFinite(height)
    ? { x, y, width, height }
    : undefined
}

function fillColor(properties: Element | undefined): string | undefined {
  const rgb = element(element(properties, 'solidFill'), 'srgbClr')?.getAttribute('val') ?? ''
  return /^[a-f0-9]{6}$/i.test(rgb) ? `#${rgb}` : undefined
}

function paragraphContent(paragraph: Element): SlideParagraph {
  const runs = elements(paragraph).filter(
    node => node.localName === 'r' || node.localName === 'fld' || node.localName === 'br'
  )
  const properties = element(runs[0], 'rPr') ?? element(element(paragraph, 'pPr'), 'defRPr')
  const size = Number(properties?.getAttribute('sz'))

  return {
    bold: properties?.getAttribute('b') === '1',
    fontSize: size > 0 && size <= 40_000 ? size * 127 : undefined,
    text: runs.map(run => (run.localName === 'br' ? '\n' : (element(run, 't')?.textContent ?? ''))).join('')
  }
}

function placeholder(shape: Element): Element | undefined {
  const properties = elements(shape).find(node => /^nv.*Pr$/.test(node.localName))
  return element(element(properties, 'nvPr'), 'ph')
}

function slideShapes(root: Element | undefined): Element[] {
  return elements(element(element(root, 'cSld'), 'spTree'))
}

export function convertPptx(parts: OfficeParts): PreviewSlide[] {
  const { path: presentationPath, root: presentation } = officeRootPart(parts, 'presentation')
  const slideSize = element(presentation, 'sldSz')
  const width = Number(slideSize?.getAttribute('cx')) || 9_144_000
  const height = Number(slideSize?.getAttribute('cy')) || 6_858_000
  const relationships = officeRelationships(parts, presentationPath)
  const images = new Map<string, string>()
  let imageCharacters = 0

  function readImage(path: string): string | undefined {
    const type = IMAGE_MIME[path.split('.').pop()?.toLowerCase() ?? '']

    if (typeof type !== 'string') {
      return undefined
    }

    let image = images.get(path)

    if (!image) {
      image = `data:image/${type};base64,${btoa(strFromU8(parts[path], true))}`
      images.set(path, image)
    }

    imageCharacters += image.length

    if (imageCharacters > MAX_IMAGE_CHARACTERS) {
      throw new OfficePreviewTooLargeError()
    }

    return image
  }

  const slides = elements(element(presentation, 'sldIdLst'), 'sldId').flatMap(slide => {
    const id = relationshipId(slide)
    const path = relationships.find(relation => relation.id === id && relation.type === 'slide')?.path

    if (!path) {
      return []
    }

    const root = readOfficeXml(parts, path)
    const slideRelationships = officeRelationships(parts, path)
    const layoutPath = slideRelationships.find(relation => relation.type === 'slideLayout')?.path
    const layoutShapes = layoutPath ? slideShapes(readOfficeXml(parts, layoutPath)) : []
    let nextText = 0
    const shapes = slideShapes(root).flatMap(shape => {
      const ph = placeholder(shape)
      const layout =
        ph &&
        layoutShapes.find(candidate => {
          const layoutPh = placeholder(candidate)
          return (
            layoutPh &&
            (layoutPh.getAttribute('idx') ?? '') === (ph.getAttribute('idx') ?? '') &&
            (ph.hasAttribute('idx') || layoutPh.getAttribute('type') === ph.getAttribute('type'))
          )
        })
      const box = shapeBox(shape) ?? shapeBox(layout)
      const blip = element(element(shape, 'blipFill'), 'blip')
      const imagePath =
        blip &&
        slideRelationships.find(relation => relation.id === relationshipId(blip, 'embed') && relation.type === 'image')
          ?.path
      const image = imagePath ? readImage(imagePath) : undefined
      const imageAlt = image
        ? (element(element(shape, 'nvPicPr'), 'cNvPr')?.getAttribute('descr') ?? undefined)
        : undefined
      const paragraphs = elements(element(shape, 'txBody'), 'p').map(paragraphContent)
      const fill = fillColor(element(shape, 'spPr'))

      if (!image && !fill && !paragraphs.some(paragraph => paragraph.text)) {
        return []
      }

      return [
        {
          box: box ?? {
            x: width * 0.08,
            y: height * (0.07 + nextText++ * 0.18),
            width: width * 0.84,
            height: height * 0.17
          },
          fill,
          image,
          imageAlt,
          paragraphs
        }
      ]
    })
    const background = fillColor(element(element(element(root, 'cSld'), 'bg'), 'bgPr'))

    return [{ background, height, shapes, width }]
  })

  if (!slides.length || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('No slides to preview')
  }

  return slides
}
