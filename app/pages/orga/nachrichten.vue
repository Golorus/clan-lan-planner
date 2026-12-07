<script setup lang="ts">
import { orgaHeaders } from '#shared/utils/orgaContext'
import { formatEventRange } from '#shared/utils/eventTime'
import { MANUAL_PLACEHOLDERS, renderMessage } from '#shared/utils/messageText'
import { AUTO_MESSAGE_KINDS, type AutoMessageKind } from '#shared/utils/messageKinds'

definePageMeta({ middleware: 'leader' })
useHead({ title: 'Nachrichten · Orga' })

const route = useRoute()
const { data, refresh } = await useFetch('/api/orga/nachrichten', { key: 'orga-nachrichten' })
const { data: tn } = await useFetch('/api/orga/teilnehmer', { key: 'orga-teilnehmer' })
const { data: contacts } = await useFetch('/api/orga/kontakte', { key: 'orga-kontakte' })
const { data: plan } = await useFetch('/api/sitzplan', { key: 'orga-sitzplan', headers: orgaHeaders('/orga') })

const people = computed(() => tn.value?.people ?? [])
const confirmed = computed(() => people.value.filter(p => p.status === 'zugesagt'))
const busy = ref(false)
const error = ref('')
const info = ref('')
/** nach dem Senden: Verweis auf den Versandstand im Protokoll */
const sent = ref(false)
async function run(fn: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  info.value = ''
  sent.value = false
  try {
    await fn()
  }
  catch (e) {
    error.value = apiError(e)
  }
  finally {
    busy.value = false
    await refresh()
  }
}

// ── Verfassen ──
const anId = Number(route.query.an) || null
const target = reactive({ type: (anId ? 'person' : 'all') as 'all' | 'contact' | 'person', contactId: null as number | null, registrationId: anId })
const body = ref('')
const textarea = ref<HTMLTextAreaElement | null>(null)

const recipients = computed(() => {
  if (target.type === 'person') return people.value.filter(p => p.id === target.registrationId)
  if (target.type === 'contact') return confirmed.value.filter(p => p.contactId === target.contactId)
  return confirmed.value
})
const withoutDiscord = computed(() => recipients.value.filter(p => !p.discordId).length)

function useTemplate(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value)
  const t = data.value?.templates.find(t => t.id === id)
  if (t) body.value = t.body
  ;(e.target as HTMLSelectElement).value = ''
}
function insert(ph: string) {
  const el = textarea.value
  const token = `{${ph}}`
  if (!el) {
    body.value += token
    return
  }
  const { selectionStart: a, selectionEnd: b } = el
  body.value = body.value.slice(0, a) + token + body.value.slice(b)
  nextTick(() => {
    el.focus()
    el.selectionStart = el.selectionEnd = a + token.length
  })
}
const appLink = useRequestURL().origin + '/'
const preview = computed(() => {
  const p = recipients.value[0]
  if (!p || !body.value) return ''
  const ev = plan.value?.event
  return renderMessage(body.value, {
    nick: p.nick, platz: p.seat ?? 'noch keiner', event: ev?.name ?? '', datum: ev ? formatEventRange(ev.startsAt, ev.endsAt) : '', kontakt: p.contactNick ?? 'die Orga',
    link: appLink, frist: ev?.demandUntil ? formatEventRange(ev.demandUntil, '') : 'noch offen',
    platz_bis: ev?.bookingFrom ? formatEventRange(ev.bookingFrom, '') : 'noch offen', countdown: '…',
    buchungslink: appLink, buchen_bis: ev?.bookingUntil ? formatEventRange(ev.bookingUntil, '') : 'noch offen',
  })
})

function send() {
  const n = recipients.value.length
  if (!n || !confirm(`Nachricht an ${n} Empfänger schicken?`)) return
  const t = target.type === 'person' ? { type: 'person', registrationId: target.registrationId } : target.type === 'contact' ? { type: 'contact', contactId: target.contactId } : { type: 'all' }
  run(async () => {
    await api('/api/orga/nachrichten', { method: 'POST', body: { target: t, body: body.value } })
    info.value = `Wird an ${n} Empfänger verschickt (etwa eine pro Sekunde, wegen der Discord-Limits).`
    sent.value = true
    body.value = ''
  })
}

