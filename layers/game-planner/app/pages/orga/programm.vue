<script setup lang="ts">
import { MAX_DAY, PROGRAM_KIND_LABEL, PROGRAM_KINDS, type ProgramKind, type ProgramLink } from '../../../shared/programm'

definePageMeta({ middleware: 'leader' })
useHead({ title: 'Programm · Orga' })

const route = useRoute()
const eventId = ref<number | null>(Number(route.query.event) || null)
const { data, refresh } = await useFetch('/api/orga/programm', { key: 'orga-programm', query: computed(() => eventId.value ? { event: eventId.value } : {}) })
type Overview = NonNullable<typeof data.value>
type Item = Overview['items'][number]
watch(() => data.value?.event?.id, (id) => {
  if (id && id !== eventId.value) eventId.value = id
}, { immediate: true })

const note = ref('')
const isError = ref(false)
const busy = ref(false)
async function call(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: Record<string, unknown>, done = 'Gespeichert.') {
  busy.value = true
  note.value = ''
  try {
    const res = await api<Overview & { note?: string | null, warning?: string | null }>(url, { method, body })
    data.value = res
    note.value = res.warning ? `${done}\n${res.warning}` : res.note ?? done
    isError.value = !!res.warning
    return true
  }
  catch (e) {
    note.value = apiError(e)
    isError.value = true
    return false
  }
  finally {
    busy.value = false
  }
}

// ── Formular (neu oder bearbeiten) ──
interface Draft { title: string, kind: ProgramKind, description: string, day: number, time: string, durationMin: number | null, location: string, links: ProgramLink[], asDiscordEvent: boolean }
const empty = (): Draft => ({ title: '', kind: 'online', description: '', day: 1, time: '20:00', durationMin: null, location: '', links: [{ label: '', url: '' }], asDiscordEvent: false })
const draft = reactive<Draft>(empty())
const editing = ref<number | null>(null)
const formOpen = ref(false)
function openNew() {
  Object.assign(draft, empty())
  editing.value = null
  formOpen.value = true
}
function openEdit(it: Item) {
  Object.assign(draft, {
    title: it.title, kind: it.kind, description: it.description, day: it.day, time: it.time, durationMin: it.durationMin,
    location: it.location, links: it.links.length ? it.links.map(l => ({ ...l })) : [{ label: '', url: '' }], asDiscordEvent: it.asDiscordEvent,
  })
  editing.value = it.id
  formOpen.value = true
}
async function save() {
  const body = { ...draft, links: draft.links.filter(l => l.label.trim() || l.url.trim()) }
  const ok = editing.value
    ? await call(`/api/orga/programm/${editing.value}`, 'PUT', body, `„${draft.title}“ gespeichert.`)
    : await call('/api/orga/programm', 'POST', { ...body, eventId: data.value!.event!.id }, `„${draft.title}“ angelegt.`)
  if (ok) formOpen.value = false
}
const remove = (it: Item) => call(`/api/orga/programm/${it.id}`, 'DELETE', undefined, `„${it.title}“ gelöscht.`)
const copyLast = () => call('/api/orga/programm/uebernehmen', 'POST', { eventId: data.value!.event!.id })
const syncDiscord = () => call('/api/orga/programm/discord', 'POST', { eventId: data.value!.event!.id })
// ── fester Sprachkanal fürs Programm ──
const { data: voice } = await useFetch('/api/orga/programm/kanaele', { key: 'orga-programm-kanaele', lazy: true, server: false })
const voiceChannel = ref(data.value?.voiceChannelId ?? '')
const voiceName = computed(() => voice.value?.channels.find(c => c.id === data.value?.voiceChannelId)?.name ?? null)
const saveVoice = () => call('/api/orga/programm/kanal', 'PUT', { voiceChannelId: voiceChannel.value || null, eventId: data.value?.event?.id }, 'Gespeichert.')
const hasDiscordItems = computed(() => data.value?.items.some(i => i.asDiscordEvent || i.discordEventUrl) ?? false)
</script>

