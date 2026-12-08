import { and, asc, desc, eq, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm'
import {
  gameChoiceLabel, MAX_AHEAD_EVENT_MS, MAX_AHEAD_MS, MAX_PLAYERS, MAX_VOICE_CHANNELS, OPEN_AFTER_START_MS, parseRoundButton, parseRoundLink, parseRoundTime, REMIND_BEFORE_MS,
  remindAtFor, roundButtons, roundCardText, roundTitle, sortGames, voiceChannelName, VOICE_KEEP_MS, voiceDue, type GameStat, type RoundView,
} from '../../shared/spielrunden'
import type { ButtonPress, CommandInteraction, DiscordCommand } from '../../../../server/utils/discordCommands'

/**
 * Gemeinsame Spielrunden vor Ort: /spielen macht eine Runde auf, der Bot postet sie als Karte in den Spielkanal
 * (/orga › Spiele), Knöpfe „Bin dabei“, „Raus“, „Absagen“. Ist eine Runde voll, macht „Bin dabei“ die nächste auf.
 * 15 Minuten vor dem Start erinnert der Bot die Spieler im Kanal; 30 Minuten nach dem Start gilt sie als gespielt.
 * Mitmachen dürfen Zugesagte des aktuellen Events und die Orga. Text und Knöpfe: ../../shared/spielrunden.ts.
 * Ist eine Kategorie für Sprachkanäle gewählt, bekommt jede Runde einen eigenen Sprachkanal mit ihrem Namen. Der Bot löscht
 * ihn bei „Runde beendet“, beim Absagen und spätestens 4 Stunden nach dem Start (Takt, auch gleich nach dem Start des Servers).
 * Er fasst nur Kanäle an, deren ID er beim Anlegen gespeichert hat. Wer im Kanal ist, sieht der Bot nicht (kein Gateway).
 */

const STRING = 3
const INTEGER = 4
const BOOLEAN = 5
const MESSAGE = 4
const UPDATE_MESSAGE = 7
const EPHEMERAL = 64

const G = tables.games
const M = tables.gameModes
const R = tables.gameRounds
const P = tables.gameRoundPlayers

const reply = (text: string) => ({ type: MESSAGE, data: { content: text.slice(0, 2000), flags: EPHEMERAL, allowed_mentions: { parse: [] } } })
const norm = (s: string) => s.trim().replace(/\s+/g, ' ')
const same = (a: string, b: string) => norm(a).toLocaleLowerCase('de') === norm(b).toLocaleLowerCase('de')

interface GamePlannerSettings { channelId: string | null, voiceCategoryId: string | null, eventVoiceChannelId: string | null }

const discordId = (v: unknown) => typeof v === 'string' && /^\d{5,25}$/.test(v.trim()) ? v.trim() : null

/**
 * Einstellungen des Moduls (settings, Schlüssel „gamePlanner“): Spielkanal für die Karten und Kategorie für die
 * Sprachkanäle, beides aus /orga › Spiele, und der feste Sprachkanal fürs Programm (/orga › Programm). Was dort nicht
 * gesetzt ist, kommt aus der .env (NUXT_GAME_PLANNER_CHANNEL_ID, NUXT_GAME_PLANNER_VOICE_CATEGORY_ID,
 * NUXT_GAME_PLANNER_EVENT_VOICE_CHANNEL_ID), z. B. für eine Testseite mit frischer Datenbank.
 */
function settings(): GamePlannerSettings {
  const row = useDb().select().from(tables.settings).where(eq(tables.settings.key, 'gamePlanner')).get()
  const saved = row ? JSON.parse(row.value) as Partial<Record<keyof GamePlannerSettings, unknown>> : {}
  const env = (useRuntimeConfig().gamePlanner ?? {}) as Partial<Record<keyof GamePlannerSettings, unknown>>
  return {
    channelId: discordId(saved.channelId) ?? discordId(env.channelId),
    voiceCategoryId: discordId(saved.voiceCategoryId) ?? discordId(env.voiceCategoryId),
    eventVoiceChannelId: discordId(saved.eventVoiceChannelId) ?? discordId(env.eventVoiceChannelId),
  }
}

export function playChannelId(): string | null {
  return settings().channelId
}

export function voiceCategoryId(): string | null {
  return settings().voiceCategoryId
}

/** Fester Sprachkanal fürs Programm (z. B. „Event“): Discord-Events von Online-Punkten und Turnieren hängen dort */
export function programVoiceChannelId(): string | null {
  return settings().eventVoiceChannelId
}

export function saveGamePlannerSettings(patch: Partial<GamePlannerSettings & { seeded: string[] }>) {
  const row = useDb().select().from(tables.settings).where(eq(tables.settings.key, 'gamePlanner')).get()
  const value = JSON.stringify({ ...(row ? JSON.parse(row.value) as object : {}), ...patch })
  useDb().insert(tables.settings).values({ key: 'gamePlanner', value }).onConflictDoUpdate({ target: tables.settings.key, set: { value } }).run()
}

/**
 * Darf der Bot selbst posten und Sprachkanäle anlegen? Sobald er eingerichtet ist, auch im Demo-Betrieb: Die QA-Seite
 * hat einen eigenen Test-Bot auf einem Test-Server, und ohne ihn ließen sich Spielkanal und Sprachkanäle dort nicht prüfen.
 */
function botCanPost() {
  return discordConfigured()
}

/** Zugesagt zum aktuellen Event oder Orga */
export async function canPlay(discordId: string) {
  const ev = currentEvent()
  if (ev) {
    const reg = useDb().select({ status: tables.registrations.status }).from(tables.registrations)
      .innerJoin(tables.persons, eq(tables.persons.id, tables.registrations.personId))
      .where(and(eq(tables.registrations.eventId, ev.id), eq(tables.persons.discordId, discordId))).get()
    if (reg?.status === 'zugesagt') return true
  }
  return isLeader(discordId)
}

// ── Spiele und Modi ──

export function findGame(name: string) {
  return useDb().select().from(G).all().find(g => same(g.name, name)) ?? null
}

function activeModes(gameId: number) {
  return useDb().select().from(M).where(and(eq(M.gameId, gameId), eq(M.archived, false))).orderBy(asc(M.maxPlayers), asc(M.name)).all()
}

function findMode(gameId: number, name: string) {
  return useDb().select().from(M).where(eq(M.gameId, gameId)).all().find(m => same(m.name, name)) ?? null
}

// ── Spieleliste pflegen (Orga-Seite) ──

const fail = (statusMessage: string, statusCode = 400) => createError({ statusCode, statusMessage })
const cleanName = (s: string) => norm(s).slice(0, 60)

function checkSeats(max: number, min: number | null) {
  if (!Number.isInteger(max) || max < 1 || max > MAX_PLAYERS) throw fail(`Plätze: 1 bis ${MAX_PLAYERS}.`)
  if (min !== null && (!Number.isInteger(min) || min < 1 || min > max)) throw fail('„Ab“ muss zwischen 1 und den Plätzen liegen.')
}

/** Alle Spiele mit ihren aktiven Modi, auch Spiele ohne Modus (zum Ergänzen) */
export function gameCatalog() {
  const db = useDb()
  const modes = db.select().from(M).where(eq(M.archived, false)).orderBy(asc(M.maxPlayers), asc(M.name)).all()
  return db.select().from(G).all()
    .map(g => ({ id: g.id, name: g.name, link: g.link, modes: modes.filter(m => m.gameId === g.id).map(m => ({ id: m.id, name: m.name, max: m.maxPlayers, min: m.minPlayers })) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

/**
 * Spiel umbenennen und/oder Link setzen (z. B. Steam-Shopseite; leer = keiner). Ein anderes Spiel mit dem Namen
 * darf es nicht geben. Nicht mitgeschickt = bleibt.
 */
export function updateGame(id: number, o: { name?: string, link?: string | null }) {
  const db = useDb()
  if (!db.select().from(G).where(eq(G.id, id)).get()) throw fail('Spiel nicht gefunden.', 404)
  const patch: Partial<typeof G.$inferInsert> = {}
  if (o.name !== undefined) {
    const n = cleanName(o.name)
    if (!n) throw fail('Name fehlt.')
    const other = findGame(n)
    if (other && other.id !== id) throw fail(`„${other.name}“ gibt es schon.`, 409)
    patch.name = n
  }
  if (o.link !== undefined) {
    const l = parseRoundLink(o.link)
    if ('error' in l) throw fail(l.error)
    patch.link = l.link
  }
  if (Object.keys(patch).length) db.update(G).set(patch).where(eq(G.id, id)).run()
}

/**
 * Modus hinzufügen. Ein unbekanntes Spiel wird dabei angelegt. Gab es den Modus schon (auch entfernt), wird er
 * mit den neuen Plätzen zurückgeholt, statt doppelt angelegt.
 */
export function addMode(o: { game: string, name: string, max: number, min: number | null }, by: string | null) {
  const gameName = cleanName(o.game)
  const name = cleanName(o.name)
  if (!gameName || !name) throw fail('Spiel und Modus brauchen einen Namen.')
  checkSeats(o.max, o.min)
  const db = useDb()
  return db.transaction((tx) => {
    const game = findGame(gameName) ?? tx.insert(G).values({ name: gameName, createdBy: by, createdAt: new Date() }).returning().get()
    const old = findMode(game.id, name)
    if (old && !old.archived) throw fail(`${game.name} hat „${old.name}“ schon.`, 409)
    if (old) tx.update(M).set({ archived: false, maxPlayers: o.max, minPlayers: o.min }).where(eq(M.id, old.id)).run()
    else tx.insert(M).values({ gameId: game.id, name, maxPlayers: o.max, minPlayers: o.min }).run()
    return game.id
  })
}

/** Modus umbenennen und Plätze ändern; gilt für neue Runden */
export function updateMode(id: number, o: { name: string, max: number, min: number | null }) {
  const db = useDb()
  const mode = db.select().from(M).where(eq(M.id, id)).get()
  if (!mode || mode.archived) throw fail('Modus nicht gefunden.', 404)
  const name = cleanName(o.name)
  if (!name) throw fail('Name fehlt.')
  checkSeats(o.max, o.min)
  const other = findMode(mode.gameId, name)
  if (other && other.id !== id) throw fail(`„${other.name}“ gibt es bei diesem Spiel schon${other.archived ? ' (entfernt; neu hinzufügen holt ihn zurück)' : ''}.`, 409)
  db.update(M).set({ name, maxPlayers: o.max, minPlayers: o.min }).where(eq(M.id, id)).run()
}

/** Modus aus der Auswahl nehmen; gespielte Runden bleiben im Verlauf */
export function removeMode(id: number) {
  const r = useDb().update(M).set({ archived: true }).where(eq(M.id, id)).run()
  if (!r.changes) throw fail('Modus nicht gefunden.', 404)
}

/** Das Event „letztes Mal“: das jüngste andere Event, in dem schon gespielt wurde */
function lastEventId(currentId: number | null) {
  const row = useDb().select({ id: tables.events.id }).from(tables.events)
    .innerJoin(R, eq(R.eventId, tables.events.id))
    .where(and(eq(R.status, 'gestartet'), currentId ? ne(tables.events.id, currentId) : undefined))
    .orderBy(desc(tables.events.date), desc(tables.events.id)).limit(1).get()
  return row?.id ?? null
}

/** Alle Spiele mit aktiven Modi und wie oft sie diesmal bzw. beim letzten Mal gespielt wurden */
export function gameStats() {
  const db = useDb()
  const cur = currentEvent()?.id ?? null
  const last = lastEventId(cur)
  const played = db.select({ gameId: R.gameId, eventId: R.eventId, n: sql<number>`count(*)`, latest: sql<number>`max(${R.startsAt})` })
    .from(R).where(eq(R.status, 'gestartet')).groupBy(R.gameId, R.eventId).all()
  const modes = db.select().from(M).where(eq(M.archived, false)).orderBy(asc(M.maxPlayers), asc(M.name)).all()
  const out = db.select().from(G).all().map((g) => {
    const rows = played.filter(p => p.gameId === g.id)
    const stat: GameStat & { id: number, modes: typeof modes } = {
      id: g.id,
      name: g.name,
      playedNow: cur ? rows.filter(p => p.eventId === cur).reduce((n, p) => n + p.n, 0) : 0,
      playedLast: last ? rows.filter(p => p.eventId === last).reduce((n, p) => n + p.n, 0) : 0,
      lastPlayedAt: rows.length ? Math.max(...rows.map(p => Number(p.latest))) : null,
      modes: modes.filter(m => m.gameId === g.id),
    }
    return stat
  }).filter(g => g.modes.length)
  return { games: sortGames(out), lastEventName: last ? db.select({ name: tables.events.name }).from(tables.events).where(eq(tables.events.id, last)).get()?.name ?? null : null }
}

/**
 * Spiele aus runtimeConfig.gamesSeed anlegen, die es noch nicht gibt; Bestehendes bleibt unangetastet. Jeder
 * Seed-Name wird nur einmal angelegt (gemerkt in settings gamePlanner.seeded): Benennt die Orga „Dota 2“ in
 * Orga › Spiele um, kommt es beim nächsten Start nicht als zweites Spiel zurück.
 */
export function seedGames() {
  const seed = useRuntimeConfig().gamesSeed as { name?: unknown, link?: unknown, modes?: { name?: unknown, max?: unknown, min?: unknown }[] }[] | undefined
  if (!Array.isArray(seed)) return 0
  const db = useDb()
  const row = db.select().from(tables.settings).where(eq(tables.settings.key, 'gamePlanner')).get()
  const saved = row ? JSON.parse(row.value) as { seeded?: unknown } : {}
  const seeded = new Set(Array.isArray(saved.seeded) ? saved.seeded.filter((x): x is string => typeof x === 'string') : [])
  const key = (n: string) => norm(n).toLocaleLowerCase('de')
  const before = seeded.size
  let added = 0
  for (const g of seed) {
    const name = norm(String(g?.name ?? '')).slice(0, 60)
    const modes = (Array.isArray(g?.modes) ? g.modes : [])
      .map(m => ({ name: norm(String(m?.name ?? '')).slice(0, 60), max: Number(m?.max), min: m?.min === undefined ? null : Number(m.min) }))
      .filter(m => m.name && Number.isInteger(m.max) && m.max >= 1 && m.max <= MAX_PLAYERS)
    if (!name || !modes.length || seeded.has(key(name))) continue
    seeded.add(key(name))
    if (findGame(name)) continue
    db.transaction((tx) => {
      const link = typeof g?.link === 'string' ? parseRoundLink(g.link) : { link: null }
      const row = tx.insert(G).values({ name, link: 'link' in link ? link.link : null, createdAt: new Date() }).returning().get()
      for (const m of modes) tx.insert(M).values({ gameId: row.id, name: m.name, maxPlayers: m.max, minPlayers: m.min && Number.isInteger(m.min) && m.min > 0 ? Math.min(m.min, m.max) : null }).run()
    })
    added++
  }
  if (seeded.size !== before) saveGamePlannerSettings({ seeded: [...seeded] })
  return added
}

// ── Runden ──

type RoundRow = typeof R.$inferSelect

function playersOf(roundId: number) {
  return useDb().select({ discordId: P.discordId }).from(P).where(eq(P.roundId, roundId)).orderBy(asc(P.joinedAt), asc(P.id)).all().map(p => p.discordId)
}

function messageUrl(r: Pick<RoundRow, 'channelId' | 'messageId'> | null | undefined) {
  return r?.channelId && r.messageId ? channelUrl(r.channelId, r.messageId) : null
}

/** Nächste Runde derselben Reihe (höhere Nummer, noch offen) */
function nextInSeries(r: RoundRow) {
  return useDb().select().from(R).where(and(eq(R.seriesId, r.seriesId ?? r.id), eq(R.status, 'offen'), sql`${R.number} > ${r.number}`))
    .orderBy(asc(R.number)).all()
}

/** Die wievielte nicht abgesagte Runde dieses Spiels auf dieser LAN (nach Anlage-Reihenfolge) */
function playedCount(r: RoundRow) {
  return useDb().select({ n: sql<number>`count(*)` }).from(R).where(and(
    eq(R.gameId, r.gameId), r.eventId == null ? isNull(R.eventId) : eq(R.eventId, r.eventId),
    ne(R.status, 'abgesagt'), lte(R.id, r.id),
  )).get()?.n ?? 1
}

export function roundView(r: RoundRow): RoundView {
  const db = useDb()
  const g = db.select({ name: G.name, link: G.link }).from(G).where(eq(G.id, r.gameId)).get()
  const game = g?.name ?? '?'
  const mode = db.select({ name: M.name }).from(M).where(eq(M.id, r.modeId)).get()?.name ?? '?'
  const next = nextInSeries(r)[0]
  const prev = r.number > 1
    ? db.select().from(R).where(and(sql`coalesce(${R.seriesId}, ${R.id}) = ${r.seriesId ?? r.id}`, eq(R.number, r.number - 1))).get()
    : null
  return {
    id: r.id, game, mode, number: r.number, played: r.status === 'abgesagt' ? undefined : playedCount(r), startsAt: r.startsAt, maxPlayers: r.maxPlayers, minPlayers: r.minPlayers,
    note: r.note, createdBy: r.createdBy, status: r.status, players: playersOf(r.id), nextUrl: messageUrl(next), prevUrl: messageUrl(prev),
    voiceChannelId: r.voiceChannelId, link: g?.link ?? null, eventUrl: r.discordEventId ? discordEventUrl(r.discordEventId) : null,
  }
}

function card(r: RoundRow) {
  const v = roundView(r)
  return { content: roundCardText(v), components: roundButtons(v) }
}

function loadRound(id: number) {
  return useDb().select().from(R).where(eq(R.id, id)).get() ?? null
}

interface NewRound { gameId: number, modeId: number, startsAt: Date, maxPlayers: number, minPlayers: number | null, note: string | null, createdBy: string, seriesId?: number | null, number?: number, asEvent?: boolean }

export function createRound(n: NewRound) {
  const db = useDb()
  const now = new Date()
  return db.transaction((tx) => {
    const r = tx.insert(R).values({
      eventId: currentEvent(tx)?.id ?? null, gameId: n.gameId, modeId: n.modeId, seriesId: n.seriesId ?? null, number: n.number ?? 1,
      startsAt: n.startsAt, maxPlayers: n.maxPlayers, minPlayers: n.minPlayers, note: n.note, createdBy: n.createdBy, asEvent: n.asEvent ?? false,
      remindAt: remindAtFor(n.startsAt, now), createdAt: now,
    }).returning().get()
    tx.insert(P).values({ roundId: r.id, discordId: n.createdBy, joinedAt: now }).run()
    return r
  })
}

/** Karte selbst in den Spielkanal posten; false = geht nicht (kein Bot/Kanal), dann antwortet die Interaktion mit der Karte */
async function publishRound(r: RoundRow) {
  const channelId = playChannelId()
  if (!channelId || !botCanPost()) return false
  const c = card(r)
  const messageId = await postChannelCard(channelId, c.content, { components: c.components })
  useDb().update(R).set({ channelId, messageId }).where(eq(R.id, r.id)).run()
  return true
}

/** Karte einer Runde neu zeichnen, die gerade nicht gedrückt wurde (z. B. Runde 1, wenn Runde 2 dazukommt) */
async function refreshCard(id: number) {
  const r = loadRound(id)
  if (!r?.channelId || !r.messageId || !botCanPost()) return
  const c = card(r)
  try {
    await editChannelMessage(r.channelId, r.messageId, c.content, c.components)
  }
  catch (e) {
    console.error('[spielrunden] Karte nicht aktualisierbar:', e instanceof Error ? e.message : e)
  }
}

/** Voll und startet gleich, aber noch keine Erinnerung: dann jetzt erinnern */
function remindNowIfFullAndSoon(r: RoundRow) {
  if (r.remindedAt || r.status !== 'offen') return
  if (playersOf(r.id).length < r.maxPlayers) return
  if (r.startsAt.getTime() - Date.now() > REMIND_BEFORE_MS) return
  useDb().update(R).set({ remindAt: new Date() }).where(eq(R.id, r.id)).run()
  kickRoundTicker()
}

// ── Sprachkanal je Runde ──

/** Sprachkanäle, die der Bot gerade für Runden hat */
function openVoiceCount() {
  return useDb().select({ n: sql<number>`count(*)` }).from(R).where(isNotNull(R.voiceChannelId)).get()?.n ?? 0
}

/**
 * Sprachkanal für eine Runde anlegen (Name = Titel der Runde) und auf der Karte verlinken. Läuft nach der Antwort an
 * Discord weiter, damit /spielen nicht auf zwei weitere Aufrufe warten muss. Ohne Kategorie, ohne Bot oder bei
 * schon 10 offenen Kanälen gibt es keinen; die Runde geht trotzdem.
 */
async function openVoice(roundId: number) {
  const categoryId = voiceCategoryId()
  if (!categoryId || !botCanPost()) return
  const r = loadRound(roundId)
  if (!r || r.voiceChannelId || r.status !== 'offen') return
  if (openVoiceCount() >= MAX_VOICE_CHANNELS) {
    console.warn(`[spielrunden] schon ${MAX_VOICE_CHANNELS} Sprachkanäle offen, Runde ${r.id} bekommt keinen`)
    return
  }
  try {
    // Name mit Startzeit, bei Gleichstand hochgezählt: zwei Runden desselben Spiels sind so zu unterscheiden
    const taken = useDb().select().from(R).where(isNotNull(R.voiceChannelId)).all().map(o => voiceChannelName(roundView(o)))
    const id = await createVoiceChannel(categoryId, voiceChannelName(roundView(r), taken))
    useDb().update(R).set({ voiceChannelId: id }).where(eq(R.id, r.id)).run()
    if (r.asEvent) await openEvent(r.id)
    // zwischendurch abgesagt? Dann gleich wieder weg
    if (loadRound(r.id)?.status === 'abgesagt') await closeVoice(r.id)
    else await refreshCard(r.id)
  }
  catch (e) {
    console.error('[spielrunden] Sprachkanal nicht angelegt:', e instanceof Error ? e.message : e)
  }
}

// ── Discord-Event für feste Runden (hängt am Sprachkanal) ──

/** Event zur Runde anlegen; Ende = Start + 4 Stunden (so lange bleibt der Sprachkanal höchstens) */
async function openEvent(roundId: number) {
  const r = loadRound(roundId)
  if (!r?.asEvent || !r.voiceChannelId || r.discordEventId || r.status !== 'offen') return
  const v = roundView(r)
  const card = messageUrl(r)
  const description = [
    r.note,
    `Anmelden mit „Bin dabei“ auf der Karte${card ? `: ${card}` : ' im Spielkanal'}. „Interessiert“ hier im Event meldet nicht an.`,
    v.link ? `Zum Spiel: ${v.link}` : null,
  ].filter(Boolean).join('\n')
  try {
    const id = await createVoiceEvent({
      channelId: r.voiceChannelId, name: roundTitle(v), description,
      start: r.startsAt.toISOString(), end: new Date(r.startsAt.getTime() + VOICE_KEEP_MS).toISOString(),
    })
    useDb().update(R).set({ discordEventId: id }).where(eq(R.id, r.id)).run()
  }
  catch (e) {
    console.error('[spielrunden] Discord-Event nicht angelegt:', e instanceof Error ? e.message : e)
  }
}

/** Fällige Events starten: Discord zeigt sie dann als „Live“ und benachrichtigt, wer „Interessiert“ geklickt hat */
async function startDueEvents(now: Date) {
  const due = useDb().select().from(R).where(and(isNotNull(R.discordEventId), isNull(R.eventStartedAt), ne(R.status, 'abgesagt'), lte(R.startsAt, now))).all()
  for (const r of due) {
    useDb().update(R).set({ eventStartedAt: now }).where(eq(R.id, r.id)).run()
    try {
      await setScheduledEventStatus(r.discordEventId!, 2)
    }
    catch (e) {
      console.error('[spielrunden] Discord-Event nicht gestartet:', e instanceof Error ? e.message : e)
    }
  }
}

/** Event beenden (lief schon) bzw. löschen (noch nicht gestartet, z. B. abgesagt); vor dem Löschen des Sprachkanals */
async function closeEvent(r: RoundRow) {
  if (!r.discordEventId) return
  try {
    if (r.eventStartedAt) await setScheduledEventStatus(r.discordEventId, 3)
    else await deleteScheduledEvent(r.discordEventId)
  }
  catch (e) {
    console.error('[spielrunden] Discord-Event nicht beendet:', e instanceof Error ? e.message : e)
  }
  useDb().update(R).set({ discordEventId: null }).where(eq(R.id, r.id)).run()
}

/** Nach einem Fehler beim Löschen erst nach einer Weile wieder versuchen (Rate-Limit, fehlendes Recht) */
const voiceRetryAt = new Map<number, number>()
const VOICE_RETRY_MS = 10 * 60_000

/** Sprachkanal der Runde löschen (nur den gespeicherten) und die Karte neu zeichnen; false = Löschen ging nicht */
async function closeVoice(roundId: number, redraw = true) {
  const r = loadRound(roundId)
  if (!r?.voiceChannelId) return true
  await closeEvent(r)
  try {
    await deleteVoiceChannel(r.voiceChannelId)
  }
  catch (e) {
    voiceRetryAt.set(r.id, Date.now() + VOICE_RETRY_MS)
    console.error('[spielrunden] Sprachkanal nicht gelöscht:', e instanceof Error ? e.message : e)
    return false
  }
  voiceRetryAt.delete(r.id)
  useDb().update(R).set({ voiceChannelId: null }).where(eq(R.id, r.id)).run()
  if (redraw) await refreshCard(r.id)
  return true
}

/** Aufräumen: Sprachkanäle abgesagter Runden und solcher, die vor mehr als 4 Stunden begonnen haben */
async function closeDueVoices(now: Date) {
  if (!botCanPost()) return
  const withVoice = useDb().select().from(R).where(isNotNull(R.voiceChannelId)).all()
  for (const r of withVoice) {
    if (!voiceDue(r, now) || (voiceRetryAt.get(r.id) ?? 0) > now.getTime()) continue
    await closeVoice(r.id)
  }
}

// ── Takt: Erinnerungen und Runden schließen ──

let ticking = false
let soon: ReturnType<typeof setTimeout> | null = null

export function kickRoundTicker() {
  if (soon) return
  soon = setTimeout(() => {
    soon = null
    void roundTick()
  }, 500)
}

export async function roundTick(now = new Date()) {
  if (ticking) return
  ticking = true
  const db = useDb()
  try {
    const due = db.select().from(R).where(and(eq(R.status, 'offen'), isNull(R.remindedAt), lte(R.remindAt, now))).all()
    for (const r of due) {
      db.update(R).set({ remindedAt: now }).where(eq(R.id, r.id)).run()
      const players = playersOf(r.id)
      if (!players.length || !r.channelId || !botCanPost()) continue
      const v = roundView(r)
      const missing = r.minPlayers && players.length < r.minPlayers ? ` Es fehlen noch ${r.minPlayers - players.length}.` : ''
      const voice = r.voiceChannelId ? ` Sprachkanal: <#${r.voiceChannelId}>` : ''
      const text = `⏰ Gleich geht's los (<t:${Math.floor(r.startsAt.getTime() / 1000)}:R>): **${roundTitle(v)}**. Startet schon mal das Spiel!${voice}${missing}\n${players.map(id => `<@${id}>`).join(' ')}`
      try {
        await postChannelCard(r.channelId, text, { ping: players, replyTo: r.messageId })
      }
      catch (e) {
        console.error('[spielrunden] Erinnerung nicht gesendet:', e instanceof Error ? e.message : e)
      }
    }
    const over = db.select().from(R).where(and(eq(R.status, 'offen'), lte(R.startsAt, new Date(now.getTime() - OPEN_AFTER_START_MS)))).all()
    for (const r of over) {
      db.update(R).set({ status: playersOf(r.id).length ? 'gestartet' : 'abgesagt' }).where(eq(R.id, r.id)).run()
      await refreshCard(r.id)
    }
    if (botCanPost()) await startDueEvents(now)
    await closeDueVoices(now)
  }
  catch (e) {
    console.error('[spielrunden] Takt abgebrochen:', e)
  }
  finally {
    ticking = false
  }
}

// ── /spielen ──

/** Vorschläge: Spiele (diesmal/letztes Mal gespielt zuerst) bzw. die Modi des gewählten Spiels */
function autocomplete(focused: string | null, values: Record<string, string | number | boolean>) {
  const needle = String(values[focused ?? ''] ?? '').toLocaleLowerCase('de').trim()
  if (focused === 'spiel') {
    return commandChoices(gameStats().games.filter(g => g.name.toLocaleLowerCase('de').includes(needle))
      .map(g => ({ name: gameChoiceLabel(g), value: g.name })))
  }
  if (focused === 'modus') {
    const game = findGame(String(values.spiel ?? ''))
    if (!game) return commandChoices([])
    return commandChoices(activeModes(game.id).filter(m => m.name.toLocaleLowerCase('de').includes(needle))
      .map(m => ({ name: `${m.name} · ${m.maxPlayers} Plätze`, value: m.name })))
  }
  return commandChoices([])
}

async function handleSpielen(it: CommandInteraction) {
  const { values, focused } = commandArgs(it.data)
  if (it.type === 4) return autocomplete(focused, values)
  if (!(await canPlay(it.userId))) return reply('Runden aufmachen können alle, die zum aktuellen Event zugesagt haben, und die Orga.')

  const gameName = norm(String(values.spiel ?? '')).slice(0, 60)
  const modeName = values.modus === undefined ? '' : norm(String(values.modus)).slice(0, 60)
  const seats = values['plätze'] === undefined ? null : Number(values['plätze'])
  const note = values.notiz === undefined ? null : norm(String(values.notiz)).slice(0, 100) || null
  if (!gameName) return reply('Welches Spiel? Zum Beispiel `/spielen spiel:Dota 2`.')
  if (seats !== null && (!Number.isInteger(seats) || seats < 2 || seats > MAX_PLAYERS)) return reply(`Plätze: 2 bis ${MAX_PLAYERS}.`)

  // feste Runde als Discord-Event: nur Orga, braucht Bot und Sprachkanal-Kategorie (das Event hängt am Sprachkanal)
  const asEvent = values.event === true
  if (asEvent) {
    if (!(await isLeader(it.userId))) return reply('Feste Runden als Discord-Event legt nur die Orga an. Ohne `event:` geht die Runde ganz normal.')
    if (!botCanPost() || !voiceCategoryId()) return reply('Für ein Discord-Event braucht es den Bot und eine Kategorie für Sprachkanäle (Orga › Spiele), weil das Event am Sprachkanal der Runde hängt.')
    if (openVoiceCount() >= MAX_VOICE_CHANNELS) return reply(`Es sind schon ${MAX_VOICE_CHANNELS} Sprachkanäle für Runden offen. Erst eine Runde beenden.`)
  }
  const now = new Date()
  const time = parseRoundTime(values.zeit === undefined ? '' : String(values.zeit), now, asEvent ? MAX_AHEAD_EVENT_MS : MAX_AHEAD_MS)
  if ('error' in time) return reply(time.error)
  if (asEvent && time.at.getTime() < now.getTime() + 2 * 60_000) return reply('Ein Discord-Event braucht eine Startzeit in der Zukunft, z. B. `zeit:Sa 20:00`.')

  const db = useDb()
  let game = findGame(gameName)
  let mode: typeof M.$inferSelect | null = null
  if (!game) {
    if (seats === null) return reply(`„${gameName}“ kenne ich noch nicht. Gib einmal die Plätze mit an, z. B. \`plätze:5\`, dann merke ich mir das Spiel${modeName ? ' und den Modus' : ''}.`)
    game = db.insert(G).values({ name: gameName, createdBy: it.userId, createdAt: now }).returning().get()
  }
  if (modeName) {
    mode = findMode(game.id, modeName)
    if (mode?.archived) db.update(M).set({ archived: false }).where(eq(M.id, mode.id)).run()
    if (!mode) {
      if (seats === null) {
        const known = activeModes(game.id).map(m => m.name).join(', ')
        return reply(`Den Modus „${modeName}“ hat ${game.name} noch nicht${known ? ` (bisher: ${known})` : ''}. Gib einmal die Plätze mit an, z. B. \`plätze:5\`.`)
      }
      mode = db.insert(M).values({ gameId: game.id, name: modeName, maxPlayers: seats }).returning().get()
    }
  }
  else {
    const modes = activeModes(game.id)
    if (modes.length === 1) mode = modes[0]!
    else if (!modes.length) {
      if (seats === null) return reply(`Für ${game.name} gibt es noch keinen Modus. Gib \`modus:\` und \`plätze:\` mit an.`)
      mode = db.insert(M).values({ gameId: game.id, name: 'Standard', maxPlayers: seats }).returning().get()
    }
    else return reply(`Welcher Modus? ${game.name} hat: ${modes.map(m => `${m.name} (${m.maxPlayers})`).join(', ')}. Wähl ihn bei \`modus:\` aus.`)
  }

  const r = createRound({ gameId: game.id, modeId: mode.id, startsAt: time.at, maxPlayers: seats ?? mode.maxPlayers, minPlayers: mode.minPlayers, note, createdBy: it.userId, asEvent })
  try {
    if (await publishRound(r)) {
      const posted = loadRound(r.id)!
      void openVoice(r.id)
      return reply(`✅ Deine Runde steht im Kanal: ${messageUrl(posted)}${asEvent ? '\n📅 Das Discord-Event mit Sprachkanal legt der Bot gleich an.' : ''}`)
    }
  }
  catch (e) {
    console.error('[spielrunden] Karte nicht gepostet:', e instanceof Error ? e.message : e)
  }
  // kein Spielkanal oder der Bot darf dort nicht schreiben: die Karte erscheint dort, wo der Befehl getippt wurde
  if (it.channelId) db.update(R).set({ channelId: it.channelId }).where(eq(R.id, r.id)).run()
  const c = card(r)
  return { type: MESSAGE, data: { ...c, allowed_mentions: { parse: [] } } }
}

export const spielenCommand: DiscordCommand = {
  name: 'spielen',
  description: 'Eine Spielrunde aufmachen: Spiel, Modus, Uhrzeit (Karte im Spielkanal)',
  options: [
    { type: STRING, name: 'spiel', description: 'Welches Spiel (neues einfach eintippen und plätze: angeben)', required: true, autocomplete: true, max_length: 60 },
    { type: STRING, name: 'modus', description: 'z. B. Wingman oder 5-Stack (Plätze merkt sich der Modus)', required: false, autocomplete: true, max_length: 60 },
    { type: STRING, name: 'zeit', description: 'jetzt, 20:30, in 30 min; mit event: auch Sa 20:00 (Standard: jetzt)', required: false, max_length: 20 },
    { type: INTEGER, name: 'plätze', description: 'Nur für neue Spiele/Modi oder abweichend für diese Runde', required: false, min_value: 2, max_value: MAX_PLAYERS },
    { type: STRING, name: 'notiz', description: 'z. B. „nur Spaß, keine Ranked“', required: false, max_length: 100 },
    { type: BOOLEAN, name: 'event', description: 'Nur Orga: feste Runde auch als Discord-Event mit Sprachkanal (zeit: z. B. Sa 20:00)', required: false },
  ],
  handle: handleSpielen,
}

// ── /spiele ──

function gameList() {
  const { games, lastEventName } = gameStats()
  if (!games.length) return 'Noch keine Spiele. Leg eins an mit `/spielen spiel:<Name> plätze:<Zahl>`.'
  const lines = [`**Spiele**${lastEventName ? ` (letztes Mal = ${lastEventName})` : ''}`]
  for (const g of games) {
    const played = [g.playedNow ? `diesmal ${g.playedNow}×` : '', g.playedLast ? `letztes Mal ${g.playedLast}×` : ''].filter(Boolean).join(', ')
    lines.push(`• **${g.name}**: ${g.modes.map(m => `${m.name} ${m.maxPlayers}${m.minPlayers ? ` (ab ${m.minPlayers})` : ''}`).join(' · ')}${played ? ` · ${played}` : ''}`)
  }
  lines.push('', 'Runde aufmachen: `/spielen`. Neues Spiel oder neuer Modus: einmal `plätze:` mit angeben.')
  let text = lines.join('\n')
  if (text.length > 2000) text = `${text.slice(0, 1980)}\n…`
  return text
}

async function handleSpiele() {
  return reply(gameList())
}

export const spieleCommand: DiscordCommand = {
  name: 'spiele',
  description: 'Unsere Spiele mit Modi und was zuletzt gespielt wurde',
  handle: handleSpiele,
}

// ── Knöpfe unter der Karte ──

/** Knöpfe mit custom_id sr:… (angemeldet in server/plugins/spielrunden.ts) */
export async function handleRoundButton(p: ButtonPress) {
  const btn = parseRoundButton(p.customId)
  if (!btn) return null
  const db = useDb()
  let r = loadRound(btn.roundId)
  if (!r) return reply('Diese Runde gibt es nicht mehr.')
  // Karte, die als Antwort auf /spielen erschien: Nachricht merken, damit Erinnerung und Abschluss sie finden
  if (!r.messageId && p.messageId && p.channelId) {
    db.update(R).set({ channelId: p.channelId, messageId: p.messageId }).where(eq(R.id, r.id)).run()
    r = loadRound(r.id)!
  }
  const update = (row: RoundRow) => ({ type: UPDATE_MESSAGE, data: { ...card(row), allowed_mentions: { parse: [] } } })

  // „Runde beendet“: Sprachkanal weg; geht für Mitspieler, Ersteller und Orga, sobald die Runde begonnen hat
  if (btn.action === 'ende') {
    if (r.status === 'abgesagt' || !r.voiceChannelId) return reply('Diese Runde hat keinen Sprachkanal mehr.')
    if (!playersOf(r.id).includes(p.userId) && r.createdBy !== p.userId && !(await isLeader(p.userId))) return reply('Beenden können nur Mitspieler dieser Runde und die Orga.')
    if (r.status === 'offen' && r.startsAt.getTime() > Date.now()) return reply('Die Runde hat noch nicht angefangen. Fällt sie aus: „Absagen“.')
    if (!(await closeVoice(r.id, false))) return reply('Der Sprachkanal ließ sich gerade nicht löschen. Der Bot versucht es später noch einmal.')
    if (r.status === 'offen') db.update(R).set({ status: 'gestartet' }).where(eq(R.id, r.id)).run()
    return update(loadRound(r.id)!)
  }

  if (r.status !== 'offen') return reply(r.status === 'abgesagt' ? 'Diese Runde ist abgesagt.' : 'Diese Runde läuft schon bzw. ist vorbei.')

  const players = playersOf(r.id)
  const isIn = players.includes(p.userId)

  if (btn.action === 'raus') {
    if (!isIn) return reply('Du warst in dieser Runde nicht dabei.')
    db.delete(P).where(and(eq(P.roundId, r.id), eq(P.discordId, p.userId))).run()
    if (players.length === 1) {
      db.update(R).set({ status: 'abgesagt' }).where(eq(R.id, r.id)).run()
      void closeVoice(r.id, false)
    }
    return update(loadRound(r.id)!)
  }

  if (btn.action === 'ab') {
    if (r.createdBy !== p.userId && !(await isLeader(p.userId))) return reply('Absagen kann nur, wer die Runde aufgemacht hat (oder die Orga). Selbst raus: „Raus“.')
    db.update(R).set({ status: 'abgesagt' }).where(eq(R.id, r.id)).run()
    void closeVoice(r.id, false)
    const others = players.filter(id => id !== p.userId)
    if (others.length && r.channelId && botCanPost()) {
      const v = roundView(r)
      postChannelCard(r.channelId, `❌ **${roundTitle(v)}** ist abgesagt. ${others.map(id => `<@${id}>`).join(' ')}`, { ping: others, replyTo: r.messageId })
        .catch(e => console.error('[spielrunden] Absage nicht gesendet:', e instanceof Error ? e.message : e))
    }
    return update(loadRound(r.id)!)
  }

  // Bin dabei
  if (isIn) return reply('Du bist schon dabei.')
  if (!(await canPlay(p.userId))) return reply('Mitspielen können alle, die zum aktuellen Event zugesagt haben, und die Orga.')
  const now = new Date()
  if (players.length < r.maxPlayers) {
    db.insert(P).values({ roundId: r.id, discordId: p.userId, joinedAt: now }).onConflictDoNothing().run()
    const fresh = loadRound(r.id)!
    remindNowIfFullAndSoon(fresh)
    return update(fresh)
  }

  // voll: in die nächste offene Runde der Reihe, sonst eine neue aufmachen
  const next = nextInSeries(r).find(n => playersOf(n.id).length < n.maxPlayers)
  if (next) {
    if (playersOf(next.id).includes(p.userId)) return reply(`Du bist schon in Runde ${next.number}${messageUrl(next) ? `: ${messageUrl(next)}` : ''}.`)
    db.insert(P).values({ roundId: next.id, discordId: p.userId, joinedAt: now }).onConflictDoNothing().run()
    remindNowIfFullAndSoon(loadRound(next.id)!)
    void refreshCard(next.id)
    return reply(`Runde ${r.number} ist voll, du bist in Runde ${next.number}${messageUrl(next) ? `: ${messageUrl(next)}` : ''}.`)
  }
  const lastNumber = db.select({ n: sql<number>`max(${R.number})` }).from(R).where(sql`coalesce(${R.seriesId}, ${R.id}) = ${r.seriesId ?? r.id}`).get()?.n ?? r.number
  const round2 = createRound({
    gameId: r.gameId, modeId: r.modeId, startsAt: r.startsAt.getTime() < now.getTime() ? now : r.startsAt, maxPlayers: r.maxPlayers,
    minPlayers: r.minPlayers, note: r.note, createdBy: p.userId, seriesId: r.seriesId ?? r.id, number: Number(lastNumber) + 1,
  })
  try {
    if (await publishRound(round2)) {
      void openVoice(round2.id)
      return update(loadRound(r.id)!)
    }
  }
  catch (e) {
    console.error('[spielrunden] neue Runde nicht gepostet:', e instanceof Error ? e.message : e)
  }
  // ohne Bot: die neue Runde erscheint als neue Nachricht im selben Kanal
  if (p.channelId) db.update(R).set({ channelId: p.channelId }).where(eq(R.id, round2.id)).run()
  return { type: MESSAGE, data: { ...card(round2), allowed_mentions: { parse: [] } } }
}

/** Für die Einrichtungs-Ampel: Spielkanal und Kategorie für Sprachkanäle gewählt? */
export function playChannelCheck() {
  const ok = !!playChannelId()
  const voice = !!voiceCategoryId()
  return [
    { key: 'play-channel', level: ok ? 'ok' as const : 'warn' as const, text: ok ? 'Spielkanal für /spielen gewählt.' : 'Kein Spielkanal für /spielen gewählt (/orga › Spiele); Karten erscheinen dann dort, wo der Befehl getippt wurde.' },
    { key: 'play-voice', level: voice ? 'ok' as const : 'warn' as const, text: voice ? 'Jede Runde bekommt einen eigenen Sprachkanal.' : 'Keine Kategorie für Sprachkanäle gewählt (/orga › Spiele): Runden ohne eigenen Sprachkanal.' },
  ]
}
