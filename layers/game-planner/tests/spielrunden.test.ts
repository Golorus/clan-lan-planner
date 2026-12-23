import { describe, expect, it } from 'vitest'
import { utcToBerlinLocal } from '../../../shared/utils/eventTime'
import {
  gameChoiceLabel, parseRoundButton, parseRoundLink, parseRoundTime, remindAtFor, roundButtons, roundCardText, sortGames, voiceChannelName, voiceDue, type RoundView,
} from '../shared/spielrunden'

/** parseRoundTime kann auch weiter voraus (Wochentag/Datum), /spielen selbst erlaubt 24 Stunden */
const MAX_AHEAD_EVENT_MS = 14 * 24 * 60 * 60_000

// Fr 20.11.2026, 19:00 in Berlin (Winterzeit, UTC+1)
const NOW = new Date('2026-11-20T18:00:00Z')
const at = (input: string) => {
  const r = parseRoundTime(input, NOW)
  if ('error' in r) throw new Error(r.error)
  return utcToBerlinLocal(r.at)
}

describe('Uhrzeit für /spielen', () => {
  it('versteht jetzt, relative Angaben und Uhrzeiten', () => {
    expect(at('')).toBe('2026-11-20T19:00')
    expect(at('jetzt')).toBe('2026-11-20T19:00')
    expect(at('in 30 min')).toBe('2026-11-20T19:30')
    expect(at('in 45')).toBe('2026-11-20T19:45')
    expect(at('+15')).toBe('2026-11-20T19:15')
    expect(at('in 1,5 h')).toBe('2026-11-20T20:30')
    expect(at('20:30')).toBe('2026-11-20T20:30')
    expect(at('20.30')).toBe('2026-11-20T20:30')
    expect(at('21 Uhr')).toBe('2026-11-20T21:00')
  })

  it('eine vergangene Uhrzeit gilt für morgen, eben vergangene noch für heute', () => {
    expect(at('01:30')).toBe('2026-11-21T01:30')
    expect(at('18:58')).toBe('2026-11-20T18:58')
  })

  it('lehnt Unsinn und zu weit Entferntes ab', () => {
    expect('error' in parseRoundTime('25:00', NOW)).toBe(true)
    expect('error' in parseRoundTime('morgen irgendwann', NOW)).toBe(true)
    expect('error' in parseRoundTime('in 30 h', NOW)).toBe(true)
  })

  it('feste Runden: Wochentag oder Datum davor, nur mit längerer Frist', () => {
    // NOW = Fr 20.11.2026, 19:00
    const ev = (s: string) => {
      const r = parseRoundTime(s, NOW, MAX_AHEAD_EVENT_MS)
      if ('error' in r) throw new Error(r.error)
      return utcToBerlinLocal(r.at)
    }
    expect(ev('Sa 20:00')).toBe('2026-11-21T20:00')
    expect(ev('samstag 15 Uhr')).toBe('2026-11-21T15:00')
    expect(ev('Fr 20:00')).toBe('2026-11-20T20:00')
    expect(ev('Fr 10:00')).toBe('2026-11-27T10:00')
    expect(ev('28.11. 18:30')).toBe('2026-11-28T18:30')
    expect(ev('in 30 h')).toBe('2026-11-22T01:00')
    expect('error' in parseRoundTime('Sa 20:00', NOW)).toBe(true)
    expect('error' in parseRoundTime('31.02. 20:00', NOW, MAX_AHEAD_EVENT_MS)).toBe(true)
    expect('error' in parseRoundTime('20.12.2026 20:00', NOW, MAX_AHEAD_EVENT_MS)).toBe(true)
  })

  it('erinnert 15 Minuten vorher, bei baldigem Start gar nicht', () => {
    expect(remindAtFor(new Date('2026-11-20T19:00:00Z'), NOW)?.toISOString()).toBe('2026-11-20T18:45:00.000Z')
    expect(remindAtFor(new Date('2026-11-20T18:10:00Z'), NOW)).toBeNull()
    expect(remindAtFor(NOW, NOW)).toBeNull()
  })
})

