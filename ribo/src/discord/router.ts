import {
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Interaction,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from 'discord.js'
import type { Logger } from 'pino'
import { env } from '../env.js'
import { logger } from '../logger.js'
import { markInteraction } from '../health.js'
import { getConfig, type BotConfig } from '../core/config.js'
import { PermissionError, hasTier, resolveTier } from '../core/permissions.js'
import type { Tier } from '../types.js'
import { decodeId } from './customId.js'

export interface Ctx {
  tier: Tier
  config: BotConfig
  log: Logger
}

export interface CommandModule {
  /** Builder result; name must match data.name. */
  data: { name: string; toJSON(): unknown }
  minTier: Tier
  run(i: ChatInputCommandInteraction, ctx: Ctx): Promise<void>
  autocomplete?(i: AutocompleteInteraction, ctx: Ctx): Promise<void>
}

export type ComponentInteraction = MessageComponentInteraction | ModalSubmitInteraction

export interface ComponentHandler {
  minTier: Tier
  run(i: ComponentInteraction, args: string[], ctx: Ctx): Promise<void>
}

/** key: `${ns}:${action}` from customId.ts */
export type ComponentRegistry = Record<string, ComponentHandler>

function roleIdsOf(member: unknown): string[] {
  if (!member || typeof member !== 'object') return []
  const roles = (member as { roles?: unknown }).roles
  if (Array.isArray(roles)) return roles as string[]
  const cache = (roles as { cache?: Map<string, unknown> } | undefined)?.cache
  if (cache) return [...cache.keys()]
  return []
}

async function tierFor(i: Interaction, config: BotConfig): Promise<Tier | null> {
  // Every member implicitly has the @everyone role (its id = the guild id),
  // but the raw interaction payload omits it, so add it back: this lets
  // /admin-roles map @everyone to a tier (e.g. everyone may submit).
  if (i.guildId) {
    if (i.guildId !== env.DISCORD_GUILD_ID) return null
    return resolveTier(i.user.id, [...roleIdsOf(i.member), i.guildId], config.roles)
  }
  // DM (e.g. a Resubmit button): the sender must still be in the club guild.
  try {
    const guild = await i.client.guilds.fetch(env.DISCORD_GUILD_ID)
    const member = await guild.members.fetch(i.user.id)
    return resolveTier(i.user.id, [...member.roles.cache.keys(), guild.id], config.roles)
  } catch {
    return null
  }
}

export async function safeReply(
  i: ChatInputCommandInteraction | ComponentInteraction,
  content: string,
): Promise<void> {
  const payload = { content, flags: MessageFlags.Ephemeral as const }
  try {
    if (i.deferred || i.replied) await i.followUp(payload)
    else await i.reply(payload)
  } catch (err) {
    logger.warn({ err }, 'could not deliver error reply')
  }
}

export function attachRouter(
  client: Client,
  commands: CommandModule[],
  components: ComponentRegistry,
): void {
  const byName = new Map(commands.map((c) => [c.data.name, c]))

  client.on('interactionCreate', async (interaction) => {
    markInteraction()
    const log = logger.child({
      user: interaction.user.id,
      interaction: interaction.id,
    })

    let config: BotConfig
    try {
      config = await getConfig()
    } catch (err) {
      log.error({ err }, 'config unavailable')
      if (interaction.isRepliable()) {
        await safeReply(interaction as ChatInputCommandInteraction, '⚠️ Ribo cannot reach its database right now. Try again in a minute.')
      }
      return
    }

    const tier = await tierFor(interaction, config)

    if (interaction.isAutocomplete()) {
      const cmd = byName.get(interaction.commandName)
      if (!cmd?.autocomplete || tier === null || !hasTier(tier, cmd.minTier)) {
        await interaction.respond([]).catch(() => {})
        return
      }
      try {
        await cmd.autocomplete(interaction, { tier, config, log })
      } catch (err) {
        log.error({ err, command: interaction.commandName }, 'autocomplete failed')
        await interaction.respond([]).catch(() => {})
      }
      return
    }

    if (!interaction.isChatInputCommand() && !interaction.isMessageComponent() && !interaction.isModalSubmit()) {
      return
    }

    if (tier === null) {
      await safeReply(interaction, 'Ribo only works inside the UBCPSS server.')
      return
    }
    const ctx: Ctx = { tier, config, log }

    try {
      if (interaction.isChatInputCommand()) {
        const cmd = byName.get(interaction.commandName)
        if (!cmd) {
          await safeReply(interaction, 'Unknown command — try `/help`.')
          return
        }
        if (!hasTier(tier, cmd.minTier)) throw new PermissionError(cmd.minTier)
        log.info({ command: interaction.commandName }, 'command')
        await cmd.run(interaction, ctx)
        return
      }

      const decoded = decodeId(interaction.customId)
      if (!decoded) {
        await safeReply(interaction, 'This control is from an older Ribo version — run the command again.')
        return
      }
      const handler = components[`${decoded.ns}:${decoded.action}`]
      if (!handler) {
        await safeReply(interaction, 'This control is no longer wired up — run the command again.')
        return
      }
      if (!hasTier(tier, handler.minTier)) throw new PermissionError(handler.minTier)
      log.info({ component: `${decoded.ns}:${decoded.action}` }, 'component')
      await handler.run(interaction, decoded.args, ctx)
    } catch (err) {
      if (err instanceof PermissionError) {
        await safeReply(interaction, `🔒 ${err.message} Ask an admin about \`/admin-roles\` if that seems wrong.`)
        return
      }
      log.error({ err }, 'interaction failed')
      await safeReply(interaction, '⚠️ Something went sideways on my end. The error is logged — try again, or ping an admin if it keeps happening.')
    }
  })
}
