import { z } from 'zod'

/** Privaten Thread unter einer Ankündigung ohne Thread nachträglich anlegen */
export default defineEventHandler(async (event) => {
  const leader = await requireLeaderActor(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.coerce.number().int().positive() }).parse)
  return addAnnouncementThread(leader, id)
})
