/**
 * Gemeinsame Spielrunden vor Ort (Discord: /spielen, /spiele), der Teil ohne Datenbank:
 * Uhrzeit lesen, Karte und Knöpfe bauen, Spiele für die Auswahl sortieren. Server-Teil: ../server/utils/spielrunden.ts.
 */
import { berlinToUtcIso, utcToBerlinLocal } from '../../../shared/utils/eventTime'

/** Erinnerung so lange vor dem Start */
export const REMIND_BEFORE_MS = 15 * 60_000
/** so lange nach dem Start kann man noch dazukommen, danach gilt die Runde als gespielt */
export const OPEN_AFTER_START_MS = 30 * 60_000
/** weiter als so weit im Voraus wird keine Runde angesetzt */
export const MAX_AHEAD_MS = 24 * 60 * 60_000
/** feste Runden als Discord-Event (Orga) dürfen so weit im Voraus liegen */
export const MAX_AHEAD_EVENT_MS = 14 * 24 * 60 * 60_000
export const MAX_PLAYERS = 64
/** Sprachkanal einer Runde: spätestens so lange nach dem Start löscht der Bot ihn (sonst per „Runde beendet“) */
export const VOICE_KEEP_MS = 4 * 60 * 60_000
/** höchstens so viele Sprachkanäle für Runden gleichzeitig */
export const MAX_VOICE_CHANNELS = 10

const WEEKDAYS = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa']
const aheadText = (ms: number) => ms > MAX_AHEAD_MS ? `Höchstens ${Math.round(ms / 86_400_000)} Tage im Voraus.` : 'Höchstens 24 Stunden im Voraus.'

/**
 * Zeit aus /spielen zeit:… lesen: leer oder „jetzt“, „in 30 min“, „in 2 h“, „+45“, „20:30“, „20.30“, „20 Uhr“,
 * mit Tag davor auch „Sa 20:00“ oder „13.12. 20:00“ (für feste Runden weiter im Voraus).
 * Eine Uhrzeit ohne Tag, die heute schon vorbei ist (mehr als 5 Minuten), gilt für morgen, damit Runden nach Mitternacht gehen.
 */
