import { isWindowsAbsolutePath } from '@/lib/path-compare'

const HTML_EXTENSIONS = new Set(['.htm', '.html'])
const IMAGE_EXTENSIONS = new Set(['.bmp', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp'])
const PDF_EXTENSIONS = new Set(['.pdf'])
const OFFICE_FORMATS = {
  '.docx': 'docx',
  '.pptx': 'pptx',
  '.xlsx': 'xlsx'
} as const
const OFFICE_MIME_TYPES = {
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
} as const
export type OfficePreviewKind = (typeof OFFICE_FORMATS)[keyof typeof OFFICE_FORMATS]
export const OFFICE_PREVIEW_MAX_BYTES = 16 * 1024 * 1024

const LANGUAGE_BY_EXT: Record<string, string> = {
  '.c': 'c',
  '.conf': 'ini',
  '.cpp': 'cpp',
  '.css': 'css',
  '.csv': 'csv',
  '.go': 'go',
  '.graphql': 'graphql',
  '.h': 'c',
  '.hpp': 'cpp',
  '.html': 'html',
  '.java': 'java',
  '.js': 'javascript',
  '.json': 'json',
  '.jsx': 'jsx',
  '.log': 'text',
  '.lua': 'lua',
  '.md': 'markdown',
  '.mjs': 'javascript',
  '.py': 'python',
  '.rb': 'ruby',
  '.rs': 'rust',
  '.sh': 'shell',
  '.sql': 'sql',
  '.svg': 'xml',
  '.toml': 'toml',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.txt': 'text',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.zsh': 'shell'
}

export function fileBasename(value: string): string {
  if (isWindowsAbsolutePath(value)) {
    return value.split(/[\\/]/).filter(Boolean).pop() || value
  }

  return value.split('/').filter(Boolean).pop() || value
}

export function fileExtension(value: string): string {
  // Only strip URL query/fragment delimiters on actual URLs; native filenames may contain `#` or `?`.
  const clean = /^(?:https?|file):/i.test(value) ? value.split(/[?#]/, 1)[0] || value : value
  const base = fileBasename(clean)
  const idx = base.lastIndexOf('.')

  return idx > 0 ? base.slice(idx).toLowerCase() : ''
}

interface FilePreviewFormat {
  mimeType?: string
  path?: string
  previewKind?: string
  url: string
}

function officeKindForExtension(ext: string): OfficePreviewKind | undefined {
  return Object.hasOwn(OFFICE_FORMATS, ext) ? OFFICE_FORMATS[ext as keyof typeof OFFICE_FORMATS] : undefined
}

export function officePreviewKind({
  mimeType,
  path,
  previewKind,
  url
}: FilePreviewFormat): OfficePreviewKind | undefined {
  if (previewKind === 'docx' || previewKind === 'pptx' || previewKind === 'xlsx') {
    return previewKind
  }

  const mime = typeof mimeType === 'string' ? mimeType.toLowerCase() : ''

  return (
    officeKindForExtension(fileExtension(typeof path === 'string' && path ? path : url)) ??
    (Object.hasOwn(OFFICE_MIME_TYPES, mime) ? OFFICE_MIME_TYPES[mime as keyof typeof OFFICE_MIME_TYPES] : undefined)
  )
}

export function classifyLocalPreviewFile(path: string): {
  label: string
  language: string
  previewKind: OfficePreviewKind | 'html' | 'image' | 'pdf' | 'text'
} {
  const ext = fileExtension(path)
  const previewKind =
    officeKindForExtension(ext) ??
    (HTML_EXTENSIONS.has(ext) ? 'html' : IMAGE_EXTENSIONS.has(ext) ? 'image' : PDF_EXTENSIONS.has(ext) ? 'pdf' : 'text')

  return {
    label: fileBasename(path),
    language: LANGUAGE_BY_EXT[ext] || 'text',
    previewKind
  }
}

/** True when `candidatePath` is a descendant of `renamedDirPath` using the path
 *  syntax of `renamedDirPath` (so POSIX `/work/docs` never matches the sibling
 *  file `/work/docs\notes.txt`). */
export function isRenamedDescendantPath(candidatePath: string, renamedDirPath: string): boolean {
  if (isWindowsAbsolutePath(renamedDirPath)) {
    return candidatePath.startsWith(`${renamedDirPath}\\`) || candidatePath.startsWith(`${renamedDirPath}/`)
  }

  return candidatePath.startsWith(`${renamedDirPath}/`)
}
