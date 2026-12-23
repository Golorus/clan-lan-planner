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
