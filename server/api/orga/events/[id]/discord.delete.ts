import { eq } from 'drizzle-orm'
import { z } from 'zod'

/**
 * Discord-Event eines Events bewusst entfernen (z. B. das der alten LAN, bevor die neue eines bekommt). In Discord
 * gehen damit die „Interessiert“-Angaben verloren; die Oberfläche fragt vorher. Ist es dort schon weg, vergisst der
 * Planner nur die ID. Es wird nie automatisch gelöscht.
 */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.coerce.number().int().positive() }).parse)
  const db = useDb()
  const E = tables.events
  const ev = db.select().from(E).where(eq(E.id, id)).get()
  if (!ev) throw createError({ statusCode: 404, statusMessage: 'Dieses Event gibt es nicht.' })
  if (!ev.discordEventId) return { removed: false }
  if (!discordConfigured()) throw createError({ statusCode: 500, statusMessage: 'Der Discord-Bot ist nicht eingerichtet (NUXT_DISCORD_BOT_TOKEN, NUXT_DISCORD_GUILD_ID).' })
  try {
    await deleteScheduledEvent(ev.discordEventId)
  }
  catch (e) {
    throw createError({ statusCode: 502, statusMessage: e instanceof Error ? e.message : String(e) })
  }
  db.update(E).set({ discordEventId: null }).where(eq(E.id, id)).run()
  return { removed: true }
})