const round = (over: Partial<RoundView> = {}): RoundView => ({
  id: 7, game: 'Counter-Strike 2', mode: 'Wingman (2er-Stack)', number: 1, startsAt: new Date('2026-11-20T19:30:00Z'),
  maxPlayers: 2, minPlayers: null, note: null, createdBy: '111', status: 'offen', players: ['111'], ...over,
})

describe('Karte im Kanal', () => {
  it('zeigt Spiel, Modus, Zeit, Plätze und wer dabei ist', () => {
    const t = roundCardText(round(), NOW)
    expect(t).toContain('**Counter-Strike 2 · Wingman (2er-Stack)**')
    expect(t).toContain('<t:1795203000:t>')
    expect(t).toContain('1/2')
    expect(t).toContain('Dabei: <@111>')
  })

  it('voll: Hinweis auf die nächste Runde, Knopf dafür', () => {
    const full = round({ players: ['111', '222'] })
    expect(roundCardText(full, NOW)).toMatch(/Voll\. Wer noch will/)
    expect(roundCardText({ ...full, nextUrl: 'https://discord.com/channels/1/2/3' }, NOW)).toContain('nächsten Runde: https://discord.com/channels/1/2/3')
    expect(roundButtons(full)[0]!.components[0]!.label).toBe('Bin dabei (nächste Runde)')
  })

  it('zeigt fehlende Mitspieler, Runde 2 und Abgesagtes', () => {
    expect(roundCardText(round({ maxPlayers: 10, minPlayers: 6 }), NOW)).toContain('Es fehlen noch 5.')
    expect(roundCardText(round({ number: 2, prevUrl: 'u' }), NOW)).toMatch(/Runde 2[\s\S]*Runde davor: u/)
    expect(roundCardText(round({ status: 'abgesagt' }), NOW)).toContain('~~')
    expect(roundButtons(round({ status: 'abgesagt' }))).toEqual([])
    expect(roundButtons(round({ status: 'gestartet' }))).toEqual([])
  })

  it('liest die Knöpfe', () => {
    expect(roundButtons(round())[0]!.components.map(c => c.custom_id)).toEqual(['sr:dabei:7', 'sr:raus:7', 'sr:ab:7'])
    expect(parseRoundButton('sr:dabei:7')).toEqual({ action: 'dabei', roundId: 7 })
    expect(parseRoundButton('sr:weg:7')).toBeNull()
    expect(parseRoundButton('st:zu:7')).toBeNull()
    expect(parseRoundButton('sr:ende:7')).toEqual({ action: 'ende', roundId: 7 })
  })

  it('Sprachkanal: Link auf der Karte, „Runde beendet“ auch nach dem Start', () => {
    const v = round({ voiceChannelId: '900' })
    expect(roundCardText(v, NOW)).toContain('🔊 Sprachkanal: <#900>')
    expect(roundCardText({ ...v, status: 'abgesagt' }, NOW)).not.toContain('<#900>')
    expect(roundButtons(v)[0]!.components.map(c => c.custom_id)).toEqual(['sr:dabei:7', 'sr:raus:7', 'sr:ab:7', 'sr:ende:7'])
    expect(roundButtons({ ...v, status: 'gestartet' })[0]!.components.map(c => c.custom_id)).toEqual(['sr:ende:7'])
    expect(roundButtons({ ...v, status: 'abgesagt' })).toEqual([])
  })

  it('Sprachkanal muss weg: abgesagt oder 4 Stunden nach dem Start', () => {
    const start = new Date('2026-11-20T19:30:00Z')
    expect(voiceDue({ status: 'offen', startsAt: start }, new Date('2026-11-20T23:29:00Z'))).toBe(false)
    expect(voiceDue({ status: 'gestartet', startsAt: start }, new Date('2026-11-20T23:30:00Z'))).toBe(true)
    expect(voiceDue({ status: 'abgesagt', startsAt: start }, NOW)).toBe(true)
  })
})