<template>
  <div class="wrap orga">
    <OrgaNav title="Programm" />

    <section class="card">
      <h2>Programm der LAN</h2>
      <p class="muted small">
        Feste Programmpunkte, die jedes Jahr wiederkommen: ein Turnier, Flunkyball, ein Brettspiel-Abend. Die Zeit steht als
        „Tag N, Uhrzeit“ (Tag 1 = erster Tag der LAN). Mit „Programm vom letzten Event übernehmen“ landen alle Punkte
        dadurch von selbst auf dem neuen Datum. Spontane Runden laufen weiter über <code>/spielen</code>.
      </p>
      <p v-if="!data?.event" class="muted">Es gibt noch kein Event. Lege es unter <NuxtLink to="/orga/events">Events</NuxtLink> an.</p>
      <div v-else class="row">
        <select v-model="eventId" aria-label="Event">
          <option v-for="e in data.events" :key="e.id" :value="e.id">{{ e.name }}{{ e.isCurrent ? ' (aktuell)' : '' }}</option>
        </select>
        <button class="btn primary" :disabled="busy" @click="openNew">Programmpunkt anlegen</button>
        <button v-if="data.copySource" class="btn" :disabled="busy" :title="`${data.copySource.count} Punkt(e)`" @click="copyLast">
          Programm von „{{ data.copySource.name }}“ übernehmen
        </button>
        <button v-if="data.botConfigured && hasDiscordItems" class="btn" :disabled="busy" @click="syncDiscord">Discord-Events aktualisieren</button>
      </div>
      <p v-if="data?.event && !data.event.isCurrent && data.botConfigured" class="muted small">
        Das ist nicht das aktuelle Event: Hier lässt sich das Programm vorplanen, neue Discord-Events entstehen aber erst, wenn es das aktuelle Event ist.
        Schon angelegte Discord-Events lassen sich weiter ändern und löschen.
      </p>
      <p v-if="data?.event && !data.event.startsAt" class="muted small">Das Event hat noch keine Startzeit, deshalb steht hier nur „Tag N“.</p>
      <p v-if="note" class="small note" :class="{ err: isError }">{{ note }}</p>
    </section>

    <section v-if="data?.botConfigured" class="card">
      <h2>Sprachkanal fürs Programm</h2>
      <p class="muted small">
        Euer fester Sprachkanal, in dem Online-Programmpunkte stattfinden (z. B. „Event“). Discord-Events von Online-Spielen
        und von Turnieren ohne Ort hängen dann an diesem Kanal. Offline-Punkte und Turniere mit Ort bleiben Events mit Ort.
        Der Bot braucht im Kanal „Kanal ansehen“ und „Verbinden“.
      </p>
      <p v-if="voice?.error" class="err small">{{ voice.error }}</p>
      <p v-else-if="voice && data.voiceChannelId && !voiceName" class="err small">Der gespeicherte Kanal ist kein Sprachkanal (mehr) auf dem Server. Bitte neu wählen.</p>
      <div v-else class="row">
        <select v-model="voiceChannel" aria-label="Sprachkanal fürs Programm">
          <option value="">kein Kanal (alle Events mit Ort)</option>
          <option v-for="c in voice?.channels ?? []" :key="c.id" :value="c.id">🔊 {{ c.name }}</option>
        </select>
        <button class="btn" :disabled="busy || voiceChannel === (data.voiceChannelId ?? '')" @click="saveVoice">Speichern</button>
      </div>
    </section>

    <section v-if="formOpen" class="card">
      <h2>{{ editing ? 'Programmpunkt bearbeiten' : 'Neuer Programmpunkt' }}</h2>
      <div class="form">
        <label>Titel <input v-model="draft.title" maxlength="100" placeholder="z. B. We are Prophet Turnier"></label>
        <label>Art
          <select v-model="draft.kind">
            <option v-for="k in PROGRAM_KINDS" :key="k" :value="k">{{ PROGRAM_KIND_LABEL[k] }}</option>
          </select>
        </label>
        <div class="row">
          <label>Tag <input v-model.number="draft.day" type="number" min="1" :max="MAX_DAY" class="num"></label>
          <label>Uhrzeit <input v-model="draft.time" type="time"></label>
          <label>Dauer (Minuten) <input v-model.number="draft.durationMin" type="number" min="5" max="1440" step="5" class="num" placeholder="offen"></label>
        </div>
        <label>Ort <input v-model="draft.location" maxlength="100" placeholder="z. B. Hinter dem Pavillon"></label>
        <label>Beschreibung <textarea v-model="draft.description" rows="3" maxlength="800" placeholder="Regeln, was mitbringen, wer organisiert …" /></label>
        <div>
          <span class="lbl">Links</span>
          <div v-for="(l, i) in draft.links" :key="i" class="row link">
            <input v-model="l.label" maxlength="40" placeholder="Beschriftung, z. B. Turnier-Tool" aria-label="Beschriftung">
            <input v-model="l.url" maxlength="300" placeholder="https://…" aria-label="Adresse" class="url">
            <button class="btn small" type="button" @click="draft.links.splice(i, 1)">Entfernen</button>
          </div>
          <button class="btn small" type="button" :disabled="draft.links.length >= 10" @click="draft.links.push({ label: '', url: '' })">+ Link</button>
        </div>
        <label class="check">
          <input v-model="draft.asDiscordEvent" type="checkbox" :disabled="!data?.botConfigured">
          Als Discord-Event anlegen (Links in der Beschreibung; {{ data?.voiceChannelId && (draft.kind === 'online' || (draft.kind === 'turnier' && !draft.location.trim())) ? `im Sprachkanal${voiceName ? ` „${voiceName}“` : ''}` : 'mit Ort' }})
          <span v-if="!data?.botConfigured" class="muted small">(Bot nicht eingerichtet)</span>
        </label>
        <div class="row">
          <button class="btn primary" :disabled="busy || !draft.title.trim() || !draft.time" @click="save">Speichern</button>
          <button class="btn" :disabled="busy" @click="formOpen = false">Abbrechen</button>
        </div>
      </div>
    </section>

    <section v-if="data?.event" class="card">
      <p v-if="!data.items.length" class="muted">Noch kein Programm für dieses Event.</p>
      <article v-for="it in data.items" :key="it.id" class="item">
        <div class="head">
          <strong>{{ it.title }}</strong>
          <span class="kind">{{ PROGRAM_KIND_LABEL[it.kind] }}</span>
          <span class="muted small">{{ it.when }}</span>
        </div>
        <p v-if="it.location" class="small">📍 {{ it.location }}</p>
        <p v-if="it.inVoice" class="small">🔊 {{ voiceName ?? 'Sprachkanal fürs Programm' }}</p>
        <p v-if="it.description" class="small desc">{{ it.description }}</p>
        <p v-if="it.links.length" class="small links">
          <a v-for="l in it.links" :key="l.url" :href="l.url" target="_blank" rel="noopener">🔗 {{ l.label }}</a>
        </p>
        <div class="row">
          <a v-if="it.discordEventUrl" :href="it.discordEventUrl" target="_blank" rel="noopener" class="small">📅 Discord-Event</a>
          <span v-else-if="it.asDiscordEvent" class="muted small">📅 Discord-Event {{ data.event?.isCurrent ? 'noch nicht angelegt' : 'folgt, wenn das Event aktuell ist' }}</span>
          <button class="btn small" :disabled="busy" @click="openEdit(it)">Bearbeiten</button>
          <button class="btn small danger" :disabled="busy" @click="remove(it)">Löschen</button>
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.form { display: grid; gap: 10px; max-width: 640px; }
.form label { display: grid; gap: 4px; font-size: 14px; }
.form .row label { display: grid; }
.form .check { display: flex; gap: 8px; align-items: center; }
.form .num { width: 7em; }
.lbl { font-size: 14px; display: block; margin-bottom: 4px; }
.link { margin-bottom: 6px; }
.link input { min-width: 0; flex: 1 1 160px; }
.link .url { flex: 2 1 260px; }
.note { white-space: pre-line; }
.item { border-top: 1px solid var(--border); padding: 10px 0; }
.item:first-child { border-top: 0; }
.item p { margin: 4px 0; }
.head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
.kind { font-size: 12px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--border); }
.desc { white-space: pre-line; }
.links { display: flex; gap: 14px; flex-wrap: wrap; }
</style>
