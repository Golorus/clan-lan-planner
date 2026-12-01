<script setup lang="ts">
/** Ankündigung in Discord: Kanal wählen, Text anpassen, mit oder ohne privaten Thread absenden; darunter steht „Bin dabei“ */
const props = defineProps<{ eventId: number }>()
const emit = defineEmits<{ done: [{ messageUrl: string, threadUrl: string | null }], cancel: [] }>()

const { data } = await useFetch('/api/orga/discord/kanaele', { key: 'orga-kanaele' })
const channelId = ref(data.value?.channelId ?? '')
const body = ref(data.value?.body ?? '')
watch(data, (d) => {
  // nur den zuletzt genutzten Kanal vorwählen, sonst bewusst wählen lassen (kein Raten nach Kanalnamen)
  if (d && !channelId.value) channelId.value = d.channelId ?? ''
  if (d && !body.value) body.value = d.body
}, { immediate: true })

const withThread = ref(true)
const channelName = computed(() => data.value?.channels.find(c => c.id === channelId.value)?.name ?? '')

const busy = ref(false)
const error = ref('')
async function send() {
  const name = channelName.value || 'den Kanal'
  if (!confirm(`Jetzt in #${name} ankündigen${body.value.includes('@everyone') ? ' (mit @everyone)' : ''}${withThread.value ? ' und den privaten Thread anlegen' : ' (ohne Thread)'}?`)) return
  busy.value = true
  error.value = ''
  try {
    emit('done', await api(`/api/orga/events/${props.eventId}/ankuendigen`, { method: 'POST', body: { channelId: channelId.value, body: body.value, withThread: withThread.value } }))
  }
  catch (e) {
    error.value = apiError(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="announce">
    <p v-if="!data?.botConfigured" class="notice err">Der Discord-Bot ist nicht eingerichtet.</p>
    <p v-else-if="data.error" class="notice err">{{ data.error }}</p>
    <template v-else>
      <label class="field">
        <span>In welchen Kanal?</span>
        <select v-model="channelId">
          <option value="" disabled>Kanal wählen …</option>
          <option v-for="c in data.channels" :key="c.id" :value="c.id"># {{ c.name }}</option>
        </select>
      </label>
      <p class="muted small">
        Die Ankündigung lesen alle, die diesen Kanal sehen, z. B. #general für alle auf dem Server.
        <template v-if="data.channelId && data.channelId === channelId">Vorausgewählt ist der zuletzt genutzte Kanal.</template>
      </p>
      <label class="field">
        <span>Text</span>
        <textarea v-model="body" maxlength="1800" rows="5" />
      </label>
      <p class="muted small">
        Platzhalter: {event} {datum} {ort} {frist} {countdown} {link}. Mit „@everyone“ im Text pingt der Bot alle.
        Unter der Nachricht steht der Knopf „Bin dabei“: Wer schon im Planner bekannt ist, sagt damit direkt zu, Neue bekommen den Link zur Anmeldung. Die Antwort sieht nur, wer drückt.
        <a v-if="data.defaultBody !== body" href="#" @click.prevent="body = data.defaultBody">Standardtext</a>
      </p>
      <label class="small"><input v-model="withThread" type="checkbox"> Privaten Thread für die Zugesagten anlegen</label>
      <p class="muted small">
        <template v-if="withThread">Orga und Kontaktpersonen sind immer im Thread, wer zusagt, kommt automatisch dazu, wer absagt, fliegt raus.</template>
        <template v-else>Ohne Thread: praktisch, wenn die Zugesagten über die Event-Rolle einen eigenen Kanal haben. Den Thread kannst du später noch anlegen.</template>
        <span v-if="!withThread && /thread/i.test(body)" class="err"> Der Text erwähnt noch einen Thread.</span>
      </p>
      <p v-if="error" class="err">{{ error }}</p>
      <div class="row">
        <button class="btn primary" :disabled="busy || !channelId || !body.trim()" @click="send">{{ channelName ? `In #${channelName} ankündigen` : 'Ankündigen' }}</button>
        <button class="btn" type="button" @click="emit('cancel')">Abbrechen</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.announce { display: grid; gap: 10px; margin-top: 14px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 8px; }
.announce p { margin: 0; }
textarea { min-height: 110px; }
</style>
