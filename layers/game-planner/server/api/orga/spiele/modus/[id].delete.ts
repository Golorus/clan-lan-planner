/** Orga: Modus aus der Auswahl nehmen (gespielte Runden bleiben) */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  removeMode(Number(getRouterParam(event, 'id')))
  return { games: gameCatalog() }
})
