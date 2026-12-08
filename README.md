# FICSIT-Planer

Übersicht und Bauhilfe für unsere Satisfactory-Gruppe. Läuft im Browser, gehostet auf Netlify.

- **Übersicht:** Produktion, Verbrauch und Lager pro Item, Strom pro Netz, Fortschritt und Restzeit am Weltraumaufzug
- **Planer:** Ziel eingeben und Gebäude, Taktraten, Rohstoffe, Förderbänder, Nebenprodukte und Baumaterial bekommen. Gerechnet wird per linearer Optimierung (HiGHS) nur mit freigeschalteten Rezepten.
- **Spielstand-Sync:** Der Host wählt seinen Spielstand aus. Die Datei wird im Browser ausgewertet, hochgeladen wird nur eine kleine Zusammenfassung.

Spieldaten: Satisfactory **1.2** (siehe `src/data/gameVersion.ts`).

---

## Lokal starten

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run dev        # Oberfläche auf http://localhost:5173
npm run dev:api    # zweites Terminal: API mit lokalem Speicher auf Port 8787 (Passwort: dev)
```

`npm run dev:api` simuliert die Netlify Functions und Netlify Blobs lokal (Daten in `.netlify/dev-blobs`).
Ein anderes Passwort setzt du mit `GROUP_PASSWORD=geheim npm run dev:api`.

Weitere Befehle:

| Befehl | Zweck |
|---|---|
| `npm test` | Unit-Tests der Rechenlogik |
| `npm run typecheck` | TypeScript prüfen |
| `npm run ci` | Typecheck, Tests und Build (macht Netlify bei jedem Deploy) |
| `npm run gamedata` | Spieldaten aus den Docs-Dateien neu erzeugen |
| `npm run icons -- <Pfad>` | Icons aus SatisfactoryTools übernehmen |

---

## Einmalig: GitHub-Repo mit Netlify verknüpfen

1. Auf [app.netlify.com](https://app.netlify.com) einloggen.
2. **Add new project → Import an existing project** wählen.
3. **GitHub** wählen und Netlify Zugriff auf `davidek-dev/ficsit-planer` geben (bei "Only select repositories" das Repo auswählen).
4. Repo anklicken. Netlify liest alle Einstellungen aus `netlify.toml` (Build-Befehl, Ordner `dist`, Functions-Ordner, Node 22). Im Formular nichts ändern.
5. Bei **Project name** einen Namen eingeben, z. B. `ficsit-planer`. Die Adresse ist dann `https://ficsit-planer.netlify.app`.
6. **Deploy** klicken. Der erste Build dauert etwa 1–2 Minuten.

Danach gilt automatisch:

- Jeder Push auf `main` löst ein Production-Deploy aus.
- Jeder Pull Request bekommt eine Deploy Preview mit eigener Adresse (Link erscheint im Pull Request).
- Netlify führt beim Bauen `npm run ci` aus. Schlagen Typecheck oder Tests fehl, bricht der Build ab und die alte Version bleibt online.

## Gruppenpasswort setzen

Ohne Passwort kann niemand speichern (Lesen geht immer).

1. In Netlify das Projekt öffnen → **Project configuration → Environment variables**.
2. **Add a variable → Add a single variable**.
3. Key: `GROUP_PASSWORD`, Value: euer Passwort. Scopes: mindestens **Functions**.
4. Speichern, dann unter **Deploys → Trigger deploy → Deploy project** einmal neu deployen, damit die Functions das Passwort kennen.

Jedes Gerät fragt beim ersten Speichern einmal nach Name und Passwort und merkt sich beides.
Passwort ändern: Variable in Netlify ändern und neu deployen. Danach müssen alle das neue Passwort einmal eingeben.

## Fehlerhaftes Deploy zurücksetzen (ein Klick)

1. In Netlify das Projekt öffnen → **Deploys**.
2. Das letzte funktionierende Deploy anklicken.
3. **Publish deploy** klicken.

Die alte Version ist sofort wieder online. Gespeicherte Spielstände und Pläne bleiben erhalten, die liegen in Netlify Blobs und nicht im Deploy.
Hinweis: Solange ein älteres Deploy fest veröffentlicht ist, werden neue Pushes nicht automatisch live. Unter **Deploys** mit **Start auto publishing** wieder einschalten.

## Tests als Pflicht vor dem Merge (Branch Protection)

Netlify deployt schon jetzt nicht, wenn Tests fehlschlagen. Zusätzlich kann GitHub verhindern, dass ungetesteter Code auf `main` landet:

1. GitHub → Repo → **Settings → Branches → Add branch ruleset** (oder "Add classic branch protection rule").
2. Target: Branch `main`.
3. **Require a pull request before merging** aktivieren.
4. **Require status checks to pass** aktivieren und den Check **Typecheck, Tests, Build** hinzufügen (erscheint, nachdem die Action einmal gelaufen ist).
5. Speichern.

Danach geht alles über Pull Requests. Jeder Pull Request bekommt eine Deploy Preview, gemergt wird erst, wenn der Check grün ist.

---

## Spieldaten aktualisieren (nach einem Spielupdate)

1. Im Spiel-Installationsordner `CommunityResources/Docs/` öffnen
   (Steam: Rechtsklick auf Satisfactory → Verwalten → Lokale Dateien durchsuchen; Epic: Bibliothek → … → Verwalten → Installationsordner).
2. `en-US.json` nach `data/docs/en-US.json` und `de-DE.json` nach `data/docs/de-DE.json` kopieren.
3. In `src/data/gameVersion.ts` die Version eintragen.
4. `npm run gamedata` ausführen.
5. Neue Items ohne Icon? Icons aktualisieren:
   ```bash
   git clone --depth 1 https://github.com/greeny/SatisfactoryTools.git /tmp/st
   npm run icons -- /tmp/st
   npm run gamedata
   ```
