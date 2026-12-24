<script setup lang="ts">
import { attendanceByPerson, type NickMatch } from '#shared/utils/attendance'
import { formatEventRange } from '#shared/utils/eventTime'

definePageMeta({ middleware: 'leader' })
useHead({ title: 'Teilnahmen · Orga' })

const { data, refresh } = await useFetch('/api/orga/teilnahmen', { key: 'orga-teilnahmen' })

const busy = ref(false)
const error = ref('')
const info = ref('')
async function run(fn: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  info.value = ''
  try {
    await fn()
    return true
  }
  catch (e) {
    error.value = apiError(e)
    return false
  }
  finally {
    busy.value = false
  }
}

// ── Übersicht: wer war wann dabei ──
const events = computed(() => data.value?.events ?? [])
const byPerson = computed(() => attendanceByPerson(events.value))
const filter = ref('')
const showAll = ref(false)
const rows = computed(() => {
  const q = filter.value.trim().toLocaleLowerCase('de')
  return (data.value?.people ?? [])
    .map(p => ({ ...p, attended: new Set(byPerson.value.get(p.id) ?? []), count: byPerson.value.get(p.id)?.length ?? 0 }))
    .filter(p => (showAll.value || p.count > 0) && (!q || p.nick.toLocaleLowerCase('de').includes(q)))
    .sort((a, b) => b.count - a.count || a.nick.localeCompare(b.nick, 'de'))
})
const year = (e: { startsAt: string }) => e.startsAt.slice(0, 4)

// ── Nachtragen und Bearbeiten ──
/** null = neue LAN nachtragen, sonst id der LAN, deren Teilnehmer bearbeitet werden */
const editId = ref<number | null>(null)
const editing = computed(() => events.value.find(e => e.id === editId.value) ?? null)
const name = ref('')
const startDate = ref('')
const endDate = ref('')
const nicks = ref('')
const matches = ref<(NickMatch & { choice: number | null })[] | null>(null)

function reset() {
  editId.value = null
  name.value = ''
  startDate.value = ''
  endDate.value = ''
  nicks.value = ''
  base.value = []
  matches.value = null
}
/** Bearbeiten: die bisherigen Teilnehmer stehen fest über ihre id da (nicht über den Nick, der Komma o. Ä. enthalten kann) */
const base = ref<(NickMatch & { choice: number | null })[]>([])
function edit(id: number) {
  const ev = events.value.find(e => e.id === id)
  if (!ev) return
  editId.value = id
  nicks.value = ''
  const nickOf = new Map((data.value?.people ?? []).map(p => [p.id, p.nick]))
  base.value = ev.participants.map(pid => ({ input: nickOf.get(pid) ?? `#${pid}`, personId: pid, nick: nickOf.get(pid) ?? null, choice: pid }))
    .sort((a, b) => a.input.localeCompare(b.input, 'de'))
  matches.value = [...base.value]
  document.getElementById('nachtragen')?.scrollIntoView({ behavior: 'smooth' })
}
async function check() {
  await run(async () => {
    const res = nicks.value.trim() ? (await api<{ matches: NickMatch[] }>('/api/orga/teilnahmen/vorschau', { method: 'POST', body: { nicks: nicks.value } })).matches : []
    matches.value = [...(editing.value ? base.value : []), ...res.map(m => ({ ...m, choice: m.personId }))]
  })
}
const unknown = computed(() => matches.value?.filter(m => m.personId === null) ?? [])
const chosen = computed(() => [...new Set((matches.value ?? []).flatMap(m => m.choice ? [m.choice] : []))])
/** zwei Zeilen auf dieselbe Person: zählt einmal, aber besser sichtbar machen */
const doubled = computed(() => {
  const seen = new Map<number, number>()
  for (const m of matches.value ?? []) if (m.choice) seen.set(m.choice, (seen.get(m.choice) ?? 0) + 1)
  return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id))
})
const canSave = computed(() => !!matches.value && (editing.value || (name.value.trim() && startDate.value && endDate.value)))

async function save() {
  const n = chosen.value.length
  // wer bisher dabei war und jetzt fehlt: Zusage wird „abgesagt“, ein Platz an dieser LAN wird frei (Buchung und Protokoll bleiben)
  const keep = new Set(chosen.value)
  const nickOf = new Map((data.value?.people ?? []).map(p => [p.id, p.nick]))
  const dropped = (editing.value?.participants ?? []).filter(pid => !keep.has(pid)).map(pid => nickOf.get(pid) ?? `#${pid}`)
  if (dropped.length && !confirm(`Aus ${editing.value!.name} nehmen: ${dropped.join(', ')}?\n\nIhre Zusage wird „abgesagt“, ein Platz an dieser LAN wird frei. Buchungsstand und Protokoll bleiben; dazunehmen geht jederzeit wieder.`)) return
  const unassigned = (matches.value ?? []).filter(m => !m.choice && m.personId === null).length
  if (unassigned && !confirm(`${unassigned} Nick(s) sind keiner Person zugeordnet und werden weggelassen. Trotzdem speichern?`)) return
  const ok = await run(async () => {
    if (editing.value) {
      const r = await api<{ added: number, removed: number }>(`/api/orga/teilnahmen/${editing.value.id}`, { method: 'PUT', body: { personIds: chosen.value } })
      info.value = `${editing.value.name}: ${n} Teilnehmer (${r.added} dazu, ${r.removed} raus).`
    }
    else {
      await api('/api/orga/teilnahmen', { method: 'POST', body: { name: name.value, startDate: startDate.value, endDate: endDate.value || startDate.value, personIds: chosen.value } })
      info.value = `${name.value.trim()} mit ${n} Teilnehmern nachgetragen.`
    }
  })
  if (ok) {
    const msg = info.value
    reset()
    await refresh()
    info.value = msg
  }
}
</script>