describe('Spiele in der Auswahl', () => {
  it('zuerst, was diesmal oder letztes Mal lief, dann zuletzt gespielt, dann ABC', () => {
    const list = sortGames([
      { name: 'Zork', playedNow: 0, playedLast: 0, lastPlayedAt: null },
      { name: 'Age of Empires II', playedNow: 0, playedLast: 0, lastPlayedAt: null },
      { name: 'Dota 2', playedNow: 1, playedLast: 3, lastPlayedAt: 5 },
      { name: 'Rocket League', playedNow: 0, playedLast: 0, lastPlayedAt: 9 },
      { name: 'Counter-Strike 2', playedNow: 0, playedLast: 2, lastPlayedAt: 4 },
    ])
    expect(list.map(g => g.name)).toEqual(['Dota 2', 'Counter-Strike 2', 'Rocket League', 'Age of Empires II', 'Zork'])
    expect(gameChoiceLabel(list[0]!)).toBe('Dota 2 · diesmal 1×, letztes Mal 3×')
    expect(gameChoiceLabel(list[3]!)).toBe('Age of Empires II')
  })
})

describe('Name des Sprachkanals', () => {
  const r = { game: 'Dota 2', mode: '5-Stack', number: 1, startsAt: '2026-11-20T20:30:00Z' }
  it('enthält Spiel, Modus und Startzeit (Berlin)', () => {
    expect(voiceChannelName(r)).toBe('Dota 2 · 5-Stack · 21:30')
  })
  it('zählt bei gleichem Spiel und gleicher Zeit hoch', () => {
    expect(voiceChannelName(r, ['Dota 2 · 5-Stack · 21:30'])).toBe('Dota 2 · 5-Stack · 21:30 (2)')
    expect(voiceChannelName(r, ['Dota 2 · 5-Stack · 21:30', 'Dota 2 · 5-Stack · 21:30 (2)'])).toBe('Dota 2 · 5-Stack · 21:30 (3)')
  })
  it('zählt die Runden des Spiels auf der LAN hoch', () => {
    expect(voiceChannelName({ ...r, played: 7 })).toBe('Dota 2 #7 · 5-Stack · 21:30')
    expect(roundCardText({ ...round({ number: 2 }), played: 3 }, NOW)).toContain('**Counter-Strike 2 #3 · Wingman (2er-Stack) · Runde 2**')
  })
  it('andere Startzeit ist schon unterscheidbar', () => {
    expect(voiceChannelName({ ...r, startsAt: '2026-11-20T21:00:00Z' }, ['Dota 2 · 5-Stack · 21:30'])).toBe('Dota 2 · 5-Stack · 22:00')
  })
})

describe('Link und Discord-Event an der Runde', () => {
  it('nimmt nur Webadressen', () => {
    expect(parseRoundLink('')).toEqual({ link: null })
    expect(parseRoundLink('https://challonge.com/caggtus')).toEqual({ link: 'https://challonge.com/caggtus' })
    expect(parseRoundLink('challonge.com/caggtus')).toEqual({ link: 'https://challonge.com/caggtus' })
    expect('error' in parseRoundLink('javascript:alert(1)')).toBe(true)
    expect('error' in parseRoundLink('steam://joinlobby/1')).toBe(true)
    expect('error' in parseRoundLink('quatsch')).toBe(true)
  })

  it('Link und Event als Link-Knöpfe in eigener Reihe, auch nach dem Start', () => {
    const v = round({ link: 'https://example.org/x', eventUrl: 'https://discord.com/events/1/2' })
    expect((roundButtons({ ...v, link: 'https://store.steampowered.com/app/570/' })[1]!.components[0] as { label: string }).label).toBe('🛒 Steam')
    const rows = roundButtons(v)
    expect(rows).toHaveLength(2)
    expect(rows[1]!.components.map(c => (c as { url?: string }).url)).toEqual(['https://example.org/x', 'https://discord.com/events/1/2'])
    expect(roundButtons({ ...v, status: 'gestartet' }).at(-1)!.components).toHaveLength(2)
    expect(roundButtons({ ...v, status: 'abgesagt' })).toEqual([])
    expect(roundButtons(round())).toHaveLength(1)
  })
})
