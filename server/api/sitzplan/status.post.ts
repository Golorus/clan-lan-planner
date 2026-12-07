import { z } from 'zod'

const bodySchema = z.object({
  /** leer = die eigene Teilnahme */
  registrationId: z.number().int().positive().optional(),
  status: z.enum(['offen', 'zugesagt', 'abgesagt']),
})

/**
 * Status einer Teilnahme setzen: „Bin dabei“ / „Bin nicht dabei“ für sich selbst, absagen auch als Kontaktperson
 * für die eigenen Leute, alles als Orga. Fristen und Rechte prüft checkStatus (shared/utils/registration.ts).
 */
export default defineEventHandler(async (event) => {
  const actor = await requireActor(event)
  if (!actor.isLeader) limitParticipant(event, actor.discordId)
  const body = await readValidatedBody(event, bodySchema.parse)
  const id = resolveRegistrationId(actor, body.registrationId)
  const own = findRegistrationById(useDb(), id)?.discordId === actor.discordId
  // Wer selbst zusagt, muss auf unserem Discord-Server sein; die Orga darf trotzdem eintragen und bekommt einen Hinweis
  if (body.status === 'zugesagt' && own && !actor.isLeader) await requireGuildMember(actor.discordId)
  const result = setStatus(actor, id, body.status)
  const warning = body.status === 'zugesagt' && actor.isLeader && !own && result.changed ? await notMemberWarning(id) : null
  return { ...result, warning }
})
