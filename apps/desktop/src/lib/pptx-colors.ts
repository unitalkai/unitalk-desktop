import { element, elements, type OfficeParts, officeRelationships, readOfficeXml } from './office-archive'

const DEFAULT_COLOR_MAP: Readonly<Record<string, string>> = { bg1: 'lt1', bg2: 'lt2', tx1: 'dk1', tx2: 'dk2' }

export type SlideColor = (node: Element | undefined) => string | undefined

function rgb(node: Element | undefined): string | undefined {
  const hex = node?.getAttribute(node.localName === 'sysClr' ? 'lastClr' : 'val') ?? ''

  return /^[a-f\d]{6}$/i.test(hex) ? `#${hex}` : undefined
}

function channels(color: string): number[] {
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16) / 255)
}

function adjustLuminance(values: number[], change: (lightness: number) => number): number[] {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const lightness = (max + min) / 2
  const target = Math.min(1, Math.max(0, change(lightness)))

  if (min === max) {
    return [target, target, target]
  }

  const scale = Math.min(target, 1 - target) / Math.min(lightness, 1 - lightness)
  return values.map(value => target + (value - lightness) * scale)
}

function transformColor(color: string, node: Element): string {
  const modifiers = elements(node)

  if (!modifiers.length) {
    return color
  }

  const values = modifiers.reduce((current, modifier) => {
    const raw = modifier.getAttribute('val') ?? ''
    const amount = raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw) / 100_000

    if (!raw || !Number.isFinite(amount)) {
      return current
    }

    switch (modifier.localName) {
      case 'tint':
        return current.map(value => value * amount + (1 - amount))
      case 'shade':
        return current.map(value => value * amount)
      case 'lumMod':
        return adjustLuminance(current, lightness => lightness * amount)
      case 'lumOff':
        return adjustLuminance(current, lightness => lightness + amount)
      default:
        return current
    }
  }, channels(color))

  return `#${values
    .map(value =>
      Math.round(255 * Math.min(1, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

export function solidSlideColor(properties: Element | undefined): Element | undefined {
  return elements(element(properties, 'solidFill'))[0]
}

interface SlideTheme {
  layout?: Element
  master?: Element
  color: SlideColor
}

function colorMap(slide: Element | undefined, layout: Element | undefined, master: Element | undefined) {
  const override = element(slide, 'clrMapOvr')
  const layoutOverride = element(element(layout, 'clrMapOvr'), 'overrideClrMapping')
  const masterMap = element(master, 'clrMap')
  const slideMap = element(override, 'overrideClrMapping')
  const inherited = element(override, 'masterClrMapping') ? masterMap : (layoutOverride ?? masterMap)

  return (name: string) =>
    slideMap?.getAttribute(name) ||
    inherited?.getAttribute(name) ||
    masterMap?.getAttribute(name) ||
    DEFAULT_COLOR_MAP[name] ||
    name
}

export function readSlideTheme(
  parts: OfficeParts,
  relationships: ReturnType<typeof officeRelationships>,
  slide: Element | undefined
): SlideTheme {
  const related = (source: string | undefined, type: string) =>
    source ? officeRelationships(parts, source).find(relation => relation.type === type)?.path : undefined
  const layoutPath = relationships.find(relation => relation.type === 'slideLayout')?.path
  const masterPath = related(layoutPath, 'slideMaster')
  const layout = layoutPath ? readOfficeXml(parts, layoutPath) : undefined
  const master = masterPath ? readOfficeXml(parts, masterPath) : undefined
  const schemePaths = [
    relationships.find(relation => relation.type === 'themeOverride')?.path,
    related(layoutPath, 'themeOverride'),
    related(masterPath, 'theme')
  ]
  const schemes = schemePaths.flatMap(part => {
    const theme = part ? readOfficeXml(parts, part) : undefined
    const scheme = element(element(theme, 'themeElements') ?? theme, 'clrScheme')
    return scheme ? [scheme] : []
  })
  const map = colorMap(slide, layout, master)

  const color: SlideColor = node => {
    if (!node) {
      return undefined
    }

    const key = node.getAttribute('val') ?? ''
    const hex =
      node.localName === 'schemeClr'
        ? schemes.map(scheme => rgb(elements(element(scheme, map(key)))[0])).find(Boolean)
        : rgb(node)

    return hex ? transformColor(hex, node) : undefined
  }

  return { color, layout, master }
}

export function readableSlideText(background: string): string {
  const [red, green, blue] = channels(background).map(channel =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  )
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.179 ? '#000000' : '#FFFFFF'
}
