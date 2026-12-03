import type { Client } from 'discord.js'
import { audit } from '../core/audit.js'
import { publishRequest, runStagingCleanup } from '../core/publish/service.js'
import { setStatus } from '../core/requests.js'
import type { RequestRow } from '../types.js'
import { VOICE, displayId, noteEmbed } from './embeds.js'
import { notifyRequester } from './notify.js'
import { updateReviewCard } from './review.js'

export interface ActionOutcome {
  /** Ephemeral confirmation for whoever clicked/typed. */
  message: string
  request: RequestRow
}

/** Shared by the Approve button and /admin-approve. Throws StatusConflictError on races. */
export async function approveRequest(
  client: Client,
  req: RequestRow,
  actorId: string,
  autoPublish: boolean,
): Promise<ActionOutcome> {
  const approved = await setStatus(req.id, req.status, 'approved', {
    reviewer_discord_id: actorId,
  } as Partial<RequestRow>)
  await audit('request.approve', { actor: actorId, requestId: req.id })
  if (autoPublish) return publishNow(client, approved, actorId)
  await updateReviewCard(client, approved)
  await notifyRequester(client, approved, noteEmbed('Approved', VOICE.approved(displayId(approved)), 'approved'))
  return {
    message: 'Approved. Auto-publish is off — press **Publish** on the card to apply it.',
    request: approved,
  }
}

/** Publish an approved request, or retry a failed one. Never throws for publish errors. */
export async function publishNow(client: Client, req: RequestRow, actorId: string): Promise<ActionOutcome> {
  const result = await publishRequest(req, actorId)
  await updateReviewCard(client, result.request)
  if (result.ok) {
    await notifyRequester(
      client,
      result.request,
      noteEmbed('Published 🎉', VOICE.published(displayId(result.request)), 'published'),
    )
    return { message: `✅ ${displayId(result.request)} published — live on the next page load.`, request: result.request }
  }
  await notifyRequester(client, result.request, noteEmbed('Publishing hiccup', VOICE.failed(displayId(result.request)), 'failed'))
  return {
    message: `⚠️ ${displayId(result.request)} publishing failed:\n\`${result.error?.slice(0, 300)}\`\nAn admin can retry with the **Retry publish** button or /admin-approve.`,
    request: result.request,
  }
}

/** Shared by the Reject modal and /admin-reject. Throws StatusConflictError on races. */
export async function rejectRequest(
  client: Client,
  req: RequestRow,
  actorId: string,
  reason: string,
): Promise<ActionOutcome> {
  const rejected = await setStatus(req.id, req.status, 'rejected', {
    review_note: reason,
    reviewer_discord_id: actorId,
  } as Partial<RequestRow>)
  await runStagingCleanup(rejected)
  await audit('request.reject', { actor: actorId, requestId: req.id, details: { reason } })
  await updateReviewCard(client, rejected)
  await notifyRequester(client, rejected, noteEmbed('Not approved', VOICE.rejected(displayId(rejected), reason), 'rejected'))
  return { message: `${displayId(rejected)} rejected — the requester has been told why.`, request: rejected }
}
