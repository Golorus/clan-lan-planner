/**
 * Modul „Game Planner“: gemeinsame Spielrunden vor Ort in Discord (/spielen, /spiele, Karten mit „Bin dabei“)
 * und /orga › Spiele (Spielkanal, Spieleliste), dazu /orga › Programm (feste Programmpunkte je LAN, übernehmbar ins
 * nächste Jahr). Die Tabellen liegen in der Migrationskette des Planners
 * (server/database/schema.ts: games, game_modes, game_rounds, game_round_players, program_items).
 * Abschalten mit NUXT_PUBLIC_GAME_PLANNER=false.
 */
export default defineNuxtConfig({
  runtimeConfig: {
    /**
     * Vorgaben, wenn in /orga › Spiele nichts gewählt ist (z. B. Testseite mit frischer Datenbank):
     * NUXT_GAME_PLANNER_CHANNEL_ID = Spielkanal, NUXT_GAME_PLANNER_VOICE_CATEGORY_ID = Kategorie für die Sprachkanäle,
     * NUXT_GAME_PLANNER_EVENT_VOICE_CHANNEL_ID = fester Sprachkanal fürs Programm (z. B. „Event“).
     */
    gamePlanner: { channelId: '', voiceCategoryId: '', eventVoiceChannelId: '' },
    /**
     * Spiele, die beim Start angelegt werden, falls es sie noch nicht gibt (Name ohne Groß-/Kleinschreibung).
     * Ein einbindendes Projekt ergänzt die Liste in seiner nuxt.config (Listen werden aneinandergehängt, gleiche Namen
     * zählen einmal); einmal Angelegtes ändert die Orga unter Orga › Spiele.
     */
    gamesSeed: [
      { name: 'Counter-Strike 2', link: 'https://store.steampowered.com/app/730/', modes: [{ name: 'Premier (5er-Stack)', max: 5 }, { name: 'Wingman (2er-Stack)', max: 2 }, { name: '5 gegen 5 intern', max: 10, min: 6 }] },
      { name: 'Dota 2', link: 'https://store.steampowered.com/app/570/', modes: [{ name: '5-Stack', max: 5 }, { name: '5 gegen 5 intern', max: 10, min: 10 }] },
    ] as { name: string, link?: string, modes: { name: string, max: number, min?: number }[] }[],
    public: {
      /** Game Planner an/aus (Befehle, Knöpfe, /orga/spiele) */
      gamePlanner: true,
    },
  },
})
