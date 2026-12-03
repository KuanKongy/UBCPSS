import { describe, expect, it } from 'vitest'
import {
  ANY_CODE,
  CONTENT_CODES,
  STATUS_CODES,
  compactUuid,
  contentFromCode,
  decodeId,
  encodeId,
  expandUuid,
  statusFromCode,
} from '../../src/discord/customId.js'

describe('customId codec', () => {
  it('round-trips ns/action/args', () => {
    const id = encodeId('rq', 'ap', 'abc', 42)
    expect(decodeId(id)).toEqual({ ns: 'rq', action: 'ap', args: ['abc', '42'] })
  })

  it('rejects foreign or malformed ids', () => {
    expect(decodeId('2:rq:ap:x')).toBeNull()
    expect(decodeId('noversion')).toBeNull()
    expect(decodeId('1:rq')).toBeNull()
  })

  it('stays within the 100-char Discord limit for the worst realistic case', () => {
    const uuid = compactUuid('123e4567-e89b-12d3-a456-426614174000')
    const id = encodeId('pg', 'ad', 'cr', 'ga', 9999, uuid)
    expect(id.length).toBeLessThanOrEqual(100)
  })

  it('throws past 100 chars', () => {
    expect(() => encodeId('rq', 'ap', 'x'.repeat(120))).toThrow(/too long/)
  })

  it('compacts and expands uuids', () => {
    const uuid = '123e4567-e89b-12d3-a456-426614174000'
    expect(expandUuid(compactUuid(uuid))).toBe(uuid)
    expect(() => compactUuid('nope')).toThrow()
  })

  it('status and content codes are unique and reversible', () => {
    const sVals = Object.values(STATUS_CODES)
    expect(new Set(sVals).size).toBe(sVals.length)
    const cVals = Object.values(CONTENT_CODES)
    expect(new Set(cVals).size).toBe(cVals.length)
    expect(statusFromCode(STATUS_CODES.pending)).toBe('pending')
    expect(statusFromCode(ANY_CODE)).toBeNull()
    expect(contentFromCode(CONTENT_CODES.events)).toBe('events')
    expect(contentFromCode('zz')).toBeNull()
  })
})
