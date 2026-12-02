import { z } from 'zod'

// Local dev: pull .env in (Node 22+). In production the platform injects vars.
try {
  process.loadEnvFile()
} catch {
  // no .env file: fine
}

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),
  DISCORD_APP_ID: z.string().min(1, 'DISCORD_APP_ID is required'),
  DISCORD_GUILD_ID: z.string().min(1, 'DISCORD_GUILD_ID is required'),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a URL'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  RIBO_SUPERADMIN_DISCORD_ID: z.string().optional().default(''),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z.string().default('info'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`)
  // eslint-disable-next-line no-console
  console.error(`Ribo cannot start, environment is incomplete:\n${lines.join('\n')}`)
  process.exit(1)
}

export const env = parsed.data
