/** Programm der LAN: nur Orga, anlegen, übernehmen ins nächste Event (Zeit relativ zur LAN), löschen */
export default async function (ctx) {
  const { leader, rot } = ctx
  const { check, expectStatus } = ctx.lib
  console.log('Programm')
  const stamp = Date.now()
  const a = await expectStatus(leader.post('/api/orga/events', { name: `Programm-LAN ${stamp}`, startsAt: '2030-03-08T18:00', endsAt: '2030-03-10T14:00', location: 'Halle', copyRowsFrom: null, makeCurrent: false }), 200, 'Programm: Event A')
  const b = await expectStatus(leader.post('/api/orga/events', { name: `Programm-LAN ${stamp} II`, startsAt: '2031-03-14T18:00', endsAt: '2031-03-16T14:00', location: 'Halle', copyRowsFrom: null, makeCurrent: false }), 200, 'Programm: Event B')

  const evs = (await leader.get('/api/orga/events')).data
  check(evs.filter(e => e.isCurrent).length === 1 && !evs.find(e => e.id === a.data.id).isCurrent && !evs.find(e => e.id === b.data.id).isCurrent, 'neues Event ohne makeCurrent: das bisherige bleibt aktuell')
  await expectStatus(leader.post('/api/orga/events', { name: `Tippfehler ${stamp}`, startsAt: '7202-06-21T18:00', endsAt: '7202-06-23T14:00', copyRowsFrom: null, makeCurrent: false }), 400, 'Event mit Jahr 7202 abgelehnt')
  await expectStatus(leader.patch(`/api/orga/events/${a.data.id}`, { startsAt: '7202-03-08T18:00', endsAt: '7202-03-10T14:00' }), 400, 'Event auf Jahr 7202 ändern abgelehnt')
  await expectStatus(rot.get(`/api/orga/programm?event=${a.data.id}`), 403, 'Programm: Teilnehmer sieht es nicht')
  await expectStatus(rot.post('/api/orga/programm', { eventId: a.data.id, title: 'X', kind: 'online', day: 1, time: '20:00' }), 403, 'Programm: Teilnehmer legt nichts an')
  await expectStatus(leader.post('/api/orga/programm', { eventId: a.data.id, title: 'X', kind: 'online', day: 1, time: '26:00' }), 400, 'Programm: kaputte Uhrzeit')

  const wap = await expectStatus(leader.post('/api/orga/programm', {
    eventId: a.data.id, title: 'Turnier E2E', kind: 'turnier', day: 2, time: '20:00', durationMin: 120,
    links: [{ label: 'Spiel', url: 'https://example.org/spiel' }, { label: 'Turnier-Tool', url: 'example.org/bracket' }],
  }), 200, 'Programm: Turnier mit Links')
  await expectStatus(leader.post('/api/orga/programm', { eventId: a.data.id, title: 'Flunkyball E2E', kind: 'offline', day: 1, time: '15:00', location: 'Hinter dem Pavillon' }), 200, 'Programm: Offline mit Ort')
  const items = wap.data?.items ?? []
  check(items.length === 1 && items[0].when === 'Tag 2 · Sa 09.03., 20:00–22:00' && items[0].links[1].url === 'https://example.org/bracket', 'Programm: Zeit und Links')

  const ov = (await leader.get(`/api/orga/programm?event=${b.data.id}`)).data
  check(ov?.event?.id === b.data.id && ov.items.length === 0 && ov.copySource?.id === a.data.id && ov.copySource.count === 2, 'Programm: B leer, Vorlage = A')
  const copied = await expectStatus(leader.post('/api/orga/programm/uebernehmen', { eventId: b.data.id }), 200, 'Programm übernehmen')
  const flunky = copied.data?.items?.find(i => i.title === 'Flunkyball E2E')
  check(copied.data?.items?.length === 2 && flunky?.when === 'Tag 1 · Fr 14.03., 15:00' && flunky.location === 'Hinter dem Pavillon', 'Programm: übernommen, aufs neue Datum geschoben')
  const again = await expectStatus(leader.post('/api/orga/programm/uebernehmen', { eventId: b.data.id }), 200, 'Programm: nochmal übernehmen')
  check(again.data?.items?.length === 2 && /schon da/.test(again.data.note), 'Programm: nichts doppelt')

  const edit = await expectStatus(leader.put(`/api/orga/programm/${flunky.id}`, { ...flunky, time: '16:30' }), 200, 'Programm: bearbeiten')
  check(edit.data?.items?.find(i => i.id === flunky.id)?.time === '16:30', 'Programm: neue Uhrzeit')
  const del = await expectStatus(leader.del(`/api/orga/programm/${flunky.id}`), 200, 'Programm: löschen')
  check(del.data?.items?.length === 1, 'Programm: gelöscht')
  const ovA = (await leader.get(`/api/orga/programm?event=${a.data.id}`)).data
  check(ovA?.items?.length === 2 && ovA.copySource === null, 'Programm: Vorlage A unverändert, übernimmt nichts aus dem späteren B')
}
