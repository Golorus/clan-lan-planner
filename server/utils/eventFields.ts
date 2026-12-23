import { z } from 'zod'
import { LOCAL_DATETIME } from '#shared/utils/eventTime'

const localDateTime = z.string().regex(LOCAL_DATETIME, 'Zeit im Format JJJJ-MM-TTTHH:mm')

/** Angaben eines Events; Ort max. 100 und Beschreibung max. 1000 Zeichen wie bei Discord. Ohne Vorgabewerte: fürs Bearbeiten (.partial()) */
export const eventFieldsPatchSchema = z.object({
  name: z.string().max(100),
  startsAt: localDateTime,
  endsAt: localDateTime,
  location: z.string().max(100),
  description: z.string().max(1000),
}).partial()

/** fürs Anlegen: Ort und Beschreibung dürfen fehlen */
export const eventFieldsSchema = z.object({
  name: z.string().max(100),
  startsAt: localDateTime,
  endsAt: localDateTime,
  location: z.string().max(100).default(''),
  description: z.string().max(1000).default(''),
})

/**
 * Events liegen höchstens so viele Jahre voraus: fängt Tippfehler wie 7202 statt 2027 ab, die erst Discord beim Anlegen
 * des Events (auch für Programmpunkte) ablehnen würde.
 */
export const MAX_YEARS_AHEAD = 5

/** bereinigt und prüft (Name vorhanden, Jahr plausibel, Ende nach Beginn); date = Starttag zum Sortieren */
export function eventFields(input: z.infer<typeof eventFieldsSchema>) {
  const name = cleanText(input.name)
  if (!name) throw createError({ statusCode: 400, statusMessage: 'Bitte einen Namen angeben.' })
  const maxYear = new Date().getFullYear() + MAX_YEARS_AHEAD
  for (const t of [input.startsAt, input.endsAt]) {
    const year = Number(t.slice(0, 4))
    if (year < 2000 || year > maxYear) throw createError({ statusCode: 400, statusMessage: `Jahr ${year} ist unplausibel: Beginn und Ende bitte zwischen 2000 und ${maxYear}.` })
  }
  if (input.endsAt <= input.startsAt) throw createError({ statusCode: 400, statusMessage: 'Das Ende muss nach dem Beginn liegen.' })
  return {
    name,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    date: input.startsAt.slice(0, 10),
    location: cleanText(input.location),
    description: input.description.replace(/\r\n/g, '\n').trim(),
  }
}
