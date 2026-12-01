import { and, eq } from 'drizzle-orm'

/**
 * Knopf „Bin dabei“ unter der Ankündigung im Kanal (custom_id an:zu|ab:<event>). Wer drückt, sagt Discord;
 * die Antwort sieht nur diese Person (kein öffentlicher Zähler).
 * Bekannte Personen (Nick und Kontaktperson stehen im Planner) sagen direkt zu, mit denselben Regeln wie im Planner:
 * Zugang (Clan-Rolle oder Freigabe), Bedarfsabfrage offen, Plätze frei. Die Event-Rolle und der Thread folgen der
 * Zusage wie gewohnt. Neue Personen bekommen den Link zur Anmeldung im Planner, wo sie Nick und Kontaktperson angeben.
 */

export interface AnnounceAnswer {
  /** true = die Person ist jetzt zugesagt (bzw. war es schon); dann „Doch nicht dabei“ anbieten */
  joined: boolean
  text: string
}

const GATE: Record<string, string> = {
  not_member: 'Du bist freigegeben, aber noch nicht auf unserem Discord-Server. Melde dich im Planner an, dort kannst du beitreten.',
  approval_needed: 'Der Planner ist nur für Leute, die wir kennen. Frag im Planner eine Freigabe bei deiner Kontaktperson an.',
  approval_pending: 'Deine Anfrage wartet noch auf Freigabe durch deine Kontaktperson.',
  approval_rejected: 'Deine Anfrage wurde nicht freigegeben. Bei Fragen wende dich an die Orga.',
  unknown: 'Discord ist gerade nicht erreichbar, bitte gleich noch einmal drücken.',
}

/** „Bin dabei“ bzw. „Doch nicht dabei“ aus der Ankündigung */
export async function answerAnnouncement(discordId: string, eventId: number, join: boolean): Promise<AnnounceAnswer> {
  const db = useDb()
  const ev = currentEvent(db)
  if (!ev || ev.id !== eventId) return { joined: false, text: 'ℹ️ Diese Ankündigung ist nicht mehr aktuell. Was gerade ansteht, steht im Planner.' }
  const person = findPersonByDiscordId(db, discordId)
  const R = tables.registrations
  const existing = person ? db.select().from(R).where(and(eq(R.eventId, ev.id), eq(R.personId, person.id))).get() : undefined

  if (!join) {
    if (!existing || existing.status !== 'zugesagt') return { joined: false, text: 'ℹ️ Du warst nicht zugesagt.' }
    setStatusByButton(discordId, existing.id, 'abgesagt')
    return { joined: false, text: `❌ Alles klar, du bist für ${ev.name} wieder abgemeldet. Zusagen geht weiter hier oder im Planner.` }
  }

  if (existing?.status === 'zugesagt') return { joined: true, text: `ℹ️ Du bist bei ${ev.name} schon dabei.` }
  // Neu oder ohne Kontaktperson: Anmeldung im Planner (dort Nick, Kontaktperson, ggf. Freigabe)
  if (!person || !person.contactId) {
    return { joined: false, text: `👋 Schön, dass du mitwillst! Melde dich einmal im Planner an (Nick und Kontaktperson), dann bist du dabei.` }
  }
  const { access } = await accessOf(discordId)
  if (access !== 'ok') return { joined: false, text: `ℹ️ ${GATE[access] ?? 'Das geht gerade nicht.'}` }

  const registrationId = existing?.id ?? db.transaction(tx => addParticipation(tx, { discordId, name: person.nick }, person.id))
  const { changed } = setStatusByButton(discordId, registrationId, 'zugesagt')
  return { joined: true, text: changed ? `✅ Super, du bist bei ${ev.name} dabei! Such dir jetzt deinen Platz aus.` : `ℹ️ Du bist bei ${ev.name} schon dabei.` }
}
