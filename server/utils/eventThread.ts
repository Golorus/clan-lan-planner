import { eq } from 'drizzle-orm'
import { countdown, deadlineMs } from '#shared/utils/registration'
import { formatEventRange } from '#shared/utils/eventTime'
import { threadChanges, type ThreadPlan } from './threadMembers'

/**
 * Ankündigung eines Events im gewählten Kanal (mit @everyone und Knopf „Bin dabei“) und der Thread dazu, je nach Wahl:
 * - öffentlicher Thread mit dem Event-Namen in einem eigenen Kanal (z. B. #organisation in einer Kategorie, die nur die
 *   Event-Rolle sieht): wer ihn sieht, regeln die Kanalrechte, der Bot holt niemanden hinein;
 * - privater Thread unter der Ankündigung: Orga und Kontaktpersonen sind immer drin, dazu alle Zugesagten; Zusage bzw.
 *   Nachrücken holt jemanden hinein, Absage nimmt ihn heraus;
 * - kein Thread.
 * Der Abgleich gilt nur für den privaten Thread des aktuellen Events.
 */

/** Platzhalter der Ankündigung: {event} {datum} {ort} {frist} {countdown} {link} {thread} */
export function renderAnnouncement(body: string, ev: EventRow, threadId: string | null = null) {
  const vars: Record<string, string> = {
    event: ev.name,
    datum: formatEventRange(ev.startsAt, ev.endsAt),
    ort: ev.location ? ` in ${ev.location}` : '',
    frist: formatDeadline(ev.demandUntil),
    countdown: countdown(deadlineMs(ev.demandUntil), new Date()) || 'ohne Frist',
    link: appUrl(),
    thread: threadId ? `<#${threadId}>` : '',
  }
  return body.replace(/\{(event|datum|ort|frist|countdown|link|thread)\}/g, (_, k: string) => vars[k]!)
}

function currentThread() {
  const ev = currentEvent()
  return ev?.discordThreadId && !ev.discordThreadPublic && discordConfigured() ? { ev, threadId: ev.discordThreadId } : null
}

/** Orga (Projektleiter und Orga-Rolle) und Kontaktpersonen: gehören immer in den Thread */
async function teamMembers() {
  const team = new Map<string, string>()
  const leader = String(useRuntimeConfig().leaderDiscordId || '').trim()
  if (leader) team.set(leader, 'Projektleitung')
  const { orgaRoleId } = roleConfig()
  if (orgaRoleId) for (const m of await membersWithRole(orgaRoleId)) team.set(m.discordId, m.name)
  for (const c of useDb().select().from(tables.contacts).all()) team.set(c.discordId, c.nick)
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
          const isContact = useDb().select({ id: tables.contacts.id }).from(tables.contacts).where(eq(tables.contacts.discordId, c.discordId)).get()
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

export type ThreadMode = 'oeffentlich' | 'privat' | 'keiner'

export interface AnnounceOptions {
  channelId: string
  body: string
  thread: ThreadMode
  /** Kanal für den öffentlichen Thread (z. B. #organisation) */
  threadChannelId?: string | null
}

/**
 * „Ankündigen“: Text mit @everyone in den Kanal, darunter der Knopf „Bin dabei“ (server/utils/announceJoin.ts), dazu
 * der Thread nach Wahl (siehe oben). Der öffentliche Thread entsteht zuerst, damit die Ankündigung ihn verlinken kann
 * ({thread}; fehlt der Platzhalter, hängt eine Zeile mit dem Link an). Nur für das aktuelle Event und nur einmal.
 */
export async function announceEvent(actor: Pick<Actor, 'discordId' | 'name'>, eventId: number, o: AnnounceOptions) {
  if (!discordConfigured()) throw createError({ statusCode: 500, statusMessage: 'Der Discord-Bot ist nicht eingerichtet (NUXT_DISCORD_BOT_TOKEN, NUXT_DISCORD_GUILD_ID).' })
  const E = tables.events
  const ev = useDb().select().from(E).where(eq(E.id, eventId)).get()
  if (!ev) throw createError({ statusCode: 404, statusMessage: 'Dieses Event gibt es nicht.' })
  if (!ev.isCurrent) throw createError({ statusCode: 409, statusMessage: 'Erst zum aktuellen Event machen: Knopf und Thread folgen den Zusagen des aktuellen Events.' })
  if (ev.announceMessageId) throw createError({ statusCode: 409, statusMessage: 'Dieses Event ist schon angekündigt.' })
  if (o.thread === 'oeffentlich' && !o.threadChannelId) throw createError({ statusCode: 400, statusMessage: 'Bitte den Kanal für den Thread wählen.' })
  saveDiscordSettings({ announceChannelId: o.channelId, announceBody: o.body, threadMode: o.thread, threadChannelId: o.threadChannelId ?? null })

  // öffentlicher Thread zuerst, damit die Ankündigung ihn verlinkt
  let publicThread: string | null = null
  if (o.thread === 'oeffentlich') {
    try {
      publicThread = await createPublicThread(o.threadChannelId!, ev.name)
      await postChannelMessage(publicThread, renderAnnouncement('Hier geht es weiter für alle, die bei {event} dabei sind. Zusagen und Platz wählen: {link}', ev))
    }
    catch (e) {
      throw createError({ statusCode: 502, statusMessage: 'Der Thread ließ sich nicht anlegen, nichts angekündigt: ' + channelErrorText(e) })
    }
    useDb().update(E).set({ discordThreadId: publicThread, discordThreadPublic: true }).where(eq(E.id, ev.id)).run()
  }

  let content = renderAnnouncement(o.body, ev, publicThread)
  if (publicThread && !o.body.includes('{thread}')) content += `\nWeiter geht's in <#${publicThread}> (für alle, die dabei sind).`
  let messageId: string
  try {
    messageId = await postChannelMessage(o.channelId, content, content.includes('@everyone'), announceButtons(ev.id))
  }
  catch (e) {
    throw createError({ statusCode: 502, statusMessage: (publicThread ? 'Thread angelegt, aber die ' : 'Die ') + 'Ankündigung ist nicht gesendet: ' + channelErrorText(e) })
  }
  useDb().update(E).set({ announceChannelId: o.channelId, announceMessageId: messageId }).where(eq(E.id, ev.id)).run()
  writeLog(useDb(), ev.id, actor, { action: 'angekündigt', detail: { oeffentlich: 'mit öffentlichem Thread', privat: 'mit privatem Thread', keiner: 'ohne Thread' }[o.thread] })
  const messageUrl = channelUrl(o.channelId, messageId)
  if (publicThread) return { messageUrl, threadUrl: channelUrl(publicThread), sync: null }
  if (o.thread === 'keiner') return { messageUrl, threadUrl: null, sync: null }

  let threadId: string
  try {
    threadId = await createPrivateThread(o.channelId, ev.name)
    await postChannelMessage(threadId, renderAnnouncement('Hier geht es weiter für alle, die bei {event} dabei sind. Wer zusagt, kommt automatisch dazu: {link}', ev))
  }
  catch (e) {
    throw createError({ statusCode: 502, statusMessage: 'Angekündigt, aber der Thread ließ sich nicht anlegen: ' + channelErrorText(e) })
  }
  useDb().update(E).set({ discordThreadId: threadId, discordThreadPublic: false }).where(eq(E.id, ev.id)).run()
  const sync = await syncEventThread(actor)
  return { messageUrl, threadUrl: channelUrl(threadId), sync }
}
