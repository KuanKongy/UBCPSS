import { MessageFlags, SlashCommandBuilder, type Attachment, type AutocompleteInteraction } from 'discord.js'
import { createRequest, updatePayload } from '../../core/requests.js'
import { ValidationError, schemaFor } from '../../core/validation/index.js'
import { stageGalleryPhotos, type AttachmentRef } from '../../images/intake.js'
import { db } from '../../supabase/client.js'
import { draftPanel, openEditModal } from '../flows.js'
import { fetchRow } from '../pickers.js'
import type { CommandModule } from '../router.js'
import { runEntryAction, startDeleteDraft } from './shared.js'

const MAX_ATTACH = 10

export const requestGallery: CommandModule = {
  data: (() => {
    const b = new SlashCommandBuilder()
      .setName('request-gallery')
      .setDescription('Request gallery changes: upload photos, albums, captions, ordering')
      .addStringOption((o) =>
        o
          .setName('action')
          .setDescription('What should happen')
          .setRequired(true)
          .addChoices(
            { name: 'Upload photos (new or existing album)', value: 'upload' },
            { name: 'Edit album details', value: 'edit-album' },
            { name: 'Move album (reorder)', value: 'move-album' },
            { name: 'Show album (publish)', value: 'show-album' },
            { name: 'Hide album (unpublish)', value: 'hide-album' },
            { name: 'Edit a photo caption', value: 'caption' },
            { name: 'Move a photo (reorder)', value: 'move-photo' },
            { name: 'Show a photo', value: 'show-photo' },
            { name: 'Hide a photo', value: 'hide-photo' },
            { name: 'Remove a photo', value: 'delete-photo' },
          ),
      )
      .addStringOption((o) =>
        o.setName('album').setDescription('Which album (type a new title when uploading)').setRequired(true).setAutocomplete(true),
      )
      .addStringOption((o) => o.setName('photo').setDescription('Which photo (for photo actions)').setAutocomplete(true))
      .addIntegerOption((o) => o.setName('position').setDescription('New position, 1 = first (for moves)').setMinValue(1))
    for (let n = 1; n <= MAX_ATTACH; n++) {
      b.addAttachmentOption((o) => o.setName(`photo${n}`).setDescription(`Photo ${n} to upload`))
    }
    b.addStringOption((o) => o.setName('dont-click-this').setDescription('Just press Enter — captions and album details are edited on the panel that appears'))
    return b
  })(),
  minTier: 'submitter',
  async run(i, ctx) {
    const action = i.options.getString('action', true)
    const albumOpt = i.options.getString('album', true)

    if (action === 'upload') {
      const atts: Attachment[] = []
      for (let n = 1; n <= MAX_ATTACH; n++) {
        const a = i.options.getAttachment(`photo${n}`)
        if (a) atts.push(a)
      }
      if (atts.length === 0) {
        await i.reply({ content: 'Attach at least one photo (the `photo1` option).', flags: MessageFlags.Ephemeral })
        return
      }
      const maxPhotos = ctx.config.settings.max_photos
      if (atts.length > maxPhotos) {
        await i.reply({ content: `That's ${atts.length} photos — the per-request limit is ${maxPhotos}.`, flags: MessageFlags.Ephemeral })
        return
      }

      let newAlbumTitle: string | null = null
      let album: Record<string, unknown> | null = null
      if (albumOpt.startsWith('new:')) {
        newAlbumTitle = albumOpt.slice(4).trim()
        if (!newAlbumTitle) {
          await i.reply({ content: 'Give the new album a title.', flags: MessageFlags.Ephemeral })
          return
        }
      } else {
        album = await fetchRow('gallery_albums', albumOpt)
        if (!album) {
          await i.reply({ content: "I can't find that album anymore.", flags: MessageFlags.Ephemeral })
          return
        }
      }

      // Downloading + resizing takes a while; ack first.
      await i.deferReply({ flags: MessageFlags.Ephemeral })

      if (newAlbumTitle) {
        const schema = schemaFor('gallery_albums')
        try {
          const fields = schema.parse({ title: newAlbumTitle }, 'create')
          const problems = schema.submitCheck ? await schema.submitCheck(fields, null) : []
          if (problems.length) {
            await i.editReply({ content: `⚠️ ${problems.join('; ')}` })
            return
          }
        } catch (err) {
          if (err instanceof ValidationError) {
            await i.editReply({ content: `⚠️ ${err.problems.join('; ')}` })
            return
          }
          throw err
        }
      }

      const req = await createRequest({
        kind: 'create',
        contentType: newAlbumTitle ? 'gallery_albums' : 'gallery_photos',
        targetId: album ? String(album.id) : null,
        payload: {
          input: newAlbumTitle ? { title: newAlbumTitle } : {},
          meta: { label: newAlbumTitle ?? String(album!.title) },
          photos_ts: Date.now(),
        },
        requesterId: i.user.id,
        requesterTag: i.user.username,
        guildId: i.guildId ?? '',
      })

      const refs: AttachmentRef[] = atts.map((a) => ({ url: a.url, size: a.size, name: a.name }))
      const { photos, problems } = await stageGalleryPhotos(req.id, refs, ctx.config.settings.max_upload_mb)
      req.payload = { ...req.payload, photos, meta: { ...(req.payload.meta as object), photo_problems: problems } }
      if (newAlbumTitle) {
        // best-effort parse so the panel previews album fields
        try {
          req.payload.fields = schemaFor('gallery_albums').parse({ title: newAlbumTitle }, 'create')
        } catch {
          /* shown as problems at submit */
        }
      }
      const updated = await updatePayload(req.id, req.payload)
      await i.editReply(draftPanel(updated))
      return
    }

    // Everything else needs the album row.
    const album = await fetchRow('gallery_albums', albumOpt)
    if (!album) {
      await i.reply({ content: "I can't find that album anymore.", flags: MessageFlags.Ephemeral })
      return
    }

    if (action === 'edit-album') {
      await openEditModal(i, 'gallery_albums', album)
      return
    }
    if (action === 'move-album') {
      await runEntryAction(i, ctx, 'gallery_albums', 'reorder', String(album.id))
      return
    }
    if (action === 'show-album' || action === 'hide-album') {
      await runEntryAction(i, ctx, 'gallery_albums', action === 'show-album' ? 'publish' : 'unpublish', String(album.id))
      return
    }

    // Photo-level actions.
    const photoId = i.options.getString('photo')
    if (!photoId) {
      await i.reply({ content: 'Pick the photo with the `photo` option (choose the album first).', flags: MessageFlags.Ephemeral })
      return
    }
    const photo = await fetchRow('gallery_photos', photoId)
    if (!photo || photo.album_id !== album.id) {
      await i.reply({ content: "That photo isn't in this album anymore.", flags: MessageFlags.Ephemeral })
      return
    }
    switch (action) {
      case 'caption':
        await openEditModal(i, 'gallery_photos', photo)
        return
      case 'move-photo':
        await runEntryAction(i, ctx, 'gallery_photos', 'reorder', photoId)
        return
      case 'show-photo':
        await runEntryAction(i, ctx, 'gallery_photos', 'publish', photoId)
        return
      case 'hide-photo':
        await runEntryAction(i, ctx, 'gallery_photos', 'unpublish', photoId)
        return
      case 'delete-photo':
        await startDeleteDraft(i, 'gallery_photos', photo)
        return
      default:
        await i.reply({ content: `Unknown action \`${action}\`.`, flags: MessageFlags.Ephemeral })
    }
  },
  async autocomplete(i) {
    const focused = i.options.getFocused(true)
    if (focused.name === 'album') {
      await albumChoices(i, String(focused.value))
      return
    }
    if (focused.name === 'photo') {
      await photoChoices(i, i.options.getString('album'), String(focused.value))
      return
    }
    await i.respond([]).catch(() => {})
  },
}

