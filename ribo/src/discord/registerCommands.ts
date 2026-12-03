/**
 * Registers Ribo's slash commands on the club guild (instant, unlike global).
 * Run: npm run register   (reads .env)
 */
import { REST, Routes } from 'discord.js'
import { env } from '../env.js'
import { commands } from './commands/index.js'

const rest = new REST().setToken(env.DISCORD_TOKEN)
const body = commands.map((c) => c.data.toJSON())

const result = (await rest.put(Routes.applicationGuildCommands(env.DISCORD_APP_ID, env.DISCORD_GUILD_ID), {
  body,
})) as Array<{ name: string }>

// eslint-disable-next-line no-console
console.log(`Registered ${result.length} guild commands:\n${result.map((c) => `  /${c.name}`).join('\n')}`)