// ── An Kontaktpersonen: ihre offenen Leute ──
const kpNote = ref('')
const kpPreview = ref<{ recipients: { nick: string, open: number }[], skipped: { nick: string, reason: string }[], preview: string } | null>(null)
const loadKpPreview = () => run(async () => {
  kpPreview.value = await api('/api/orga/nachrichten/kontakte', { method: 'POST', body: { dryRun: true, note: kpNote.value } })
})
function sendKp() {
  const n = kpPreview.value?.recipients.length ?? 0
  if (!n || !confirm(`${n} Kontaktpersonen ihre offenen Leute per DM schicken?`)) return
  run(async () => {
    const r = await api<{ recipients: number }>('/api/orga/nachrichten/kontakte', { method: 'POST', body: { note: kpNote.value } })
    info.value = `Wird an ${r.recipients} Kontaktpersonen verschickt (etwa eine pro Sekunde).`
    sent.value = true
    kpPreview.value = null
    kpNote.value = ''
  })
}

// ── Vorlagen ──
const newTpl = reactive({ name: '', body: '' })
const addTemplate = () => run(async () => {
  await api('/api/orga/vorlagen', { method: 'POST', body: { ...newTpl } })
  newTpl.name = ''
  newTpl.body = ''
})
const saveTemplate = (t: { id: number, name: string, body: string }) => run(() => api(`/api/orga/vorlagen/${t.id}`, { method: 'PATCH', body: { name: t.name, body: t.body } }))
function deleteTemplate(id: number, name: string) {
  if (confirm(`Vorlage „${name}“ löschen?`)) run(() => api(`/api/orga/vorlagen/${id}`, { method: 'DELETE' }))
}

// ── Automatische Nachrichten ──
type Kind = AutoMessageKind
const KINDS = AUTO_MESSAGE_KINDS
const settings = reactive(Object.fromEntries(KINDS.map(([k]) => [k, { enabled: true, body: '' }])) as Record<Kind, { enabled: boolean, body: string }>)
watch(() => data.value?.settings, (s) => {
  if (s) Object.assign(settings, JSON.parse(JSON.stringify(s)))
}, { immediate: true })
const saveSettings = () => run(async () => {
  await api('/api/orga/nachrichten/einstellungen', { method: 'PUT', body: settings })
  info.value = 'Automatische Nachrichten gespeichert.'
})
</script>

