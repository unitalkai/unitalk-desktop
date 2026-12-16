import { element, elements } from './office-archive'
import { type SlideColor, solidSlideColor } from './pptx-colors'

interface SlideTextRun {
  bold: boolean
  color?: string
  fontSize?: number
  text: string
}

export interface SlideParagraph {
  runs: SlideTextRun[]
}

function placeholder(shape: Element | undefined): Element | undefined {
  const properties = elements(shape).find(node => /^nv.*Pr$/.test(node.localName))
  return element(element(properties, 'nvPr'), 'ph')
}

export function matchingPlaceholder(shape: Element, candidates: Element[]): Element | undefined {
  const source = placeholder(shape)

  if (!source) {
    return undefined
  }

  return candidates.find(candidate => {
    const target = placeholder(candidate)
    return (
      target &&
      (target.getAttribute('idx') ?? '') === (source.getAttribute('idx') ?? '') &&
      (source.hasAttribute('idx') || target.getAttribute('type') === source.getAttribute('type'))
    )
  })
}

export function masterTextStyle(
  master: Element | undefined,
  shape: Element,
  layout: Element | undefined
): Element | undefined {
  const ph = placeholder(shape)
  const type = ph?.getAttribute('type') || placeholder(layout)?.getAttribute('type')
  const style = type === 'title' || type === 'ctrTitle' ? 'titleStyle' : ph ? 'bodyStyle' : 'otherStyle'
  return element(element(master, 'txStyles'), style)
}

function matchingPlaceholderParagraph(body: Element | undefined, level: number): Element | undefined {
  const paragraph = elements(body, 'p').find(node => Number(element(node, 'pPr')?.getAttribute('lvl') ?? 0) === level)
  return element(paragraph, 'pPr')
}

interface SlideTextDefaults {
  layout?: Element
  master?: Element
  masterStyles?: Element
  presentationStyle?: Element
}

export function slideTextClips(shape: Element, layout: Element | undefined, master: Element | undefined): boolean {
  const overflow = [shape, layout, master]
    .map(node => element(element(node, 'txBody'), 'bodyPr')?.getAttribute('vertOverflow'))
    .find(Boolean)

  // Auto-fit boxes can paint beyond their stored height unless the file asks to clip.
  return overflow === 'clip' || overflow === 'ellipsis'
}

function inheritedProperties(shape: Element, paragraph: Element, defaults: SlideTextDefaults): Element[] {
  const paragraphProperties = element(paragraph, 'pPr')
  const level = Number(paragraphProperties?.getAttribute('lvl') ?? 0)
  const levelName = `lvl${level + 1}pPr`
  const body = element(shape, 'txBody')
  const layoutBody = element(defaults.layout, 'txBody')
  const masterBody = element(defaults.master, 'txBody')
  return [
    paragraphProperties,
    element(element(body, 'lstStyle'), levelName),
    element(element(body, 'lstStyle'), 'defPPr'),
    matchingPlaceholderParagraph(layoutBody, level),
    element(element(layoutBody, 'lstStyle'), levelName),
    matchingPlaceholderParagraph(masterBody, level),
    element(element(masterBody, 'lstStyle'), levelName),
    element(defaults.masterStyles, levelName),
    element(defaults.presentationStyle, levelName),
    element(defaults.presentationStyle, 'defPPr')
  ].flatMap(node => elements(node, 'defRPr'))
}

function runStyle(properties: (Element | undefined)[], color: SlideColor, fontRef: Element | undefined) {
  const attribute = (name: string) =>
    properties.map(node => node?.getAttribute(name)).find(Boolean)
  const size = Number(attribute('sz'))

  return {
    bold: ['1', 'true'].includes(attribute('b') ?? ''),
    color: properties.map(node => color(solidSlideColor(node))).find(Boolean) ?? color(elements(fontRef)[0]),
    fontSize: size > 0 && size <= 40_000 ? size * 127 : undefined
  }
}

export function slideParagraphs(shape: Element, defaults: SlideTextDefaults, color: SlideColor): SlideParagraph[] {
  const fontRef = element(element(shape, 'style'), 'fontRef')
  return elements(element(shape, 'txBody'), 'p').map(paragraph => {
    const inherited = inheritedProperties(shape, paragraph, defaults)
    const runs = elements(paragraph).filter(node => ['r', 'fld', 'br'].includes(node.localName))

    return {
      runs: runs.map(run => ({
        ...runStyle([element(run, 'rPr'), ...inherited], color, fontRef),
        text: run.localName === 'br' ? '\n' : (element(run, 't')?.textContent ?? '')
      }))
    }
  })
}
