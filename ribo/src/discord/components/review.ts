import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
} from 'discord.js'
import { audit } from '../../core/audit.js'
import { getConfig } from '../../core/config.js'
import { hasTier } from '../../core/permissions.js'
import { runStagingCleanup } from '../../core/publish/service.js'
import { StatusConflictError, getRequest, listRevisions, setStatus } from '../../core/requests.js'
import type { RequestRow, Status } from '../../types.js'
import { approveRequest, publishNow, rejectRequest } from '../actions.js'
import { compactUuid, encodeId, expandUuid } from '../customId.js'
import { VOICE, displayId, noteEmbed, requestEmbed } from '../embeds.js'
import { modalPage0ForResubmit } from '../flows.js'
import { notifyRequester } from '../notify.js'
import { reviewComponents, updateReviewCard } from '../review.js'
import type { ComponentRegistry } from '../router.js'

async function loadRequest(i: ButtonInteraction | ModalSubmitInteraction, id32: string): Promise<RequestRow | null> {
  const req = await getRequest(expandUuid(id32))
  if (!req) await i.reply({ content: 'This request no longer exists.', flags: MessageFlags.Ephemeral })
  return req
}

function cardPayload(req: RequestRow) {
  return { embeds: [requestEmbed(req)], components: reviewComponents(req) }
}

async function conflictRefresh(i: ButtonInteraction | ModalSubmitInteraction, requestId: string): Promise<void> {
  const fresh = await getRequest(requestId)
  if (fresh) await updateReviewCard(i.client, fresh)
  const note =
    fresh?.status === 'published'
      ? 'Already published — someone beat you to it. ✅'
      : `Someone else acted on this first — it is now **${fresh?.status.replace('_', ' ')}**.`
  await i.followUp({ content: note, flags: MessageFlags.Ephemeral }).catch(() => {})
}

function reasonModal(action: 'rj' | 'rc', req: RequestRow): ModalBuilder {
  const title = action === 'rj' ? `Reject ${displayId(req)}` : `Request changes — ${displayId(req)}`
  return new ModalBuilder()
    .setCustomId(encodeId('md', action, compactUuid(req.id)))
    .setTitle(title.slice(0, 45))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('reason')
          .setLabel(action === 'rj' ? 'Why is this rejected?' : 'What needs to change?')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMaxLength(500),
      ),
    )
}

