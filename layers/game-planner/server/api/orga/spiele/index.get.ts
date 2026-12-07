/** /orga › Spiele: Spielkanal und Kategorie für Sprachkanäle (mit Auswahl) und die Spieleliste mit Modi (bearbeitbar) und wie oft gespielt */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  let channels: { id: string, name: string }[] = []
  let categories: { id: string, name: string }[] = []
  let error: string | null = null
  if (discordConfigured()) {
    try {
      channels = (await listTextChannels()).map(c => ({ id: c.id, name: c.name }))
      categories = (await listCategories()).map(c => ({ id: c.id, name: c.name }))
    }
    catch (e) {
      error = channelErrorText(e)
    }
  }
  const { games, lastEventName } = gameStats()
  return {
    botConfigured: discordConfigured(),
    channels,
    error,
    categories,
    playChannelId: playChannelId(),
    voiceCategoryId: voiceCategoryId(),
    lastEventName,
    games: gameCatalog(),
    played: Object.fromEntries(games.map(g => [g.id, { now: g.playedNow, last: g.playedLast }])) as Record<number, { now: number, last: number }>,
  }
})
