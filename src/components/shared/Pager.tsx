import { type ReactNode } from 'react'
import { motion, type PanInfo } from 'framer-motion'

// Swipe: either enough distance or enough speed flips a page (same feel as
// the testimonials carousel)
const SWIPE_PX = 60
const SWIPE_VX = 400

export function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = []
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size))
  return pages
}

/**
 * Cross-fading page stack for light sections. All pages stay mounted in the
 * same grid cell and only fade, so the container keeps the tallest page's
 * height and flipping never jumps the layout. Swipe, trackpad-free (vertical
 * wheel keeps scrolling the page) and arrow keys; no auto-advance — these are
 * archives, not showcases. Callers render inactive pages' links with
 * tabIndex -1 (they know the active page, they own the state).
 */
export function PagedFade({
  pages,
  page,
  onPage,
  ariaLabel,
  className = '',
}: {
  pages: ReactNode[]
  page: number
  onPage: (page: number) => void
  ariaLabel: string
  className?: string
}) {
  const total = pages.length
  const goPrev = () => onPage((page - 1 + total) % total)
  const goNext = () => onPage((page + 1) % total)

  const onDragEnd = (_: unknown, { offset, velocity }: PanInfo) => {
    if (offset.x < -SWIPE_PX || velocity.x < -SWIPE_VX) goNext()
    else if (offset.x > SWIPE_PX || velocity.x > SWIPE_VX) goPrev()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); goNext() }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev() }
  }

  if (total <= 1) return <div className={className}>{pages[0] ?? null}</div>

  return (
    <motion.div
      role="region"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      aria-live="polite"
      tabIndex={0}
      onKeyDown={onKeyDown}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.12}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      className={`relative grid select-none [touch-action:pan-y] [overscroll-behavior-x:contain]
                  rounded-[22px] focus-visible:outline-none focus-visible:ring-2
                  focus-visible:ring-pss-500/70 focus-visible:ring-offset-4 ${className}`}
    >
      {pages.map((content, i) => (
        <div
          key={i}
          aria-hidden={i !== page}
          className="[grid-area:1/1] transition-opacity duration-300 ease-in-out"
          style={{ opacity: i === page ? 1 : 0, pointerEvents: i === page ? 'auto' : 'none' }}
        >
          {content}
        </div>
      ))}
    </motion.div>
  )
}

/** Prev/next arrows + dot strip for light backgrounds. Hidden for one page. */
export function PagerControls({
  page,
  total,
  onPage,
  label,
}: {
  page: number
  total: number
  onPage: (page: number) => void
  label: string
}) {
  if (total <= 1) return null
  const arrow =
    'focus-ring grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-white/70 ' +
    'border border-pss-300/70 text-pss-700 text-[18px] font-bold ' +
    'shadow-[0_2px_10px_rgba(26,58,92,0.10)] hover:bg-white transition duration-200 active:scale-95'
  return (
    <div className="mt-7 flex items-center justify-center gap-3 sm:gap-5">
      <button
        type="button"
        onClick={() => onPage((page - 1 + total) % total)}
        aria-label={`Previous ${label}`}
        className={arrow}
      >
        ‹
      </button>
      <div className="flex items-center gap-1">
        {Array.from({ length: total }).map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPage(i)}
            aria-label={`Go to page ${i + 1} of ${total}`}
            aria-current={i === page ? 'true' : undefined}
            className="focus-ring grid h-6 w-6 flex-shrink-0 place-items-center rounded-full"
          >
            <span
              className={`block rounded-full transition-all duration-300 ${
                i === page
                  ? 'h-2.5 w-6 bg-pss-600'
                  : 'h-2.5 w-2.5 bg-pss-600/30 hover:bg-pss-600/50'
              }`}
            />
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onPage((page + 1) % total)}
        aria-label={`Next ${label}`}
        className={arrow}
      >
        ›
      </button>
    </div>
  )
}