<template>
  <div class="wrap orga">
    <OrgaNav title="Nachrichten" />
    <p v-if="error" class="notice err">{{ error }}</p>
    <p v-if="info" class="notice">{{ info }} <NuxtLink v-if="sent" to="/orga/protokoll?typ=nachrichten">Versandstand im Protokoll</NuxtLink></p>

    <section class="card">
      <h2>Nachricht schicken</h2>
      <p class="muted small">Der Bot schickt jedem Empfänger eine Direktnachricht. Platzhalter werden pro Person eingesetzt. Den Buchungscode gibt es nur in der Buchungsnachricht.</p>
      <div class="form-grid">
        <label class="field"><span>An</span>
          <select v-model="target.type">
            <option value="all">alle Zugesagten ({{ confirmed.length }})</option>
            <option value="contact">die zugesagten Leute einer Kontaktperson</option>
            <option value="person">eine Person</option>
          </select>
        </label>
        <label v-if="target.type === 'contact'" class="field"><span>Kontaktperson</span>
          <select v-model="target.contactId">
            <option :value="null" disabled>wählen …</option>
            <option v-for="c in contacts" :key="c.id" :value="c.id">{{ c.nick }} ({{ c.people }})</option>
          </select>
        </label>
        <label v-if="target.type === 'person'" class="field"><span>Person</span>
          <select v-model="target.registrationId">
            <option :value="null" disabled>wählen …</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.nick }}{{ p.discordName ? ` (@${p.discordName})` : '' }} · {{ p.status }}</option>
          </select>
        </label>
        <label class="field"><span>Vorlage einsetzen</span>
          <select @change="useTemplate"><option value="">–</option><option v-for="t in data?.templates" :key="t.id" :value="t.id">{{ t.name }}</option></select>
        </label>
      </div>
      <div class="ph row">
        <span class="muted small">Platzhalter:</span>
        <button v-for="ph in MANUAL_PLACEHOLDERS" :key="ph" type="button" class="btn small" @click="insert(ph)" v-text="'{' + ph + '}'" />
      </div>
      <textarea ref="textarea" v-model="body" maxlength="1900" placeholder="Hallo {nick}, …" />
      <p v-if="preview" class="preview"><span class="muted small">Vorschau für {{ recipients[0]?.nick }}:</span><br>{{ preview }}</p>
      <p v-if="withoutDiscord" class="muted small">{{ withoutDiscord }} Empfänger ohne Discord-ID (aus dem Import) bekommen nichts.</p>
      <button class="btn primary" :disabled="busy || !body.trim() || !recipients.length" @click="send">An {{ recipients.length }} Empfänger senden</button>
    </section>

    <section class="card">
      <h2>Kontaktpersonen an ihre Offenen erinnern</h2>
      <p class="muted small">Jede Kontaktperson bekommt per DM die Liste ihrer Leute, bei denen noch etwas fehlt (wie <code>/leute</code> in Discord), mit Link auf „Meine Leute“. Wer nichts Offenes hat oder in den letzten 12 Stunden schon eine Liste bekommen hat, wird übersprungen.</p>
      <label class="field"><span>Zusatz der Orga (optional)</span>
        <input v-model="kpNote" maxlength="300" placeholder="z. B. Bedarfsabfrage endet Freitag!">
      </label>
      <div class="row kp-actions">
        <button class="btn" :disabled="busy" @click="loadKpPreview">Vorschau</button>
        <button v-if="kpPreview" class="btn primary" :disabled="busy || !kpPreview.recipients.length" @click="sendKp">An {{ kpPreview.recipients.length }} Kontaktpersonen senden</button>
      </div>
      <template v-if="kpPreview">
        <p class="small">
          <span v-if="kpPreview.recipients.length">Bekommen eine Liste: {{ kpPreview.recipients.map(r => `${r.nick} (${r.open} offen)`).join(', ') }}</span>
          <span v-else>Gerade hat keine Kontaktperson etwas Offenes.</span>
        </p>
        <p v-if="kpPreview.skipped.length" class="muted small">Übersprungen: {{ kpPreview.skipped.map(s => `${s.nick} (${s.reason})`).join(', ') }}</p>
        <p v-if="kpPreview.preview" class="preview"><span class="muted small">Vorschau für {{ kpPreview.recipients[0]?.nick }}:</span><br>{{ kpPreview.preview }}</p>
      </template>
    </section>

    <section class="card">
      <h2>Automatische Nachrichten</h2>
      <p class="muted small">Platzhalter: {nick} {platz} {event} {datum} {kontakt} {link} {frist} {platz_bis} {countdown} {buchungslink} {buchen_bis} {angebot_bis} {code}. Wer Erinnerungen abbestellt hat, bekommt keine.</p>
      <div class="auto">
        <template v-for="[k, label, help, optional] in KINDS" :key="k">
          <label class="check">
            <input v-if="optional" v-model="settings[k].enabled" type="checkbox">
            <strong>{{ label }}</strong>
          </label>
          <p class="muted small help">{{ help }}</p>
          <textarea v-model="settings[k].body" maxlength="1900" :disabled="optional && !settings[k].enabled" />
        </template>
      </div>
      <button class="btn primary" :disabled="busy" @click="saveSettings">Speichern</button>
    </section>

    <section class="card">
      <h2>Vorlagen</h2>
      <div v-for="t in data?.templates" :key="t.id" class="tpl">
        <input v-model="t.name" maxlength="60">
        <textarea v-model="t.body" maxlength="1900" />
        <div class="row">
          <button class="btn small" :disabled="busy" @click="saveTemplate(t)">Speichern</button>
          <button class="btn small danger" :disabled="busy" @click="deleteTemplate(t.id, t.name)">Löschen</button>
        </div>
      </div>
      <form class="tpl" @submit.prevent="addTemplate">
        <input v-model="newTpl.name" required maxlength="60" placeholder="Name der neuen Vorlage">
        <textarea v-model="newTpl.body" required maxlength="1900" placeholder="Text mit Platzhaltern, z. B. Hallo {nick}, dein Platz ist {platz}." />
        <div><button class="btn primary" :disabled="busy">Vorlage anlegen</button></div>
      </form>
    </section>
  </div>
</template>

<style scoped>
.ph { margin: 14px 0 8px; gap: 6px; }
.kp-actions { margin: 12px 0 4px; gap: 8px; }
.preview { white-space: pre-wrap; padding: 10px 12px; border-left: 3px solid var(--discord); background: color-mix(in srgb, var(--discord) 8%, var(--card)); border-radius: 6px; }
.auto { display: grid; gap: 8px; margin-bottom: 12px; }
.check { display: flex; gap: 8px; align-items: center; font-size: 14px; margin-top: 8px; }
.help { margin: -4px 0 0; }
.tpl { display: grid; gap: 8px; padding: 12px 0; border-bottom: 1px solid var(--border); }
.tpl:last-child { border-bottom: 0; }
.tpl textarea { min-height: 70px; }
</style>
