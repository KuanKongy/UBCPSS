import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Client } from 'discord.js'

const state = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  setCalls: [] as Array<[string, unknown]>,
  queue: [] as unknown[],
  sent: [] as unknown[],
}))

vi.mock('../../src/core/config.js', () => ({
  getConfig: async () => state.config,
  setConfigValue: async (key: string, value: unknown) => {
    state.setCalls.push([key, value])
  },
}))

vi.mock('../../src/core/requests.js', () => ({
  listRequests: async () => ({ rows: state.queue, total: state.queue.length }),
}))

const { digestTick, nowIn } = await import('../../src/core/digest.js')

const fakeClient = {
  channels: {
    fetch: async () => ({
      isSendable: () => true,
      send: async (msg: unknown) => {
        state.sent.push(msg)
      },
    }),
  },
} as unknown as Client

const request = {
  seq: 7,
  kind: 'create',
  content_type: 'faq_items',
  status: 'pending',
  requester_discord_id: 'u1',
  created_at: new Date(Date.now() - 26 * 3_600_000).toISOString(),
  payload: {},
  revision: 1,
}

function baseConfig(over: Record<string, unknown> = {}) {
  const { hour } = nowIn('America/Vancouver')
  return {
    review_channel_id: 'chan-1',
    notify_channel_id: null,
    roles: { member: [], submitter: [], reviewer: ['role-r'], admin: ['role-a'], superadmin: [] },
    settings: {},
    digest: { enabled: true, hour, timezone: 'America/Vancouver', last_sent: null, ...over },
  }
}

beforeEach(() => {
  state.setCalls = []
  state.queue = []
  state.sent = []
})

describe('nowIn', () => {
  it('returns a local date and hour for an IANA timezone', () => {
    const { date, hour } = nowIn('America/Vancouver')
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(hour).toBeGreaterThanOrEqual(0)
    expect(hour).toBeLessThan(24)
  })
})

describe('digestTick', () => {
  it('posts a summary with role mentions and marks today as sent', async () => {
    state.config = baseConfig()
    state.queue = [request]
    await digestTick(fakeClient)
    expect(state.sent).toHaveLength(1)
    const msg = state.sent[0] as { content?: string }
    expect(msg.content).toContain('<@&role-r>')
    expect(msg.content).toContain('<@&role-a>')
    expect(state.setCalls).toHaveLength(1)
    expect((state.setCalls[0][1] as { last_sent: string }).last_sent).toBe(nowIn('America/Vancouver').date)
  })

  it('stays silent on an empty queue but still marks the day', async () => {
    state.config = baseConfig()
    await digestTick(fakeClient)
    expect(state.sent).toHaveLength(0)
    expect(state.setCalls).toHaveLength(1)
  })

  it('never double-posts the same day', async () => {
    state.config = baseConfig({ last_sent: nowIn('America/Vancouver').date })
    state.queue = [request]
    await digestTick(fakeClient)
    expect(state.sent).toHaveLength(0)
    expect(state.setCalls).toHaveLength(0)
  })

  it('does nothing before the configured hour or when disabled', async () => {
    const { hour } = nowIn('America/Vancouver')
    state.queue = [request]
    state.config = baseConfig({ hour: hour + 1 > 23 ? 23.5 : hour + 1 })
    await digestTick(fakeClient)
    state.config = baseConfig({ enabled: false })
    await digestTick(fakeClient)
    expect(state.sent).toHaveLength(0)
    expect(state.setCalls).toHaveLength(0)
  })
})
