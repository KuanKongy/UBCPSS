import type { AutocompleteInteraction } from 'discord.js'
import { db } from '../supabase/client.js'
import { schemaFor } from '../core/validation/index.js'
import type { ContentTable } from '../types.js'

/**
 * Live "choose an existing entry" autocomplete: users pick what is actually
 * on the site, never type ids. Discord shows at most 25 choices.
 */
export async function autocompleteEntries(i: AutocompleteInteraction, table: ContentTable): Promise<void> {
  const schema = schemaFor(table)
  const { data, error } = await db.from(table).select('*').order('sort_order', { ascending: true }).limit(100)
  if (error) {
    await i.respond([]).catch(() => {})
    return
  }
  const focused = String(i.options.getFocused() ?? '').toLowerCase()
  const choices = (data ?? [])
    .map((row) => ({ name: schema.rowLabel(row as Record<string, unknown>).slice(0, 100), value: String((row as { id: unknown }).id) }))
    .filter((c) => !focused || c.name.toLowerCase().includes(focused))
    .slice(0, 25)
  await i.respond(choices).catch(() => {})
}

export async function fetchRow(table: ContentTable, id: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db.from(table).select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`load ${table} row: ${error.message}`)
  return (data as Record<string, unknown>) ?? null
}

/** The columns worth diffing/prefilling, snapshotted into payload.current. */
export function snapshotOf(table: ContentTable, row: Record<string, unknown>): Record<string, unknown> {
  const schema = schemaFor(table)
  const out: Record<string, unknown> = {}
  for (const col of schema.columns) out[col] = row[col] ?? null
  return out
}
