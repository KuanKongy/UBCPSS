import { beforeAll, describe, expect, it } from 'vitest'

process.env.DISCORD_TOKEN ??= 't'
process.env.DISCORD_APP_ID ??= 'a'
process.env.DISCORD_GUILD_ID ??= 'g'
process.env.SUPABASE_URL ??= 'https://example.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'k'
process.env.RIBO_SUPERADMIN_DISCORD_ID = 'the-boss'

const { PermissionError, hasTier, requireTier, resolveTier } = await import('../../src/core/permissions.js')
const { DEFAULT_ROLES } = await import('../../src/core/config.js')

const roles = {
  ...DEFAULT_ROLES,
  submitter: ['r-submit'],
  reviewer: ['r-review'],
  admin: ['r-admin'],
  superadmin: ['r-super'],
}

describe('permissions', () => {
  beforeAll(() => {
    // env parsed above via dynamic import
  })

  it('tier ordering is inclusive upward', () => {
    expect(hasTier('admin', 'reviewer')).toBe(true)
    expect(hasTier('reviewer', 'admin')).toBe(false)
    expect(hasTier('member', 'member')).toBe(true)
  })

  it('resolves the highest matching tier from roles', () => {
    expect(resolveTier('u1', [], roles)).toBe('member')
    expect(resolveTier('u1', ['r-submit'], roles)).toBe('submitter')
    expect(resolveTier('u1', ['r-submit', 'r-admin'], roles)).toBe('admin')
    expect(resolveTier('u1', ['r-super', 'r-submit'], roles)).toBe('superadmin')
    expect(resolveTier('u1', ['unrelated'], roles)).toBe('member')
  })

  it('env superadmin bootstraps before any roles exist', () => {
    expect(resolveTier('the-boss', [], DEFAULT_ROLES)).toBe('superadmin')
    expect(resolveTier('someone-else', [], DEFAULT_ROLES)).toBe('member')
  })

  it('requireTier throws PermissionError', () => {
    expect(() => requireTier('member', 'reviewer')).toThrow(PermissionError)
    expect(() => requireTier('reviewer', 'reviewer')).not.toThrow()
  })
})
