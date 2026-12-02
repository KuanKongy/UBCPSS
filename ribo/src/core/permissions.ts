import { env } from '../env.js'
import type { Tier } from '../types.js'
import { TIERS } from '../types.js'
import type { RolesConfig } from './config.js'

const rank = (t: Tier) => TIERS.indexOf(t)

export function hasTier(actual: Tier, required: Tier): boolean {
  return rank(actual) >= rank(required)
}

/**
 * A user's tier = highest tier any of their Discord roles maps to.
 * Everyone in the guild is at least 'member'. The env superadmin works
 * before any roles are configured (first-run bootstrap).
 */
export function resolveTier(userId: string, roleIds: readonly string[], roles: RolesConfig): Tier {
  if (env.RIBO_SUPERADMIN_DISCORD_ID && userId === env.RIBO_SUPERADMIN_DISCORD_ID) return 'superadmin'
  let best: Tier = 'member'
  for (const tier of TIERS) {
    if (tier === 'member') continue
    const mapped = roles[tier] ?? []
    if (mapped.some((r) => roleIds.includes(r)) && rank(tier) > rank(best)) best = tier
  }
  return best
}

export class PermissionError extends Error {
  constructor(required: Tier) {
    super(`This needs the ${required} tier.`)
    this.name = 'PermissionError'
  }
}

export function requireTier(actual: Tier, required: Tier): void {
  if (!hasTier(actual, required)) throw new PermissionError(required)
}
