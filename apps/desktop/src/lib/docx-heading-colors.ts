import { element, elements, type OfficeParts, officeRelationships, readOfficeXml } from './office-archive'

const THEME_COLOR_NAMES = new Map([
  ['dark1', 'dk1'],
  ['dark2', 'dk2'],
  ['light1', 'lt1'],
  ['light2', 'lt2'],
  ['text1', 'dk1'],
  ['text2', 'dk2'],
  ['background1', 'lt1'],
  ['background2', 'lt2'],
  ['hyperlink', 'hlink'],
  ['followedHyperlink', 'folHlink']
])

function wordAttribute(node: Element | undefined, name: string): string {
  return node?.getAttributeNS(node.namespaceURI, name) ?? ''
}

function hexColor(value: string): string | undefined {
  return /^[a-f\d]{6}$/i.test(value) ? `#${value}` : undefined
}

function headingTag(style: Element, id: string): string | undefined {
  const name = wordAttribute(element(style, 'name'), 'val').toLowerCase()

  if (['title', 'subtitle'].includes(id.toLowerCase()) || ['title', 'subtitle'].includes(name)) {
    return 'p'
  }

  if (id === 'Heading' || name === 'heading') {
    return 'h1'
  }

  const level = /^Heading([1-6])$/.exec(id)?.[1] ?? /^heading ([1-6])$/.exec(name)?.[1]
  return level ? `h${level}` : undefined
}

function inheritedColor(style: Element, styles: Map<string, Element>): Element | undefined {
  const visited = new Set<Element>()
  let current: Element | undefined = style

  while (current && !visited.has(current)) {
    const color = element(element(current, 'rPr'), 'color')

    if (color) {
      return color
    }

    visited.add(current)
    current = styles.get(wordAttribute(element(current, 'basedOn'), 'val'))
  }

  return undefined
}

function headingColor(color: Element | undefined, scheme: Element | undefined): string | undefined {
  const stored = hexColor(wordAttribute(color, 'val'))
  const themeName = wordAttribute(color, 'themeColor')

  // Word also stores the resolved RGB value for a tinted or shaded theme color.
  if (!themeName || (stored && (wordAttribute(color, 'themeTint') || wordAttribute(color, 'themeShade')))) {
    return stored
  }

  const value = elements(element(scheme, THEME_COLOR_NAMES.get(themeName) ?? themeName))[0]
  const rgb = value?.getAttribute(value.localName === 'sysClr' ? 'lastClr' : 'val') ?? ''
  return hexColor(rgb) ?? stored
}

export function docxHeadingColorStyleMap(parts: OfficeParts): string[] {
  // Color metadata is optional. A document Mammoth can otherwise render
  // should still have a preview if these additional parts cannot be read.
  try {
    const path =
      officeRelationships(parts, '').find(relation => relation.type === 'officeDocument')?.path ?? 'word/document.xml'
    const relationships = officeRelationships(parts, path)
    const stylesPath = relationships.find(relation => relation.type === 'styles')?.path ?? 'word/styles.xml'
    const themePath = relationships.find(relation => relation.type === 'theme')?.path
    const styleNodes = elements(readOfficeXml(parts, stylesPath), 'style')
    const theme = themePath ? readOfficeXml(parts, themePath) : undefined
    const scheme = element(element(theme, 'themeElements'), 'clrScheme')
    const styles = new Map(styleNodes.map(style => [wordAttribute(style, 'styleId'), style]))

    return Array.from(styles).flatMap(([id, style]) => {
      if (wordAttribute(style, 'type') !== 'paragraph' || !/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(id)) {
        return []
      }

      const tag = headingTag(style, id)
      const color = tag && headingColor(inheritedColor(style, styles), scheme)
      return color ? [`p.${id} => ${tag}[data-docx-color='${color}']:fresh`] : []
    })
  } catch {
    return []
  }
}
