/** Anlässe der automatischen Nachrichten (Einstellungen unter Orga › Nachrichten, Anzeige im Protokoll) */
export type AutoMessageKind = 'registrierung' | 'umsetzung' | 'erinnerung_offen' | 'erinnerung_platz' | 'erinnerung_buchung' | 'buchung' | 'absage_kontakt' | 'angebot' | 'nachgerueckt_kontakt' | 'bereich' | 'unerreichbar_kontakt'

/** Anlass, Bezeichnung, Erklärung, darf ausgeschaltet werden? (Angebote und Buchungsfreigabe gehen immer raus) */
export const AUTO_MESSAGE_KINDS: [AutoMessageKind, string, string, boolean][] = [
  ['registrierung', 'Info-Nachricht bei Zusage', 'Auch per Knopf unter Teilnehmer nachsendbar.', true],
  ['umsetzung', 'Umgesetzt', 'Wenn jemand von Kontaktperson oder Orga umgesetzt wurde (nach 1 Minute, damit mehrfaches Umsetzen nur eine Nachricht auslöst).', true],
  ['erinnerung_offen', 'Erinnerung an Offene', 'Vor dem Ende der Bedarfsabfrage (Tage unter Events › Fristen & Buchung), mit den Knöpfen „Bin dabei“ / „Bin nicht dabei“.', true],
  ['erinnerung_platz', 'Erinnerung zur Platzwahl', 'An Zugesagte ohne Platz, vor dem Ende der Platzwahl.', true],
  ['buchung', 'Buchung freigegeben', 'Mit {code} (Buchungscode), {buchungslink} und {buchen_bis}; Knopf „Ich habe gebucht“. Geht beim Freigeben immer raus.', false],
  ['erinnerung_buchung', 'Erinnerung zur Buchung', 'An Zugesagte, die noch nicht gebucht haben, vor „Buchen bis“. Darf {code} enthalten.', true],
  ['absage_kontakt', 'Absage an die Kontaktperson', '{kontakt} ist die Kontaktperson, {nick} wer abgesagt hat, {platz} der frei gewordene Platz.', true],
  ['angebot', 'Platzangebot (Warteliste)', 'Mit {angebot_bis} und den Knöpfen „Platz annehmen“ / „Ablehnen“. Geht immer raus.', false],
  ['nachgerueckt_kontakt', 'Nachgerückt, an die Kontaktperson', '{kontakt} ist die Kontaktperson, {nick} wer nachgerückt ist.', true],
  ['unerreichbar_kontakt', 'Nicht erreichbar, an die Kontaktperson', 'Wenn der Bot jemandem keine DM schicken kann (nicht auf unserem Server oder DMs aus), einmal je Event; {kontakt} ist die Kontaktperson, {nick} die Person.', true],
  ['bereich', 'Platz außerhalb des gemeldeten Bereichs', 'Beim Fixieren des Bereichs an alle, die außerhalb saßen; {platz} ist der bisherige Platz. Geht immer raus.', false],
]

/** Bezeichnung je Anlass, auch für die per Knopf verschickten Listen an Kontaktpersonen */
export const MESSAGE_KIND_LABEL: Record<string, string> = {
  ...Object.fromEntries(AUTO_MESSAGE_KINDS.map(([k, l]) => [k, l])),
  manuell: 'Nachricht der Orga',
  kontakt_offen: 'Offene Leute an die Kontaktperson',
}
