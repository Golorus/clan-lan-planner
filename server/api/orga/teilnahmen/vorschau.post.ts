import { z } from 'zod'
import { matchNicks, parseNickList } from '#shared/utils/attendance'

const bodySchema = z.object({ nicks: z.string().max(20000) })

/** Prüft eine Liste von Nicks gegen die bekannten Personen, ohne etwas zu speichern */
export default defineEventHandler(async (event) => {
  await requireLeader(event)
  const { nicks } = await readValidatedBody(event, bodySchema.parse)
  const inputs = parseNickList(nicks)
  if (inputs.length > 500) throw createError({ statusCode: 400, statusMessage: 'Höchstens 500 Nicks auf einmal.' })
  const P = tables.persons
  const persons = useDb().select({ id: P.id, nick: P.nick, discordName: P.discordName }).from(P).all()
  return { matches: matchNicks(inputs, persons) }
})
