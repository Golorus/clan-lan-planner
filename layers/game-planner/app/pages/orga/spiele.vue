<script setup lang="ts">
definePageMeta({ middleware: 'leader' })
useHead({ title: 'Spiele · Orga' })

const { data, refresh } = await useFetch('/api/orga/spiele', { key: 'orga-spiele' })
const channel = ref(data.value?.playChannelId ?? '')
const category = ref(data.value?.voiceCategoryId ?? '')
watch(data, (d) => {
  if (d && !channel.value) channel.value = d.playChannelId ?? ''
  if (d && !category.value) category.value = d.voiceCategoryId ?? ''
})
const state = ref('')
const voiceState = ref('')
async function save(body: Record<string, string | null>, out: Ref<string>) {
  out.value = ''
  try {
    await api('/api/orga/spiele/kanal', { method: 'PUT', body })
    out.value = 'Gespeichert.'
    await refresh()
  }
  catch (e) {
    out.value = apiError(e)
  }
}
const saveChannel = () => save({ channelId: channel.value || null }, state)
const saveCategory = () => save({ voiceCategoryId: category.value || null }, voiceState)

// ── Spieleliste bearbeiten: Entwürfe je Spiel/Modus, gespeichert wird pro Zeile ──
type Game = NonNullable<typeof data.value>['games'][number]
interface ModeDraft { name: string, max: number | null, min: number | null }
const gameNames = reactive<Record<number, string>>({})
const gameLinks = reactive<Record<number, string>>({})
const modeDrafts = reactive<Record<number, ModeDraft>>({})
const newModes = reactive<Record<number, ModeDraft>>({})
const newGame = reactive({ game: '', name: 'Standard', max: null as number | null, min: null as number | null })
const listState = ref('')
const busy = ref(false)
function resetDrafts(games: Game[] = data.value?.games ?? []) {
  for (const g of games) {
    gameNames[g.id] = g.name
    gameLinks[g.id] = g.link ?? ''
    newModes[g.id] = { name: '', max: null, min: null }
    for (const m of g.modes) modeDrafts[m.id] = { name: m.name, max: m.max, min: m.min }
  }
}
resetDrafts()
const modeDirty = (m: Game['modes'][number]) => {
  const d = modeDrafts[m.id]
  return !!d && (d.name !== m.name || d.max !== m.max || (d.min || null) !== m.min)
}
async function change(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: Record<string, unknown>, done = 'Gespeichert.') {
  busy.value = true
  listState.value = ''
  try {
    const res = await api<{ games: Game[] }>(url, { method, body })
    if (data.value) data.value.games = res.games
    resetDrafts(res.games)
    listState.value = done
    return true
  }
  catch (e) {
    listState.value = apiError(e)
    return false
  }
  finally {
    busy.value = false
  }
}
const seats = (d: ModeDraft) => ({ name: d.name, max: Number(d.max), min: d.min ? Number(d.min) : null })
const gameDirty = (g: Game) => gameNames[g.id] !== g.name || (gameLinks[g.id] ?? '') !== (g.link ?? '')
const saveGame = (g: Game) => change(`/api/orga/spiele/spiel/${g.id}`, 'PUT', { name: gameNames[g.id], link: gameLinks[g.id]?.trim() || null }, `„${gameNames[g.id]}“ gespeichert.`)
const saveMode = (id: number) => change(`/api/orga/spiele/modus/${id}`, 'PUT', seats(modeDrafts[id]!))
const removeMode = (g: Game, m: Game['modes'][number]) => change(`/api/orga/spiele/modus/${m.id}`, 'DELETE', undefined, `${g.name} · ${m.name} entfernt.`)
const addMode = (g: Game) => change('/api/orga/spiele/modus', 'POST', { game: g.name, ...seats(newModes[g.id]!) }, 'Modus hinzugefügt.')
async function addGame() {
  if (await change('/api/orga/spiele/modus', 'POST', { ...seats(newGame), game: newGame.game }, `„${newGame.game}“ angelegt.`)) {
    Object.assign(newGame, { game: '', name: 'Standard', max: null, min: null })
  }
}
</script>

