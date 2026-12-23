/**
 * Discord meldet bei 400 (50035 „Invalid Form Body“) die beanstandeten Felder verschachtelt unter `errors`, z. B.
 * { scheduled_start_time: { _errors: [{ code: 'BASE_TYPE_BAD_DATETIME', message: '…' }] } }. Daraus wird
 * „scheduled_start_time: …“, damit die Orga sieht, was Discord stört.
 */
export function discordFieldErrors(errors: unknown, path = ''): string[] {
  if (!errors || typeof errors !== 'object') return []
  const out: string[] = []
  for (const [key, value] of Object.entries(errors as Record<string, unknown>)) {
    if (key === '_errors' && Array.isArray(value)) {
      for (const e of value as { code?: string, message?: string }[]) out.push(`${path || 'Anfrage'}: ${e?.message ?? e?.code ?? 'ungültig'}`)
    }
    else {
      out.push(...discordFieldErrors(value, path ? `${path}.${key}` : key))
    }
  }
  return out
}
