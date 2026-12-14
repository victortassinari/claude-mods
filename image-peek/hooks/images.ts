// Pure functions: find images in a result and name the file.

export type Found = { base64: string; mime: string }

// Only these types become files. The type comes from the tool (which may be a third-party
// MCP server) and picks the extension: without this list, "image/exe" would write a program.
const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

export const extensionFor = (mime: string): string | undefined =>
  Object.hasOwn(EXTENSIONS, mime) ? EXTENSIONS[mime] : undefined

// Finds image blocks in the Read, MCP and API shapes.
export function findImages(value: unknown, found: Found[] = [], depth = 0): Found[] {
  if (depth > 6 || value === null || typeof value !== 'object') return found
  if (!Array.isArray(value)) {
    const o = value as Record<string, any>
    if (o.type === 'image') {
      const base64 = o.file?.base64 ?? o.source?.data ?? o.data
      if (typeof base64 === 'string') {
        const mime = o.file?.type ?? o.source?.media_type ?? o.mimeType ?? 'image/png'
        found.push({ base64, mime: String(mime) })
        return found
      }
    }
  }
  for (const item of Object.values(value)) findImages(item, found, depth + 1)
  return found
}

const two = (n: number) => String(n).padStart(2, '0')

const safeName = (text: string) =>
  text
    .replace(/\.(png|jpe?g|gif|webp)$/i, '')
    .replace(/[<>:"/\\|?*#%\x00-\x1f]+/g, ' ')
    .trim()
    .slice(0, 60) || 'image'

// "2026-12-14/Image - Claude (2026-12-14) - 015000123-02 photo.png". The milliseconds keep
// two sessions saving in the same second from picking the same name.
export function fileName(now: number, order: number, source: string, extension: string) {
  const d = new Date(now)
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
  const time =
    two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + String(d.getMilliseconds()).padStart(3, '0')
  return `${day}/Image - Claude (${day}) - ${time}-${two(order % 100)} ${safeName(source)}.${extension}`
}
