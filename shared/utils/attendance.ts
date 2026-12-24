/**
 * Teilnahmen über alle LANs (Orga › Teilnahmen).
 * Als Teilnahme zählt eine Zusage an einer LAN, die vorbei ist. „Offen“ (z. B. vom Einladen beim Umschalten) und
 * „abgesagt“ zählen nicht, eine kommende oder laufende LAN auch nicht. Wer zugesagt hat und nicht kam, nimmt die Orga
 * beim Bearbeiten der LAN aus der Liste.
 */
import { utcToBerlinLocal } from './eventTime'

export interface EventTimes { date: string, startsAt: string, endsAt: string }

/** Ende einer LAN als Ortszeit; ohne Ende der Starttag bis 23:59 */
export function eventEnd(ev: EventTimes) {
  return ev.endsAt || ev.startsAt || (ev.date ? `${ev.date}T23:59` : '')
}

/** vorbei = Ende liegt vor jetzt (beide als Ortszeit Berlin JJJJ-MM-TTTHH:mm, lassen sich als Text vergleichen) */
export function eventEnded(ev: EventTimes, now: Date | number = Date.now()) {
  const end = eventEnd(ev)
  return !!end && end < utcToBerlinLocal(now)
}

/** Eine Liste von Nicks aus einem Textfeld: je Zeile, auch mit Komma oder Semikolon getrennt; Aufzählungszeichen weg */
export function parseNickList(text: string) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[\n,;]+/)) {
    const nick = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim()
    if (nick.length < 1) continue
    const key = nick.toLocaleLowerCase('de')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(nick)
  }
  return out
}

export interface KnownPerson { id: number, nick: string, discordName: string | null }
export interface NickMatch { input: string, personId: number | null, nick: string | null }

/** ordnet Nicks bekannten Personen zu: erst gleicher Nick, dann gleicher Discord-Name (ohne Groß-/Kleinschreibung) */
export function matchNicks(inputs: string[], persons: KnownPerson[]): NickMatch[] {
  const key = (s: string) => s.replace(/^@/, '').toLocaleLowerCase('de')
  const byNick = new Map(persons.map(p => [key(p.nick), p]))
  const byDiscord = new Map(persons.flatMap(p => p.discordName ? [[key(p.discordName), p] as const] : []))
  return inputs.map((input) => {
    const p = byNick.get(key(input)) ?? byDiscord.get(key(input))
    return { input, personId: p?.id ?? null, nick: p?.nick ?? null }
  })
}

export interface AttendanceEvent { id: number, participants: number[] }

/** Teilnahmen je Person: Zahl und Events (in der Reihenfolge der Events, neueste zuerst) */
export function attendanceByPerson(events: AttendanceEvent[]) {
  const map = new Map<number, number[]>()
  for (const e of events) {
    for (const personId of e.participants) {
      const list = map.get(personId) ?? []
      list.push(e.id)
      map.set(personId, list)
    }
  }
  return map
}
