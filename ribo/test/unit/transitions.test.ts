import { describe, expect, it } from 'vitest'
import { TRANSITIONS, assertTransition, canTransition } from '../../src/core/transitions.js'
import { STATUSES } from '../../src/types.js'

describe('status transitions', () => {
  it('covers every status', () => {
    for (const s of STATUSES) expect(TRANSITIONS[s]).toBeDefined()
  })

  it('allows the documented lifecycle', () => {
    expect(canTransition('draft', 'pending')).toBe(true)
    expect(canTransition('pending', 'under_review')).toBe(true)
    expect(canTransition('under_review', 'approved')).toBe(true)
    expect(canTransition('approved', 'published')).toBe(true)
    expect(canTransition('approved', 'failed')).toBe(true)
    expect(canTransition('failed', 'published')).toBe(true)
    expect(canTransition('changes_requested', 'pending')).toBe(true)
    expect(canTransition('under_review', 'pending')).toBe(true) // unclaim
  })

  it('blocks invalid moves', () => {
    expect(canTransition('published', 'pending')).toBe(false)
    expect(canTransition('rejected', 'approved')).toBe(false)
    expect(canTransition('cancelled', 'pending')).toBe(false)
    expect(canTransition('draft', 'approved')).toBe(false)
    expect(canTransition('pending', 'published')).toBe(false) // must go through approved
    expect(() => assertTransition('published', 'draft')).toThrow(/invalid status transition/)
  })

  it('terminal statuses go nowhere', () => {
    for (const s of ['published', 'rejected', 'cancelled'] as const) {
      expect(TRANSITIONS[s]).toHaveLength(0)
    }
  })
})
