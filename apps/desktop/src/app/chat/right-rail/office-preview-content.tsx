import './preview-docx.css'

import { useState } from 'react'

import { useI18n } from '@/i18n'
import type { OfficePreviewContent } from '@/lib/office-convert'
import type { PreviewSlide } from '@/lib/pptx-convert'
import type { SlideParagraph } from '@/lib/pptx-text'
import type { PreviewWorksheet } from '@/lib/xlsx-convert'

function SlideTextParagraph({ paragraph, slideWidth }: { paragraph: SlideParagraph; slideWidth: number }) {
  const sizes = paragraph.runs.map(run => (run.fontSize ? (run.fontSize / slideWidth) * 100 : 3))
  // Match the line box to the runs so the fallback font doesn't push smaller text below the box.
  const lineSize = sizes.reduce((largest, size) => Math.max(largest, size), 0) || 3

  return (
    <p className="leading-tight wrap-break-word whitespace-pre-wrap" dir="auto" style={{ fontSize: `${lineSize}cqw` }}>
      {paragraph.runs.length === 0 && '\u00a0'}
      {paragraph.runs.map((run, index) => (
        <span
          key={index}
          style={{
            color: run.color,
            fontSize: `${sizes[index]}cqw`,
            fontWeight: run.bold ? 'bold' : undefined
          }}
        >
          {run.text}
        </span>
      ))}
    </p>
  )
}

function SlidePreview({ slide }: { slide: PreviewSlide }) {
  return (
    <div
      className="relative mx-auto w-full max-w-5xl overflow-hidden bg-white shadow-sm [container-type:inline-size]"
      style={{ aspectRatio: `${slide.width} / ${slide.height}`, backgroundColor: slide.background }}
    >
      {slide.shapes.map(({ box, clipText, fill, image, imageAlt, paragraphs, textColor }, index) => (
        <div
          className="absolute overflow-x-clip"
          key={index}
          style={{
            backgroundColor: fill,
            color: textColor,
            height: `${(box.height / slide.height) * 100}%`,
            left: `${(box.x / slide.width) * 100}%`,
            overflowY: clipText ? 'clip' : 'visible',
            top: `${(box.y / slide.height) * 100}%`,
            width: `${(box.width / slide.width) * 100}%`
          }}
        >
          {image && <img alt={imageAlt ?? ''} className="size-full object-fill" draggable={false} src={image} />}
          {paragraphs?.map((paragraph, paragraphIndex) => (
            <SlideTextParagraph key={paragraphIndex} paragraph={paragraph} slideWidth={slide.width} />
          ))}
        </div>
      ))}
    </div>
  )
}

function WorksheetPreview({ sheet }: { sheet: PreviewWorksheet }) {
  const columns = sheet.rows.reduce((count, row) => Math.max(count, row.length), 1)

  return (
    <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
      <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
        <tr>
          <td className="sticky left-0 border-r border-b border-border bg-muted px-3" />
          {Array.from({ length: columns }, (_, index) => (
            <th className="min-w-20 border-r border-b border-border px-3 py-1 text-center" key={index} scope="col">
              {`${index >= 26 ? 'A' : ''}${String.fromCharCode(65 + (index % 26))}`}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: sheet.rows.length }, (_, row) => (
          <tr key={row}>
            <th
              className="sticky left-0 border-r border-b border-border bg-muted px-3 py-1 text-right text-muted-foreground"
              scope="row"
            >
              {row + 1}
            </th>
            {Array.from({ length: columns }, (_, column) => (
              <td
                className="max-w-64 border-r border-b border-border px-2 py-1 wrap-break-word whitespace-pre-wrap"
                dir="auto"
                key={column}
              >
                {sheet.rows[row]?.[column]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function OfficePreviewBody({ content, label }: { content: OfficePreviewContent; label: string }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState(0)

  if (content.kind === 'docx') {
    return (
      <div className="h-full w-full overflow-auto bg-muted/35 p-3 sm:p-5">
        <article
          aria-label={label}
          className="preview-docx mx-auto min-h-full max-w-3xl rounded-lg border border-border bg-background p-5 text-sm leading-relaxed break-words text-foreground sm:p-8"
          dangerouslySetInnerHTML={{ __html: content.html }}
        />
      </div>
    )
  }

  const isSlides = content.kind === 'pptx'
  const sectionLabel = isSlides ? t.preview.officeSlide : t.preview.officeWorksheet
  const sections = isSlides
    ? content.slides.map((_, index) => String(index + 1))
    : content.sheets.map(sheet => sheet.name)
  const current = Math.min(selected, sections.length - 1)

  return (
    <section aria-label={label} className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-3 py-2 text-xs">
        <label className="flex min-w-0 items-center gap-2 text-muted-foreground">
          {sectionLabel}
          <select
            className="max-w-48 truncate rounded-md border border-border bg-background px-2 py-1 text-foreground"
            onChange={event => setSelected(Number(event.target.value))}
            value={current}
          >
            {sections.map((name, index) => (
              <option key={index} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {content.kind === 'xlsx' && content.sheets[current].truncated && <span>{t.preview.officePartialSheet}</span>}
      </div>
      {content.kind === 'pptx' ? (
        <div className="min-h-0 flex-1 overflow-auto bg-muted/35 p-3 sm:p-5" key={current}>
          <SlidePreview slide={content.slides[current]} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto" key={current}>
          <WorksheetPreview sheet={content.sheets[current]} />
        </div>
      )}
    </section>
  )
}
