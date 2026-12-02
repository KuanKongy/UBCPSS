import type { Status } from '../types.js'

/**
 * The request lifecycle as data. Publishing's approved/failed -> published
 * transition is additionally re-checked inside the ribo_publish_request RPC,
 * because that is the one transition that must survive races.
 */
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  draft: ['pending', 'cancelled'],
  pending: ['under_review', 'approved', 'rejected', 'changes_requested', 'cancelled'],
  under_review: ['approved', 'rejected', 'changes_requested', 'pending'],
  changes_requested: ['pending', 'cancelled'],
  approved: ['published', 'failed'],
  failed: ['published', 'rejected'],
  published: [],
  rejected: [],
  cancelled: [],
}

export function canTransition(from: Status, to: Status): boolean {
  return (TRANSITIONS[from] ?? []).includes(to)
}

export function assertTransition(from: Status, to: Status): void {
  if (!canTransition(from, to)) {
    throw new Error(`invalid status transition ${from} -> ${to}`)
  }
}

export const TERMINAL_STATUSES: readonly Status[] = ['published', 'rejected', 'cancelled']
export const OPEN_STATUSES: readonly Status[] = ['pending', 'under_review', 'changes_requested', 'approved', 'failed']
/** Awaiting an admin's attention (the daily digest + review queue). */
export const NEEDS_ADMIN_STATUSES: readonly Status[] = ['pending', 'under_review', 'failed']
