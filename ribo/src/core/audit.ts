import { db } from '../supabase/client.js'
import { logger } from '../logger.js'

/**
 * Append one audit event. Best-effort by design: an audit outage must not
 * take user flows down, so failures are logged loudly instead of thrown.
 * (The publish RPC writes its own 'publish.ok' row inside the transaction.)
 */
export async function audit(
  action: string,
  opts: {
    actor?: string | null
    requestId?: string | null
    details?: Record<string, unknown>
  } = {},
): Promise<void> {
  const { error } = await db.from('ribo_audit_log').insert({
    action,
    actor_discord_id: opts.actor ?? null,
    request_id: opts.requestId ?? null,
    details: opts.details ?? {},
  })
  if (error) logger.error({ action, error: error.message }, 'audit write failed')
}