async function albumChoices(i: AutocompleteInteraction, typed: string): Promise<void> {
  const { data } = await db.from('gallery_albums').select('id,title,slug').order('sort_order', { ascending: true }).limit(100)
  const q = typed.toLowerCase()
  const choices = (data ?? [])
    .map((a) => ({ name: String(a.title).slice(0, 100), value: String(a.id) }))
    .filter((c) => !q || c.name.toLowerCase().includes(q))
    .slice(0, 24)
  if (typed.trim() && i.options.getString('action') === 'upload') {
    choices.unshift({ name: `➕ New album: "${typed.trim()}"`.slice(0, 100), value: `new:${typed.trim()}`.slice(0, 100) })
  }
  await i.respond(choices.slice(0, 25)).catch(() => {})
}

async function photoChoices(i: AutocompleteInteraction, albumId: string | null, typed: string): Promise<void> {
  if (!albumId || albumId.startsWith('new:')) {
    await i.respond([]).catch(() => {})
    return
  }
  const { data } = await db
    .from('gallery_photos')
    .select('id,alt,sort_order')
    .eq('album_id', albumId)
    .order('sort_order', { ascending: true })
    .limit(100)
  const q = typed.toLowerCase()
  const choices = (data ?? [])
    .map((p, idx) => ({ name: `${idx + 1}. ${p.alt ? String(p.alt) : 'photo'}`.slice(0, 100), value: String(p.id) }))
    .filter((c) => !q || c.name.toLowerCase().includes(q))
    .slice(0, 25)
  await i.respond(choices).catch(() => {})
}
