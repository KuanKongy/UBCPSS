import { Client, GatewayIntentBits } from 'discord.js'

/**
 * Guilds only: every input Ribo handles arrives as an interaction (slash
 * commands, buttons, selects, modals), and DMs to users need no intent.
 * No privileged intents required.
 */
export function makeClient(): Client {
  return new Client({ intents: [GatewayIntentBits.Guilds] })
}
