<script setup lang="ts">
/** Ankündigung in Discord: Kanal wählen, Text anpassen, privaten Event-Thread (Kanal, Kontaktpersonen) oder keinen; darunter steht „Bin dabei“ */
const props = defineProps<{ eventId: number }>()
const { eventRoleName } = useBranding()
const emit = defineEmits<{ done: [{ messageUrl: string, threadUrl: string | null }], cancel: [] }>()

const { data } = await useFetch('/api/orga/discord/kanaele', { key: 'orga-kanaele' })
const channelId = ref(data.value?.channelId ?? '')
const body = ref(data.value?.body ?? '')
watch(data, (d) => {
  // nur den zuletzt genutzten Kanal vorwählen, sonst bewusst wählen lassen (kein Raten nach Kanalnamen)
  if (d && !channelId.value) channelId.value = d.channelId ?? ''
  if (d && !body.value) body.value = d.body
  if (d && !threadChannelId.value) threadChannelId.value = d.threadChannelId ?? ''
}, { immediate: true })

const thread = ref<'privat' | 'keiner'>(data.value?.threadMode ?? 'privat')
/** Kanal des Threads muss bewusst gewählt werden (z. B. #organisation); SAME = im Ankündigungskanal */
const SAME = 'ankuendigung'
const threadChannelId = ref(data.value?.threadChannelId ?? '')
const threadContacts = ref(data.value?.threadContacts ?? true)
const nameOf = (id: string) => data.value?.channels.find(c => c.id === id)?.name ?? ''
const channelName = computed(() => nameOf(channelId.value))
const threadText = computed(() => thread.value === 'privat'
  ? ` und den privaten Thread in #${nameOf(threadChannelId.value === SAME ? channelId.value : threadChannelId.value) || '?'} anlegen`
  : ' (ohne Thread)')
const ready = computed(() => !!channelId.value && !!body.value.trim() && (thread.value === 'keiner' || !!threadChannelId.value))

const busy = ref(false)
const error = ref('')
async function send() {
  const name = channelName.value || 'den Kanal'
  if (!confirm(`Jetzt in #${name} ankündigen${body.value.includes('@everyone') ? ' (mit @everyone)' : ''}${threadText.value}?`)) return
  busy.value = true
  error.value = ''
  try {
    emit('done', await api(`/api/orga/events/${props.eventId}/ankuendigen`, { method: 'POST', body: { channelId: channelId.value, body: body.value, thread: thread.value, threadChannelId: threadChannelId.value && threadChannelId.value !== SAME ? threadChannelId.value : null, threadContacts: threadContacts.value } }))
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
        Platzhalter: {event} {datum} {ort} {frist} {countdown} {link} {thread}. Mit „@everyone“ im Text pingt der Bot alle.
        Unter der Nachricht stehen „Bin dabei“ und „Bin nicht dabei“: Wer schon im Planner bekannt ist, sagt damit direkt zu bzw. ab, Neue bekommen zum Mitmachen den Link zur Anmeldung. Die Antwort sieht nur, wer drückt.
        <a v-if="data.defaultBody !== body" href="#" @click.prevent="body = data.defaultBody">Standardtext</a>
      </p>
      <label class="field">
        <span>Thread</span>
        <select v-model="thread">
          <option value="privat">Privater Thread mit dem Event-Namen</option>
          <option value="keiner">Kein Thread</option>
        </select>
      </label>
      <template v-if="thread === 'privat'">
        <label class="field">
          <span>In welchem Kanal liegt der Thread?</span>
          <select v-model="threadChannelId">
            <option value="" disabled>Kanal wählen …</option>
            <option :value="SAME">unter der Ankündigung (im Ankündigungskanal)</option>
            <option v-for="c in data.channels" :key="c.id" :value="c.id"># {{ c.name }}</option>
          </select>
        </label>
        <label class="small"><input v-model="threadContacts" type="checkbox"> Kontaktpersonen immer im Thread (auch ohne Zusage)</label>
      </template>
      <p class="muted small">
        <template v-if="thread === 'privat'">
          Den Thread sehen nur seine Mitglieder: Orga, wer zusagt (auch beim Nachrücken){{ threadContacts ? ' und alle Kontaktpersonen' : '' }}. Wer absagt, fliegt raus.
          So bleibt jeder Event-Thread unter den Leuten dieses Events. Wer im Kanal „Threads verwalten“ hat, sieht alle.
          Die Ankündigung verlinkt ihn (Platzhalter {thread}, sonst als letzte Zeile). Liegt er in einem Kanal, den nur die {{ eventRoleName }} sieht, müssen Kontaktpersonen den Kanal auch sehen dürfen.
        </template>
        <template v-else>Nur die Ankündigung mit „Bin dabei“.</template>
        <span v-if="thread !== 'privat' && body.includes('{thread}')" class="err"> Der Text enthält {thread}, das bleibt dann leer.</span>
      </p>
      <p v-if="error" class="err">{{ error }}</p>
      <div class="row">
        <button class="btn primary" :disabled="busy || !ready" @click="send">{{ channelName ? `In #${channelName} ankündigen` : 'Ankündigen' }}</button>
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
