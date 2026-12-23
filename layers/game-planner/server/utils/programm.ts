import { and, asc, desc, eq, lte, ne } from 'drizzle-orm'
import {
  parseProgramInput, programEventDescription, programEventLocation, programUsesVoice, programUtcRange, programWhen, readLinks, type ProgramInput,
} from '../../shared/programm'

/**
 * Programm der LAN: wiederkehrende Programmpunkte je Event (Turnier, Flunkyball, …), gepflegt von der Orga in
 * /orga/programm. Auf Wunsch je Punkt ein Discord-Event: Online-Punkte im festen Sprachkanal fürs Programm
 * (z. B. „Event“, programUsesVoice), alles andere extern mit Ort wie das Event der LAN selbst.
 * „Vom letzten Event übernehmen“ kopiert die Punkte; weil die Zeit relativ zur LAN steht, passt sie sofort.
 */

const PI = tables.programItems
const E = tables.events
const bad = (statusMessage: string, statusCode = 400) => createError({ statusCode, statusMessage })

type ItemRow = typeof PI.$inferSelect
type EventRow = typeof E.$inferSelect

function eventOf(id: number) {
  const ev = useDb().select().from(E).where(eq(E.id, id)).get()
  if (!ev) throw bad('Dieses Event gibt es nicht.', 404)
  return ev
}

function itemOf(id: number) {
  const it = useDb().select().from(PI).where(eq(PI.id, id)).get()
  if (!it) throw bad('Diesen Programmpunkt gibt es nicht.', 404)
  return it
}

/** Ist das Event das aktuelle? Nur dafür entstehen neue Discord-Events (Hinweise in den Antworten) */
export function programEventIsCurrent(eventId: number) {
  return eventOf(eventId).isCurrent
}

export function parseProgramBody(raw: Record<string, unknown>): ProgramInput {
  const r = parseProgramInput(raw)
  if ('error' in r) throw bad(r.error)
  return r
}

const toRow = (p: ProgramInput) => ({ ...p, links: JSON.stringify(p.links) })

function itemsOf(eventId: number) {
  return useDb().select().from(PI).where(eq(PI.eventId, eventId)).orderBy(asc(PI.day), asc(PI.time), asc(PI.id)).all()
}

/** Das Event, aus dem „übernehmen“ kopiert: das jüngste frühere Event (nach Datum) mit Programm */
function copySourceFor(eventId: number) {
  const target = eventOf(eventId)
  return useDb().select({ id: E.id, name: E.name }).from(E).innerJoin(PI, eq(PI.eventId, E.id))
    .where(and(ne(E.id, eventId), lte(E.date, target.date))).orderBy(desc(E.date), desc(E.id)).limit(1).get() ?? null
}

/** Übersicht für /orga/programm: Events zur Auswahl, Programm des gewählten (Standard: aktuelles, sonst jüngstes) */
export function programOverview(eventId?: number | null) {
  const db = useDb()
  const events = db.select({ id: E.id, name: E.name, startsAt: E.startsAt, isCurrent: E.isCurrent }).from(E).orderBy(desc(E.date), desc(E.id)).all()
  const chosen = events.find(e => e.id === eventId) ?? events.find(e => e.isCurrent) ?? events[0] ?? null
  const voiceChannelId = programVoiceChannelId()
  if (!chosen) return { events, event: null, items: [], copySource: null, botConfigured: discordConfigured(), voiceChannelId }
  const source = copySourceFor(chosen.id)
  return {
    events,
    event: chosen,
    items: itemsOf(chosen.id).map(it => ({
      id: it.id, title: it.title, kind: it.kind, description: it.description, day: it.day, time: it.time, durationMin: it.durationMin,
      location: it.location, links: readLinks(it.links), asDiscordEvent: it.asDiscordEvent,
      when: programWhen(chosen.startsAt, it),
      inVoice: programUsesVoice(it, voiceChannelId),
      discordEventUrl: it.discordEventId ? discordEventUrl(it.discordEventId) : null,
    })),
    copySource: source ? { ...source, count: itemsOf(source.id).length } : null,
    botConfigured: discordConfigured(),
    voiceChannelId,
  }
}

// ── Discord-Event je Programmpunkt ──

/**
 * Discord-Event des Punkts angleichen: anlegen (nur im aktuellen Event) bzw. aktualisieren, solange er gewünscht ist und noch bevorsteht; löschen,
 * wenn er nicht mehr gewünscht ist. Vergangene Events bleiben, wie sie sind. Gibt einen Hinweis für die Orga zurück
 * (null = nichts zu sagen); ein Fehler bei Discord bricht das Speichern nicht ab.
 */
