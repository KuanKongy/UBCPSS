import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import BlobLayer from '@/components/shared/BlobLayer'
import SciDoodles from '@/components/shared/SciDoodles'
import Sparkle from '@/components/shared/Sparkle'
import ScrollReveal from '@/components/shared/ScrollReveal'
import WaveTransition from '@/components/shared/WaveTransition'
import Lightbox from '@/components/shared/Lightbox'
import { chunk, PagedFade, PagerControls } from '@/components/shared/Pager'
import { useGallery, useLinkedEvents } from '@/lib/cms/content'
import { useMediaQuery } from '@/lib/useMediaQuery'
import type { GalleryEventGroup, GalleryPhoto, LinkedEventItem } from '@/lib/types'

// The newest albums keep the full photo-row treatment; older ones drop into
// the "Earlier panels" archive grid below, six to a page.
const BIG_ALBUMS = 3
const ARCHIVE_PER_PAGE = 6

// Panels we have no approved photos of yet ("More professor panels"). The
// cards come from the CMS; the navy gradients cycle by position so the row
// always reads as one set.
const LINKED_GRADIENTS: [string, string][] = [
  ['#2E5F82', '#4A7A9B'],
  ['#1A3A5C', '#2E5F82'],
  ['#4A7A9B', '#7AAFC8'],
]

function LinkedEventCard({ item, index, active = true }: { item: LinkedEventItem; index: number; active?: boolean }) {
  const { title, subtitle, href } = item
  const lines = subtitle ? [title, subtitle] : [title]
  const [colorFrom, colorTo] = LINKED_GRADIENTS[index % LINKED_GRADIENTS.length]
  return (
    <motion.a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={active ? undefined : -1}
      whileHover={{ scale: 1.04, boxShadow: '0 20px 48px rgba(0,0,0,0.25)' }}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
      className="focus-ring relative rounded-[16px] overflow-hidden cursor-pointer block no-underline
                 aspect-[4/3] sm:aspect-auto sm:min-h-[190px] lg:aspect-[4/3]"
      style={{ background: `linear-gradient(135deg, ${colorFrom}, ${colorTo})` }}
    >
      {/* Camera icon placeholder */}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4">
        <svg
          width="40" height="40" viewBox="0 0 40 40" fill="none"
          className="opacity-40"
          aria-hidden="true"
        >
          <path
            d="M15 8l2.5-3h5l2.5 3H33a2 2 0 0 1 2 2v20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2h8Z"
            stroke="white" strokeWidth="2" fill="none"
          />
          <circle cx="20" cy="20" r="6" stroke="white" strokeWidth="2" fill="none" />
          <circle cx="20" cy="20" r="2.5" fill="white" opacity=".6" />
        </svg>
        <div className="text-center">
          {lines.map((line, i) => (
            <p
              key={i}
              className={`text-white leading-snug ${i === 0 ? 'font-semibold text-[13px]' : 'text-[11px] opacity-85 mt-0.5'}`}
            >
              {line}
            </p>
          ))}
        </div>
        <span className="text-[10px] text-white/80 mt-1 italic">View on Instagram ↗</span>
      </div>
    </motion.a>
  )
}

