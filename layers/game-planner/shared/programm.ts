/**
 * Programm der LAN (Orga › Programm), der Teil ohne Datenbank: Eingaben prüfen, Zeit relativ zur LAN in echte
 * Zeiten umrechnen, Text fürs Discord-Event. Server-Teil: ../server/utils/programm.ts.
 *
 * Ein Programmpunkt steht als „Tag N, HH:mm“ (Tag 1 = Starttag des Events). Wird das Programm ins nächste Event
 * übernommen, landet er dadurch von selbst auf dem neuen Datum.
 */
import { berlinToUtcIso, LOCAL_DATETIME } from '../../../shared/utils/eventTime'
import { parseRoundLink } from './spielrunden'

export const PROGRAM_KINDS = ['online', 'offline', 'turnier'] as const
export type ProgramKind = typeof PROGRAM_KINDS[number]
export const PROGRAM_KIND_LABEL: Record<ProgramKind, string> = { online: 'Online-Spiel', offline: 'Offline', turnier: 'Turnier' }

export const MAX_DAY = 14
export const MAX_LINKS = 10
/** Discord verlangt ein Ende; ohne Dauer gilt so lange */
export const DEFAULT_EVENT_MINUTES = 120

export interface ProgramLink { label: string, url: string }

export interface ProgramInput {
  title: string
  kind: ProgramKind
  description: string
  day: number
  time: string
  durationMin: number | null
  location: string
  links: ProgramLink[]
  asDiscordEvent: boolean
}

const clean = (s: unknown, max: number) => String(s ?? '').trim().replace(/[ \t]+/g, ' ').slice(0, max)

/** Eingabe aus dem Formular prüfen und säubern; Fehlertext für die Orga oder die fertigen Werte */
export function parseProgramInput(raw: Record<string, unknown>): ProgramInput | { error: string } {
  const title = clean(raw.title, 100)
  if (!title) return { error: 'Titel fehlt.' }
  const kind = PROGRAM_KINDS.includes(raw.kind as ProgramKind) ? raw.kind as ProgramKind : null
  if (!kind) return { error: 'Art: Online-Spiel, Offline oder Turnier.' }
  const day = Number(raw.day)
  if (!Number.isInteger(day) || day < 1 || day > MAX_DAY) return { error: `Tag: 1 bis ${MAX_DAY} (Tag 1 = erster Tag der LAN).` }
  const tm = /^(\d{1,2}):(\d{2})$/.exec(clean(raw.time, 5))
  if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) return { error: 'Uhrzeit bitte als HH:MM, z. B. 20:00.' }
  const time = `${tm[1]!.padStart(2, '0')}:${tm[2]}`
  let durationMin: number | null = null
  if (raw.durationMin !== null && raw.durationMin !== undefined && raw.durationMin !== '') {
    durationMin = Number(raw.durationMin)
    if (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 24 * 60) return { error: 'Dauer: 5 bis 1440 Minuten oder leer.' }
  }
  const links: ProgramLink[] = []
  for (const l of Array.isArray(raw.links) ? raw.links as Record<string, unknown>[] : []) {
    const label = clean(l?.label, 40)
    const url = clean(l?.url, 300)
    if (!label && !url) continue
    if (!url) return { error: `Beim Link „${label}“ fehlt die Adresse.` }
    const parsed = parseRoundLink(url)
    if ('error' in parsed) return { error: parsed.error }
    links.push({ label: label || 'Link', url: parsed.link! })
  }
  if (links.length > MAX_LINKS) return { error: `Höchstens ${MAX_LINKS} Links.` }
  return {
    title, kind, day, time, durationMin, links,
    description: String(raw.description ?? '').trim().slice(0, 800),
    location: clean(raw.location, 100),
    asDiscordEvent: raw.asDiscordEvent === true,
  }
}

/** Links aus der Datenbank (JSON) lesen; Kaputtes wird still verworfen */
export function readLinks(json: string | null | undefined): ProgramLink[] {
  try {
    const v = JSON.parse(json || '[]') as unknown
    return Array.isArray(v) ? v.filter((l): l is ProgramLink => typeof l?.label === 'string' && typeof l?.url === 'string') : []
  }
  catch {
    return []
  }
}

/** Starttag des Events (JJJJ-MM-TT aus starts_at) + Tag N + Uhrzeit → Ortszeit JJJJ-MM-TTTHH:mm; null ohne Startzeit */
export function programStartLocal(eventStartsAt: string, day: number, time: string) {
  const m = LOCAL_DATETIME.exec(eventStartsAt)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + day - 1))
  return `${d.toISOString().slice(0, 10)}T${time}`
}

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

/** „Tag 2 · Sa 14.03., 20:00–22:00“, ohne Startzeit des Events nur „Tag 2, 20:00“ */
export function programWhen(eventStartsAt: string, it: { day: number, time: string, durationMin: number | null }) {
  const local = programStartLocal(eventStartsAt, it.day, it.time)
  const end = it.durationMin ? addMinutes(it.time, it.durationMin) : null
  const span = end ? `${it.time}–${end}` : it.time
  if (!local) return `Tag ${it.day}, ${span}`
  const [y, mo, d] = local.slice(0, 10).split('-').map(Number) as [number, number, number]
  const wd = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]
  return `Tag ${it.day} · ${wd} ${String(d).padStart(2, '0')}.${String(mo).padStart(2, '0')}., ${span}`
}

function addMinutes(time: string, min: number) {
  const [h, m] = time.split(':').map(Number) as [number, number]
  const t = (h * 60 + m + min) % (24 * 60)
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

/** Beginn und Ende in UTC (ISO) fürs Discord-Event; null, wenn das Event keine Startzeit hat */
export function programUtcRange(eventStartsAt: string, it: { day: number, time: string, durationMin: number | null }) {
  const local = programStartLocal(eventStartsAt, it.day, it.time)
  if (!local) return null
  const start = berlinToUtcIso(local)
  const end = new Date(new Date(start).getTime() + (it.durationMin ?? DEFAULT_EVENT_MINUTES) * 60_000).toISOString()
  return { start, end }
}

/**
 * Läuft der Punkt im festen Sprachkanal fürs Programm (z. B. „Event“)? Online-Spiele immer, Turniere nur ohne Ort
 * (ein Flunkyball-Turnier hat einen); Offline nie. Ohne gewählten Kanal: nie, dann extern mit Ort.
 */
export function programUsesVoice(it: { kind: ProgramKind, location: string }, voiceChannelId: string | null) {
  if (!voiceChannelId) return false
  return it.kind === 'online' || (it.kind === 'turnier' && !it.location)
}

/** Ort fürs Discord-Event (extern, Discord verlangt einen): der eingetragene Ort, sonst „Online“ bzw. „Auf der LAN“ */
export function programEventLocation(it: { kind: ProgramKind, location: string }) {
  return it.location || (it.kind === 'offline' ? 'Auf der LAN' : 'Online')
}

/**
 * Beschreibung fürs Discord-Event: zuerst die LAN (Name des Events, beim Anlegen/Aktualisieren gelesen, damit er nach
 * dem Übernehmen ins nächste Jahr stimmt), dann der Text, dann die Links als „Beschriftung: URL“. Discord erlaubt 1000 Zeichen.
 */
export function programEventDescription(it: { description: string, links: ProgramLink[] }, lanName = '') {
  return [lanName ? `Programm: ${lanName}` : '', it.description, it.links.map(l => `${l.label}: ${l.url}`).join('\n')].filter(Boolean).join('\n\n').slice(0, 1000)
}
