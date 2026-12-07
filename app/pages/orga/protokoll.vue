<script setup lang="ts">
import { MESSAGE_KIND_LABEL } from '#shared/utils/messageKinds'

definePageMeta({ middleware: 'leader' })
useHead({ title: 'Protokoll · Orga' })

const route = useRoute()
const { data, refresh } = await useFetch('/api/orga/verlauf', { key: 'orga-verlauf' })
type Entry = NonNullable<typeof data.value>[number]

// ── Filter ──
type Filter = 'alle' | 'platz' | 'nachrichten' | 'fehler'
const FILTERS: [Filter, string][] = [['alle', 'Alle'], ['platz', 'Änderungen'], ['nachrichten', 'Nachrichten'], ['fehler', 'Fehler']]
const fromQuery = typeof route.query.typ === 'string' ? route.query.typ : ''
const filter = ref<Filter>(FILTERS.some(([k]) => k === fromQuery) ? fromQuery as Filter : 'alle')
const q = ref('')

const failed = (e: Entry) => e.type === 'rund' ? e.counts.fehler > 0 : e.type === 'auto' && e.status === 'fehler'
function matches(e: Entry, f: Filter) {
  if (f === 'platz') return e.type === 'platz'
  if (f === 'nachrichten') return e.type !== 'platz'
  if (f === 'fehler') return failed(e)
  return true
}
function haystack(e: Entry) {
  if (e.type === 'platz') return [e.actor, e.nick, e.action, e.fromSeat, e.toSeat, e.detail]
  if (e.type === 'rund') return [e.actor, e.target, e.body, 'Nachricht']
  return [e.nick, MESSAGE_KIND_LABEL[e.kind], e.status, e.error, e.text, 'automatisch']
}
const all = computed(() => data.value ?? [])
const countOf = (f: Filter) => all.value.filter(e => matches(e, f)).length
const entries = computed(() => {
  const needle = q.value.trim().toLocaleLowerCase('de')
  return all.value.filter(e => matches(e, filter.value)
    && (!needle || haystack(e).some(v => v?.toLocaleLowerCase('de').includes(needle))))
})

// ── Details: Zustellungen einer Rundnachricht, Text einer automatischen Nachricht ──
const open = ref<string | null>(null)
const deliveries = ref<Array<{ id: number, nick: string, status: string, error: string | null }>>([])
async function toggle(e: Entry) {
  if (open.value === e.key) {
    open.value = null
    return
  }
  open.value = e.key
  if (e.type === 'rund') deliveries.value = await api(`/api/orga/nachrichten/${e.id}`)
}

// solange etwas auf den Versand wartet, alle 4 s neu laden
const pending = computed(() => all.value.some(e => (e.type === 'rund' && e.counts.wartet) || (e.type === 'auto' && e.status === 'wartet')))
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(async () => {
    if (!pending.value) return
    await refresh()
    const cur = all.value.find(e => e.key === open.value)
    if (cur?.type === 'rund') deliveries.value = await api(`/api/orga/nachrichten/${cur.id}`)
  }, 4000)
})
onBeforeUnmount(() => clearInterval(timer))

const time = (d: string | Date) => new Date(d).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' })
const statusClass = (s: string) => ({ err: s === 'fehler', 'ok-text': s === 'gesendet', muted: s === 'entfallen' })
</script>

