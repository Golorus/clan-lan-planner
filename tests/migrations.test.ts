import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Datenbankänderungen nur ergänzend (README, „Datenbank ändern“): Nach einem Rollback läuft das vorige Image
 * auf der schon migrierten Datenbank weiter. Neue Tabellen, Spalten und Indizes sind deshalb unproblematisch,
 * Löschen und Umbenennen dagegen nicht. So etwas kommt erst ein Release, nachdem der Code die Spalte/Tabelle
 * nicht mehr benutzt, und die Migration sagt es mit einer Zeile „-- bewusst nicht ergänzend: <Grund>“.
 */
const DIR = fileURLToPath(new URL('../server/database/migrations', import.meta.url))
/** bis einschließlich dieser Nummer gab es die Regel noch nicht (0003 und 0009 bauen um bzw. löschen) */
const LAST_BEFORE_RULE = 15
const MARKER = /^--[ \t]*bewusst nicht ergänzend:[ \t]*\S/m
const FORBIDDEN: [RegExp, string][] = [
  [/\bDROP\s+TABLE\b/i, 'DROP TABLE'],
  [/\bDROP\s+COLUMN\b/i, 'DROP COLUMN'],
  [/\bRENAME\b/i, 'RENAME'],
]

/** Kommentare entfernen, damit ein erklärender Satz wie „DROP TABLE würde …“ nicht zählt */
const stripComments = (sql: string) => sql.replace(/--[^\n]*/g, '')

export function nonAdditive(sql: string) {
  if (MARKER.test(sql)) return []
  const code = stripComments(sql)
  return FORBIDDEN.filter(([re]) => re.test(code)).map(([, name]) => name)
}

const files = readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()

describe('Migrationen nur ergänzend', () => {
  it('erkennt Löschen und Umbenennen, aber keine Kommentare und keine freigegebenen Migrationen', () => {
    expect(nonAdditive('ALTER TABLE `events` ADD `note` text;')).toEqual([])
    expect(nonAdditive('-- DROP TABLE würde hier alles löschen\nCREATE TABLE `x` (`id` integer);')).toEqual([])
    expect(nonAdditive('ALTER TABLE `events` DROP COLUMN `seat_until`;')).toEqual(['DROP COLUMN'])
    expect(nonAdditive('DROP TABLE `a`;\nALTER TABLE `__new_a` RENAME TO `a`;')).toEqual(['DROP TABLE', 'RENAME'])
    expect(nonAdditive('-- bewusst nicht ergänzend: seat_until seit v1.9.0 ungenutzt\nALTER TABLE `events` DROP COLUMN `seat_until`;')).toEqual([])
    expect(nonAdditive('-- bewusst nicht ergänzend:\nDROP TABLE `a`;')).toEqual(['DROP TABLE'])
  })

  it('die Regel greift für die älteren Migrationen 0003 und 0009', () => {
    expect(nonAdditive(readFileSync(join(DIR, '0003_teilnahmen.sql'), 'utf8'))).not.toEqual([])
    expect(nonAdditive(readFileSync(join(DIR, '0009_platzwahl_ohne_frist.sql'), 'utf8'))).not.toEqual([])
  })

  for (const file of files.filter(f => Number(f.slice(0, 4)) > LAST_BEFORE_RULE)) {
    it(`${file} löscht und benennt nichts um`, () => {
      const found = nonAdditive(readFileSync(join(DIR, file), 'utf8'))
      expect(found, `${file} enthält ${found.join(', ')}. Erst ein Release später, mit „-- bewusst nicht ergänzend: <Grund>“ (README, „Datenbank ändern“)`).toEqual([])
    })
  }
})
