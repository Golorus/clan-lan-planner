import { z } from 'zod'

/** /orga › Programm: Events zur Auswahl und das Programm des gewählten (?event=ID, Standard: aktuelles Event) */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { event: id } = await getValidatedQuery(event, z.object({ event: z.coerce.number().int().positive().optional() }).parse)
  return programOverview(id)
})
