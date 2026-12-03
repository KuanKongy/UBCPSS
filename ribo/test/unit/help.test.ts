import { describe, expect, it } from 'vitest'
import { GUIDES } from '../../src/discord/commands/help.js'
import { commands } from '../../src/discord/commands/index.js'

describe('/help command guides', () => {
  it('covers every registered command', () => {
    for (const cmd of commands) {
      expect(GUIDES[cmd.data.name], `missing guide for /${cmd.data.name}`).toBeDefined()
    }
  })

  it('names only real commands, at the right tier', () => {
    const byName = new Map(commands.map((c) => [c.data.name, c]))
    for (const [name, guide] of Object.entries(GUIDES)) {
      const cmd = byName.get(name)
      expect(cmd, `guide for unknown command /${name}`).toBeDefined()
      expect(guide.tier, `tier mismatch for /${name}`).toBe(cmd!.minTier)
    }
  })
})