<template>
  <div class="wrap orga">
    <OrgaNav title="Teilnahmen" />
    <p v-if="error" class="notice err">{{ error }}</p>
    <p v-if="info" class="notice">{{ info }}</p>

    <section class="card">
      <h2>Wer war wann dabei</h2>
      <p class="muted small">
        Als Teilnahme zählt eine Zusage an einer LAN, die vorbei ist. „Offen“ und „abgesagt“ zählen nicht, die aktuelle und
        kommende LANs auch nicht. Wer zugesagt hatte und nicht kam, setzt du über „Bearbeiten“ an der LAN auf „weglassen“.
      </p>
      <div class="row tools">
        <input v-model="filter" type="search" placeholder="Nick suchen" aria-label="Nick suchen">
        <label class="small"><input v-model="showAll" type="checkbox"> auch Personen ohne Teilnahme</label>
      </div>
      <div v-if="events.length" class="tbl-wrap">
        <table class="tbl matrix">
          <thead>
            <tr>
              <th>Nick</th>
              <th class="num">LANs</th>
              <th v-for="e in events" :key="e.id" class="ev" :title="`${e.name} · ${formatEventRange(e.startsAt, e.endsAt)} · ${e.participants.length} Teilnehmer`">
                <span class="ev-name">{{ e.name }}</span>
                <span class="sub">{{ year(e) }} · {{ e.participants.length }}</span>
                <button class="btn small" :disabled="busy" @click="edit(e.id)">Bearbeiten</button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in rows" :key="p.id">
              <td>{{ p.nick }}<span v-if="!p.hasDiscord" class="sub">ohne Discord</span></td>
              <td class="num"><strong>{{ p.count }}</strong></td>
              <td v-for="e in events" :key="e.id" class="cell ok-text">{{ p.attended.has(e.id) ? '✓' : '' }}</td>
            </tr>
            <tr v-if="!rows.length"><td :colspan="events.length + 2" class="muted">Niemand gefunden.</td></tr>
          </tbody>
        </table>
      </div>
      <p v-else class="muted">Noch keine LAN, die vorbei ist. Trag unten eine frühere nach.</p>
    </section>

    <section id="nachtragen" class="card">
      <h2 v-if="editing">Teilnehmer bearbeiten: {{ editing.name }}</h2>
      <h2 v-else>Frühere LAN nachtragen</h2>
      <p class="muted small">
        Nur für LANs, die vorbei sind, ohne Plätze. Die aktuelle LAN bleibt unberührt: keine Nachricht, keine Rolle,
        kein Discord-Event, keine Warteliste. Ein Nick je Zeile (Komma geht auch); bekannte Personen werden über Nick oder
        Discord-Namen gefunden. Wer fehlt, legst du erst unter Teilnehmer › Person anlegen an und prüfst dann erneut.
      </p>
      <div v-if="!editing" class="row fields">
        <label class="field"><span>Name</span><input v-model="name" maxlength="100" placeholder="z. B. LAN 2023"></label>
        <label class="field"><span>Beginn</span><input v-model="startDate" type="date"></label>
        <label class="field"><span>Ende</span><input v-model="endDate" type="date" :min="startDate"></label>
      </div>
      <label class="field"><span>{{ editing ? 'Weitere Nicks dazu' : 'Teilnehmer (Nicks)' }}</span>
        <textarea v-model="nicks" :rows="editing ? 3 : 8" @input="matches = editing ? matches : null" />
      </label>
      <div class="row">
        <button class="btn" :disabled="busy || (!nicks.trim() && !editing)" @click="check">{{ editing ? 'Dazunehmen' : 'Prüfen' }}</button>
        <button v-if="editing || nicks || name" class="btn" :disabled="busy" @click="reset">Abbrechen</button>
      </div>

      <template v-if="matches">
        <p class="small">
          {{ chosen.length }} Personen zugeordnet<template v-if="unknown.length">, <strong class="err">{{ unknown.length }} unbekannt</strong>: bitte zuordnen oder weglassen</template>.
        </p>
        <div class="tbl-wrap">
          <table class="tbl">
            <thead><tr><th>Eingabe</th><th>Person</th></tr></thead>
            <tbody>
              <tr v-for="(m, i) in matches" :key="i" :class="{ unknown: !m.choice }">
                <td>{{ m.input }}</td>
                <td>
                  <select v-model="m.choice" :aria-label="`Person für ${m.input}`">
                    <option :value="null">– weglassen –</option>
                    <option v-for="p in data?.people ?? []" :key="p.id" :value="p.id">{{ p.nick }}<template v-if="p.discordName"> (@{{ p.discordName }})</template></option>
                  </select>
                  <span v-if="m.choice && doubled.has(m.choice)" class="small muted"> doppelt, zählt einmal</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="row">
          <button class="btn primary" :disabled="busy || !canSave" @click="save">{{ editing ? 'Teilnehmer speichern' : 'LAN nachtragen' }}</button>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.tools { margin-bottom: 10px; }
.fields { align-items: end; margin-bottom: 10px; }
textarea { width: 100%; font: inherit; }
.matrix th.ev { text-align: center; white-space: normal; min-width: 90px; }
.matrix .ev-name { display: block; }
.matrix th.ev .btn { margin-top: 4px; }
.matrix .num { text-align: right; }
.matrix td.cell { text-align: center; }
tr.unknown td { background: color-mix(in srgb, var(--err) 8%, transparent); }
</style>
