import { describe, expect, it } from 'vitest'
import { eventLinkParam, withEventParam } from '../shared/utils/eventLink'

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
