import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { TERMINAL_STATUSES } from '../../../core/transitions.js'
import { db } from '../../../supabase/client.js'
import { removeObjects, type Bucket } from '../../../supabase/storage.js'
import type { CommandModule } from '../../router.js'

/**
 * Consistency sweep: things that can only drift through crashes or manual
 * dashboard edits. Reports everything; the only thing it fixes itself is
 * orphaned staging files (always safe to delete).
 */
export const adminSync: CommandModule = {
  data: new SlashCommandBuilder().setName('admin-sync').setDescription('Consistency check: current event, stuck requests, orphaned uploads'),
  minTier: 'admin',
  async run(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    const findings: string[] = []

    // 1. events_one_current sanity
    const current = await db.from('events').select('id,name').eq('is_current', true)
    if (current.error) findings.push(`⚠️ could not check events: ${current.error.message}`)
    else if ((current.data ?? []).length > 1) {
      findings.push(`❗ ${current.data!.length} events are marked current — fix in the dashboard`)
    } else if ((current.data ?? []).length === 0) {
      findings.push('ℹ️ no current event is set (the site shows no banner)')
    }

    // 2. requests stuck in approved (auto-publish should have finished them)
    const stuck = await db.from('ribo_requests').select('seq').eq('status', 'approved')
    if (!stuck.error && (stuck.data ?? []).length > 0) {
      findings.push(
        `ℹ️ approved but not published: ${stuck.data!.map((r) => `#R-${String(r.seq).padStart(4, '0')}`).join(', ')} — publish from their cards or /admin-approve`,
      )
    }

    // 3. orphaned staging: staged uploads whose request is finished
    const staged = await db.from('ribo_uploads').select('id,bucket,path,request_id').eq('staged', true)
    let sweptFiles = 0
    if (!staged.error && (staged.data ?? []).length > 0) {
      const reqIds = [...new Set(staged.data!.map((u) => u.request_id).filter(Boolean))] as string[]
      const reqs = reqIds.length
        ? await db.from('ribo_requests').select('id,status').in('id', reqIds)
        : { data: [], error: null }
      const terminal = new Set(
        (reqs.data ?? []).filter((r) => (TERMINAL_STATUSES as readonly string[]).includes(r.status)).map((r) => r.id),
      )
      const orphans = staged.data!.filter((u) => !u.request_id || terminal.has(u.request_id))
      const byBucket = new Map<Bucket, string[]>()
      for (const o of orphans) {
        const list = byBucket.get(o.bucket as Bucket) ?? []
        list.push(o.path)
        byBucket.set(o.bucket as Bucket, list)
      }
      for (const [bucket, paths] of byBucket) {
        await removeObjects(bucket, paths)
        sweptFiles += paths.length
      }
      if (orphans.length) {
        await db.from('ribo_uploads').delete().in('id', orphans.map((o) => o.id))
        findings.push(`🧹 swept ${sweptFiles} orphaned staging files`)
      }
    }

    // 4. published requests missing their row pointer (non-batch)
    const noRow = await db
      .from('ribo_requests')
      .select('seq')
      .eq('status', 'published')
      .is('published_row_id', null)
      .neq('kind', 'batch')
      .neq('kind', 'delete')
    if (!noRow.error && (noRow.data ?? []).length > 0) {
      findings.push(
        `ℹ️ published without a recorded row id: ${noRow.data!.map((r) => `#R-${String(r.seq).padStart(4, '0')}`).join(', ')}`,
      )
    }

    const embed = new EmbedBuilder()
      .setTitle('🔬 Sync check')
      .setColor(findings.some((f) => f.startsWith('❗')) ? 0xda373c : 0x23a559)
      .setDescription(findings.length ? findings.join('\n') : '✅ Everything lines up.')
    await i.editReply({ embeds: [embed] })
  },
}
