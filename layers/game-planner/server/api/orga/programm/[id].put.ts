import { z } from 'zod'

/** Programmpunkt ändern; das Discord-Event zieht mit (anlegen, ändern oder löschen) */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.coerce.number().int().positive() }).parse)
  const body = await readValidatedBody(event, z.record(z.string(), z.unknown()).parse)
  const { eventId, note: warning } = await updateProgramItem(id, parseProgramBody(body))
  return { ...programOverview(eventId), warning }
})
