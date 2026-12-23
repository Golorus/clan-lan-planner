import { describe, expect, it } from 'vitest'
import { parseProgramInput, programEventDescription, programEventLocation, programStartLocal, programUsesVoice, programUtcRange, programWhen, readLinks } from '../shared/programm'

const base = { title: ' Flunkyball ', kind: 'offline', day: 2, time: '14:00', location: 'Hinter dem Pavillon' }

describe('Programm', () => {
  it('prüft und säubert die Eingabe', () => {
    const r = parseProgramInput({ ...base, time: '9:30', durationMin: '', links: [{ label: 'Turnier-Tool', url: 'challonge.com/x' }, { label: '', url: '' }] })
    expect(r).toMatchObject({ title: 'Flunkyball', time: '09:30', durationMin: null, links: [{ label: 'Turnier-Tool', url: 'https://challonge.com/x' }], asDiscordEvent: false })
    expect(parseProgramInput({ ...base, title: ' ' })).toEqual({ error: 'Titel fehlt.' })
    expect(parseProgramInput({ ...base, kind: 'party' })).toHaveProperty('error')
    expect(parseProgramInput({ ...base, day: 0 })).toHaveProperty('error')
    expect(parseProgramInput({ ...base, time: '25:00' })).toHaveProperty('error')
    expect(parseProgramInput({ ...base, durationMin: 2 })).toHaveProperty('error')
    expect(parseProgramInput({ ...base, links: [{ label: 'Spiel', url: '' }] })).toEqual({ error: 'Beim Link „Spiel“ fehlt die Adresse.' })
    expect(parseProgramInput({ ...base, links: [{ label: 'x', url: 'ftp://a.b' }] })).toHaveProperty('error')
  })

  it('rechnet Tag N relativ zum Starttag, auch über den Monatswechsel', () => {
    expect(programStartLocal('2027-03-12T18:00', 1, '20:00')).toBe('2027-03-12T20:00')
    expect(programStartLocal('2027-03-31T18:00', 2, '01:30')).toBe('2027-04-01T01:30')
    expect(programStartLocal('', 2, '14:00')).toBeNull()
  })

  it('zeigt die Zeit lesbar', () => {
    expect(programWhen('2027-03-12T18:00', { day: 2, time: '20:00', durationMin: 150 })).toBe('Tag 2 · Sa 13.03., 20:00–22:30')
    expect(programWhen('', { day: 3, time: '11:00', durationMin: null })).toBe('Tag 3, 11:00')
  })

  it('Discord-Zeit in UTC (Sommerzeit beachtet), ohne Dauer 2 Stunden', () => {
    expect(programUtcRange('2027-03-26T18:00', { day: 3, time: '20:00', durationMin: null })).toEqual({ start: '2027-03-28T18:00:00.000Z', end: '2027-03-28T20:00:00.000Z' })
    expect(programUtcRange('2027-03-12T18:00', { day: 1, time: '20:00', durationMin: 30 })).toEqual({ start: '2027-03-12T19:00:00.000Z', end: '2027-03-12T19:30:00.000Z' })
  })

  it('Online-Punkte und Turniere ohne Ort laufen im festen Sprachkanal', () => {
    expect(programUsesVoice({ kind: 'online', location: '' }, '123456789012345678')).toBe(true)
    expect(programUsesVoice({ kind: 'turnier', location: '' }, '123456789012345678')).toBe(true)
    expect(programUsesVoice({ kind: 'turnier', location: 'Wiese' }, '123456789012345678')).toBe(false)
    expect(programUsesVoice({ kind: 'offline', location: '' }, '123456789012345678')).toBe(false)
    expect(programUsesVoice({ kind: 'online', location: '' }, null)).toBe(false)
  })

  it('Ort und Beschreibung fürs Discord-Event', () => {
    expect(programEventLocation({ kind: 'turnier', location: '' })).toBe('Online')
    expect(programEventLocation({ kind: 'offline', location: '' })).toBe('Auf der LAN')
    expect(programEventLocation({ kind: 'offline', location: 'Wiese' })).toBe('Wiese')
    expect(programEventDescription({ description: 'Bo3', links: [{ label: 'Spiel', url: 'https://a.de/' }] })).toBe('Bo3\n\nSpiel: https://a.de/')
    expect(programEventDescription({ description: '', links: [] }, 'CaGGtus 2027')).toBe('Programm: CaGGtus 2027')
    expect(programEventDescription({ description: 'x'.repeat(2000), links: [] }, 'CaGGtus 2027')).toMatch(/^Programm: CaGGtus 2027\n\nx+$/)
    expect(programEventDescription({ description: 'x'.repeat(2000), links: [] }, 'CaGGtus 2027')).toHaveLength(1000)
    expect(readLinks('kaputt')).toEqual([])
  })
})
