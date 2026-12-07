import { z } from 'zod'

const bodySchema = z.object({
  game: z.string().max(80),
  name: z.string().max(80),
  max: z.number().int(),
  min: z.number().int().nullable().default(null),
})

/** Orga: Modus hinzufügen (legt ein neues Spiel gleich mit an) */
export default defineEventHandler(async (event) => {
  const user = await requireLeader(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  addMode(body, user.discordId ?? null)
  return { games: gameCatalog() }
})
