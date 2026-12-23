import { z } from 'zod'

/**
 * Fester Sprachkanal fürs Programm (z. B. „Event“; null = keiner, dann sind alle Discord-Events extern mit Ort).
 * Bestehende Discord-Events des Events ziehen mit, wenn eventId mitkommt.
 */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const body = await readValidatedBody(event, z.object({ voiceChannelId: z.string().regex(/^\d{5,25}$/).nullable(), eventId: z.number().int().positive().optional() }).parse)
  saveGamePlannerSettings({ eventVoiceChannelId: body.voiceChannelId })
  if (!body.eventId) return { ...programOverview(null), note: 'Gespeichert.' }
  const { notes } = discordConfigured() ? await syncProgramDiscordAll(body.eventId) : { notes: [] }
  return { ...programOverview(body.eventId), ...(notes.length ? { warning: notes.join('\n') } : { note: programEventIsCurrent(body.eventId) ? 'Gespeichert, Discord-Events angepasst.' : 'Gespeichert. Neue Discord-Events entstehen erst, wenn das Event das aktuelle ist.' }) }
})