<template>
  <div class="wrap orga">
    <OrgaNav title="Spiele" />

    <section class="card">
      <h2>Spielkanal</h2>
      <p class="muted small">
        Mit <code>/spielen</code> macht jeder Zugesagte eine Runde auf (Spiel, Modus, Uhrzeit). Der Bot postet sie als Karte in diesen Kanal,
        erinnert die Spieler 15 Minuten vor dem Start und macht bei voller Runde die nächste auf. Ohne Kanal erscheint die Karte dort,
        wo der Befehl getippt wurde. Der Bot braucht im Kanal „Nachrichten senden“; die Befehle meldest du unter
        <NuxtLink to="/orga/discord">Discord</NuxtLink> an.
      </p>
      <p v-if="!data?.botConfigured" class="muted small">Der Discord-Bot ist nicht eingerichtet.</p>
      <p v-else-if="data.error" class="err small">{{ data.error }}</p>
      <div v-else class="row">
        <select v-model="channel" aria-label="Spielkanal">
          <option value="">kein Kanal</option>
          <option v-for="c in data.channels" :key="c.id" :value="c.id"># {{ c.name }}</option>
        </select>
        <button class="btn" @click="saveChannel">Speichern</button>
        <span class="muted small">{{ state }}</span>
      </div>
    </section>

    <section class="card">
      <h2>Sprachkanal je Runde</h2>
      <p class="muted small">
        Ist eine Kategorie gewählt, legt der Bot für jede Runde einen eigenen Sprachkanal mit ihrem Namen an (z. B. „Dota 2 · 5-Stack“),
        verlinkt ihn auf der Karte und in der Erinnerung und löscht ihn wieder: mit dem Knopf „Runde beendet“, beim Absagen und
        spätestens 4 Stunden nach dem Start. Er fasst nur Kanäle an, die er selbst angelegt hat, höchstens 10 gleichzeitig.
        Sichtbar sind sie für alle, die die Kategorie sehen. Der Bot braucht in der Kategorie „Kanal ansehen“, „Verbinden“ und
        „Kanäle verwalten“ (nur dort, nicht serverweit).
      </p>
      <p v-if="!data?.botConfigured" class="muted small">Der Discord-Bot ist nicht eingerichtet.</p>
      <p v-else-if="data.error" class="err small">{{ data.error }}</p>
      <div v-else class="row">
        <select v-model="category" aria-label="Kategorie für Sprachkanäle">
          <option value="">keine Sprachkanäle</option>
          <option v-for="c in data.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <button class="btn" @click="saveCategory">Speichern</button>
        <span class="muted small">{{ voiceState }}</span>
      </div>
    </section>

    <section class="card">
      <h2>Spieleliste</h2>
      <p class="muted small">
        Spiele und Modi für <code>/spielen</code>. Der Link (z. B. die Steam-Shopseite) erscheint als Knopf unter jeder Karte des Spiels. Änderungen gelten für neue Runden; entfernte Modi verschwinden aus der Auswahl,
        gespielte Runden bleiben im Verlauf. Ein Spiel ohne Modus taucht in <code>/spielen</code> nicht auf.
        Zugesagte können neue Spiele und Modi auch selbst mit <code>/spielen … plätze:</code> anlegen.
        <template v-if="data?.lastEventName">„Letztes Mal“ = {{ data.lastEventName }}.</template>
      </p>
      <p v-if="listState" class="small" :class="{ err: !/gespeichert|hinzugefügt|angelegt|entfernt/i.test(listState) }">{{ listState }}</p>
      <div v-for="g in data?.games ?? []" :key="g.id" class="game">
        <div class="row">
          <input v-model="gameNames[g.id]" class="gname" maxlength="60" :aria-label="`Name von ${g.name}`">
          <input v-model="gameLinks[g.id]" class="glink" maxlength="200" placeholder="Link, z. B. Steam-Shopseite" :aria-label="`Link zu ${g.name}`">
          <button v-if="gameDirty(g)" class="btn small" :disabled="busy" @click="saveGame(g)">Speichern</button>
          <span class="muted small">gespielt: diesmal {{ data?.played[g.id]?.now || '–' }}, letztes Mal {{ data?.played[g.id]?.last || '–' }}</span>
        </div>
        <table class="modes">
          <thead><tr><th>Modus</th><th>Plätze</th><th>ab</th><th /></tr></thead>
          <tbody>
            <tr v-for="m in g.modes" :key="m.id">
              <template v-if="modeDrafts[m.id]">
                <td><input v-model="modeDrafts[m.id]!.name" maxlength="60" :aria-label="`Name von ${m.name}`"></td>
                <td><input v-model.number="modeDrafts[m.id]!.max" type="number" min="1" max="64" class="num" aria-label="Plätze"></td>
                <td><input v-model.number="modeDrafts[m.id]!.min" type="number" min="1" max="64" class="num" aria-label="mindestens" placeholder="–"></td>
                <td class="actions">
                  <button v-if="modeDirty(m)" class="btn small" :disabled="busy" @click="saveMode(m.id)">Speichern</button>
                  <button class="btn small danger" :disabled="busy" @click="removeMode(g, m)">Entfernen</button>
                </td>
              </template>
            </tr>
            <tr v-if="newModes[g.id]" class="add">
              <td><input v-model="newModes[g.id]!.name" maxlength="60" placeholder="neuer Modus" :aria-label="`Neuer Modus für ${g.name}`"></td>
              <td><input v-model.number="newModes[g.id]!.max" type="number" min="1" max="64" class="num" aria-label="Plätze"></td>
              <td><input v-model.number="newModes[g.id]!.min" type="number" min="1" max="64" class="num" aria-label="mindestens" placeholder="–"></td>
              <td class="actions"><button class="btn small" :disabled="busy || !newModes[g.id]!.name.trim() || !newModes[g.id]!.max" @click="addMode(g)">Hinzufügen</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="game">
        <h3>Neues Spiel</h3>
        <table class="modes">
          <thead><tr><th>Spiel</th><th>erster Modus</th><th>Plätze</th><th>ab</th><th /></tr></thead>
          <tbody>
            <tr>
              <td><input v-model="newGame.game" maxlength="60" placeholder="z. B. Age of Empires II" aria-label="Name des neuen Spiels"></td>
              <td><input v-model="newGame.name" maxlength="60" aria-label="Erster Modus"></td>
              <td><input v-model.number="newGame.max" type="number" min="1" max="64" class="num" aria-label="Plätze"></td>
              <td><input v-model.number="newGame.min" type="number" min="1" max="64" class="num" aria-label="mindestens" placeholder="–"></td>
              <td class="actions"><button class="btn small" :disabled="busy || !newGame.game.trim() || !newGame.name.trim() || !newGame.max" @click="addGame">Anlegen</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.game { border-top: 1px solid var(--border); padding: 10px 0; }
.game h3 { margin: 0 0 6px; font-size: 15px; }
.gname { font-weight: 600; min-width: 0; flex: 1 1 200px; max-width: 320px; }
.glink { min-width: 0; flex: 1 1 220px; max-width: 360px; font-size: 14px; }
.modes { width: 100%; border-collapse: collapse; font-size: 14px; margin-top: 6px; }
.modes th { text-align: left; font-weight: 500; color: var(--muted, inherit); padding: 2px 4px; }
.modes td { padding: 2px 4px; vertical-align: middle; }
.modes input { width: 100%; min-width: 0; }
.modes .num { width: 4.5em; }
.modes .actions { white-space: nowrap; text-align: right; }
</style>
