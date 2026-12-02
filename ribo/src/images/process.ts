import sharp from 'sharp'

/** Variant sizes/qualities mirror the site's src/admin/imageTools.ts exactly. */

export interface GalleryVariants {
  lg: Buffer
  md: Buffer
  thumb: Buffer
  /** lg width/height, 4 decimal places — the site uses it for layout. */
  ratio: number
  /** lg pixel width. */
  width: number
}

const webpAt = (input: Buffer, width: number, quality: number) =>
  sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality })

export async function galleryVariants(input: Buffer): Promise<GalleryVariants> {
  const { data: lg, info } = await webpAt(input, 1600, 78).toBuffer({ resolveWithObject: true })
  const md = await webpAt(input, 800, 78).toBuffer()
  const thumb = await webpAt(input, 400, 78).toBuffer()
  return {
    lg,
    md,
    thumb,
    ratio: Math.round((info.width / info.height) * 10000) / 10000,
    width: info.width,
  }
}

/** Team/testimonial avatar: 480×480 cover crop. */
export async function avatarWebp(input: Buffer): Promise<Buffer> {
  return sharp(input).rotate().resize(480, 480, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()
}

/** Partner logo: fits inside 256×256, never enlarged. */
export async function logoWebp(input: Buffer): Promise<Buffer> {
  return sharp(input).rotate().resize(256, 256, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
}
