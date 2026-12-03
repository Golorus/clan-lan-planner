import { z } from 'zod'

const bodySchema = z.object({ name: z.string().max(80), max: z.number().int(), min: z.number().int().nullable().default(null) })

/** Orga: Modus umbenennen, Plätze und Mindestzahl ändern */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const id = Number(getRouterParam(event, 'id'))
  const body = await readValidatedBody(event, bodySchema.parse)
  updateMode(id, body)
  return { games: gameCatalog() }
})
