import { createClient } from '@supabase/supabase-js'
import { env } from '../env.js'

/**
 * Service-role client: bypasses RLS. It exists only inside this process;
 * every use is gated by core/permissions checks against Discord roles.
 */
export const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

/** Unwrap a supabase-js response or throw a readable error. */
export function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  if (res.data === null) throw new Error(`${what}: no data`)
  return res.data
}
