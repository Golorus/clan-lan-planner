import { eq } from 'drizzle-orm'
import { countdown, deadlineMs } from '#shared/utils/registration'
import { formatEventRange } from '#shared/utils/eventTime'
import { threadChanges, type ThreadPlan } from './threadMembers'

/**
 * Ankündigung eines Events im gewählten Kanal (mit @everyone und Knopf „Bin dabei“) und der private Thread des Events,
 * auf Wunsch in einem eigenen Kanal (z. B. #organisation in einer Kategorie nur für die Event-Rolle). Den Thread sehen
 * nur seine Mitglieder (und wer im Kanal „Threads verwalten“ hat): die Orga, alle Zugesagten genau dieses Events und,
 * wenn eingestellt, die Kontaktpersonen. Zusage bzw. Nachrücken holt jemanden hinein, Absage nimmt ihn heraus.
 * Alte Event-Threads bleiben so unter sich. Gilt nur für den Thread des aktuellen Events.
 */

/** Platzhalter der Ankündigung: {event} {datum} {ort} {frist} {countdown} {link} {thread} */
export function renderAnnouncement(body: string, ev: EventRow, threadId: string | null = null) {
  const vars: Record<string, string> = {
    event: ev.name,
    datum: formatEventRange(ev.startsAt, ev.endsAt),
    ort: ev.location ? ` in ${ev.location}` : '',
    frist: formatDeadline(ev.demandUntil),
    countdown: countdown(deadlineMs(ev.demandUntil), new Date()) || 'ohne Frist',
    link: eventUrl(ev.id),
    thread: threadId ? `<#${threadId}>` : '',
  }
  return body.replace(/\{(event|datum|ort|frist|countdown|link|thread)\}/g, (_, k: string) => vars[k]!)
}

function currentThread() {
  const ev = currentEvent()
  return ev?.discordThreadId && discordConfigured() ? { ev, threadId: ev.discordThreadId } : null
}

/** Orga (Projektleiter und Orga-Rolle) und, wenn eingestellt, Kontaktpersonen: gehören immer in den Thread */
async function teamMembers() {
  const team = new Map<string, string>()
  const leader = String(useRuntimeConfig().leaderDiscordId || '').trim()
  if (leader) team.set(leader, 'Projektleitung')
  const { orgaRoleId } = roleConfig()
  if (orgaRoleId) for (const m of await membersWithRole(orgaRoleId)) team.set(m.discordId, m.name)
  if (getDiscordSettings().threadContacts) for (const c of useDb().select().from(tables.contacts).all()) team.set(c.discordId, c.nick)
  return team
}

export interface ThreadSyncResult { configured: boolean, url: string | null, added: string[], removed: string[], errors: { nick: string, error: string }[] }

/** Thread an den Planner angleichen; Änderungen und Fehler ins Protokoll */
export async function syncEventThread(actor: Pick<Actor, 'discordId' | 'name'> | null): Promise<ThreadSyncResult> {
  const cur = currentThread()
  const result: ThreadSyncResult = { configured: !!cur, url: cur ? channelUrl(cur.threadId) : null, added: [], removed: [], errors: [] }
  if (!cur) return result
  const { ev, threadId } = cur
  const regs = loadRegistrations(useDb(), ev.id)
  let plan: ThreadPlan
  try {
    const want = await teamMembers()
    for (const r of regs) if (r.status === 'zugesagt' && r.discordId) want.set(r.discordId, r.nick)
    const removable = new Set(regs.filter(r => r.status !== 'zugesagt' && r.discordId).map(r => r.discordId!))
    plan = threadChanges(want, await threadMemberIds(threadId), await botUserId(), removable)
  }
  catch (e) {
    result.errors.push({ nick: 'Discord', error: channelErrorText(e) })
    return result
  }
  const nickOf = new Map(regs.map(r => [r.discordId, r.nick]))
  const work = [...plan.add.map(a => ({ ...a, on: true })), ...plan.remove.map(id => ({ discordId: id, nick: nickOf.get(id) ?? id, on: false }))]
  for (const c of work) {
    try {
      await setThreadMember(threadId, c.discordId, c.on)
      ;(c.on ? result.added : result.removed).push(c.nick)
      writeLog(useDb(), ev.id, actor, { action: c.on ? 'thread hinzugefügt' : 'thread entfernt', registration: { id: null, nick: c.nick }, detail: 'Thread abgleichen' })
    }
    catch (e) {
      const error = channelErrorText(e)
      result.errors.push({ nick: c.nick, error })
      writeLog(useDb(), ev.id, actor, { action: 'thread fehler', registration: { id: null, nick: c.nick }, detail: error })
      if (e instanceof DiscordError && (e.code === 50013 || e.code === 10003)) break
    }
  }
  return result
}

