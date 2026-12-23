import { eq } from 'drizzle-orm'

/**
 * Link aus Discord mit Event-Nummer (`/?event=3`): gehört er zu einer anderen als der aktuellen LAN? Auch ohne
 * Login, damit die Seite gleich eine deutliche Karte statt Anmeldung und Sitzplan zeigt. Namen nur, wenn sie
 * ohnehin bekannt sind: für Eingeladene immer, sonst nur von LANs, die schon in Discord stehen (Ankündigung oder
 * Discord-Event). Gleiche, fehlende oder unbekannte Nummer: other = false, die Seite bleibt wie bisher.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const id = eventLinkParam(getQuery(event).event)
  const db = useDb()
  const E = tables.events
  const current = currentEvent(db)
  const linked = id && id !== current?.id ? db.select().from(E).where(eq(E.id, id)).get() ?? null : null
  if (!linked) return { other: false as const, linked: null, current: null }
  let invited = false
  try {
    await requireInvited(event)
    invited = true
  }
  catch { /* nicht angemeldet oder nicht eingeladen: nur öffentlich Bekanntes */ }
  const published = (e: typeof linked) => !!(e.discordEventId || e.announceMessageId)
  return {
    other: true as const,
    linked: invited || published(linked) ? linked.name : null,
    current: current && (invited || published(current)) ? current.name : null,
  }
})
