import { z } from 'zod'

/** Programmpunkt anlegen (Felder siehe shared/programm.ts parseProgramInput), auf Wunsch mit Discord-Event */
export default defineEventHandler(async (event) => {
  const user = await requireLeader(event)
  const body = await readValidatedBody(event, z.object({ eventId: z.number().int().positive() }).passthrough().parse)
  const warning = await createProgramItem(body.eventId, parseProgramBody(body), user.discordId)
  return { ...programOverview(body.eventId), warning }
})
