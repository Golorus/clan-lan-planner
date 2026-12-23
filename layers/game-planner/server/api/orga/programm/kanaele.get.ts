/** Sprachkanäle unseres Servers zur Auswahl des festen Kanals fürs Programm */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  if (!discordConfigured()) return { channels: [], error: null }
  try {
    return { channels: (await listVoiceChannels()).map(c => ({ id: c.id, name: c.name })), error: null }
  }
  catch (e) {
    return { channels: [], error: channelErrorText(e) }
  }
})