/** Nach Zusage/Absage einzelner Personen: in den Thread holen bzw. herausnehmen (Orga und Kontaktpersonen bleiben drin) */
export function applyEventThread(eventId: number, changes: RoleChange[]) {
  const cur = currentThread()
  if (!cur || cur.ev.id !== eventId || !changes.length) return
  void (async () => {
    for (const c of changes) {
      try {
        if (!c.on) {
          const isContact = getDiscordSettings().threadContacts
            && useDb().select({ id: tables.contacts.id }).from(tables.contacts).where(eq(tables.contacts.discordId, c.discordId)).get()
          if (isContact || await isLeader(c.discordId)) continue
        }
        await setThreadMember(cur.threadId, c.discordId, c.on)
        writeLog(useDb(), eventId, null, { action: c.on ? 'thread hinzugefügt' : 'thread entfernt', registration: { id: null, nick: c.nick } })
      }
      catch (e) {
        writeLog(useDb(), eventId, null, { action: 'thread fehler', registration: { id: null, nick: c.nick }, detail: channelErrorText(e) })
      }
    }
  })()
}

export interface AnnounceOptions {
  channelId: string
  body: string
  /** privat = privater Thread je Event; keiner */
  thread: 'privat' | 'keiner'
  /** Kanal für den Thread (z. B. #organisation); fehlt er, im Ankündigungskanal */
  threadChannelId?: string | null
  /** Kontaktpersonen immer im Thread */
  threadContacts?: boolean
}

/**
 * „Ankündigen“: erst den privaten Thread mit dem Event-Namen anlegen (damit die Ankündigung ihn verlinken kann:
 * Platzhalter {thread}, sonst als letzte Zeile), dann Text mit @everyone und Knopf „Bin dabei“ in den Kanal,
 * dann Orga, Zugesagte und ggf. Kontaktpersonen in den Thread holen. Nur für das aktuelle Event und nur einmal.
 */
export async function announceEvent(actor: Pick<Actor, 'discordId' | 'name'>, eventId: number, o: AnnounceOptions) {
  if (!discordConfigured()) throw createError({ statusCode: 500, statusMessage: 'Der Discord-Bot ist nicht eingerichtet (NUXT_DISCORD_BOT_TOKEN, NUXT_DISCORD_GUILD_ID).' })
  const E = tables.events
  const ev = useDb().select().from(E).where(eq(E.id, eventId)).get()
  if (!ev) throw createError({ statusCode: 404, statusMessage: 'Dieses Event gibt es nicht.' })
  if (!ev.isCurrent) throw createError({ statusCode: 409, statusMessage: 'Erst zum aktuellen Event machen: Knopf und Thread folgen den Zusagen des aktuellen Events.' })
  if (ev.announceMessageId || ev.discordThreadId) throw createError({ statusCode: 409, statusMessage: 'Dieses Event ist schon angekündigt.' })
  const threadChannelId = o.thread === 'privat' ? (o.threadChannelId || o.channelId) : null
  saveDiscordSettings({ announceChannelId: o.channelId, announceBody: o.body, threadMode: o.thread, threadChannelId: o.threadChannelId ?? null, threadContacts: o.threadContacts ?? true })

  let threadId: string | null = null
  if (threadChannelId) {
    try {
      threadId = await createPrivateThread(threadChannelId, ev.name)
      await postChannelMessage(threadId, renderAnnouncement('Hier geht es weiter für alle, die bei {event} dabei sind. Wer zusagt, kommt automatisch dazu, wer absagt, fliegt raus: {link}', ev))
    }
    catch (e) {
      throw createError({ statusCode: 502, statusMessage: 'Der Thread ließ sich nicht anlegen, nichts angekündigt: ' + channelErrorText(e) })
    }
    useDb().update(E).set({ discordThreadId: threadId }).where(eq(E.id, ev.id)).run()
  }

  let content = renderAnnouncement(o.body, ev, threadId)
  if (threadId && !o.body.includes('{thread}')) content += `\nWer zusagt, kommt in den Thread <#${threadId}>.`
  let messageId: string
  try {
    messageId = await postChannelMessage(o.channelId, content, content.includes('@everyone'), announceButtons(ev.id))
  }
  catch (e) {
    throw createError({ statusCode: 502, statusMessage: (threadId ? 'Thread angelegt, aber die ' : 'Die ') + 'Ankündigung ist nicht gesendet: ' + channelErrorText(e) })
  }
  useDb().update(E).set({ announceChannelId: o.channelId, announceMessageId: messageId }).where(eq(E.id, ev.id)).run()
  writeLog(useDb(), ev.id, actor, { action: 'angekündigt', detail: threadId ? 'mit privatem Thread' : 'ohne Thread' })
  const messageUrl = channelUrl(o.channelId, messageId)
  if (!threadId) return { messageUrl, threadUrl: null, sync: null }
  return { messageUrl, threadUrl: channelUrl(threadId), sync: await syncEventThread(actor) }
}
