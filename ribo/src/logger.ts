import { pino } from 'pino'
import { env } from './env.js'

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'ribo' },
  // Never log tokens/keys even if an object carrying them slips into a log call
  redact: ['token', 'authorization', '*.token', '*.authorization', '*.serviceRoleKey'],
})
