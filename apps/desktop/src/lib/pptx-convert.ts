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
import { readableSlideText, readSlideTheme, solidSlideColor } from './pptx-colors'
import { masterTextStyle, matchingPlaceholder, type SlideParagraph, slideParagraphs, slideTextClips } from './pptx-text'

interface SlideBox {
  x: number
  y: number
  width: number
  height: number
}

export interface SlideShape {
  box: SlideBox
  clipText: boolean
  image?: string
  imageAlt?: string
  paragraphs?: SlideParagraph[]
  fill?: string
  textColor: string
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

function slideShapes(root: Element | undefined): Element[] {
  return elements(element(element(root, 'cSld'), 'spTree'))
}

function backgroundColor(root: Element | undefined): Element | undefined {
  const background = element(element(root, 'cSld'), 'bg')
  return solidSlideColor(element(background, 'bgPr')) ?? elements(element(background, 'bgRef'))[0]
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
    const theme = readSlideTheme(parts, slideRelationships, root)
    const layoutShapes = slideShapes(theme.layout)
    const masterShapes = slideShapes(theme.master)
    const background = [root, theme.layout, theme.master].map(node => theme.color(backgroundColor(node))).find(Boolean)
    let nextText = 0
    const shapes = slideShapes(root).flatMap(shape => {
      const layout = matchingPlaceholder(shape, layoutShapes)
      const master = matchingPlaceholder(layout ?? shape, masterShapes)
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
      const paragraphs = slideParagraphs(
        shape,
        {
          layout,
          master,
          masterStyles: masterTextStyle(theme.master, shape, layout),
          presentationStyle: element(presentation, 'defaultTextStyle')
        },
        theme.color
      )
      const fill = theme.color(solidSlideColor(element(shape, 'spPr')))

      if (!image && !fill && !paragraphs.some(paragraph => paragraph.runs.some(run => run.text))) {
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
          clipText: slideTextClips(shape, layout, master),
          fill,
          image,
          imageAlt,
          paragraphs,
          textColor: readableSlideText(fill ?? background ?? '#FFFFFF')
        }
      ]
    })
    return [{ background, height, shapes, width }]
  })

  if (!slides.length || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('No slides to preview')
  }

  return slides
}
