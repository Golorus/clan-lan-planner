import { z } from 'zod'

/** Programmpunkt löschen, ein noch anstehendes Discord-Event dazu auch */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.coerce.number().int().positive() }).parse)
  const { eventId, note: warning } = await deleteProgramItem(id)
  return { ...programOverview(eventId), warning }
})
