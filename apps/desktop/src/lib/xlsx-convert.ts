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

const ROW_LIMIT = 100
const COLUMN_LIMIT = 50
const MAX_CELL_CHARACTERS = 2_000_000
const DAY_MS = 86_400_000

type NumberFormat = 'date' | 'dateTime' | 'time' | 'percentage' | 'percentageDecimals'

function numberFormat(id: number, code: string | undefined): NumberFormat | undefined {
  if (id === 9 || id === 10) {
    return id === 9 ? 'percentage' : 'percentageDecimals'
  }

  if (id >= 14 && id <= 17) {
    return 'date'
  }

  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) {
    return 'time'
  }

  if (id === 22) {
    return 'dateTime'
  }

  const tokens = code?.replace(/"[^"]*"|\\.|_.|\[[^\]]*\]/g, '') ?? ''
  const date = /[dy]/i.test(tokens)
  const time = /[hs]/i.test(tokens)

  return date && time ? 'dateTime' : date ? 'date' : time ? 'time' : undefined
}

function formatNumber(raw: string, format: NumberFormat | undefined, date1904: boolean): string {
  const number = Number(raw)

  if (!raw || !format || !Number.isFinite(number)) {
    return raw
  }

  if (format === 'percentage' || format === 'percentageDecimals') {
    return `${(number * 100).toFixed(format === 'percentage' ? 0 : 2)}%`
  }

  const origin = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, number < 60 ? 31 : 30)
  const date = new Date(origin + Math.round(number * DAY_MS))

  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999 || date.getUTCFullYear() < 0) {
    return raw
  }

  const iso = date.toISOString()
  const day = !date1904 && Math.floor(number) === 60 ? '1900-02-29' : iso.slice(0, 10)
  const time = iso.slice(11, 19)

  return format === 'date' ? day : format === 'time' ? time : `${day} ${time}`
}

export interface PreviewWorksheet {
  name: string
  rows: string[][]
  truncated: boolean
}

function stringValue(container: Element | undefined): string {
  return elements(container)
    .map(node => {
      const text = node.localName === 'r' ? element(node, 't') : node.localName === 't' ? node : undefined
      return text?.textContent ?? ''
    })
    .join('')
}

interface WorkbookValues {
  date1904: boolean
  formats: (NumberFormat | undefined)[]
  shared: string[]
}

function cellValue(cell: Element, { date1904, formats, shared }: WorkbookValues): string {
  const raw = element(cell, 'v')?.textContent ?? ''

  switch (cell.getAttribute('t')) {
    case 's':
      return raw ? (shared[Number(raw)] ?? '') : ''
    case 'inlineStr':
      return stringValue(element(cell, 'is'))
    case 'b':
      return raw ? (raw === '1' ? 'TRUE' : 'FALSE') : ''
    case 'n':
    case null:
    case '':
      return formatNumber(raw, formats[Number(cell.getAttribute('s'))], date1904)
    default:
      return raw
  }
}

function columnIndex(reference: string): number {
  let index = 0

  for (const letter of reference.match(/^[A-Z]{1,3}/)?.[0] ?? '') {
    index = index * 26 + letter.charCodeAt(0) - 64
  }

  return index - 1
}

function previewWorksheet(root: Element | undefined, name: string, values: WorkbookValues): PreviewWorksheet {
  const rows: string[][] = []
  let truncated = false
  let nextRow = 0

  for (const row of elements(element(root, 'sheetData'), 'row')) {
    const index = Number(row.getAttribute('r')) - 1
    const rowIndex = index >= 0 && Number.isSafeInteger(index) ? index : nextRow
    nextRow = rowIndex + 1
    let nextColumn = 0

    for (const cell of elements(row, 'c')) {
      const column = columnIndex(cell.getAttribute('r') ?? '')
      const columnNumber = column < 0 ? nextColumn : column
      nextColumn = columnNumber + 1
      const value = cellValue(cell, values)

      if (!value) {
        continue
      }

      if (rowIndex >= ROW_LIMIT || columnNumber >= COLUMN_LIMIT) {
        truncated = true
        continue
      }

      const rowValues = (rows[rowIndex] ??= [])
      rowValues[columnNumber] = value.slice(0, 2048)
      truncated ||= value.length > 2048
    }
  }

  return { name, rows, truncated }
}

export function convertXlsx(parts: OfficeParts): PreviewWorksheet[] {
  const { path: workbookPath, root: workbook } = officeRootPart(parts, 'workbook')
  const relationships = officeRelationships(parts, workbookPath)
  const sharedPath = relationships.find(relation => relation.type === 'sharedStrings')?.path
  const shared = sharedPath ? elements(readOfficeXml(parts, sharedPath), 'si').map(stringValue) : []
  const stylesPath = relationships.find(relation => relation.type === 'styles')?.path
  const styles = stylesPath ? readOfficeXml(parts, stylesPath) : undefined
  const customFormats = new Map(
    elements(element(styles, 'numFmts'), 'numFmt').map(format => [
      Number(format.getAttribute('numFmtId')),
      format.getAttribute('formatCode') ?? ''
    ])
  )
  const formats = elements(element(styles, 'cellXfs'), 'xf').map(style => {
    const id = Number(style.getAttribute('numFmtId'))
    return numberFormat(id, customFormats.get(id))
  })
  const date1904 = ['true', '1'].includes(element(workbook, 'workbookPr')?.getAttribute('date1904') ?? '')
  const values = { date1904, formats, shared }
  const sheets = elements(element(workbook, 'sheets'), 'sheet').filter(
    sheet => !['hidden', 'veryHidden'].includes(sheet.getAttribute('state') ?? '')
  )
  let cellCharacters = 0
  const previews = sheets.flatMap(sheet => {
    const id = relationshipId(sheet)
    const path = relationships.find(relation => relation.id === id && relation.type === 'worksheet')?.path

    if (!path) {
      return []
    }

    const preview = previewWorksheet(readOfficeXml(parts, path), sheet.getAttribute('name') ?? '', values)

    for (const row of preview.rows) {
      for (const value of row ?? []) {
        cellCharacters += value?.length ?? 0
      }
    }

    if (cellCharacters > MAX_CELL_CHARACTERS) {
      throw new OfficePreviewTooLargeError()
    }

    return [preview]
  })

  if (!previews.length) {
    throw new Error('No worksheets to preview')
  }

  return previews
}
