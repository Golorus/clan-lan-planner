# Clan LAN Planner

Planungs-Tool für einen Clan auf einer LAN-Party oder Messe, mit Login über Discord: wer kommt mit, wer sitzt wo, wer hat gebucht.

- **Sitzplan**: Reihen mit Tischen zu zweit, Plätze selbst aussuchen, Doppelplätze, Kontaktpersonen als Farben
- **Freigabe**: Unbekannte kommen erst rein, wenn ihre Kontaktperson per Discord-Knopf zustimmt (oder die Orga)
- **Bedarfsabfrage**: Zusage und Absage mit Fristen, Warteliste mit automatischem Nachrücken, Platzwahl bis zum Buchungsstart
- **Buchung**: Buchungscode und -link nur für Zugesagte, Abhaken „gebucht“ mit dem tatsächlichen Platz
- **Discord-Bot**: Direktnachrichten und Erinnerungen, Ankündigung mit Knöpfen „Bin dabei“ / „Bin nicht dabei“ (bekannte Leute sagen direkt zu bzw. ab, Neue bekommen den Link zur Anmeldung) und privatem Thread je Event (auf Wunsch in eigenem Kanal, nur Orga und Zugesagte dieses Events, optional Kontaktpersonen), Event-Rolle für alle Zugesagten; `/leute` zeigt Kontaktpersonen und Orga, wie weit ihre Leute sind (wer noch nicht zugesagt oder gebucht hat)
- **Game Planner** (Modul `layers/game-planner`, aus mit `NUXT_PUBLIC_GAME_PLANNER=false`): `/spielen` macht vor Ort eine Spielrunde auf (Spiel, Modus, Uhrzeit), der Bot postet sie als Karte mit „Bin dabei“ in den Spielkanal, erinnert 15 Minuten vorher und öffnet bei voller Runde die nächste; auf Wunsch bekommt jede Runde einen eigenen Sprachkanal in einer Kategorie (Löschen per „Runde beendet“ oder 4 h nach Start); Spiele tragen einen Link (z. B. Steam-Shopseite) als Knopf auf der Karte, feste Runden legt die Orga auch als Discord-Event am Sprachkanal an (bis 14 Tage im Voraus); `/spiele` zeigt die Spieleliste mit Modi und was zuletzt gespielt wurde; Startliste per `runtimeConfig.gamesSeed`, Spielkanal, Kategorie und Spieleliste (Spiele und Modi umbenennen, ergänzen, Plätze, entfernen) in /orga › Spiele; neue Spiele legen Zugesagte auch direkt mit `/spielen … plätze:` an
- **Inventar und Packen** (Modul `layers/inventar`, aus mit `NUXT_PUBLIC_INVENTAR=false`): in /orga › Inventar pflegt die Orga, was der Clan besitzt (Artikel mit Anzahl, Kisten und Taschen) und druckt QR-Etiketten (Etikettenbogen oder Rolle); unter `/packen` scannen alle Teilnehmer ein Teil und sehen, in welche Kiste es gehört, oder eine Kiste und zählen ab, auch ohne Netz (Klicks werden nachgesendet); die Orga sieht den Packstand je Kiste für Hinweg und Rückweg. Andere Module melden eigene Artikelarten an (`inventarQuellen` in ihrer `app.config.ts`) und lesen den Bestand über `/api/inventar/bestand?modul=<name>`; Startliste per `runtimeConfig.inventarSeed`
- **Orga-Bereich**: Teilnehmer, Nachrichten, Protokoll, Import und Export

## Eigene Erweiterungen