6. `npm test` ausführen. Ändern sich Rezepte, können einzelne Referenzwerte in `src/calc/planner.test.ts` angepasst werden müssen.
7. Prüfen, ob die Aufzugphasen in `src/data/phases.ts` noch stimmen (stehen nicht in den Docs-Dateien).

Die Rohstoffgewichte für "Rohstoffe minimieren" stehen in `src/data/resources.ts`.

**Reinheit der Rohstoff-Nodes:** Sie steht nicht im Spielstand. Die App schlägt jede Node über ihren Instanznamen in
`src/data/node-purity.json` nach (alle Nodes, Brunnen-Satelliten und Geysire von 1.0, aus
[satisfactory-savegame-prometheus-exporter](https://github.com/Sleavely/satisfactory-savegame-prometheus-exporter),
MIT-Lizenz). Nur wenn ein Name dort fehlt (z. B. durch Mods), gleicht sie die Position mit
`src/data/resource-nodes.json` ab (Knotenliste aus satisfactory-calculator.com, über
[satisfactory-story](https://github.com/paul-freeman/satisfactory-story)); die Übersicht weist dann darauf hin.

## Bilder für die Host-Anleitung

Die Seite "Anleitung für den Host" zeigt Platzhalter. Bildschirmfotos als `public/anleitung/schritt-1.png` bis `schritt-5.png` ablegen (16:9), committen, fertig.

---

## Deploy über GitHub (spart Netlify-Build-Minuten)

Der Legacy-Gratistarif von Netlify hat 300 Build-Minuten im Monat als harte Grenze. Sind sie aufgebraucht,
baut Netlify bis zum Monatsende nichts mehr. Deshalb kann GitHub Actions bauen und das fertige Ergebnis
direkt veröffentlichen (Job "Deploy nach Netlify" in `.github/workflows/ci.yml`). Einmalig einrichten:

1. Netlify: Avatar oben rechts → **User settings** → **Applications** → **Personal access tokens** → **New access token**, Namen eingeben, Token kopieren.
2. Netlify: Projekt öffnen → **Project configuration** → **General** → **Project details** → **Project ID** kopieren.
3. GitHub: Repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   `NETLIFY_AUTH_TOKEN` = Token aus Schritt 1, `NETLIFY_SITE_ID` = ID aus Schritt 2.
4. Netlify: **Project configuration** → **Build & deploy** → **Continuous deployment** → **Build settings** → **Configure** → **Builds: Stop builds**, damit Netlify selbst keine Minuten mehr verbraucht.
5. GitHub: Repo → **Actions** → letzten Lauf von "CI" öffnen → **Re-run all jobs**. Danach deployt jeder Push auf main automatisch.

## Karte und Aufgaben

- **Karte** (`/karte`): Beim Sync wird zusätzlich eine kompakte Geometrie aller Bauten erzeugt (Fundamente, Wände, Dächer, Gebäude, Bänder, Rohre, Schienen, Stromleitungen, Hypertubes; ca. 350 KB komprimiert) und als `map/<id>` neben dem Snapshot gespeichert. Die .sav verlässt den Browser weiterhin nicht. Die Spielkarte im Hintergrund liegt in `public/map` (Übersicht und 4×4 Kacheln, erzeugt mit `npx tsx scripts/import-map.ts <map.avif>` aus der 8192-px-Karte von Ficsit Remote Monitoring, `www/map/map.avif`). Sie ist auf den Bereich `MAP_IMAGE_BOUNDS` in `src/shared/map.ts` gespannt (X −324698,17 bis 425301,83, Y −375000 bis 375000 cm). Die Grafik stammt aus dem Spiel, deshalb bleibt das Repo privat.
- **Aufgaben** (`/aufgaben`): Kanban mit Offen, In Arbeit, Fertig, mehreren Personen je Aufgabe und Unteraufgaben (ebenfalls mit Personen). Jeder gespeicherte Plan ist ein Epic; im Planer erzeugt der Tab „Aufgaben“ eine Karte je Rezeptzeile plus Rohstoffe und Strom. Der Meilenstein (Aufzugphase) wird aus den Zielen des Plans abgeleitet. Gespeichert im Blob-Store `board`, Schreiben braucht das Gruppenpasswort.

## Aufbau

```
src/
  calc/        Rechenkern: Spieldaten-Zugriff, LP-Modell, Auswertung (+ Tests)
  data/        gamedata.json (erzeugt), Aufzugphasen, Rohstoffgewichte, Gruppenvorgaben
  save/        Auswertung des Spielstands zum Snapshot
  workers/     Web Worker für Spielstand-Parser und Solver
  shared/      Datenformate, die Browser und Functions teilen
  pages/       Seiten (Übersicht, Planer, Sync, Anleitung, Einstellungen)
  planner/     Planer-Ergebnis, Diagramm, Vorlagen
  styles/      Design-Tokens (tokens.css) und Komponenten-Styles
netlify/
  functions/   API: /api/snapshots, /api/plans, /api/auth
  lib/         Passwortprüfung, Blobs-Helfer
scripts/       Spieldaten- und Icon-Import, lokale API
data/docs/     Original-Docs-Dateien des Spiels
```

**Speicher:** Netlify Blobs, Store `snapshots` (die letzten 20 Snapshots, ältere werden gelöscht) und Store `plans`.
**Traffic:** Clients fragen den neuesten Stand jede Minute mit ETag ab; ohne neue Daten antwortet der Server mit "304 Not Modified" ohne Inhalt.

Icons: Spielgrafiken von Coffee Stain Studios, übernommen aus [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools). Das Repo ist deshalb privat.
