import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js'
import { audit } from '../../../core/audit.js'
import { getConfig, setConfigValue } from '../../../core/config.js'
import type { CommandModule } from '../../router.js'

const data = new SlashCommandBuilder()
  .setName('admin-config')
  .setDescription('Configure Ribo (superadmin)')
  .addSubcommand((s) => s.setName('show').setDescription('Show the current configuration'))
  .addSubcommand((s) =>
    s
      .setName('channels')
      .setDescription('Set the review and notification channels')
      .addChannelOption((o) =>
        o
          .setName('review')
          .setDescription('Private channel where review cards are posted')
          .addChannelTypes(ChannelType.GuildText),
      )
      .addChannelOption((o) =>
        o
          .setName('notify')
          .setDescription('Fallback channel for requester notifications (when DMs are closed)')
          .addChannelTypes(ChannelType.GuildText),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName('settings')
      .setDescription('Tune limits and behavior')
      .addBooleanOption((o) => o.setName('auto_publish').setDescription('Publish immediately on approve'))
      .addIntegerOption((o) => o.setName('max_photos').setDescription('Max photos per gallery request').setMinValue(1).setMaxValue(10))
      .addIntegerOption((o) => o.setName('max_upload_mb').setDescription('Max size per attachment, MB').setMinValue(1).setMaxValue(25))
      .addIntegerOption((o) => o.setName('max_open_requests').setDescription('Max open requests per person').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('batch_max_items').setDescription('Max items in one batch').setMinValue(2).setMaxValue(25)),
  )
  .addSubcommand((s) =>
    s
      .setName('digest')
      .setDescription('Daily pending-requests reminder')
      .addBooleanOption((o) => o.setName('enabled').setDescription('Send the daily digest'))
      .addIntegerOption((o) => o.setName('hour').setDescription('Local hour 0-23 to send at').setMinValue(0).setMaxValue(23))
      .addStringOption((o) => o.setName('timezone').setDescription('IANA timezone, e.g. America/Vancouver')),
  )

const command: CommandModule = {
  data,
  minTier: 'superadmin',
  async run(i, ctx) {
    const sub = i.options.getSubcommand()

    if (sub === 'show') {
      const c = await getConfig(true)
      const lines = [
        `**review channel**: ${c.review_channel_id ? `<#${c.review_channel_id}>` : '_not set — run /admin-config channels_'}`,
        `**notify channel**: ${c.notify_channel_id ? `<#${c.notify_channel_id}>` : '_not set (DM-only notifications)_'}`,
        `**auto publish on approve**: ${c.settings.auto_publish ? 'on' : 'off'}`,
        `**limits**: ${c.settings.max_photos} photos/request · ${c.settings.max_upload_mb} MB/file · ${c.settings.max_open_requests_per_user} open requests/person · ${c.settings.batch_max_items} items/batch`,
        `**daily digest**: ${c.digest.enabled ? `on, ${String(c.digest.hour).padStart(2, '0')}:00 ${c.digest.timezone}` : 'off'}${c.digest.last_sent ? ` (last sent ${c.digest.last_sent})` : ''}`,
      ]
      await i.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral })
      return
    }

    if (sub === 'channels') {
      const review = i.options.getChannel('review')
      const notify = i.options.getChannel('notify')
      if (!review && !notify) {
        await i.reply({ content: 'Pass `review` and/or `notify`.', flags: MessageFlags.Ephemeral })
        return
      }
      if (review) await setConfigValue('review_channel_id', review.id)
      if (notify) await setConfigValue('notify_channel_id', notify.id)
      await audit('config.channels', { actor: i.user.id, details: { review: review?.id, notify: notify?.id } })
      await i.reply({
        content: `Saved.${review ? ` Review cards → <#${review.id}>.` : ''}${notify ? ` Notifications fallback → <#${notify.id}>.` : ''}`,
        flags: MessageFlags.Ephemeral,
      })
      return
    }

    if (sub === 'settings') {
      const c = await getConfig(true)
      const next = { ...c.settings }
      const auto = i.options.getBoolean('auto_publish')
      const photos = i.options.getInteger('max_photos')
      const mb = i.options.getInteger('max_upload_mb')
      const open = i.options.getInteger('max_open_requests')
      const batch = i.options.getInteger('batch_max_items')
      if (auto !== null) next.auto_publish = auto
      if (photos !== null) next.max_photos = photos
      if (mb !== null) next.max_upload_mb = mb
      if (open !== null) next.max_open_requests_per_user = open
      if (batch !== null) next.batch_max_items = batch
      await setConfigValue('settings', next)
      await audit('config.settings', { actor: i.user.id, details: next })
      await i.reply({ content: 'Settings saved.', flags: MessageFlags.Ephemeral })
      return
    }

    // digest
    const c = await getConfig(true)
    const next = { ...c.digest }
    const enabled = i.options.getBoolean('enabled')
    const hour = i.options.getInteger('hour')
    const tz = i.options.getString('timezone')
    if (enabled !== null) next.enabled = enabled
    if (hour !== null) next.hour = hour
    if (tz) {
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: tz })
        next.timezone = tz
      } catch {
        await i.reply({ content: `\`${tz}\` is not a valid IANA timezone.`, flags: MessageFlags.Ephemeral })
        return
      }
    }
    await setConfigValue('digest', next)
    await audit('config.digest', { actor: i.user.id, details: { enabled: next.enabled, hour: next.hour, timezone: next.timezone } })
    await i.reply({
      content: `Digest: ${next.enabled ? `on, daily at ${String(next.hour).padStart(2, '0')}:00 ${next.timezone}` : 'off'}.`,
      flags: MessageFlags.Ephemeral,
    })
    void ctx
  },
}

export default command
