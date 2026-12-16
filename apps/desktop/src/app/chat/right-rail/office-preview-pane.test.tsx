import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

it('preserves styled Word title, subtitle and heading colors in the preview', async () => {
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const dataUrl = packageDataUrl('word/document.xml', {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>`,
    'word/_rels/document.xml.rels': `<Relationships>
      <Relationship Id="styles" Type="${officeRel}/styles" Target="styles.xml"/>
      <Relationship Id="theme" Type="${officeRel}/theme" Target="theme.xml"/>
    </Relationships>`,
    'word/document.xml': `<w:document xmlns:w="${word}"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Word title</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Subtitle"/></w:pPr><w:r><w:t>Word subtitle</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Section heading</w:t></w:r></w:p>
      <w:p><w:r><w:t>Body text</w:t></w:r></w:p>
    </w:body></w:document>`,
    'word/styles.xml': `<w:styles xmlns:w="${word}">
      <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:color w:val="17324D"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:color w:val="000000" w:themeColor="accent1"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="SectionBase"><w:name w:val="Section base"/><w:rPr><w:color w:val="205375"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="SectionBase"/></w:style>
    </w:styles>`,
    'word/theme.xml': `<theme><themeElements><clrScheme><accent1><srgbClr val="4F81BD"/></accent1></clrScheme></themeElements></theme>`
  })

  await openFile('/tmp/headings.docx', dataUrl)

  expect((await screen.findByText('Word title')).style.color).toBe('rgb(23, 50, 77)')
  expect(screen.getByText('Word subtitle').style.color).toBe('rgb(79, 129, 189)')
  expect(screen.getByRole('heading', { name: 'Section heading' }).style.color).toBe('rgb(32, 83, 117)')
  expect(screen.getByText('Body text').style.color).toBe('')
})

it('keeps explicit, theme, and inherited text colors visible on a dark PowerPoint slide', async () => {
  const dataUrl = packageDataUrl('ppt/presentation.xml', {
    'ppt/presentation.xml': `<presentation xmlns:r="${officeRel}"><sldIdLst><sldId r:id="slide"/></sldIdLst></presentation>`,
    'ppt/_rels/presentation.xml.rels': `<Relationships>
      <Relationship Id="slide" Type="${officeRel}/slide" Target="slides/slide.xml"/>
    </Relationships>`,
    'ppt/slides/slide.xml': `<sld><cSld>
      <bg><bgPr><solidFill><srgbClr val="101922"/></solidFill></bgPr></bg>
      <spTree><sp><txBody><bodyPr><spAutoFit/></bodyPr><p>
        <pPr><defRPr sz="1000"><solidFill><srgbClr val="B5C4D0"/></solidFill></defRPr></pPr>
        <r><rPr><solidFill><srgbClr val="FFFFFF"/></solidFill></rPr><t>White title</t></r>
        <r><rPr><solidFill><schemeClr val="accent1"/></solidFill></rPr><t>Teal accent</t></r>
        <r><rPr b="1"/><t>Inherited gray</t></r>
        <r><rPr><solidFill><srgbClr val="808080"><lumOff val="20%"/></srgbClr></solidFill></rPr><t>Lighter gray</t></r>
      </p><p><r><t>Readable fallback</t></r></p></txBody></sp>
      <sp><spPr><solidFill><srgbClr val="FFFFFF"/></solidFill></spPr>
        <txBody><bodyPr vertOverflow="clip"/><p><r><t>Dark text on white shape</t></r></p></txBody>
      </sp></spTree>
    </cSld></sld>`,
    'ppt/slides/_rels/slide.xml.rels': `<Relationships>
      <Relationship Id="layout" Type="${officeRel}/slideLayout" Target="../layouts/layout.xml"/>
    </Relationships>`,
    'ppt/layouts/layout.xml': '<sldLayout><clrMapOvr><overrideClrMapping accent1="accent2"/></clrMapOvr></sldLayout>',
    'ppt/layouts/_rels/layout.xml.rels': `<Relationships>
      <Relationship Id="master" Type="${officeRel}/slideMaster" Target="../masters/master.xml"/>
    </Relationships>`,
    'ppt/masters/master.xml': '<sldMaster/>',
    'ppt/masters/_rels/master.xml.rels': `<Relationships>
      <Relationship Id="theme" Type="${officeRel}/theme" Target="../theme/theme.xml"/>
    </Relationships>`,
    'ppt/theme/theme.xml': `<theme><themeElements><clrScheme>
      <accent1><srgbClr val="FFC353"/></accent1>
      <accent2><srgbClr val="47E8D8"/></accent2>
    </clrScheme></themeElements></theme>`
  })

  await openFile('/tmp/colors.pptx', dataUrl)

  const title = await screen.findByText('White title')
  expect(title.style.color).toBe('rgb(255, 255, 255)')
  expect(title.parentElement?.style.fontSize).toBe(title.style.fontSize)
  expect(title.parentElement?.style.fontSize).not.toBe('3cqw')
  expect(title.parentElement?.parentElement?.style.overflowY).toBe('visible')
  expect(screen.getByText('Teal accent').style.color).toBe('rgb(71, 232, 216)')
  expect(screen.getByText('Inherited gray').style.color).toBe('rgb(181, 196, 208)')
  expect(screen.getByText('Lighter gray').style.color).toBe('rgb(179, 179, 179)')
  expect(getComputedStyle(screen.getByText('Readable fallback')).color).toBe('rgb(255, 255, 255)')
  const clipped = screen.getByText('Dark text on white shape')
  expect(getComputedStyle(clipped).color).toBe('rgb(0, 0, 0)')
  expect(clipped.parentElement?.parentElement?.style.overflowY).toBe('clip')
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
  const preview = async (number: number) =>
    ext === 'pptx' ? within(await screen.findByRole('region', { name: `Slide ${number}` })) : screen

  expect(await (await preview(1)).findByText('First section')).toBeTruthy()
  const picker = screen.getByRole('combobox', { name: label })
  fireEvent.change(picker, { target: { value: '1' } })
  expect((await preview(2)).getByText('Second section')).toBeTruthy()

  if (ext === 'pptx') {
    const first = screen.getByRole('button', { name: 'Slide 1' })
    const second = screen.getByRole('button', { name: 'Slide 2' })
    expect(second.getAttribute('aria-current')).toBe('true')
    expect(second.parentElement?.textContent).toContain('Second section')

    fireEvent.click(first)
    expect(first.getAttribute('aria-current')).toBe('true')
    expect(second.getAttribute('aria-current')).toBeNull()
    expect(picker).toHaveProperty('value', '0')
    expect((await preview(1)).getByText('First section')).toBeTruthy()
  }

  expect(readFileDataUrl).toHaveBeenCalledWith(path)
  expect(readFileText).not.toHaveBeenCalled()
})