export function parseRoundTime(input: string | undefined | null, now: Date, maxAhead = MAX_AHEAD_MS): { at: Date } | { error: string } {
  let s = String(input ?? '').trim().toLocaleLowerCase('de').replace(/\s+/g, ' ')
  if (!s || s === 'jetzt' || s === 'sofort' || s === 'gleich') return { at: now }

  const rel = /^(?:in |\+ ?)(\d{1,3}(?:[.,]\d)?) ?(m|min|minute|minuten|h|std|stunde|stunden)?$/.exec(s)
  if (rel) {
    const n = Number(rel[1]!.replace(',', '.'))
    const hours = !!rel[2] && /^(h|std|stunde|stunden)$/.test(rel[2])
    const ms = Math.round(n * (hours ? 3_600_000 : 60_000))
    if (ms > maxAhead) return { error: aheadText(maxAhead) }
    return { at: new Date(now.getTime() + ms) }
  }

  // Tag davor: Wochentag („sa“, „samstag“, „sa.“) oder Datum („13.12.“, „13.12.2026“), dann Leerzeichen und Uhrzeit
  let day: string | null = null
  const today = utcToBerlinLocal(now).slice(0, 10)
  const wd = /^(mo|di|mi|do|fr|sa|so)[a-zä]*\.?,? (.+)$/.exec(s)
  const dm = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?,? (.+)$/.exec(s)
  if (wd) {
    const todayNo = new Date(`${today}T12:00:00Z`).getUTCDay()
    const diff = (WEEKDAYS.indexOf(wd[1]!) - todayNo + 7) % 7
    day = new Date(Date.parse(`${today}T12:00:00Z`) + diff * 86_400_000).toISOString().slice(0, 10)
    s = wd[2]!
  }
  else if (dm) {
    const d = Number(dm[1])
    const mo = Number(dm[2])
    let y = dm[3] ? Number(dm[3]) : Number(today.slice(0, 4))
    if (!dm[3] && `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` < today) y++
    day = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const check = new Date(`${day}T12:00:00Z`)
    if (Number.isNaN(check.getTime()) || check.getUTCDate() !== d || check.getUTCMonth() + 1 !== mo) return { error: 'Dieses Datum gibt es nicht.' }
    s = dm[4]!
  }

  const clock = /^(\d{1,2})(?:[:.](\d{2}))?(?: ?uhr)?$/.exec(s)
  if (clock) {
    const h = Number(clock[1])
    const m = Number(clock[2] ?? 0)
    if (h > 23 || m > 59) return { error: 'Diese Uhrzeit gibt es nicht.' }
    const hhmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    let at = new Date(berlinToUtcIso(`${day ?? today}T${hhmm}`))
    if (at.getTime() < now.getTime() - 5 * 60_000) {
      // ohne Tag: morgen; „heute“ per Wochentag, aber schon vorbei: nächste Woche
      if (!day) at = new Date(berlinToUtcIso(`${utcToBerlinLocal(now.getTime() + 24 * 3_600_000).slice(0, 10)}T${hhmm}`))
      else if (wd) at = new Date(berlinToUtcIso(`${new Date(Date.parse(`${day}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)}T${hhmm}`))
      else return { error: 'Dieser Zeitpunkt ist schon vorbei.' }
    }
    if (at.getTime() - now.getTime() > maxAhead) return { error: aheadText(maxAhead) }
    return { at }
  }
  return { error: 'Die Zeit verstehe ich nicht. Beispiele: jetzt, 20:30, in 30 min, Sa 20:00.' }
}

/** Link zum Spiel prüfen (Orga › Spiele): nur http(s), höchstens 200 Zeichen. null = keiner angegeben */
export function parseRoundLink(input: string | undefined | null): { link: string | null } | { error: string } {
  const s = String(input ?? '').trim()
  if (!s) return { link: null }
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
  }
  catch {
    return { error: 'Der Link sieht nicht wie eine Webadresse aus (z. B. https://…).' }
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return { error: 'Nur Links mit https:// oder http:// gehen.' }
  if (url.href.length > 200) return { error: 'Der Link ist zu lang (höchstens 200 Zeichen).' }
  return { link: url.href }
}

/**
 * Wann erinnert wird: 15 Minuten vor dem Start. Startet die Runde früher als das (z. B. „jetzt“),
 * gibt es keine feste Erinnerung; dann pingt der Bot, sobald die Runde voll ist.
 */
export function remindAtFor(startsAt: Date, createdAt: Date): Date | null {
  const at = startsAt.getTime() - REMIND_BEFORE_MS
  return at > createdAt.getTime() + 60_000 ? new Date(at) : null
}

export interface RoundView {
  id: number
  game: string
  mode: string
  number: number
  /** die wievielte Runde dieses Spiels auf dieser LAN (abgesagte zählen nicht), fürs Hochzählen im Titel */
  played?: number
  startsAt: Date
  maxPlayers: number
  minPlayers: number | null
  note: string | null
  createdBy: string
  status: 'offen' | 'gestartet' | 'abgesagt'
  /** Discord-IDs in Anmelde-Reihenfolge */
  players: string[]
  /** Link zur nächsten Runde derselben Reihe, falls diese voll ist */
  nextUrl?: string | null
  /** Link zur Runde davor (bei Runde 2, 3 …) */
  prevUrl?: string | null
  /** eigener Sprachkanal der Runde (vom Bot angelegt), solange es ihn gibt */
  voiceChannelId?: string | null
  /** Link zum Spiel (z. B. Steam-Shopseite), aus der Spieleliste */
  link?: string | null
  /** Discord-Event der Runde (feste Runde) */
  eventUrl?: string | null
}

const unix = (d: Date) => Math.floor(d.getTime() / 1000)

/** Titelzeile, auch für Erinnerungen und Sprachkanal: „Dota 2 #7 · 5-Stack“, bei Folgerunden „… · Runde 2“ */
export function roundTitle(r: Pick<RoundView, 'game' | 'mode' | 'number' | 'played'>) {
  return `${r.game}${r.played ? ` #${r.played}` : ''} · ${r.mode}${r.number > 1 ? ` · Runde ${r.number}` : ''}`
}

/**
 * Name des Sprachkanals: Titel mit Zähler und Startzeit, z. B. „Dota 2 #7 · 5-Stack · 21:30“, damit zwei Runden
 * desselben Spiels auseinanderzuhalten sind und man den Kanal der Karte zuordnen kann. Heißt trotzdem schon ein
 * offener Kanal so, wird angehängt: „… · 21:30 (2)“.
 */
export function voiceChannelName(r: Pick<RoundView, 'game' | 'mode' | 'number' | 'played' | 'startsAt'>, taken: Iterable<string> = []) {
  const base = `${roundTitle(r)} · ${utcToBerlinLocal(r.startsAt).slice(11, 16)}`.slice(0, 90)
  const used = new Set(taken)
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base} (${n})`)) n++
  return `${base} (${n})`
}

