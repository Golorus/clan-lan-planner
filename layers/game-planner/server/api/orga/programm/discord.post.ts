import { z } from 'zod'

/** Discord-Events aller Programmpunkte des Events anlegen bzw. angleichen (z. B. nach Übernehmen oder neuem Datum) */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { eventId } = await readValidatedBody(event, z.object({ eventId: z.number().int().positive() }).parse)
  const { notes } = await syncProgramDiscordAll(eventId)
  return { ...programOverview(eventId), ...(notes.length ? { warning: notes.join('\n') } : { note: programEventIsCurrent(eventId) ? 'Discord-Events sind aktuell.' : 'Bestehende Discord-Events angeglichen. Neue entstehen erst, wenn das Event das aktuelle ist.' }) }
})
