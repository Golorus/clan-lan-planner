import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'

/**
 * Protokoll des aktuellen Events in einer Zeitleiste: Platzänderungen, Rundnachrichten (mit Zählern)
 * und automatische Nachrichten, neueste zuerst. Die Tabellen bleiben getrennt, gemischt wird erst hier.
 */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  setHeader(event, 'Cache-Control', 'no-store')
  const { limit } = await getValidatedQuery(event, z.object({ limit: z.coerce.number().int().min(1).max(5000).default(1000) }).parse)
  const db = useDb()
  const ev = currentEvent(db)
  if (!ev) return []
  const D = tables.messageDeliveries

  const seat = db.select().from(tables.seatLog).where(eq(tables.seatLog.eventId, ev.id))
    .orderBy(desc(tables.seatLog.id)).limit(limit).all()
    .map(l => ({
      key: `p${l.id}`, type: 'platz' as const, at: l.at, actor: l.actorName, action: l.action,
      nick: l.nick, fromSeat: l.fromSeat, toSeat: l.toSeat, detail: l.detail,
    }))

  const counts = db.select({ batchId: D.batchId, status: D.status, n: sql<number>`count(*)` }).from(D)
    .where(eq(D.eventId, ev.id)).groupBy(D.batchId, D.status).all()
  const batches = db.select().from(tables.messageBatches).where(eq(tables.messageBatches.eventId, ev.id))
    .orderBy(desc(tables.messageBatches.id)).limit(limit).all()
    .map((b) => {
      const c = { wartet: 0, gesendet: 0, fehler: 0, entfallen: 0 }
      for (const row of counts) if (row.batchId === b.id) c[row.status] = row.n
      return { key: `r${b.id}`, type: 'rund' as const, at: b.createdAt, actor: b.createdBy, id: b.id, target: b.target, body: b.body, counts: c }
    })

  const auto = db.select().from(D).where(and(eq(D.eventId, ev.id), isNull(D.batchId)))
    .orderBy(desc(D.id)).limit(limit).all()
    .map(d => ({
      key: `a${d.id}`, type: 'auto' as const, at: d.sentAt ?? d.sendAfter, kind: d.kind,
      nick: d.nick, status: d.status, error: d.error, text: d.text,
    }))

  return [...seat, ...batches, ...auto]
    .sort((a, b) => +b.at - +a.at)
    .slice(0, limit)
})
