import { describe, expect, it } from 'vitest'
import { berlinToUtcIso } from '../shared/utils/eventTime'
import { discordEventBlockers, eventLinkParam, withEventParam } from '../shared/utils/eventLink'

describe('Event-Nummer in Links', () => {
  it('liest nur positive ganze Zahlen', () => {
    expect(eventLinkParam('3')).toBe(3)
    expect(eventLinkParam(['12', '4'])).toBe(12)
    for (const v of [undefined, null, '', '0', '-1', '3a', '1.5', 'abc', '9999999999', {}]) expect(eventLinkParam(v)).toBeNull()
  })

  it('hängt die Nummer an', () => {
    expect(withEventParam('https://planner.example.de/', 3)).toBe('https://planner.example.de/?event=3')
    expect(withEventParam('/?registrieren=1', 3)).toBe('/?registrieren=1&event=3')
    expect(withEventParam('/?a=1#x', 3)).toBe('/?a=1&event=3#x')
    expect(withEventParam('/?event=2', 3)).toBe('/?event=2')
    expect(withEventParam('/', null)).toBe('/')
  })
})

describe('nur ein LAN-Discord-Event', () => {
  const ms = (l: string) => Date.parse(berlinToUtcIso(l))
  const now = new Date('2026-12-23T20:00:00Z')
  const ev = (id: number, discordEventId: string | null, endsAt: string) => ({ id, discordEventId, endsAt, name: `LAN ${id}` })
  it('andere, nicht beendete LAN mit Discord-Event blockiert', () => {
    expect(discordEventBlockers([ev(1, 'd1', '2027-01-10T14:00'), ev(2, null, '2027-11-21T14:00')], 2, now, ms).map(e => e.name)).toEqual(['LAN 1'])
  })
  it('ohne oder mit kaputtem Ende: blockiert sicherheitshalber', () => {
    expect(discordEventBlockers([ev(1, 'd1', ''), ev(3, 'd3', 'kaputt')], 2, now, ms).map(e => e.id)).toEqual([1, 3])
  })
  it('beendete LAN, LAN ohne Discord-Event und die eigene blockieren nicht', () => {
    expect(discordEventBlockers([ev(1, 'd1', '2026-11-22T14:00'), ev(3, null, '2027-01-01T10:00'), ev(2, 'd2', '2027-11-21T14:00')], 2, now, ms)).toEqual([])
  })
})
