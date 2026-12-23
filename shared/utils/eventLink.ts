/**
 * Links aus Discord (Ankündigung, Discord-Event) tragen die Nummer ihres Events: `/?event=3`. Die Seite zeigt immer
 * das aktuelle Event; gehört der Link zu einem anderen, steht oben ein Hinweis. Die Nummer bleibt beim Login erhalten.
 */

/** `?event=` aus der Adresse lesen: nur eine positive ganze Zahl, sonst null (dann wie ohne Nummer) */
export function eventLinkParam(value: unknown): number | null {
  const v = Array.isArray(value) ? value[0] : value
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).trim()
  if (!/^\d{1,9}$/.test(s)) return null
  const n = Number(s)
  return n > 0 ? n : null
}

/** Adresse (z. B. appUrl() oder `/?registrieren=1`) um `event=<id>` ergänzen; ohne id unverändert */
export function withEventParam(url: string, eventId: number | null | undefined) {
  if (!eventId) return url
  const hash = url.indexOf('#')
  const base = hash >= 0 ? url.slice(0, hash) : url
  const rest = hash >= 0 ? url.slice(hash) : ''
  if (/[?&]event=/.test(base)) return url
  return `${base}${base.includes('?') ? '&' : '?'}event=${eventId}${rest}`
}

/**
 * Es soll nie zwei LAN-Discord-Events gleichzeitig geben: Welche anderen, noch nicht beendeten LANs haben noch eines?
 * endsAt ist Ortszeit Berlin; endUtcMs rechnet sie um (Aufrufer gibt berlinToUtcIso mit). Ohne oder mit kaputtem
 * Ende blockiert sie.
 */
export function discordEventBlockers<T extends { id: number, discordEventId: string | null, endsAt: string }>(
  events: T[], forId: number, now: Date, endUtcMs: (local: string) => number,
): T[] {
  return events.filter((e) => {
    if (e.id === forId || !e.discordEventId) return false
    let end = Number.NaN
    try {
      if (e.endsAt) end = endUtcMs(e.endsAt)
    }
    catch { /* kaputtes Ende: sicherheitshalber blockieren */ }
    return Number.isNaN(end) || end > now.getTime()
  })
}
