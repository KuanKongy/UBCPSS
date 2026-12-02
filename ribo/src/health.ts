import { createServer, type Server } from 'node:http'
import type { Client } from 'discord.js'
import { env } from './env.js'
import { logger } from './logger.js'

let lastInteractionAt: string | null = null
export function markInteraction() {
  lastInteractionAt = new Date().toISOString()
}

export function startHealthServer(client: Client): Server {
  const startedAt = Date.now()
  const server = createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/healthz' || req.url === '/')) {
      const ready = client.isReady()
      res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          ok: ready,
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          wsPingMs: client.ws.ping,
          lastInteractionAt,
        }),
      )
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  server.listen(env.PORT, () => logger.info({ port: env.PORT }, 'health server listening'))
  return server
}