/** An archived album as a cover card; clicking opens its lightbox. */
function AlbumCoverCard({
  group,
  active,
  onOpen,
}: {
  group: GalleryEventGroup
  active: boolean
  onOpen: () => void
}) {
  const cover = group.photos[0]
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      tabIndex={active ? undefined : -1}
      whileHover={{ scale: 1.04, boxShadow: '0 20px 48px rgba(0,0,0,0.25)' }}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
      className="focus-ring relative block overflow-hidden rounded-[16px] cursor-zoom-in p-0 text-left bg-[#D0E8F5]
                 aspect-[4/3] sm:aspect-auto sm:min-h-[190px] lg:aspect-[4/3]
                 shadow-[0_4px_16px_rgba(26,58,92,0.08)]"
      aria-label={`Open album: ${group.title}`}
    >
      {cover && (
        <img
          src={cover.thumb}
          alt=""
          loading="lazy"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {/* Legibility scrim behind the caption */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-pss-900/70 via-pss-900/30 to-transparent"
      />
      <span className="absolute inset-x-0 bottom-0 p-3.5">
        <span className="block text-[13px] font-semibold leading-snug text-white">{group.title}</span>
        {group.subtitle && (
          <span className="mt-0.5 block text-[11px] leading-snug text-white/85">{group.subtitle}</span>
        )}
        <span className="mt-1 block text-[10px] italic text-white/80">
          {group.photos.length} photo{group.photos.length === 1 ? '' : 's'} · view album ⤢
        </span>
      </span>
    </motion.button>
  )
}

type ArchiveEntry =
  | { kind: 'album'; group: GalleryEventGroup; groupIndex: number }
  | { kind: 'link'; item: LinkedEventItem }

function chunkPhotos(photos: GalleryPhoto[], perPage: number): GalleryPhoto[][] {
  const pages: GalleryPhoto[][] = []
  for (let i = 0; i < photos.length; i += perPage) {
    pages.push(photos.slice(i, i + perPage))
  }
  return pages
}

/**
 * One event's photos as a paged row: sets of 3 (2 on mobile) sliding as a
 * whole, semi-transparent arrows overlaid at the row's left/right edges.
 * A translateX track (not scroll-snap) because Chromium cancels smooth
 * scrolling on snap-mandatory containers.
 */
function PhotoRow({
  group,
  groupIndex,
  onOpen,
}: {
  group: GalleryEventGroup
  groupIndex: number
  onOpen: (group: number, index: number) => void
}) {
  // Follows the row's grid-cols-2 sm:grid-cols-3, including rotation
  const perPage = useMediaQuery('(max-width: 639px)') ? 2 : 3
  const pages = chunkPhotos(group.photos, perPage)
  const [page, setPage] = useState(0)
  useEffect(() => {
    setPage(0)
  }, [perPage])
  const step = (dir: 1 | -1) =>
    setPage((p) => (p + dir + pages.length) % pages.length)

  return (
    <div>
      <div className="mb-5">
        <h3 className="font-syne font-bold text-[19px] text-pss-700 mb-1">
          {group.title}
        </h3>
        {group.subtitle && (
          <p className="text-[13px] text-pss-600">{group.subtitle}</p>
        )}
      </div>

      <div className="relative">
        <div className="overflow-hidden rounded-[16px]">
          <div
            className="flex gap-4 transition-transform duration-[450ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translateX(calc(${-page} * (100% + 1rem)))` }}
          >
            {pages.map((cells, pi) => (
              <div
                key={pi}
                aria-hidden={pi !== page}
                className="grid min-w-full grid-cols-2 sm:grid-cols-3 gap-4"
              >
                {cells.map((photo) => {
                  const index = group.photos.indexOf(photo)
                  return (
                    <button
                      key={photo.src}
                      type="button"
                      onClick={() => onOpen(groupIndex, index)}
                      tabIndex={pi === page ? 0 : -1}
                      className="focus-ring group relative overflow-hidden rounded-[16px] cursor-zoom-in p-0 bg-[#D0E8F5]
                                 shadow-[0_4px_16px_rgba(26,58,92,0.08)]"
                      style={{ aspectRatio: '4/3' }}
                      aria-label={`View larger: ${photo.alt}`}
                    >
                      {/* Image zooms inside the fixed cell; nothing crosses the border */}
                      <img
                        src={photo.thumb}
                        alt={photo.alt}
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover
                                   transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                      />
                      {/* Hover hint: soft bottom vignette + expand glyph */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-pss-900/35 to-transparent
                                   opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-2 right-2.5 text-white text-[15px] leading-none
                                   opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
                      >
                        ⤢
                      </span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>

        {pages.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label={`Previous photos: ${group.title}`}
              className="focus-ring absolute left-3 top-1/2 -translate-y-1/2 z-10 grid h-10 w-10 place-items-center
                         rounded-full bg-white/55 text-pss-700 text-[18px] font-bold backdrop-blur-sm
                         shadow-[0_2px_10px_rgba(26,58,92,0.18)] hover:bg-white/90 transition-colors"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label={`Next photos: ${group.title}`}
              className="focus-ring absolute right-3 top-1/2 -translate-y-1/2 z-10 grid h-10 w-10 place-items-center
                         rounded-full bg-white/55 text-pss-700 text-[18px] font-bold backdrop-blur-sm
                         shadow-[0_2px_10px_rgba(26,58,92,0.18)] hover:bg-white/90 transition-colors"
            >
              ›
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default function Gallery() {
  const [active, setActive] = useState<{ group: number; index: number } | null>(null)
  const [archivePage, setArchivePage] = useState(0)
  const groups = useGallery()
  const linkedEvents = useLinkedEvents()
  const activeGroup = active !== null ? groups[active.group] : null

  const bigGroups = groups.slice(0, BIG_ALBUMS)
  // Older albums and photo-less panels share one archive, newest first
  const archiveEntries: ArchiveEntry[] = [
    ...groups.slice(BIG_ALBUMS).map((group, i): ArchiveEntry => ({
      kind: 'album',
      group,
      groupIndex: BIG_ALBUMS + i,
    })),
    ...linkedEvents.map((item): ArchiveEntry => ({ kind: 'link', item })),
  ]
  const hasArchiveAlbums = archiveEntries.some((e) => e.kind === 'album')
  const ARCHIVE_PAGES = chunk(archiveEntries, ARCHIVE_PER_PAGE)
  const safeArchivePage = Math.min(archivePage, Math.max(0, ARCHIVE_PAGES.length - 1))

  return (
    <section id="gallery" className="bg-pss-100 pt-16 pb-[92px] md:pb-[116px] grain">
      <BlobLayer variant="gallery" />
      <SciDoodles variant="gallery" />

      <Sparkle size={13} color="#6BB8D4" top="8%"    right="6%"   delay={0.5} />
      <Sparkle size={10} color="#F0C060" bottom="22%" left="6%"   delay={1.4} variant="rare" />
      <Sparkle size={8}  color="#6BB8D4" top="55%"   right="5%"   delay={2.1} />
      <Sparkle size={9}  color="#F0C060" top="30%"   left="4%"    delay={0.9} variant="rare" />

      <div className="sc py-0">
        <ScrollReveal className="text-center mb-10">
          <p className="kicker text-[11px] font-bold tracking-[0.12em] uppercase text-pss-600 mb-3">
            Moments & memories
          </p>
          <h2
            className="font-syne font-bold text-pss-700 leading-[1.05] tracking-[-0.01em]"
            style={{ fontSize: 'clamp(30px, 4vw, 50px)' }}
          >
            Our events in action
          </h2>
        </ScrollReveal>

        <div className="flex flex-col gap-10">
          {bigGroups.map((group, gi) => (
            <ScrollReveal key={group.slug} delay={0.05 * gi}>
              <PhotoRow
                group={group}
                groupIndex={gi}
                onOpen={(g, i) => setActive({ group: g, index: i })}
              />
            </ScrollReveal>
          ))}

          {archiveEntries.length > 0 && (
            <ScrollReveal delay={0.05 * bigGroups.length}>
              <div className="mb-5">
                <h3 className="font-syne font-bold text-[19px] text-pss-700 mb-1">
                  Earlier panels
                </h3>
                <p className="text-[13px] text-pss-600">
                  {hasArchiveAlbums
                    ? 'Albums open right here; the rest of the recaps live on our Instagram.'
                    : 'No photos from these yet. The full recaps live on our Instagram.'}
                </p>
              </div>
              <PagedFade
                pages={ARCHIVE_PAGES.map((cells, pi) => (
                  <div key={pi} className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                    {cells.map((entry, i) =>
                      entry.kind === 'album' ? (
                        <AlbumCoverCard
                          key={entry.group.slug}
                          group={entry.group}
                          active={pi === safeArchivePage}
                          onOpen={() => setActive({ group: entry.groupIndex, index: 0 })}
                        />
                      ) : (
                        <LinkedEventCard
                          key={entry.item.href}
                          item={entry.item}
                          index={i}
                          active={pi === safeArchivePage}
                        />
                      ),
                    )}
                  </div>
                ))}
                page={safeArchivePage}
                onPage={setArchivePage}
                ariaLabel="Earlier panels"
              />
              <PagerControls
                page={safeArchivePage}
                total={ARCHIVE_PAGES.length}
                onPage={setArchivePage}
                label="earlier panels"
              />
            </ScrollReveal>
          )}
        </div>
      </div>

      <Lightbox
        photos={activeGroup?.photos ?? []}
        index={active?.index ?? null}
        caption={activeGroup?.title}
        subtitle={activeGroup?.subtitle}
        description={activeGroup?.description}
        link={
          activeGroup?.instagram
            ? { href: activeGroup.instagram, label: activeGroup.instagramLabel ?? 'See the post on Instagram ↗' }
            : undefined
        }
        onClose={() => setActive(null)}
        onNavigate={(i) => setActive((a) => (a ? { group: a.group, index: i } : a))}
      />

      <WaveTransition fillColor="#ffffff" />
    </section>
  )
}
