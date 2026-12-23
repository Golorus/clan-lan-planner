import { describe, expect, it } from 'vitest'
import { discordFieldErrors } from '../shared/utils/discordErrors'

describe('discordFieldErrors', () => {
  it('nennt die beanstandeten Felder, auch verschachtelt', () => {
    expect(discordFieldErrors({
      scheduled_start_time: { _errors: [{ code: 'X', message: 'Datum zu weit in der Zukunft' }] },
      entity_metadata: { location: { _errors: [{ code: 'BASE_TYPE_REQUIRED' }] } },
    })).toEqual(['scheduled_start_time: Datum zu weit in der Zukunft', 'entity_metadata.location: BASE_TYPE_REQUIRED'])
  })
  it('ohne errors: nichts', () => {
    expect(discordFieldErrors(undefined)).toEqual([])
    expect(discordFieldErrors('kaputt')).toEqual([])
  })
})
