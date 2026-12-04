import { MessageFlags, type ButtonInteraction, type ModalSubmitInteraction, type StringSelectMenuInteraction } from 'discord.js'
import { audit } from '../../core/audit.js'
import { getConfig } from '../../core/config.js'
import { getRequest, setStatus, snapshotRevision, updatePayload } from '../../core/requests.js'
import { ValidationError, schemaFor } from '../../core/validation/index.js'
import { ImageError } from '../../images/download.js'
import { stageSingleImage, type AttachmentRef } from '../../images/intake.js'
import type { BatchItem, ContentTable, RequestRow } from '../../types.js'
import { expandUuid } from '../customId.js'
import { displayId, noteEmbed } from '../embeds.js'
import {
  collectModalInput,
  collectModalUpload,
  createDraftFromModal,
  draftPanel,
  openCaptionModal,
  openPageModal,
  openSinglePhotoModal,
  pagesFor,
  reparse,
  submitDraft,
  tableFromCode,
} from '../flows.js'
import { fetchRow, snapshotOf } from '../pickers.js'
import { updateReviewCard } from '../review.js'
import type { ComponentRegistry } from '../router.js'

async function loadOwnDraft(
  i: ButtonInteraction | ModalSubmitInteraction | StringSelectMenuInteraction,
  id32: string,
  statuses: RequestRow['status'][] = ['draft'],
): Promise<RequestRow | null> {
  const req = await getRequest(expandUuid(id32))
  if (!req) {
    await i.reply({ content: 'This draft no longer exists.', flags: MessageFlags.Ephemeral })
    return null
  }
  if (req.requester_discord_id !== i.user.id) {
    await i.reply({ content: 'Only the requester can edit this draft.', flags: MessageFlags.Ephemeral })
    return null
  }
  if (!statuses.includes(req.status)) {
    await i.reply({ content: `This request is ${req.status.replace('_', ' ')} — it can't be edited here anymore.`, flags: MessageFlags.Ephemeral })
    return null
  }
  return req
}

/** Defer, stage one image into the draft, and refresh the panel in place. */
async function stageAndRefresh(modal: ModalSubmitInteraction, req: RequestRow, ref: AttachmentRef): Promise<void> {
  if (modal.isFromMessage()) await modal.deferUpdate()
  else await modal.deferReply({ flags: MessageFlags.Ephemeral })
  const config = await getConfig()
  const meta = { ...((req.payload.meta as Record<string, unknown>) ?? {}) }
  try {
    req.payload.upload = await stageSingleImage(req.id, req.content_type as ContentTable, ref, config.settings.max_upload_mb)
    delete meta.image_problem
  } catch (err) {
    if (err instanceof ImageError) meta.image_problem = `attachment rejected: ${err.message}`
    else throw err
  }
  req.payload = { ...req.payload, meta }
  const updated = await updatePayload(req.id, req.payload)
  await modal.editReply(draftPanel(updated))
}

async function showPanel(
  i: ModalSubmitInteraction | StringSelectMenuInteraction,
  req: RequestRow,
): Promise<void> {
  const panel = draftPanel(req)
  if (i.isModalSubmit()) {
    if (i.isFromMessage()) await i.update(panel)
    else await i.reply({ ...panel, flags: MessageFlags.Ephemeral })
  } else {
    await i.update(panel)
  }
}