export const reviewComponentsRegistry: ComponentRegistry = {
  /** Claim for review. args: [req32] */
  'rq:cl': {
    minTier: 'reviewer',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      try {
        const updated = await setStatus(req.id, 'pending', 'under_review', { reviewer_discord_id: button.user.id } as Partial<RequestRow>)
        await audit('request.claim', { actor: button.user.id, requestId: req.id })
        await button.update(cardPayload(updated))
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await button.deferUpdate().catch(() => {})
          await conflictRefresh(button, req.id)
        } else throw err
      }
    },
  },

  /** Unclaim. args: [req32] */
  'rq:uc': {
    minTier: 'reviewer',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      try {
        const updated = await setStatus(req.id, 'under_review', 'pending', { reviewer_discord_id: null } as Partial<RequestRow>)
        await audit('request.unclaim', { actor: button.user.id, requestId: req.id })
        await button.update(cardPayload(updated))
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await button.deferUpdate().catch(() => {})
          await conflictRefresh(button, req.id)
        } else throw err
      }
    },
  },

  /** Approve (and auto-publish when configured). args: [req32] */
  'rq:ap': {
    minTier: 'reviewer',
    async run(i, args, ctx) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (req.status !== 'pending' && req.status !== 'under_review') {
        await button.deferUpdate().catch(() => {})
        await conflictRefresh(button, req.id)
        return
      }
      await button.deferUpdate() // publishing can take seconds; ack within 3s
      try {
        const config = await getConfig()
        const outcome = await approveRequest(button.client, req, button.user.id, config.settings.auto_publish)
        await button.followUp({ content: outcome.message, flags: MessageFlags.Ephemeral })
        ctx.log.info({ request: req.id, status: outcome.request.status }, 'approve')
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await conflictRefresh(button, req.id)
          return
        }
        throw err
      }
    },
  },

  /** Publish an approved request / retry a failed one. args: [req32] */
  'rq:pb': {
    minTier: 'reviewer',
    async run(i, args, ctx) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (req.status === 'failed' && !hasTier(ctx.tier, 'admin')) {
        await button.reply({ content: '🔒 Retrying a failed publish needs the admin tier.', flags: MessageFlags.Ephemeral })
        return
      }
      if (req.status !== 'approved' && req.status !== 'failed') {
        await button.deferUpdate().catch(() => {})
        await conflictRefresh(button, req.id)
        return
      }
      await button.deferUpdate()
      await audit(req.status === 'failed' ? 'publish.retry' : 'publish.manual', { actor: button.user.id, requestId: req.id })
      const outcome = await publishNow(button.client, req, button.user.id)
      await button.followUp({ content: outcome.message, flags: MessageFlags.Ephemeral })
      ctx.log.info({ request: req.id, status: outcome.request.status }, 'publish')
    },
  },

  /** Reject: ask for the reason. args: [req32] */
  'rq:rj': {
    minTier: 'reviewer',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (!['pending', 'under_review', 'failed'].includes(req.status)) {
        await button.deferUpdate().catch(() => {})
        await conflictRefresh(button, req.id)
        return
      }
      await button.showModal(reasonModal('rj', req))
    },
  },

  /** Request changes: ask for the note. args: [req32] */
  'rq:rc': {
    minTier: 'reviewer',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (!['pending', 'under_review'].includes(req.status)) {
        await button.deferUpdate().catch(() => {})
        await conflictRefresh(button, req.id)
        return
      }
      await button.showModal(reasonModal('rc', req))
    },
  },

  /** Details: full request + revision history, ephemeral. args: [req32] */
  'rq:dt': {
    minTier: 'member',
    async run(i, args, ctx) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (req.requester_discord_id !== button.user.id && !hasTier(ctx.tier, 'reviewer')) {
        await button.reply({ content: 'Only the requester and reviewers can see the details.', flags: MessageFlags.Ephemeral })
        return
      }
      const revisions = await listRevisions(req.id)
      const embed = requestEmbed(req, { full: true })
      if (revisions.length) {
        embed.addFields({
          name: 'History',
          value: revisions
            .map((r) => `rev ${r.revision} — superseded ${new Date(r.created_at).toLocaleString('en-CA')}${r.change_note ? ` ("${r.change_note.slice(0, 80)}")` : ''}`)
            .join('\n')
            .slice(0, 1024),
        })
      }
      await button.reply({ embeds: [embed], flags: MessageFlags.Ephemeral })
    },
  },

  /** Resubmit after changes requested (works in DMs). args: [req32] */
  'rq:rs': {
    minTier: 'submitter',
    async run(i, args) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (req.requester_discord_id !== button.user.id) {
        await button.reply({ content: 'Only the requester can resubmit.', flags: MessageFlags.Ephemeral })
        return
      }
      if (req.status !== 'changes_requested') {
        await button.reply({ content: `This request is ${req.status.replace('_', ' ')} — nothing to resubmit.`, flags: MessageFlags.Ephemeral })
        return
      }
      await button.showModal(modalPage0ForResubmit(req))
    },
  },

  /** Cancel (requester on their own; admins on anything cancellable). args: [req32] */
  'rq:cx': {
    minTier: 'member',
    async run(i, args, ctx) {
      const button = i as ButtonInteraction
      const req = await loadRequest(button, args[0])
      if (!req) return
      if (req.requester_discord_id !== button.user.id && !hasTier(ctx.tier, 'admin')) {
        await button.reply({ content: 'Only the requester (or an admin) can cancel this.', flags: MessageFlags.Ephemeral })
        return
      }
      const cancellable: Status[] = ['draft', 'pending', 'changes_requested']
      if (!cancellable.includes(req.status)) {
        await button.reply({ content: `This request is ${req.status.replace('_', ' ')} — it can't be cancelled now.`, flags: MessageFlags.Ephemeral })
        return
      }
      try {
        const updated = await setStatus(req.id, req.status, 'cancelled')
        await runStagingCleanup(updated)
        await audit('request.cancel', { actor: button.user.id, requestId: req.id })
        await updateReviewCard(button.client, updated)
        await button.update({
          embeds: [noteEmbed(`${displayId(updated)} cancelled`, VOICE.cancelled(displayId(updated)), 'cancelled')],
          components: [],
        })
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await button.deferUpdate().catch(() => {})
          await conflictRefresh(button, req.id)
        } else throw err
      }
    },
  },

  /** Reject reason submitted. args: [req32] */
  'md:rj': {
    minTier: 'reviewer',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadRequest(modal, args[0])
      if (!req) return
      const reason = modal.fields.getTextInputValue('reason').trim()
      if (!['pending', 'under_review', 'failed'].includes(req.status)) {
        await modal.reply({ content: `This request is already ${req.status.replace('_', ' ')}.`, flags: MessageFlags.Ephemeral })
        return
      }
      // Cleanup + notify can take a moment; ack first.
      if (modal.isFromMessage()) await modal.deferUpdate()
      else await modal.deferReply({ flags: MessageFlags.Ephemeral })
      try {
        const outcome = await rejectRequest(modal.client, req, modal.user.id, reason)
        if (!modal.isFromMessage()) await modal.editReply({ content: outcome.message })
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await conflictRefresh(modal, req.id)
        } else throw err
      }
    },
  },

  /** Change-request note submitted. args: [req32] */
  'md:rc': {
    minTier: 'reviewer',
    async run(i, args) {
      const modal = i as ModalSubmitInteraction
      const req = await loadRequest(modal, args[0])
      if (!req) return
      const note = modal.fields.getTextInputValue('reason').trim()
      if (!['pending', 'under_review'].includes(req.status)) {
        await modal.reply({ content: `This request is already ${req.status.replace('_', ' ')}.`, flags: MessageFlags.Ephemeral })
        return
      }
      try {
        const updated = await setStatus(req.id, req.status, 'changes_requested', {
          review_note: note,
          reviewer_discord_id: modal.user.id,
        } as Partial<RequestRow>)
        await audit('request.changes', { actor: modal.user.id, requestId: req.id, details: { note } })
        if (modal.isFromMessage()) await modal.update(cardPayload(updated))
        else await updateReviewCard(modal.client, updated)
        const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(encodeId('rq', 'rs', compactUuid(updated.id)))
            .setLabel('Resubmit with fixes')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(encodeId('rq', 'cx', compactUuid(updated.id)))
            .setLabel('Cancel request')
            .setStyle(ButtonStyle.Secondary),
        )
        await notifyRequester(
          modal.client,
          updated,
          noteEmbed('Changes requested', VOICE.changes(displayId(updated), note), 'changes_requested'),
          [row],
        )
      } catch (err) {
        if (err instanceof StatusConflictError) {
          await modal.deferUpdate().catch(() => {})
          await conflictRefresh(modal, req.id)
        } else throw err
      }
    },
  },
}
