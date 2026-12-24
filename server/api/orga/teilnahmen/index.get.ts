import { asc, desc, eq } from 'drizzle-orm'
import { eventEnded } from '#shared/utils/attendance'

/**
 * Wer war wann dabei: alle vorbeien LANs (neueste zuerst, auch die aktuelle, wenn sie vorbei ist) mit ihren Teilnehmern und alle Personen.
 * Teilnahme = Zusage an einer LAN, die vorbei ist (shared/utils/attendance.ts). Nur für die Orga.
 */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  setHeader(event, 'Cache-Control', 'no-store')
  const db = useDb()
  const E = tables.events
  const R = tables.registrations
  const now = new Date()
  const events = db.select().from(E).orderBy(desc(E.date), desc(E.id)).all().filter(e => eventEnded(e, now))
  const confirmed = db.select({ eventId: R.eventId, personId: R.personId }).from(R).where(eq(R.status, 'zugesagt')).all()
  const byEvent = new Map<number, number[]>()
  for (const r of confirmed) byEvent.set(r.eventId, [...(byEvent.get(r.eventId) ?? []), r.personId])
  const P = tables.persons
  return {
    events: events.map(e => ({ id: e.id, name: e.name, startsAt: e.startsAt, endsAt: e.endsAt, participants: byEvent.get(e.id) ?? [] })),
    people: db.select({ id: P.id, nick: P.nick, discordName: P.discordName, hasDiscord: P.discordId }).from(P).orderBy(asc(P.nick)).all()
      .map(p => ({ id: p.id, nick: p.nick, discordName: p.discordName, hasDiscord: !!p.hasDiscord })),
  }
})
