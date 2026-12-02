import { db, must } from '../supabase/client.js'
import { logger } from '../logger.js'
import type { Tier } from '../types.js'

export type RolesConfig = Record<Tier, string[]>

export interface SettingsConfig {
  auto_publish: boolean
  max_photos: number
  max_upload_mb: number
  max_open_requests_per_user: number
  batch_max_items: number
}

export interface DigestConfig {
  enabled: boolean
  hour: number
  timezone: string
  last_sent: string | null
}

export interface BotConfig {
  review_channel_id: string | null
  notify_channel_id: string | null
  roles: RolesConfig
  settings: SettingsConfig
  digest: DigestConfig
}

export const DEFAULT_ROLES: RolesConfig = { member: [], submitter: [], reviewer: [], admin: [], superadmin: [] }

export const DEFAULT_SETTINGS: SettingsConfig = {
  auto_publish: true,
  max_photos: 10,
  max_upload_mb: 20,
  max_open_requests_per_user: 5,
  batch_max_items: 15,
}

export const DEFAULT_DIGEST: DigestConfig = {
  enabled: true,
  hour: 9,
  timezone: 'America/Vancouver',
  last_sent: null,
}

const TTL_MS = 60_000
let cache: { at: number; config: BotConfig } | null = null

function materialize(rows: Array<{ key: string; value: unknown }>): BotConfig {
  const map = new Map(rows.map((r) => [r.key, r.value]))
  const str = (k: string) => {
    const v = map.get(k)
    return typeof v === 'string' && v.length > 0 ? v : null
  }
  return {
    review_channel_id: str('review_channel_id'),
    notify_channel_id: str('notify_channel_id'),
    roles: { ...DEFAULT_ROLES, ...((map.get('roles') as Partial<RolesConfig>) ?? {}) },
    settings: { ...DEFAULT_SETTINGS, ...((map.get('settings') as Partial<SettingsConfig>) ?? {}) },
    digest: { ...DEFAULT_DIGEST, ...((map.get('digest') as Partial<DigestConfig>) ?? {}) },
  }
}

export async function getConfig(force = false): Promise<BotConfig> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.config
  const rows = must(await db.from('ribo_config').select('key,value'), 'read ribo_config')
  const config = materialize(rows as Array<{ key: string; value: unknown }>)
  cache = { at: Date.now(), config }
  return config
}

export async function setConfigValue(key: string, value: unknown): Promise<void> {
  const { error } = await db.from('ribo_config').upsert({ key, value }, { onConflict: 'key' })
  if (error) throw new Error(`write ribo_config.${key}: ${error.message}`)
  cache = null
  logger.info({ key }, 'config updated')
}

/** Test hook. */
export function _resetConfigCache() {
  cache = null
}
