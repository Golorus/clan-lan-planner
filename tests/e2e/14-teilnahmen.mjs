import { check, expectStatus } from './lib.mjs'

/** Teilnahmen früherer LANs: nur Orga, nachtragen und bearbeiten, ohne die aktuelle LAN zu berühren */
export default async function (ctx) {
  const { anna, anon, leader } = ctx
  console.log('Teilnahmen früherer LANs')
  await expectStatus(anon.get('/api/orga/teilnahmen'), 401, 'anonym: Teilnahmen')
  await expectStatus(anna.get('/api/orga/teilnahmen'), 403, 'Teilnehmer: Teilnahmen')
  await expectStatus(anna.post('/api/orga/teilnahmen', { name: 'Alt', startDate: '2019-05-01', endDate: '2019-05-03', personIds: [] }), 403, 'Teilnehmer: nachtragen')
  await expectStatus(anna.post('/api/orga/teilnahmen/vorschau', { nicks: 'Anna' }), 403, 'Teilnehmer: Vorschau')
  await expectStatus(anon.post('/api/orga/teilnahmen/vorschau', { nicks: 'Anna' }), 401, 'anonym: Vorschau')

  const people = (await leader.get('/api/orga/personen')).data.people
  const [p1, p2] = people
  check(!!p1 && !!p2, 'es gibt mindestens zwei Personen zum Nachtragen')
  const before = (await leader.get('/api/orga/teilnehmer')).data
  const rolesBefore = JSON.stringify((await leader.get('/api/orga/events')).data.map(e => [e.id, e.isCurrent, e.registrations]))

  const preview = await expectStatus(leader.post('/api/orga/teilnahmen/vorschau', { nicks: `${p1.nick.toUpperCase()}\n- ${p2.nick}, Niemand-Bekanntes` }), 200, 'Vorschau')
  const m = preview.data.matches
  check(m.length === 3 && m[0].personId === p1.id && m[1].personId === p2.id && m[2].personId === null, 'Vorschau ordnet bekannte Nicks zu und zeigt Unbekannte')

  await expectStatus(leader.post('/api/orga/teilnahmen', { name: 'Zukunft', startDate: '2099-01-01', endDate: '2099-01-02', personIds: [p1.id] }), 400, 'kommende LAN lässt sich nicht nachtragen')
  await expectStatus(leader.post('/api/orga/teilnahmen', { name: 'Alt', startDate: '2019-05-01', endDate: '2019-05-03', personIds: [999999] }), 400, 'unbekannte Person')
  const created = await expectStatus(leader.post('/api/orga/teilnahmen', { name: 'LAN 2019', startDate: '2019-05-01', endDate: '2019-05-03', personIds: [p1.id, p2.id, p1.id] }), 200, 'frühere LAN nachtragen')
  check(created.data.added === 2, 'zwei Teilnehmer, doppelt zählt einmal')

  let list = (await leader.get('/api/orga/teilnahmen')).data
  let ev = list.events.find(e => e.id === created.data.id)
  check(!!ev && ev.participants.length === 2, 'Übersicht zeigt die LAN mit beiden')
  check(!list.events.some(e => e.id === before.event?.id), 'aktuelle, noch nicht vorbeie LAN zählt nicht als Teilnahme')

  const after = (await leader.get('/api/orga/teilnehmer')).data
  check(after.event?.id === before.event?.id && after.people.length === before.people.length, 'aktuelle LAN bleibt dieselbe, Teilnehmer unverändert')
  const evs = (await leader.get('/api/orga/events')).data
  check(evs.filter(e => e.isCurrent).length === 1 && !evs.find(e => e.id === created.data.id).isCurrent, 'nachgetragene LAN ist nicht aktuell')
  check(JSON.stringify(evs.filter(e => e.id !== created.data.id).map(e => [e.id, e.isCurrent, e.registrations])) === rolesBefore, 'andere Events unverändert')

  await expectStatus(leader.post('/api/orga/teilnahmen', { name: 'LAN 2019', startDate: '2019-05-01', endDate: '2019-05-03', personIds: [] }), 409, 'dieselbe LAN nicht doppelt nachtragen')
  await expectStatus(anna.put(`/api/orga/teilnahmen/${created.data.id}`, { personIds: [] }), 403, 'Teilnehmer: bearbeiten')
  const edited = await expectStatus(leader.put(`/api/orga/teilnahmen/${created.data.id}`, { personIds: [p1.id] }), 200, 'Teilnehmer bearbeiten (einer kam nicht)')
  check(edited.data.added === 0 && edited.data.removed === 1, 'einer raus, keiner dazu')
  list = (await leader.get('/api/orga/teilnahmen')).data
  ev = list.events.find(e => e.id === created.data.id)
  check(ev.participants.length === 1 && ev.participants[0] === p1.id, 'nur noch einer zählt')
  await expectStatus(leader.put(`/api/orga/teilnahmen/${created.data.id}`, { personIds: [p1.id, p2.id] }), 200, 'wieder dazunehmen')

  const future = await expectStatus(leader.post('/api/orga/events', { name: 'Kommende LAN', startsAt: '2030-06-01T18:00', endsAt: '2030-06-03T14:00', location: '', description: '', copyRowsFrom: null, makeCurrent: false }), 200, 'kommende LAN anlegen (nicht aktuell)')
  await expectStatus(leader.put(`/api/orga/teilnahmen/${future.data.id}`, { personIds: [] }), 409, 'kommende LAN lässt sich hier nicht bearbeiten')
  check(!(await leader.get('/api/orga/teilnahmen')).data.events.some(e => e.id === future.data.id), 'kommende LAN zählt nicht')
  if (before.event) await expectStatus(leader.put(`/api/orga/teilnahmen/${before.event.id}`, { personIds: [] }), 409, 'aktuelle LAN lässt sich hier nicht bearbeiten')
}
