import { Events } from 'discord.js'
import { env } from './env.js'
import { logger } from './logger.js'
import { makeClient } from './discord/client.js'
import { attachRouter } from './discord/router.js'
import { commands } from './discord/commands/index.js'
import { components } from './discord/components/index.js'
import { startHealthServer } from './health.js'
import { startDigest } from './core/digest.js'
import { initImagePipeline } from './images/finalize.js'

initImagePipeline()
const client = makeClient()
attachRouter(client, commands, components)

client.once(Events.ClientReady, () => {
  logger.info({ user: client.user?.tag, guild: env.DISCORD_GUILD_ID }, 'ribo is up 🧬')
  startDigest(client)
})
client.on('error', (err) => logger.error({ err }, 'discord client error'))
client.on('shardDisconnect', () => logger.warn('gateway disconnected'))

const server = startHealthServer(client)

let shuttingDown = false
async function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, 'shutting down')
  const timeout = setTimeout(() => process.exit(1), 10_000)
  timeout.unref()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await client.destroy()
  logger.info('bye')
  process.exit(0)
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await client.login(env.DISCORD_TOKEN)
