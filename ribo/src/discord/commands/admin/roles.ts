import { MessageFlags, SlashCommandBuilder } from 'discord.js'
import { audit } from '../../../core/audit.js'
import { getConfig, setConfigValue } from '../../../core/config.js'
import { TIERS, type Tier } from '../../../types.js'
import type { CommandModule } from '../../router.js'

const assignable = TIERS.filter((t) => t !== 'member') // everyone in the guild is 'member' already

const data = new SlashCommandBuilder()
  .setName('admin-roles')
  .setDescription('Map Discord roles to Ribo permission tiers (superadmin)')
  .addSubcommand((s) => s.setName('show').setDescription('Show the current mapping'))
  .addSubcommand((s) =>
    s
      .setName('add')
      .setDescription('Let a Discord role act at a tier')
      .addStringOption((o) =>
        o
          .setName('tier')
          .setDescription('Permission tier')
          .setRequired(true)
          .addChoices(...assignable.map((t) => ({ name: t, value: t }))),
      )
      .addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true)),
  )
  .addSubcommand((s) =>
    s
      .setName('remove')
      .setDescription('Remove a role from a tier')
      .addStringOption((o) =>
        o
          .setName('tier')
          .setDescription('Permission tier')
          .setRequired(true)
          .addChoices(...assignable.map((t) => ({ name: t, value: t }))),
      )
      .addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true)),
  )

const command: CommandModule = {
  data,
  minTier: 'superadmin',
  async run(i) {
    const sub = i.options.getSubcommand()
    const config = await getConfig(true)

    if (sub === 'show') {
      const lines = assignable.map((t) => {
        const ids = config.roles[t] ?? []
        return `**${t}**: ${ids.length ? ids.map((id) => `<@&${id}>`).join(' ') : '_none_'}`
      })
      lines.push(
        '',
        '_submitter → can file requests · reviewer → can approve/reject · admin → retries, stats, sync · superadmin → config & roles. Higher tiers include the lower ones._',
      )
      await i.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral })
      return
    }

    const tier = i.options.getString('tier', true) as Tier
    const role = i.options.getRole('role', true)
    const next = { ...config.roles }
    const current = new Set(next[tier] ?? [])

    if (sub === 'add') current.add(role.id)
    else current.delete(role.id)
    next[tier] = [...current]

    await setConfigValue('roles', next)
    await audit(`roles.${sub}`, { actor: i.user.id, details: { tier, role: role.id } })
    await i.reply({
      content: `${sub === 'add' ? 'Added' : 'Removed'} <@&${role.id}> ${sub === 'add' ? 'to' : 'from'} **${tier}**. Takes effect within a minute.`,
      flags: MessageFlags.Ephemeral,
    })
  },
}

export default command
