import { randomUUID } from 'node:crypto'

/**
 * Just enough of the supabase-js query surface for Ribo's services, backed
 * by in-memory tables, plus a JS mirror of the ribo_publish_request RPC so
 * integration tests can assert exactly what each approved request writes.
 */

type Row = Record<string, unknown>
type Result = { data: unknown; error: { message: string } | null; count?: number }

export class FakeDb {
  tables = new Map<string, Row[]>()
  private seq = 0
  rpcHandler: (name: string, args: Record<string, unknown>) => Result = (name, args) =>
    executePublishRpc(this, args)

  table(name: string): Row[] {
    if (!this.tables.has(name)) this.tables.set(name, [])
    return this.tables.get(name)!
  }

  nextSeq(): number {
    return ++this.seq
  }

  from(table: string): FakeQuery {
    return new FakeQuery(this, table)
  }

  rpc(name: string, args: Record<string, unknown>): Promise<Result> {
    return Promise.resolve(this.rpcHandler(name, args))
  }

  /** Not the real storage API — publish tests don't exercise it. */
  storage = {
    from: () => {
      throw new Error('fake storage not implemented — register a finalizer stub instead')
    },
  }
}

class FakeQuery implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
  private payload: Row | Row[] | null = null
  private filters: Array<(r: Row) => boolean> = []
  private orderBy: { col: string; asc: boolean } | null = null
  private rangeArg: [number, number] | null = null
  private limitArg: number | null = null
  private mode: 'many' | 'single' | 'maybe' = 'many'
  private wantCount = false
  private headOnly = false
  private onConflict: string[] | null = null

  constructor(
    private db: FakeDb,
    private tableName: string,
  ) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.count) this.wantCount = true
    if (opts?.head) this.headOnly = true
    return this
  }
  insert(p: Row | Row[]) {
    this.op = 'insert'
    this.payload = p
    return this
  }
  update(p: Row) {
    this.op = 'update'
    this.payload = p
    return this
  }
  upsert(p: Row, opts?: { onConflict?: string }) {
    this.op = 'upsert'
    this.payload = p
    this.onConflict = opts?.onConflict?.split(',').map((s) => s.trim()) ?? null
    return this
  }
  delete() {
    this.op = 'delete'
    return this
  }
  eq(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value)
    return this
  }
  neq(col: string, value: unknown) {
    this.filters.push((r) => r[col] !== value)
    return this
  }
  is(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value)
    return this
  }
  in(col: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[col]))
    return this
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, asc: opts?.ascending ?? true }
    return this
  }
  range(from: number, to: number) {
    this.rangeArg = [from, to]
    return this
  }
  limit(n: number) {
    this.limitArg = n
    return this
  }
  single() {
    this.mode = 'single'
    return this
  }
  maybeSingle() {
    this.mode = 'maybe'
    return this
  }

  then<T1 = Result, T2 = never>(
    onfulfilled?: ((value: Result) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.exec()).then(onfulfilled, onrejected)
  }

  private matched(): Row[] {
    return this.db.table(this.tableName).filter((r) => this.filters.every((f) => f(r)))
  }

  private finish(rows: Row[]): Result {
    let out = [...rows]
    if (this.orderBy) {
      const { col, asc } = this.orderBy
      out.sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : 1) * (asc ? 1 : -1))
    }
    const count = out.length
    if (this.rangeArg) out = out.slice(this.rangeArg[0], this.rangeArg[1] + 1)
    if (this.limitArg !== null) out = out.slice(0, this.limitArg)
    if (this.headOnly) return { data: null, error: null, count }
    if (this.mode === 'single') {
      if (out.length !== 1) return { data: null, error: { message: `expected 1 row, got ${out.length}` } }
      return { data: out[0], error: null, count }
    }
    if (this.mode === 'maybe') {
      if (out.length > 1) return { data: null, error: { message: `expected at most 1 row, got ${out.length}` } }
      return { data: out[0] ?? null, error: null, count }
    }
    return { data: out, error: null, count: this.wantCount ? count : undefined }
  }

  private exec(): Result {
    const table = this.db.table(this.tableName)
    const now = new Date().toISOString()
    switch (this.op) {
      case 'insert': {
        const items = Array.isArray(this.payload) ? this.payload : [this.payload!]
        const inserted = items.map((p) => {
          const row: Row = { id: randomUUID(), created_at: now, updated_at: now, ...p }
          if (this.tableName === 'ribo_requests') {
            row.seq ??= this.db.nextSeq()
            row.revision ??= 1
            row.target_id ??= null
            row.review_channel_id ??= null
            row.review_message_id ??= null
            row.reviewer_discord_id ??= null
            row.review_note ??= null
            row.published_row_id ??= null
            row.publish_error ??= null
          }
          table.push(row)
          return row
        })
        return this.finish(inserted)
      }
      case 'upsert': {
        const p = this.payload as Row
        const keys = this.onConflict ?? ['id']
        const existing = table.find((r) => keys.every((k) => r[k] === p[k]))
        if (existing) {
          Object.assign(existing, p, { updated_at: now })
          return this.finish([existing])
        }
        table.push({ id: randomUUID(), created_at: now, updated_at: now, ...p })
        return this.finish([table[table.length - 1]])
      }
      case 'update': {
        const rows = this.matched()
        for (const r of rows) Object.assign(r, this.payload, { updated_at: now })
        return this.finish(rows)
      }
      case 'delete': {
        const rows = this.matched()
        this.db.tables.set(
          this.tableName,
          table.filter((r) => !rows.includes(r)),
        )
        return this.finish(rows)
      }
      default:
        return this.finish(this.matched())
    }
  }
}