/** Text der Karte im Kanal. Erwähnungen zeigen nur Namen; gepingt wird nicht (allowed_mentions leer). */
export function roundCardText(r: RoundView, now = new Date()) {
  const full = r.players.length >= r.maxPlayers
  const lines: string[] = []
  const title = `**${roundTitle(r)}**`
  lines.push(r.status === 'abgesagt' ? `🎮 ~~${title}~~ · abgesagt` : `🎮 ${title}`)
  const when = r.startsAt.getTime() <= now.getTime() + 60_000 && r.status === 'offen'
    ? `<t:${unix(r.startsAt)}:t>, jetzt`
    : `<t:${unix(r.startsAt)}:t> (<t:${unix(r.startsAt)}:R>)`
  lines.push(`🕗 ${when} · 👥 ${r.players.length}/${r.maxPlayers}${r.minPlayers ? ` (ab ${r.minPlayers})` : ''} · von <@${r.createdBy}>`)
  if (r.note) lines.push(`📝 ${r.note}`)
  if (r.voiceChannelId && r.status !== 'abgesagt') lines.push(`🔊 Sprachkanal: <#${r.voiceChannelId}>`)
  lines.push(r.players.length ? `Dabei: ${r.players.map(id => `<@${id}>`).join(', ')}` : 'Noch niemand dabei.')
  if (r.status === 'gestartet') lines.push('▶️ Gestartet. Viel Spaß!')
  else if (r.status === 'offen' && full) lines.push(r.nextUrl ? `✅ Voll. Weiter geht's in der nächsten Runde: ${r.nextUrl}` : '✅ Voll. Wer noch will, macht mit „Bin dabei“ die nächste Runde auf.')
  else if (r.status === 'offen' && r.minPlayers && r.players.length < r.minPlayers) lines.push(`Es fehlen noch ${r.minPlayers - r.players.length}.`)
  if (r.prevUrl) lines.push(`↩️ Runde davor: ${r.prevUrl}`)
  return lines.join('\n').slice(0, 2000)
}

/** custom_id der Knöpfe: sr:dabei|raus|ab|ende:<runde> */
export type RoundButton = { action: 'dabei' | 'raus' | 'ab' | 'ende', roundId: number }

export function parseRoundButton(id: string): RoundButton | null {
  const m = /^sr:(dabei|raus|ab|ende):(\d{1,12})$/.exec(id)
  return m ? { action: m[1] as RoundButton['action'], roundId: Number(m[2]) } : null
}

/**
 * Knöpfe unter der Karte: solange die Runde offen ist „Bin dabei“, „Raus“, „Absagen“; hat sie einen Sprachkanal,
 * dazu „Runde beendet“ (löscht ihn), auch noch nach dem Start.
 */
export function roundButtons(r: Pick<RoundView, 'id' | 'status' | 'players' | 'maxPlayers' | 'voiceChannelId' | 'link' | 'eventUrl'>) {
  const end = { type: 2, style: 2, label: 'Runde beendet', custom_id: `sr:ende:${r.id}` }
  if (r.status === 'abgesagt') return []
  // Link und Discord-Event als Link-Knöpfe in eigener Reihe (Discord: höchstens 5 Knöpfe je Reihe)
  const links = [
    ...(r.link ? [{ type: 2, style: 5, label: /(^|\.)steampowered\.com$|(^|\.)steamcommunity\.com$/.test(new URL(r.link).hostname) ? '🛒 Steam' : '🔗 Zum Spiel', url: r.link }] : []),
    ...(r.eventUrl ? [{ type: 2, style: 5, label: '📅 Discord-Event', url: r.eventUrl }] : []),
  ]
  const linkRow = links.length ? [{ type: 1, components: links }] : []
  if (r.status === 'gestartet') return [...(r.voiceChannelId ? [{ type: 1, components: [end] }] : []), ...linkRow]
  const full = r.players.length >= r.maxPlayers
  return [{ type: 1, components: [
    { type: 2, style: full ? 1 : 3, label: full ? 'Bin dabei (nächste Runde)' : 'Bin dabei', custom_id: `sr:dabei:${r.id}` },
    { type: 2, style: 2, label: 'Raus', custom_id: `sr:raus:${r.id}` },
    { type: 2, style: 4, label: 'Absagen', custom_id: `sr:ab:${r.id}` },
    ...(r.voiceChannelId ? [end] : []),
  ] }, ...linkRow]
}

/** Wann der Sprachkanal einer Runde spätestens weg muss */
export function voiceDue(r: Pick<RoundView, 'status' | 'startsAt'>, now: Date) {
  return r.status === 'abgesagt' || now.getTime() >= r.startsAt.getTime() + VOICE_KEEP_MS
}

export interface GameStat { name: string, playedLast: number, playedNow: number, lastPlayedAt: number | null }

/** Reihenfolge in der Auswahl: diesmal oder letztes Mal gespielt zuerst (nach Häufigkeit), dann zuletzt gespielt, dann ABC */
export function sortGames<T extends GameStat>(games: T[]) {
  return [...games].sort((a, b) =>
    (b.playedNow + b.playedLast) - (a.playedNow + a.playedLast)
    || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0)
    || a.name.localeCompare(b.name, 'de'))
}

/** Name in der Auswahl: „Dota 2 · letztes Mal 3×“ */
export function gameChoiceLabel(g: GameStat) {
  const parts: string[] = []
  if (g.playedNow) parts.push(`diesmal ${g.playedNow}×`)
  if (g.playedLast) parts.push(`letztes Mal ${g.playedLast}×`)
  return parts.length ? `${g.name} · ${parts.join(', ')}` : g.name
}
