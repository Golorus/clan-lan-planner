import { z } from 'zod'

const id = z.string().regex(/^\d{5,25}$/).nullable()
const bodySchema = z.object({ channelId: id.optional(), voiceCategoryId: id.optional() })

/**
 * Spielkanal für die Karten aus /spielen (null = keiner, dann erscheinen sie dort, wo der Befehl getippt wurde)
 * und Kategorie für die Sprachkanäle der Runden (null = keine Sprachkanäle). Nicht mitgeschickt = bleibt.
 */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  saveGamePlannerSettings(body)
  return { playChannelId: playChannelId(), voiceCategoryId: voiceCategoryId() }
})
