import { eq } from 'drizzle-orm'
import { resolveRoles, type RoleConfig } from './roleGuard'

/**
 * In /orga gespeicherte Discord-Einstellungen (settings, Schlüssel „discord“): Event-Rolle (leer = aus der .env),
 * Kanal für Ankündigungen, der Text dafür, der Thread (an/aus, Kanal) und ob Kontaktpersonen immer hineinkommen.
 */
export interface DiscordSettings {
  eventRoleId: string | null
  announceChannelId: string | null
  announceBody: string
  /** privater Thread je Event (Standard) oder keiner */
  threadMode: 'privat' | 'keiner'
  /** Kanal für den Thread, z. B. #organisation; null = unter der Ankündigung im Ankündigungskanal */
  threadChannelId: string | null
  /** Kontaktpersonen immer im Thread (auch ohne Zusage); aus = nur Orga und Zugesagte */
  threadContacts: boolean
}

export const DEFAULT_ANNOUNCE = '@everyone {event} steht an: {datum}{ort}! Wer kommt mit? Sagt bis {frist} zu, mit dem Knopf hier oder im Planner, dort sucht ihr euch auch gleich euren Platz aus: {link}'

export function getDiscordSettings(): DiscordSettings {
  const row = useDb().select().from(tables.settings).where(eq(tables.settings.key, 'discord')).get()
  const saved = row ? JSON.parse(row.value) as Partial<DiscordSettings> : {}
  const id = (v: unknown) => typeof v === 'string' && /^\d{5,25}$/.test(v) ? v : null
  return {
    eventRoleId: id(saved.eventRoleId),
    announceChannelId: id(saved.announceChannelId),
    announceBody: typeof saved.announceBody === 'string' && saved.announceBody.trim() ? saved.announceBody : DEFAULT_ANNOUNCE,
    threadMode: saved.threadMode === 'keiner' ? 'keiner' : 'privat',
    threadChannelId: id(saved.threadChannelId),
    threadContacts: saved.threadContacts !== false,
  }
}

export function saveDiscordSettings(patch: Partial<DiscordSettings>) {
  const value = JSON.stringify({ ...getDiscordSettings(), ...patch })
  useDb().insert(tables.settings).values({ key: 'discord', value })
    .onConflictDoUpdate({ target: tables.settings.key, set: { value } }).run()
}

/** Orga-Rolle aus der .env, Event-Rolle aus /orga oder der .env; bei gleicher ID gilt keine (siehe roleGuard) */
export function roleConfig(): RoleConfig {
  const d = useRuntimeConfig().discord
  return resolveRoles(d.orgaRoleId, getDiscordSettings().eventRoleId || d.eventRoleId)
}