export async function syncProgramDiscord(it: ItemRow, ev: EventRow, now = new Date()): Promise<string | null> {
  if (!discordConfigured()) return it.asDiscordEvent ? 'Discord-Event nicht angelegt: Der Bot ist nicht eingerichtet.' : null
  const db = useDb()
  try {
    if (!it.asDiscordEvent) {
      if (it.discordEventId) {
        await deleteScheduledEvent(it.discordEventId)
        db.update(PI).set({ discordEventId: null }).where(eq(PI.id, it.id)).run()
      }
      return null
    }
    // neue Discord-Events nur fürs aktuelle Event; schon angelegte bleiben änderbar (auch nach einem Wechsel, sonst gingen „Interessiert“-Angaben verloren)
    if (!it.discordEventId && !ev.isCurrent) return null
    const range = programUtcRange(ev.startsAt, it)
    if (!range) return 'Discord-Event nicht angelegt: Das Event hat noch keine Startzeit.'
    if (new Date(range.start).getTime() < now.getTime() + 60_000) return null
    const voice = programVoiceChannelId()
    const id = await upsertScheduledEvent(it.discordEventId, {
      name: it.title,
      description: programEventDescription({ description: it.description, links: readLinks(it.links) }, ev.name),
      location: programEventLocation(it),
      channelId: programUsesVoice(it, voice) ? voice : null,
      start: range.start,
      end: range.end,
    }, { recreate: ev.isCurrent })
    if (id !== it.discordEventId) db.update(PI).set({ discordEventId: id }).where(eq(PI.id, it.id)).run()
    return null
  }
  catch (e) {
    // in Discord von Hand gelöscht und das Event ist nicht (mehr) das aktuelle: nur vergessen, nicht neu anlegen
    if (e instanceof DiscordError && e.status === 404) {
      db.update(PI).set({ discordEventId: null }).where(eq(PI.id, it.id)).run()
      return null
    }
    console.error('[programm] Discord-Event:', e instanceof Error ? e.message : e)
    return `Discord-Event „${it.title}“: ${e instanceof Error ? e.message : String(e)}`
  }
}

// ── Pflegen ──

export async function createProgramItem(eventId: number, input: ProgramInput, by: string | null) {
  const ev = eventOf(eventId)
  const it = useDb().insert(PI).values({ ...toRow(input), eventId, createdBy: by, createdAt: new Date() }).returning().get()
  return await syncProgramDiscord(it, ev)
}

export async function updateProgramItem(id: number, input: ProgramInput) {
  const old = itemOf(id)
  const it = useDb().update(PI).set(toRow(input)).where(eq(PI.id, id)).returning().get()!
  return { eventId: old.eventId, note: await syncProgramDiscord(it, eventOf(old.eventId)) }
}

export async function deleteProgramItem(id: number) {
  const it = itemOf(id)
  let note: string | null = null
  if (it.discordEventId && discordConfigured()) note = await syncProgramDiscord({ ...it, asDiscordEvent: false }, eventOf(it.eventId))
  useDb().delete(PI).where(eq(PI.id, id)).run()
  return { eventId: it.eventId, note }
}

/**
 * Programm des letzten Events (copySourceFor) ins Event übernehmen. Punkte mit gleichem Titel, die es dort schon
 * gibt, bleiben aus (zweimal klicken legt nichts doppelt an). Discord-Events entstehen erst mit „Discord-Events
 * aktualisieren“, damit die Orga vorher Zeiten und Orte prüfen kann.
 */
export function copyProgramFromLast(eventId: number, by: string | null) {
  eventOf(eventId)
  const source = copySourceFor(eventId)
  if (!source) throw bad('Es gibt noch kein früheres Event mit Programm.', 404)
  const have = new Set(itemsOf(eventId).map(i => i.title.toLocaleLowerCase('de')))
  const copy = itemsOf(source.id).filter(i => !have.has(i.title.toLocaleLowerCase('de')))
  const now = new Date()
  const db = useDb()
  db.transaction((tx) => {
    for (const i of copy) {
      const { id: _id, eventId: _ev, discordEventId: _d, createdAt: _c, createdBy: _b, ...rest } = i
      tx.insert(PI).values({ ...rest, eventId, createdBy: by, createdAt: now }).run()
    }
  })
  return { source: source.name, copied: copy.length, skipped: itemsOf(source.id).length - copy.length }
}

/** Alle Discord-Events des Programms angleichen, z. B. nach dem Übernehmen oder wenn sich das Datum der LAN geändert hat */
export async function syncProgramDiscordAll(eventId: number) {
  const ev = eventOf(eventId)
  if (!discordConfigured()) throw bad('Der Discord-Bot ist nicht eingerichtet.', 409)
  const notes: string[] = []
  let synced = 0
  for (const it of useDb().select().from(PI).where(eq(PI.eventId, eventId)).all()) {
    if (!it.asDiscordEvent && !it.discordEventId) continue
    const note = await syncProgramDiscord(it, ev)
    if (note) notes.push(note)
    else synced++
  }
  return { synced, notes }
}