export const submitFlowComponents: ComponentRegistry = {
  /** First modal page submitted: create the draft. args: [ct, kind, target|-, page] */
  'md:n': {
    minTier: 'submitter',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const [ctCode, kindCode, target32] = args
      const table = tableFromCode(ctCode)
      const schema = schemaFor(table)
      const input = collectModalInput(modal, pagesFor(schema)[0])
      const attachment = collectModalUpload(modal, pagesFor(schema)[0])

      if (kindCode === 'u') {
        const targetId = expandUuid(target32)
        const row = await fetchRow(table, targetId)
        if (!row) {
          await modal.reply({ content: 'That entry was deleted in the meantime.', flags: MessageFlags.Ephemeral })
          return
        }
        await createDraftFromModal(modal, {
          table,
          kind: 'update',
          targetId,
          input,
          current: snapshotOf(table, row),
          label: schema.rowLabel(row),
          attachment,
        })
        return
      }
      await createDraftFromModal(modal, { table, kind: 'create', targetId: null, input, current: null, label: null, attachment })
    },
  },

  /** A later (or re-opened) page submitted: merge input, refresh panel. args: [req32, page] */
  'md:p': {
    minTier: 'submitter',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadOwnDraft(modal, args[0])
      if (!req) return
      const schema = schemaFor(req.content_type as ContentTable)
      const page = pagesFor(schema)[Number(args[1])] ?? []
      const input = { ...((req.payload.input as Record<string, string>) ?? {}), ...collectModalInput(modal, page) }
      req.payload = { ...req.payload, input }
      reparse(req)
      const upload = collectModalUpload(modal, page)
      if (upload) {
        await stageAndRefresh(modal, req, upload) // persists the text merge too
        return
      }
      const updated = await updatePayload(req.id, req.payload)
      await showPanel(modal, updated)
    },
  },

  /** Resubmission after changes requested. args: [req32] */
  'md:r': {
    minTier: 'submitter',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadOwnDraft(modal, args[0], ['changes_requested'])
      if (!req) return
      const schema = schemaFor(req.content_type as ContentTable)
      const input = {
        ...((req.payload.input as Record<string, string>) ?? {}),
        ...collectModalInput(modal, pagesFor(schema)[0]),
      }
      const current = (req.payload.current as Record<string, unknown>) ?? {}

      let fields: Record<string, unknown>
      try {
        fields = schema.parse(input, req.kind === 'create' ? 'create' : 'update')
      } catch (err) {
        if (err instanceof ValidationError) {
          await modal.reply({
            content: `Still not quite right:\n${err.problems.map((p) => `• ${p}`).join('\n')}`,
            flags: MessageFlags.Ephemeral,
          })
          return
        }
        throw err
      }
      if (req.kind === 'update') {
        for (const key of Object.keys(fields)) {
          if (key in current && JSON.stringify(fields[key]) === JSON.stringify(current[key])) delete fields[key]
        }
      }
      if (schema.submitCheck) {
        const problems = await schema.submitCheck(fields, req.target_id)
        if (problems.length) {
          await modal.reply({ content: `Still not quite right:\n${problems.map((p) => `• ${p}`).join('\n')}`, flags: MessageFlags.Ephemeral })
          return
        }
      }

      const upload = collectModalUpload(modal, pagesFor(schema)[0])
      if (upload) {
        await modal.deferReply({ flags: MessageFlags.Ephemeral })
        const config = await getConfig()
        try {
          req.payload.upload = await stageSingleImage(req.id, req.content_type as ContentTable, upload, config.settings.max_upload_mb)
        } catch (err) {
          if (err instanceof ImageError) {
            await modal.editReply({ content: `⚠️ attachment rejected: ${err.message} — nothing was resubmitted; press Resubmit and try again.` })
            return
          }
          throw err
        }
      }

      await snapshotRevision(req, req.review_note)
      const meta = { ...((req.payload.meta as Record<string, unknown>) ?? {}) }
      delete meta.problems
      await updatePayload(req.id, { ...req.payload, input, fields, meta })
      const updated = await setStatus(req.id, 'changes_requested', 'pending', {
        revision: req.revision + 1,
        review_note: null,
      } as Partial<RequestRow>)
      await updateReviewCard(modal.client, updated)
      await audit('request.resubmit', { actor: modal.user.id, requestId: req.id, details: { revision: updated.revision } })
      const done = {
        embeds: [noteEmbed(`${displayId(updated)} — revision ${updated.revision} submitted`, 'Back with the reviewers. 🧬', 'pending')],
      }
      if (upload) await modal.editReply(done)
      else await modal.reply({ ...done, flags: MessageFlags.Ephemeral })
    },
  },

  /** Draft panel: open a form page. args: [req32, page] */
  'sf:pg': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadOwnDraft(button, args[0])
      if (!req) return
      await openPageModal(button, req, Number(args[1]))
    },
  },

  /** Batch item modal submitted: append to the cart. args: [batch32, ct, kind, target32|-] */
  'md:bi': {
    minTier: 'submitter',
    async run(i, args, ctx) {
      const modal = i as ModalSubmitInteraction
      const batch = await loadOwnDraft(modal, args[0])
      if (!batch) return
      if (batch.kind !== 'batch') {
        await modal.reply({ content: 'That draft is not a batch anymore.', flags: MessageFlags.Ephemeral })
        return
      }
      const table = tableFromCode(args[1])
      const isUpdate = args[2] === 'u'
      const schema = schemaFor(table)
      const input = collectModalInput(modal, pagesFor(schema)[0])

      let fields: Record<string, unknown>
      try {
        fields = schema.parse(input, isUpdate ? 'update' : 'create')
      } catch (err) {
        if (err instanceof ValidationError) {
          await modal.reply({
            content: `That item isn't valid yet — nothing was added:\n${err.problems.map((p) => `• ${p}`).join('\n')}`,
            flags: MessageFlags.Ephemeral,
          })
          return
        }
        throw err
      }

      let current: Record<string, unknown> | undefined
      let label: string | undefined
      let targetId: string | undefined
      if (isUpdate) {
        targetId = expandUuid(args[3])
        const row = await fetchRow(table, targetId)
        if (!row) {
          await modal.reply({ content: 'That entry was deleted in the meantime — nothing was added.', flags: MessageFlags.Ephemeral })
          return
        }
        current = snapshotOf(table, row)
        label = schema.rowLabel(row)
        for (const key of Object.keys(fields)) {
          if (key in current && JSON.stringify(fields[key]) === JSON.stringify(current[key])) delete fields[key]
        }
        if (Object.keys(fields).length === 0) {
          await modal.reply({ content: 'Nothing changed in that form — nothing was added.', flags: MessageFlags.Ephemeral })
          return
        }
      }
      if (schema.submitCheck) {
        const problems = await schema.submitCheck(fields, targetId ?? null)
        if (problems.length) {
          await modal.reply({ content: `Nothing was added:\n${problems.map((p) => `• ${p}`).join('\n')}`, flags: MessageFlags.Ephemeral })
          return
        }
      }

      const items = [...(((batch.payload.items as BatchItem[]) ?? []))]
      if (items.length >= ctx.config.settings.batch_max_items) {
        await modal.reply({ content: `This batch is full (${items.length} items) — submit it first.`, flags: MessageFlags.Ephemeral })
        return
      }
      items.push({
        content_type: table,
        kind: isUpdate ? 'update' : 'create',
        target_id: targetId ?? null,
        fields,
        ...(current ? { current } : {}),
        ...(label ? { meta: { label } } : {}),
      })
      const updated = await updatePayload(batch.id, { ...batch.payload, items })
      await showPanel(modal, updated)
    },
  },

  /** Batch panel: drop the last item. args: [batch32] */
  'sf:brm': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const batch = await loadOwnDraft(button, args[0])
      if (!batch) return
      const items = [...(((batch.payload.items as BatchItem[]) ?? []))]
      items.pop()
      const updated = await updatePayload(batch.id, { ...batch.payload, items })
      await button.update(draftPanel(updated))
    },
  },

  /** Draft panel: open a caption modal for 5 photos. args: [req32, page] */
  'sf:cap': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadOwnDraft(button, args[0])
      if (!req) return
      await openCaptionModal(button, req, Number(args[1]))
    },
  },

  /** Caption modal submitted. args: [req32, page] */
  'md:cap': {
    minTier: 'submitter',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadOwnDraft(modal, args[0])
      if (!req) return
      const page = Number(args[1])
      const photos = [...(((req.payload.photos as { alt: string }[] | undefined) ?? []))]
      for (let k = 0; k < 5; k++) {
        const idx = page * 5 + k
        if (idx >= photos.length) break
        if (modal.fields.fields.has(`p${k}`)) {
          photos[idx] = { ...photos[idx], alt: modal.fields.getTextInputValue(`p${k}`).trim() }
        }
      }
      req.payload = { ...req.payload, photos }
      const updated = await updatePayload(req.id, req.payload)
      await showPanel(modal, updated)
    },
  },

  /** Draft panel: open the photo/logo upload modal. args: [req32] */
  'sf:ph': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadOwnDraft(button, args[0])
      if (!req) return
      await openSinglePhotoModal(button, req)
    },
  },

  /** Photo/logo upload modal submitted: stage the image, refresh the panel. args: [req32] */
  'md:up': {
    minTier: 'submitter',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadOwnDraft(modal, args[0])
      if (!req) return
      const file = i.isModalSubmit() ? i.fields.getUploadedFiles('photo')?.first() : undefined
      if (!file) {
        await modal.reply({ content: 'No image arrived with the form — try again.', flags: MessageFlags.Ephemeral })
        return
      }
      await stageAndRefresh(modal, req, { url: file.url, size: file.size, name: file.name })
    },
  },

  /** Draft panel: toggle "make current after publish" on an event create. args: [req32] */
  'sf:cur': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadOwnDraft(button, args[0])
      if (!req) return
      const meta = { ...((req.payload.meta as Record<string, unknown>) ?? {}) }
      if (meta.set_current_on_create === true) delete meta.set_current_on_create
      else meta.set_current_on_create = true
      const updated = await updatePayload(req.id, { ...req.payload, meta })
      await button.update(draftPanel(updated))
    },
  },

  /** Draft panel: events tag color. args: [req32] */
  'sf:col': {
    minTier: 'submitter',
    async run(i, args) {
      const select = i as StringSelectMenuInteraction
      const req = await loadOwnDraft(select, args[0])
      if (!req) return
      const input = { ...((req.payload.input as Record<string, string>) ?? {}), tag_color: select.values[0] }
      req.payload = { ...req.payload, input }
      reparse(req)
      const updated = await updatePayload(req.id, req.payload)
      await showPanel(select, updated)
    },
  },

  /** Draft panel: submit. args: [req32] */
  'sf:sub': {
    minTier: 'submitter',
    async run(i, args, ctx) {
      const button = i as ButtonInteraction
      const req = await loadOwnDraft(button, args[0])
      if (!req) return
      await submitDraft(button, req, ctx)
    },
  },
}
