import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { eventEnded } from '#shared/utils/attendance'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const bodySchema = z.object({
  name: z.string().max(100),
  startDate: z.string().regex(DAY),
  endDate: z.string().regex(DAY),
  personIds: z.array(z.number().int().positive()).max(500),
})

/**
 * Frühere LAN nachtragen: legt ein Event an, das vorbei ist, mit den Teilnehmern als Zusage ohne Platz.
 * Berührt die aktuelle LAN nicht: nicht aktuell, keine Bedarfsabfrage, kein Einladen, keine Rolle, kein Discord, keine Nachricht.
 */
export default defineEventHandler(async (event) => {
  const leader = await requireLeaderActor(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  const fields = eventFields({ name: body.name, startsAt: `${body.startDate}T00:00`, endsAt: `${body.endDate}T23:59`, location: '', description: '' })
  if (!eventEnded(fields)) throw createError({ statusCode: 400, statusMessage: 'Nachtragen geht nur für LANs, die schon vorbei sind. Kommende LANs legst du unter Events an.' })
  const E = tables.events
  return useDb().transaction((tx) => {
    if (tx.select({ id: E.id }).from(E).where(and(eq(E.date, fields.date), eq(E.name, fields.name))).get()) {
      throw createError({ statusCode: 409, statusMessage: `${fields.name} am ${body.startDate} gibt es schon. Teilnehmer dort über „Bearbeiten“ ändern.` })
    }
    const created = tx.insert(E).values({ ...fields, registrationOpen: false, isCurrent: false, createdAt: new Date() }).returning({ id: E.id }).get()
    const result = setAttendance(tx, created.id, body.personIds, leader)
    writeLog(tx, created.id, leader, { action: 'nachgetragen', detail: `Frühere LAN mit ${result.added} Teilnehmern nachgetragen` })
    return { id: created.id, ...result }
  })
})
