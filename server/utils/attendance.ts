import { and, eq, inArray } from 'drizzle-orm'

/**
 * Setzt die Teilnehmer einer vorbeien LAN (Orga › Teilnahmen): die genannten Personen stehen danach als „zugesagt“
 * darin, wer bisher zugesagt war und fehlt, als „abgesagt“ (ohne Platz). Nur für Events, die die Aufrufer als vorbei
 * geprüft haben; schickt nichts, ändert keine Rolle, keine Warteliste. Buchungsstand bleibt, ein frei gewordener Platz
 * steht im Protokoll.
 */
export function setAttendance(tx: Tx, eventId: number, personIds: number[], actor: Pick<Actor, 'discordId' | 'name'> | null) {
  const wanted = [...new Set(personIds)]
  const P = tables.persons
  const R = tables.registrations
  const existing = new Map(tx.select().from(R).where(eq(R.eventId, eventId)).all().map(r => [r.personId, r]))
  if (wanted.length) {
    const known = tx.select({ id: P.id, nick: P.nick, approval: P.approval }).from(P).where(inArray(P.id, wanted)).all()
    if (known.length !== wanted.length) throw createError({ statusCode: 400, statusMessage: 'Mindestens eine Person gibt es nicht (mehr). Bitte neu laden.' })
    // wer noch auf Freigabe wartet oder abgelehnt ist, bekäme sonst über die Teilnahme Zugang (freigabe.ts)
    const blocked = known.filter(p => p.approval !== 'frei' && existing.get(p.id)?.status !== 'zugesagt')
    if (blocked.length) throw createError({ statusCode: 400, statusMessage: `Ohne Freigabe lassen sich keine Teilnahmen nachtragen: ${blocked.map(p => p.nick).join(', ')}. Erst unter Teilnehmer freigeben.` })
  }
  const now = new Date()
  let added = 0
  let removed = 0
  for (const personId of wanted) {
    const reg = existing.get(personId)
    if (!reg) {
      tx.insert(R).values({ eventId, personId, seat: null, double: false, status: 'zugesagt', statusAt: now, createdAt: now, updatedAt: now }).run()
      added++
    }
    else if (reg.status !== 'zugesagt') {
      tx.update(R).set({ status: 'zugesagt', statusAt: now, waitlistAt: null, waitlistRank: null, updatedAt: now }).where(eq(R.id, reg.id)).run()
      added++
    }
  }
  const keep = new Set(wanted)
  for (const reg of existing.values()) {
    if (reg.status !== 'zugesagt' || keep.has(reg.personId)) continue
    tx.update(R).set({ status: 'abgesagt', statusAt: now, seat: null, double: false, updatedAt: now })
      .where(and(eq(R.id, reg.id), eq(R.eventId, eventId))).run()
    removed++
    // der Platz steht danach im Protokoll (wer an dieser LAN wo saß), nicht mehr an der Zusage
    const nick = tx.select({ nick: P.nick }).from(P).where(eq(P.id, reg.personId)).get()?.nick ?? ''
    writeLog(tx, eventId, actor, { action: 'nachgetragen', registration: { id: reg.id, nick }, fromSeat: reg.seat, detail: 'war nicht dabei: Zusage → abgesagt' })
  }
  return { added, removed, total: wanted.length }
}