<template>
  <div class="wrap orga">
    <OrgaNav title="Protokoll" />
    <section class="card">
      <p class="muted small intro">
        Alles im aktuellen Event, neueste zuerst: wer wen gesetzt, freigegeben oder geändert hat und welche Nachrichten der Bot verschickt hat.
        Schreiben und Texte der automatischen Nachrichten unter <NuxtLink to="/orga/nachrichten">Nachrichten</NuxtLink>.
      </p>
      <div class="row head">
        <div class="chips" role="group" aria-label="Art">
          <button v-for="[k, label] in FILTERS" :key="k" type="button" class="chip" :class="{ active: filter === k, warn: k === 'fehler' && countOf('fehler') }" @click="filter = k">
            {{ label }} <b>{{ countOf(k) }}</b>
          </button>
        </div>
        <span class="row">
          <input v-model="q" type="search" placeholder="Filtern (Name, Platz, Text …)">
          <button class="btn small" @click="refresh()">Aktualisieren</button>
        </span>
      </div>
      <div class="tbl-wrap">
        <table class="tbl">
          <thead><tr><th>Zeit</th><th>Art</th><th>Wer</th><th>Was</th><th>Wen</th><th>Details</th></tr></thead>
          <tbody>
            <template v-for="e in entries" :key="e.key">
              <tr v-if="e.type === 'platz'">
                <td class="nowrap muted">{{ time(e.at) }}</td>
                <td><span class="tag">Änderung</span></td>
                <td>{{ e.actor }}</td>
                <td>{{ e.action }}</td>
                <td>{{ e.nick ?? '' }}</td>
                <td>
                  <span class="nowrap">
                    <template v-if="e.fromSeat && e.toSeat">{{ e.fromSeat }} → {{ e.toSeat }}</template>
                    <template v-else-if="e.toSeat">→ {{ e.toSeat }}</template>
                    <template v-else-if="e.fromSeat">{{ e.fromSeat }} → frei</template>
                  </span>
                  <span v-if="e.detail" class="muted"> {{ e.detail }}</span>
                </td>
              </tr>
              <tr v-else-if="e.type === 'rund'">
                <td class="nowrap muted">{{ time(e.at) }}</td>
                <td><span class="tag msg">Nachricht</span></td>
                <td>{{ e.actor }}</td>
                <td class="text" :title="e.body">{{ e.body }}</td>
                <td>{{ e.target }}</td>
                <td class="nowrap">
                  <span class="ok-text">{{ e.counts.gesendet }} ✓</span>
                  <span v-if="e.counts.wartet"> · {{ e.counts.wartet }} wartet</span>
                  <span v-if="e.counts.fehler" class="err"> · {{ e.counts.fehler }} Fehler</span>
                  <button class="btn small more" @click="toggle(e)">{{ open === e.key ? 'Zu' : 'Empfänger' }}</button>
                </td>
              </tr>
              <tr v-else>
                <td class="nowrap muted">{{ time(e.at) }}</td>
                <td><span class="tag msg">Nachricht</span></td>
                <td class="muted">automatisch</td>
                <td>{{ MESSAGE_KIND_LABEL[e.kind] ?? e.kind }}</td>
                <td>{{ e.nick }}</td>
                <td class="nowrap">
                  <span :class="statusClass(e.status)">{{ e.status }}</span><span v-if="e.error" class="err">: {{ e.error }}</span>
                  <button v-if="e.text" class="btn small more" @click="toggle(e)">{{ open === e.key ? 'Zu' : 'Text' }}</button>
                </td>
              </tr>
              <tr v-if="open === e.key" class="detail-row">
                <td colspan="6">
                  <ul v-if="e.type === 'rund'" class="deliveries">
                    <li v-for="d in deliveries" :key="d.id" :class="d.status">
                      <strong>{{ d.nick }}</strong> – {{ d.status }}<span v-if="d.error">: {{ d.error }}</span>
                    </li>
                  </ul>
                  <p v-else-if="e.type === 'auto'" class="sent-text">{{ e.text }}</p>
                </td>
              </tr>
            </template>
            <tr v-if="!entries.length"><td colspan="6" class="muted">Keine Einträge.</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.intro { margin: 0 0 10px; }
.head { justify-content: space-between; align-items: flex-start; margin-bottom: 8px; gap: 8px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font: inherit; font-size: 14px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--card); color: var(--text); cursor: pointer; }
.chip b { font-weight: 600; color: var(--muted); margin-left: 2px; }
.chip.active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.chip.warn, .chip.warn b { color: var(--err); }
.nowrap { white-space: nowrap; }
.text { max-width: 380px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { font-size: 12px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); white-space: nowrap; }
.tag.msg { border-color: var(--discord); color: var(--discord); }
.more { margin-left: 8px; }
.deliveries { margin: 0; padding-left: 18px; columns: 2 260px; font-size: 14px; }
.deliveries .fehler { color: var(--err); }
.sent-text { margin: 0; white-space: pre-wrap; font-size: 14px; padding: 8px 10px; border-left: 3px solid var(--discord); }
</style>
