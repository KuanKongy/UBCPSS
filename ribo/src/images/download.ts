/** Attachment download with the checks Discord doesn't do for us. */

export class ImageError extends Error {}

const MAX_REDIRECT_SAFE_FETCH = 15_000

function sniff(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length < 12) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg'
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return null
}

/**
 * Fetch a Discord attachment and verify it really is a JPEG/PNG/WebP by
 * magic bytes (GIFs and SVGs are refused — the site pipeline never produces
 * them and SVG can carry scripts).
 */
export async function downloadImage(url: string, declaredSize: number, maxMb: number): Promise<Buffer> {
  const maxBytes = maxMb * 1024 * 1024
  if (declaredSize > maxBytes) {
    throw new ImageError(`image is ${(declaredSize / 1024 / 1024).toFixed(1)} MB — the limit is ${maxMb} MB`)
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(MAX_REDIRECT_SAFE_FETCH) })
  if (!res.ok) throw new ImageError(`could not download the attachment (HTTP ${res.status})`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > maxBytes) throw new ImageError(`image is over the ${maxMb} MB limit`)
  if (!sniff(buf)) throw new ImageError('only JPEG, PNG or WebP images are accepted')
  return buf
}