/* ------------------------------------------------------------------ RPC mirror */

interface WriteOp {
  op: string
  table: string
  row?: Row
  id?: string
  sort?: string
  capture?: string
  album_ref?: string
  position?: number
  scope?: { column: string; value: string }
}

/**
 * Mirrors ribo_publish_request semantics: row lock (n/a single-threaded),
 * idempotent published short-circuit, status gate, ordered ops, capture /
 * album_ref, sort append, reorder renumber — and full atomicity: any op
 * failure rolls every table back.
 */
export function executePublishRpc(db: FakeDb, args: Record<string, unknown>): Result {
  const req = db.table('ribo_requests').find((r) => r.id === args.req_id)
  if (!req) return { data: null, error: { message: 'request not found' } }
  if (req.status === 'published') return { data: req.published_row_id ?? null, error: null }
  if (req.status !== 'approved' && req.status !== 'failed') {
    return { data: null, error: { message: `request is ${req.status}, not approved` } }
  }

  const snapshot = new Map([...db.tables.entries()].map(([k, v]) => [k, v.map((r) => ({ ...r }))]))
  const captures = new Map<string, string>()
  let lastRowId: string | null = null

  try {
    for (const op of (args.writes as WriteOp[]) ?? []) {
      const table = db.table(op.table)
      switch (op.op) {
        case 'insert': {
          const row: Row = { id: randomUUID(), ...op.row }
          if (op.album_ref) {
            const albumId = captures.get(op.album_ref)
            if (!albumId) throw new Error(`no captured ${op.album_ref}`)
            row.album_id = albumId
          }
          if (op.sort === 'append') {
            const scopeRows =
              op.table === 'gallery_photos' && row.album_id
                ? table.filter((r) => r.album_id === row.album_id)
                : table
            row.sort_order = Math.max(0, ...scopeRows.map((r) => Number(r.sort_order ?? 0))) + 1
          } else if (op.sort === 'prepend') {
            row.sort_order = Math.min(1, ...table.map((r) => Number(r.sort_order ?? 0))) - 1
          }
          table.push(row)
          if (op.capture) captures.set(op.capture, String(row.id))
          lastRowId = String(row.id)
          break
        }
        case 'update': {
          const row = table.find((r) => r.id === op.id)
          if (!row) throw new Error(`update: no row ${op.id} in ${op.table}`)
          Object.assign(row, op.row)
          lastRowId = String(row.id)
          break
        }
        case 'delete': {
          const row = table.find((r) => r.id === op.id)
          if (!row) throw new Error(`delete: no row ${op.id} in ${op.table}`)
          db.tables.set(
            op.table,
            table.filter((r) => r !== row),
          )
          if (op.table === 'gallery_albums') {
            db.tables.set('gallery_photos', db.table('gallery_photos').filter((p) => p.album_id !== op.id))
          }
          break
        }
        case 'clear_current': {
          for (const r of table) r.is_current = false
          break
        }
        case 'reorder': {
          const scoped = op.scope ? table.filter((r) => r[op.scope!.column] === op.scope!.value) : [...table]
          scoped.sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
          const idx = scoped.findIndex((r) => r.id === op.id)
          if (idx === -1) throw new Error(`reorder: no row ${op.id} in ${op.table}`)
          const [moved] = scoped.splice(idx, 1)
          scoped.splice(Math.min(Math.max((op.position ?? 1) - 1, 0), scoped.length), 0, moved)
          scoped.forEach((r, n) => {
            r.sort_order = n + 1
          })
          lastRowId = String(moved.id)
          break
        }
        default:
          throw new Error(`unknown op ${op.op}`)
      }
    }
  } catch (err) {
    db.tables = snapshot // rollback: all-or-nothing like the real transaction
    return { data: null, error: { message: err instanceof Error ? err.message : String(err) } }
  }

  req.status = 'published'
  req.published_row_id = lastRowId
  db.table('ribo_audit_log').push({ action: 'publish.ok', request_id: req.id, actor: args.actor })
  return { data: lastRowId, error: null }
}
