import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { strToU8, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'

import { normalizeOrLocalPreviewTarget } from '@/lib/local-preview'
import type { OfficePreviewRequest, OfficePreviewResult } from '@/lib/office-convert'
import { $connection } from '@/store/session'

import { PreviewPane } from './preview-pane'

vi.mock('./real-profile-consent-dialog', () => ({
  RealProfileConsentDialog: () => null
}))

// jsdom has no dedicated workers. Exercise the real conversion in-process.
vi.mock('@/lib/office-preview.worker?worker&inline', async () => {
  const { convertOfficePreview } = await import('@/lib/office-convert')

  return {
    default: class {
      onmessage?: (event: { data: OfficePreviewResult }) => void

      async postMessage(request: OfficePreviewRequest) {
        this.onmessage?.({ data: await convertOfficePreview(request) })
      }

      terminate() {}
    }
  }
})

afterEach(() => {
  cleanup()
  $connection.set(null)
  vi.unstubAllGlobals()
})

const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function packageDataUrl(main: string, files: Record<string, string>): string {
  const parts = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="main" Type="${officeRel}/officeDocument" Target="${main}"/>
    </Relationships>`,
    ...files
  }
  const bytes = zipSync(Object.fromEntries(Object.entries(parts).map(([path, value]) => [path, strToU8(value)])))
  return `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`
}

async function openFile(path: string, dataUrl: string) {
  const readFileText = vi.fn()
  const readFileDataUrl = vi.fn(async () => dataUrl)
  const revealPath = vi.fn(async () => true)
  const label = path.split('/').pop()!

  $connection.set({ mode: 'local' } as never)
  vi.stubGlobal('hermesDesktop', {
    normalizePreviewTarget: async () => ({
      binary: true,
      kind: 'file',
      label,
      path,
      previewKind: 'binary',
      source: path,
      url: `file://${path}`
    }),
    readFileDataUrl,
    readFileText,
    revealPath
  })
  const target = await normalizeOrLocalPreviewTarget(path)
  expect(target?.previewKind).toBe(path.split('.').pop()?.toLowerCase())
  render(<PreviewPane target={target!} />)

  return { readFileDataUrl, readFileText, revealPath }
}

it('opens a Word document reported as binary by the native bridge', async () => {
  const dataUrl = packageDataUrl('word/document.xml', {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>`,
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Project brief</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Delivery date</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>
    </w:document>`
  })
  const { readFileText } = await openFile('/tmp/brief.DOCX', dataUrl)

  expect((await screen.findByText('Project brief')).tagName).toBe('STRONG')
  expect(screen.getByRole('cell', { name: 'Delivery date' })).toBeTruthy()
  expect(readFileText).not.toHaveBeenCalled()
})

it('offers the containing folder for a damaged Office file without opening it as text', async () => {
  const path = '/tmp/damaged.docx'
  const { readFileText, revealPath } = await openFile(path, 'data:application/octet-stream;base64,YmFk')

  expect(await screen.findByText(/file could not be read/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Open containing folder' }))
  expect(revealPath).toHaveBeenCalledWith(path)
  expect(screen.queryByRole('button', { name: 'Preview anyway' })).toBeNull()
  expect(readFileText).not.toHaveBeenCalled()
})

it('preserves yellow Word highlights through the preview without marking adjacent text', async () => {
  const dataUrl = packageDataUrl('word/document.xml', {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>`,
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:p>
        <w:r><w:t xml:space="preserve">Before </w:t></w:r>
        <w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>[À vérifier]</w:t></w:r>
        <w:r><w:rPr><w:highlight w:val="none"/></w:rPr><w:t xml:space="preserve"> after</w:t></w:r>
      </w:p></w:body>
    </w:document>`
  })

  await openFile('/tmp/highlight.docx', dataUrl)

  const article = await screen.findByRole('article', { name: 'highlight.docx' })
  const highlights = Array.from(article.querySelectorAll('mark'), mark => mark.textContent)

  expect(highlights).toEqual(['[À vérifier]'])
  expect(article.textContent).toBe('Before [À vérifier] after')
})

it.each([
  {
    ext: 'pptx',
    label: 'Slide',
    root: 'presentation',
    entries: '<sldIdLst><sldId r:id="first"/><sldId r:id="second"/></sldIdLst>',
    type: 'slide',
    part: (text: string) =>
      `<sld><cSld><spTree><sp><txBody><p><r><t>${text}</t></r></p></txBody></sp></spTree></cSld></sld>`
  },
  {
    ext: 'xlsx',
    label: 'Worksheet',
    root: 'workbook',
    entries: '<sheets><sheet name="Summary" r:id="first"/><sheet name="Details" r:id="second"/></sheets>',
    type: 'worksheet',
    part: (text: string) =>
      `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${text}</t></is></c></row></sheetData></worksheet>`
  }
])('opens and navigates a .$ext file in the preview pane', async ({ entries, ext, label, part, root, type }) => {
  const path = `/tmp/report.${ext}`
  const dataUrl = packageDataUrl(`office/${root}.xml`, {
    [`office/${root}.xml`]: `<${root} xmlns:r="${officeRel}">${entries}</${root}>`,
    [`office/_rels/${root}.xml.rels`]: `<Relationships>
      <Relationship Id="first" Type="${officeRel}/${type}" Target="first.xml"/>
      <Relationship Id="second" Type="${officeRel}/${type}" Target="second.xml"/>
    </Relationships>`,
    'office/first.xml': part('First section'),
    'office/second.xml': part('Second section')
  })
  const { readFileDataUrl, readFileText } = await openFile(path, dataUrl)

  expect(await screen.findByText('First section')).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value: '1' } })
  expect(screen.getByText('Second section')).toBeTruthy()
  expect(readFileDataUrl).toHaveBeenCalledWith(path)
  expect(readFileText).not.toHaveBeenCalled()
})
