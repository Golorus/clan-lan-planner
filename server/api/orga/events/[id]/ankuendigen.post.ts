import { z } from 'zod'

const channel = z.string().regex(/^\d{5,25}$/, 'Bitte einen Kanal wählen.')
const bodySchema = z.object({
  channelId: channel,
  body: z.string().trim().min(1, 'Der Text ist leer.').max(1800),
  /** privat = privater Thread mit dem Event-Namen in threadChannelId (fehlt er: im Ankündigungskanal); keiner */
  thread: z.enum(['privat', 'keiner']).default('privat'),
  threadChannelId: channel.nullish(),
  /** Kontaktpersonen immer in den Thread holen (auch ohne Zusage) */
  threadContacts: z.boolean().default(true),
})

/** Event im gewählten Kanal ankündigen (mit @everyone, wenn im Text, und Knopf „Bin dabei“), dazu der Thread nach Wahl */
export default defineEventHandler(async (event) => {
  const leader = await requireLeaderActor(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.coerce.number().int().positive() }).parse)
  const body = await readValidatedBody(event, bodySchema.parse)
  return announceEvent(leader, id, { channelId: body.channelId, body: body.body, thread: body.thread, threadChannelId: body.threadChannelId, threadContacts: body.threadContacts })
})
