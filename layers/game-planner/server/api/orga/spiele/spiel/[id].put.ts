import { z } from 'zod'

const bodySchema = z.object({ name: z.string().max(80).optional(), link: z.string().max(300).nullable().optional() })

/** Orga: Spiel umbenennen und/oder Link setzen (z. B. Steam-Shopseite, als Knopf unter den Karten) */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  updateGame(Number(getRouterParam(event, 'id')), { name: body.name, link: body.link === undefined ? undefined : body.link ?? '' })
  return { games: gameCatalog() }
})
