import { afterEach, describe, expect, it, vi } from 'vitest'
import { announceButtons, announceUndoButtons, bookingButtons, offerButtons, seatLinkButtons, seatReminderButtons, parseCustomId, statusButtons, testButtons } from '../server/utils/buttons'

/** buttons.ts nutzt Nuxt-Auto-Imports (useRuntimeConfig, appUrl); hier stehen sie als Platzhalter */
function setup(publicKey: string) {
  vi.stubGlobal('useRuntimeConfig', () => ({ discord: { publicKey } }))
  vi.stubGlobal('appUrl', () => 'https://planner.example.de/')
}
afterEach(() => vi.unstubAllGlobals())

type Row = { components: { style: number, custom_id?: string, url?: string, label: string }[] }
const all = (rows: unknown[]) => (rows as Row[]).flatMap(r => r.components)

describe('Knöpfe je Einstellung', () => {
  it('mit Public Key: echte Knöpfe', () => {
    setup('ab'.repeat(32))
    expect(all(statusButtons(7, 2)).map(b => b.custom_id).filter(Boolean)).toEqual(['st:zu:7', 'st:ab:7', 'rem:aus:7'])
    expect(all(bookingButtons(7, 'https://buchung.example.de/', 2)).map(b => b.custom_id ?? b.url)).toEqual(['https://buchung.example.de/', 'bk:7'])
    expect(all(offerButtons(3, 2)).map(b => b.custom_id)).toEqual(['of:ja:3', 'of:nein:3'])
    expect(all(testButtons()).map(b => b.custom_id)).toEqual(['test:knopf', 'test:formular'])
  })

  it('ohne Public Key: nur Links zur Seite, keine Test-Knöpfe', () => {
    setup('')
    for (const rows of [statusButtons(7, 2), offerButtons(3, 2)]) expect(all(rows).every(b => b.url && !b.custom_id)).toBe(true)
    expect(all(bookingButtons(7, 'https://buchung.example.de/', 2)).every(b => b.url && !b.custom_id)).toBe(true)
    expect(testButtons()).toEqual([])
  })

  it('Links zur Seite tragen die Nummer des Events der Nachricht', () => {
    for (const key of ['ab'.repeat(32), '']) {
      setup(key)
      const urls = [statusButtons(7, 2), offerButtons(3, 2), seatReminderButtons(7, 2), seatLinkButtons(2), bookingButtons(7, '', 2)]
        .flatMap(rows => all(rows).map(b => b.url).filter(Boolean))
      expect(urls.length).toBeGreaterThan(0)
      expect(urls.every(u => u === 'https://planner.example.de/?event=2')).toBe(true)
    }
  })

  it('Buchungslink nur, wenn es eine http(s)-Adresse ist', () => {
    setup('ab'.repeat(32))
    expect(all(bookingButtons(7, '', 2)).map(b => b.custom_id)).toEqual(['bk:7'])
  })

  it('custom_id lesen', () => {
    expect(parseCustomId('test:formular')).toEqual({ kind: 'test', what: 'formular' })
    expect(parseCustomId('bk:12')).toEqual({ kind: 'booked', registrationId: 12 })
    expect(parseCustomId('bk:abc')).toBeNull()
    expect(parseCustomId('an:zu:4')).toEqual({ kind: 'announce', eventId: 4, answer: 'zu' })
    expect(parseCustomId('an:nein:4')).toEqual({ kind: 'announce', eventId: 4, answer: 'nein' })
    expect(parseCustomId('an:ab:4')).toEqual({ kind: 'announce', eventId: 4, answer: 'ab' })
    expect(parseCustomId('an:vielleicht:4')).toBeNull()
  })

  it('Ankündigung: „Bin dabei“ und „Bin nicht dabei“ nur mit Public Key, sonst nur der Link', () => {
    setup('ab'.repeat(32))
    expect(all(announceButtons(4)).map(b => b.custom_id ?? b.url)).toEqual(['an:zu:4', 'an:nein:4', 'https://planner.example.de/?event=4'])
    expect(all(announceUndoButtons(4)).map(b => b.custom_id ?? b.url)).toEqual(['https://planner.example.de/?event=4', 'an:ab:4'])
    setup('')
    expect(all(announceButtons(4)).every(b => b.url && !b.custom_id)).toBe(true)
  })
})