Was nur für deinen Clan sinnvoll ist, baust du als [Nuxt-Layer](https://nuxt.com/docs/guide/going-further/layers) in einen Ordner unter `layers/`, ohne den Planner selbst zu ändern. Nuxt bindet jeden Ordner dort von selbst ein.

- Ein Layer bringt eigene Seiten, APIs und Server-Routen mit.
- Links hängt er über `moduleLinks` in seiner `app/app.config.ts` in die Kopfleiste (`header`) und die Orga-Reiter (`orga`); mit `flag` lässt sich ein Link über einen Schalter in `runtimeConfig.public` ausblenden.
- Eigene Discord-Slash-Befehle meldet er in einem Nitro-Plugin mit `registerDiscordCommand` an (`server/utils/discordCommands.ts`); sie laufen über den Interactions-Endpunkt des Planners und werden in /orga › Discord bei Discord angemeldet.
- Prüfungen seiner Einrichtung (fehlende Werte, nicht erreichbare Geräte) hängt er mit `registerSetupCheck` in die Ampel unter /orga › Discord (`server/utils/setupChecks.ts`).
- Weitere Skript-Quellen für die CSP ergänzt er über `runtimeConfig.csp.scriptSrc`.
- Eine eigene HTML-Anwendung, die keine Vue-Seite ist, zeigt er in einer Vue-Seite mit `<ModuleFrame src="…" title="…" />` unter Kopfleiste und Orga-Reitern des Planners. Die eingerahmte Seite nennt er in `runtimeConfig.csp.frameSelf` (nur diese Pfade dürfen in einen Rahmen, und nur im Planner selbst; ein Eintrag mit `/` am Ende gilt für alles darunter). Der Rahmen wächst mit ihrer Höhe. Links darin, die die ganze Seite wechseln sollen, brauchen `target="_top"`.
- Inhalte in Seiten anderer Module hängt er über `moduleEmbeds.<bereich>` in seiner `app/app.config.ts` ein (`src`, `title`, `hint`, `flag`); die Seite des anderen Moduls zeigt sie mit `<ModuleEmbeds area="<bereich>" />` je als Karte, ohne das Modul zu kennen.
- Daten legt er im allgemeinen Modul-Speicher ab (Tabellen `docs` und `assets` in `server/database/schema.ts`), damit es bei einer Kette von Migrationen bleibt.

Alternativ bindest du den Planner in deinem eigenen Repository per `extends: ['github:Golorus/clan-lan-planner#<tag>']` ein und legst dort nur deine Layer ab. Dabei gilt:

- Die Abhängigkeiten aus der `package.json` des Planners gehören auch in deine `package.json`.
- Die Migrationen landen beim Build in `.output/migrations`; das Dockerfile des Planners zeigt, wie der Container sie findet.
- `node node_modules/.c12/<ordner des planners>/tests/e2e/run.mjs` startet die End-to-End-Tests des Planners in deinem Projekt und führt danach die Tests deiner Layer aus (`layers/*/tests/e2e/*.mjs`, jede Datei mit einer Funktion als Default-Export, die `ctx` mit den Testhilfen in `ctx.lib` bekommt). Hast du den Namen des Session-Cookies geändert, gib ihn mit `E2E_SESSION_COOKIE` an.

## Datenbank ändern

Änderungen am Schema (`server/database/schema.ts`) werden mit `npm run db:generate` zu einer Migration in `server/database/migrations/`. Sie laufen beim Start der App. Scheitert ein neuer Stand und der Server geht auf das vorige Image zurück, läuft die alte Version auf der schon migrierten Datenbank weiter. Deshalb gilt: **Migrationen nur ergänzend.**

- Neue Tabellen, neue Spalten (mit Standardwert oder nullable) und neue Indizes gehen jederzeit.
- Spalten oder Tabellen löschen oder umbenennen erst ein Release später: zuerst eine Version, deren Code sie nicht mehr benutzt, danach die Migration, die sie entfernt.
- Diese spätere Migration sagt es selbst mit einer Zeile `-- bewusst nicht ergänzend: <Grund>`. Ohne diese Zeile schlägt `npm test` fehl, sobald eine neue Migration `DROP TABLE`, `DROP COLUMN` oder `RENAME` enthält (`tests/migrations.test.ts`). Das gilt auch für den Tabellen-Umbau, den drizzle-kit bei SQLite für manche Änderungen erzeugt: Dann prüfen, dass keine Spalte verloren geht, die die vorige Version noch liest.

## Kein Support

**Dieses Projekt wird ohne jeden Support veröffentlicht.** Du kannst es benutzen, verändern und weitergeben, aber:

- Es gibt keine Hilfe bei Einrichtung, Betrieb, Updates oder Fehlern, weder per Discord noch per E-Mail noch über Issues.
- Issues und Pull Requests werden eventuell nie beantwortet.
- Es gibt keine Zusage, dass es Updates gibt oder dass ein Update zu deiner Installation passt.
- Du betreibst deine Instanz selbst und bist selbst verantwortlich, auch für Impressum, Datenschutz und die Daten deiner Leute.

Wenn du nicht selbst einen Server mit Docker betreiben und Fehler selbst eingrenzen willst, ist das Tool nichts für dich.

## Voraussetzungen

Jeder Clan betreibt eine eigene Instanz. Bevor du anfängst, brauchst du:

**Server**
- einen Linux-Server (ein kleiner VPS reicht) mit Docker und Docker Compose
- eine Domain oder Subdomain, die auf den Server zeigt
- einen Reverse Proxy mit HTTPS davor (die mitgelieferte `docker-compose.yml` ist für Traefik ausgelegt)
- `sqlite3` auf dem Server für das Backup der Datenbank

**Discord**
- einen eigenen Discord-Server für deinen Clan, auf dem du Rollen und Berechtigungen verwalten darfst
- eine eigene Discord-Anwendung im [Developer Portal](https://discord.com/developers/applications) mit
  - OAuth2-Redirect `https://<deine-domain>/auth/discord` (Login fragt nur `identify` an)
  - Bot mit eingeschaltetem **Server Members Intent**
  - *Interactions Endpoint URL* `https://<deine-domain>/api/discord/interactions` (für die Knöpfe in den Nachrichten)
- den Bot auf deinem Server mit den Rechten: Einladung erstellen, Veranstaltungen verwalten, Rollen verwalten sowie im Ankündigungskanal Kanäle ansehen, Nachrichten senden, @everyone erwähnen, private Threads erstellen, in Threads schreiben und Threads verwalten; für die Sprachkanäle der Spielrunden „Kanäle verwalten“ nur in einer Kategorie (ANLEITUNG-VPS.md)
- drei Rollen: eine **Orga-Rolle** (kommt in `/orga`), optional eine **Clan-Rolle** (darf ohne Freigabe mitmachen) und eine **Event-Rolle**, die der Bot den Zugesagten gibt. Die Event-Rolle steht ganz unten, die Bot-Rolle direkt darüber.

**Für die Entwicklung**: Node 24 (oder ≥ 22.21).

Was genau wo einzutragen ist, steht Schritt für Schritt in [ANLEITUNG-VPS.md](ANLEITUNG-VPS.md).

## Selbst hosten

Die Schritt-für-Schritt-Anleitung steht in [ANLEITUNG-VPS.md](ANLEITUNG-VPS.md). Sie geht von einem Server aus, auf dem schon ein **Traefik** als Reverse Proxy läuft, darauf sind die `labels` in [docker-compose.yml](docker-compose.yml) ausgelegt. Mit einem anderen Reverse Proxy (Caddy, nginx …) passt du das selbst an. Die App lauscht im Container auf Port 3000. Eine Testumgebung mit ausgedachten Daten, die sich bei jedem Commit auf `qa` selbst neu ausrollt, beschreibt [ANLEITUNG-QA.md](ANLEITUNG-QA.md).

Alle Einstellungen stehen in [.env.example](.env.example). Kopiere sie nach `.env` und fülle sie aus. Name der App und der Event-Rolle legst du mit `NUXT_PUBLIC_APP_NAME` und `NUXT_PUBLIC_EVENT_ROLE_NAME` fest, ohne den Code zu ändern.

Lokal entwickeln: `npm install`, `.env` anlegen, `npm run dev`. Tests: `npm test` (Unit-Tests) und `npm run test:e2e` (über die echte API, startet selbst einen Test-Server ohne echten Discord-Bot). Dieselben Tests und `npx nuxi typecheck` laufen bei jedem Pull Request und jedem Push auf `main` in GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Der Sitzplan ist nach dem Vorbild des Seat-Planners von Tobias Brinke (MIT) gebaut, siehe [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
