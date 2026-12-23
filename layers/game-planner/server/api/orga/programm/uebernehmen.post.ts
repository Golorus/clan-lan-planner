import { z } from 'zod'

/** „Programm vom letzten Event übernehmen“: kopiert die Punkte ins gewählte Event (gleiche Titel bleiben aus) */
export default defineEventHandler(async (event) => {
  const user = await requireLeader(event)
  const { eventId } = await readValidatedBody(event, z.object({ eventId: z.number().int().positive() }).parse)
  const r = copyProgramFromLast(eventId, user.discordId)
  const note = r.copied
    ? `${r.copied} Programmpunkt(e) aus „${r.source}“ übernommen${r.skipped ? `, ${r.skipped} gab es schon` : ''}. Bitte Zeiten und Orte prüfen, dann „Discord-Events aktualisieren“.`
    : `Alles aus „${r.source}“ ist schon da.`
  return { ...programOverview(eventId), note }
})
