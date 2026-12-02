import { z } from 'zod'

const bodySchema = z.object({ name: z.string().max(80) })

/** Orga: Spiel umbenennen */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  renameGame(Number(getRouterParam(event, 'id')), body.name)
  return { games: gameCatalog() }
})
