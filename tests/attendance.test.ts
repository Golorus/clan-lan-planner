import { describe, expect, it } from 'vitest'
import { attendanceByPerson, eventEnd, eventEnded, matchNicks, parseNickList } from '../shared/utils/attendance'

describe('Teilnahmen: was als vorbei zählt', () => {
  const now = Date.parse('2026-12-23T12:00:00Z') // 13:00 in Berlin
  it('eine LAN, deren Ende vorbei ist, zählt; eine laufende oder kommende nicht', () => {
    expect(eventEnded({ date: '2026-11-20', startsAt: '2026-11-20T18:00', endsAt: '2026-11-22T14:00' }, now)).toBe(true)
    expect(eventEnded({ date: '2026-12-22', startsAt: '2026-12-22T18:00', endsAt: '2026-12-23T14:00' }, now)).toBe(false)
    expect(eventEnded({ date: '2027-03-01', startsAt: '2027-03-01T18:00', endsAt: '2027-03-03T14:00' }, now)).toBe(false)
  })
  it('rechnet in Berliner Zeit', () => {
    expect(eventEnded({ date: '2026-12-23', startsAt: '2026-12-23T08:00', endsAt: '2026-12-23T12:30' }, now)).toBe(true)
    expect(eventEnded({ date: '2026-12-23', startsAt: '2026-12-23T08:00', endsAt: '2026-12-23T13:30' }, now)).toBe(false)
  })
  it('ohne Ende gilt der Beginn, ohne beides der Starttag', () => {
    expect(eventEnd({ date: '2020-05-01', startsAt: '', endsAt: '' })).toBe('2020-05-01T23:59')
    expect(eventEnded({ date: '', startsAt: '', endsAt: '' }, now)).toBe(false)
  })
})

describe('Teilnahmen: Nicks einlesen und zuordnen', () => {
  it('liest je Zeile, Komma oder Semikolon, ohne Aufzählungszeichen und Doppelte', () => {
    expect(parseNickList('- Anna\n• Ben, Cem;  dora \n1. Emil\n\nanna\n')).toEqual(['Anna', 'Ben', 'Cem', 'dora', 'Emil'])
  })
  it('findet Personen über Nick oder Discord-Namen, ohne Groß-/Kleinschreibung', () => {
    const persons = [{ id: 1, nick: 'Anna', discordName: 'anna_x' }, { id: 2, nick: 'Ben', discordName: null }]
    expect(matchNicks(['ANNA', '@anna_x', 'ben', 'Zoe'], persons)).toEqual([
      { input: 'ANNA', personId: 1, nick: 'Anna' },
      { input: '@anna_x', personId: 1, nick: 'Anna' },
      { input: 'ben', personId: 2, nick: 'Ben' },
      { input: 'Zoe', personId: null, nick: null },
    ])
  })
  it('zählt je Person die LANs', () => {
    const m = attendanceByPerson([{ id: 3, participants: [1, 2] }, { id: 2, participants: [1] }])
    expect(m.get(1)).toEqual([3, 2])
    expect(m.get(2)).toEqual([3])
    expect(m.get(9)).toBeUndefined()
  })
})
