import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { eventEnded } from '#shared/utils/attendance'

const bodySchema = z.object({ personIds: z.array(z.number().int().positive()).max(500) })

/**
 * Teilnehmer einer vorbeien LAN ersetzen (nachtragen oder korrigieren, z. B. wer zugesagt hatte und nicht kam).
 * Nur für LANs, die vorbei und nicht aktuell sind; die aktuelle bleibt unberührt.
 */
export default defineEventHandler(async (event) => {
  const leader = await requireLeaderActor(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) throw createError({ statusCode: 400, statusMessage: 'Ungültige ID' })
  const body = await readValidatedBody(event, bodySchema.parse)
  return useDb().transaction((tx) => {
    const ev = tx.select().from(tables.events).where(eq(tables.events.id, id)).get()
    if (!ev) throw createError({ statusCode: 404, statusMessage: 'Dieses Event gibt es nicht (mehr).' })
    if (ev.isCurrent || !eventEnded(ev)) throw createError({ statusCode: 409, statusMessage: 'Teilnahmen lassen sich nur für vorbeie LANs bearbeiten, nicht für die aktuelle oder eine kommende.' })
    const result = setAttendance(tx, ev.id, body.personIds, leader)
    if (result.added || result.removed) writeLog(tx, ev.id, leader, { action: 'nachgetragen', detail: `Teilnahmen bearbeitet: ${result.added} dazu, ${result.removed} raus` })
    return result
  })
})
