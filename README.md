# ParaglidingSimulator

**Playable test version / Spielbare Testversion 0.32.0** · `issue-0025-equipment-materials` · `074898f`

Fly a paraglider over Lake Garda, find rising air around Monte Baldo and land manually on the landing field. Aerial imagery shows paths and olive groves on the slopes. Sunlight shines through the canopy.

This test version is a game and is neither a certified simulator nor flight training. Scenery, weather and instruments are simplified and must not be used for real navigation. Solo play needs no account and personal flight data stays local. An online version and EXE download are not yet available.

Fliege allein über den Gardasee, suche Aufwind am Monte Baldo und lande deinen Schirm selbst auf der Landewiese. Luftbilder zeigen Wege und Olivenhaine am Hang. Im Gegenlicht scheint die Sonne durch das Schirmtuch. Das Spiel ist eine Testversion und dient weder als zertifizierter Simulator noch als Flugausbildung. Gelände, Wetter und Instrumente sind vereinfacht und nicht für die reale Navigation geeignet. Du brauchst kein Konto, persönliche Flugdaten bleiben lokal. Eine Onlineversion und ein EXE-Download stehen noch aus.

[Quick start / Schnellstart](#quick-start--schnellstart)

![Paraglider flying above Monte Baldo and Lake Garda / Gleitschirm über Monte Baldo und Gardasee](docs/screenshots/monte-baldo.jpg)

*Monte Baldo and Lake Garda / Monte Baldo und Gardasee*

## Quick start / Schnellstart

Install Git and Node.js **24.14.0 or newer** with npm. You also need a browser with **WebGL 2** and graphics acceleration. The `main` branch contains this guide and screenshots. Run the commands below in a terminal to clone the code branch into a free `ParaglidingSimulator` folder. If you previously cloned the older branch with `--single-branch`, use a different empty directory for this fresh clone.

Installiere Git und Node.js **ab 24.14.0** mit npm. Du brauchst außerdem einen Browser mit **WebGL 2** und aktivierter Grafikbeschleunigung. Der Branch `main` enthält diese Anleitung und Screenshots. Führe die Befehle im Terminal aus, um den Code-Branch in einen freien Ordner `ParaglidingSimulator` zu klonen. Falls du den älteren Branch mit `--single-branch` geklont hast, nutze für diesen neuen Klon ein anderes leeres Verzeichnis.

```sh
git clone --branch issue-0025-equipment-materials --single-branch https://github.com/Saturas90/ParaglidingSimulator.git
cd ParaglidingSimulator
npm ci
npm run dev
```

Open the local address printed by Vite, including `/ParaglidingSimulator/`. For example, it may be `http://localhost:5173/ParaglidingSimulator/`. Keep the terminal open while playing. To play again later, open a terminal in the cloned folder and run `npm run dev`.

Öffne die lokale Adresse, die Vite im Terminal ausgibt, einschließlich `/ParaglidingSimulator/`. Lass das Terminal beim Spielen geöffnet. Für einen späteren Start öffne ein Terminal im geklonten Ordner und führe `npm run dev` aus.

## First flight / Erster Flug

<table>
<tr>
<td><a href="docs/screenshots/thermal-map.jpg"><img src="docs/screenshots/thermal-map.jpg" alt="Thermal flight with harness map / Thermikflug mit Gurtzeugkarte"></a><br>Thermals and map / Thermik und Karte</td>
<td><a href="docs/screenshots/evening-approach.jpg"><img src="docs/screenshots/evening-approach.jpg" alt="Evening approach to the lakeside landing field / Abendlicher Anflug auf die Landewiese am See"></a><br>Evening approach / Anflug am Abend</td>
</tr>
</table>

Gameplay 0.32.0 · [Scenery credits / Quellen der Landschaftsdaten](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/THIRD_PARTY_NOTICES.md) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · Regione del Veneto · Modified elevation data / veränderte Höhendaten – TINITALY 1.1 (INGV), Copernicus GLO-30 · Modified AGEA orthophotos / angepasste AGEA-Orthofotos [2024](https://geodati.gov.it/geoportal-catalog/rest/metadata/item/agea%3AOI%3AORTOIMMAGINI%3Am005%2B-%2B%2B-%2B2026-09-25%2B13%3A30%3A51/html), [2023](https://geodati.gov.it/geoportale/visualizzazione-metadati/scheda-metadati?metadataid=agea%3AOI%3AORTOIMMAGINI%3Am004+-++-+2026-09-25+13%3A18%3A27) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

If the game opens in German, select EN to switch to English, then choose **Start flight in the air** or **Practice landing**. Try a gentle turn with Q or E. Hold 1, 3 or S to release the brakes until you reach the desired setting. Releasing a brake key keeps its current setting. You can also choose [**Ground launch**](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/docs/ground-launch.md).

Das Spiel startet auf Deutsch. Falls Englisch gewählt ist, schalte mit DE auf Deutsch um. Wähle dann **Flug starten · in der Luft** oder **Landung üben**. Probiere mit Q oder E eine sanfte Kurve. Halte 1, 3 oder S zum Lösen der Bremsen bis zum gewünschten Bremswert. Beim Loslassen einer Bremstaste bleibt der aktuelle Bremswert erhalten. Du kannst auch [**Bodenstart**](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/docs/ground-launch.md) wählen.

### Flight modes

- **Thermal trainer** gives you 90 seconds to gain height. Choose **Beginner**, **Standard** or **Expert**, then **With assistant** or **No assistant**. In the assisted trainer flight, the thermal assistant is open at the start.
- For **Thermal cross-country**, choose **Thermal trainer**, **Cross-country** and **Start cross-country flight**. Gain 65 m at T1, T2 and T3 in order, then enter the goal circle over the field at 1,650 m MSL or higher. Reach the goal within the 15-minute limit.
- In **Free cross-country**, choose **Fly route** for the preset or first edit an **Open route** or **Triangle** on the terrain map. Follow the circles in order.

### Flugmodi

- Im **Thermiktrainer** gewinnst du in 90 Sekunden Höhe. Wähle **Einstieg**, **Standard** oder **Profi** und dann **Mit Assistenz** oder **Ohne Assistenz**. Im Trainerflug mit Assistenz ist der Thermikassistent zu Beginn geöffnet.
- Für den **Thermik-Streckenflug** wähle **Thermiktrainer**, **Streckenflug** und **Streckenflug starten**. Steige an T1, T2 und T3 der Reihe nach je 65 m und fliege auf mindestens 1.650 m MSL in den Zielkreis über der Wiese. Erreiche das Ziel innerhalb des Zeitlimits von 15 Minuten.
- Unter **Freier Streckenflug** starte die Vorlage mit **Strecke fliegen** oder bearbeite zuerst eine **Offene Strecke** oder ein **Dreieck** auf der Geländekarte. Fliege die Kreise der Reihe nach an.

### Controls / Steuerung

The map is active at the start of both cross-country modes. In the trainer, B is disabled when flying without the assistant. Die Karte ist bei beiden Streckenflügen zu Beginn aktiv. Im Trainer ist B beim Flug ohne Assistenz gesperrt.

| Key / Taste | Action / Funktion |
| --- | --- |
| A / D | Pull left / right brake · Linke / rechte Bremse ziehen |
| 1 / 3 | Release left / right brake, top number row · Linke / rechte Bremse lösen, obere Zahlenreihe |
| Space / Leertaste | Pull both brakes · Beide Bremsen ziehen |
| S | Release both brakes · Beide Bremsen lösen |
| Shift / Umschalt | Finer brake adjustment while held · Bremse beim Halten feiner einstellen |
| Q / E | Shift weight · Gewicht verlagern |
| Mouse drag / Maus ziehen | Look around · Umsehen |
| C | Switch camera · Kamera wechseln |
| M | Flight data / map · Flugdaten / Karte |
| B | Toggle thermal assistant · Thermikassistent aus- und einblenden |
| H | Toggle HUD · HUD ein / aus |
| P / Escape | Pause · Pause |
| R | Restart flight · Flug neu starten |

Pause or loss of focus clears the inputs. Pause oder Fokusverlust setzt die Eingaben zurück.

The game models thermals and terrain wind. A harness map and thermal assistant provide simplified information while you steer the flight yourself. More controls and instructions are available in the game and in the [full guide](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/README.md).

## Windows build

On Windows x64, run `npm run dist:win` in the cloned code folder after `npm ci`. This builds `release/ParaglidingSimulator.exe` and its SHA-256 file. Double-click the EXE to start it. The build is unsigned and SmartScreen may warn about it. Keep system protections enabled. Windows acceptance, including the offline first start, remains open.

## Project information

See the code branch for [development and checks](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/README.md#development), [validation](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/docs/validation.md), [contributing](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/CONTRIBUTING.md) and [third-party notices](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0025-equipment-materials/THIRD_PARTY_NOTICES.md). The owner has not chosen a license for the project code and original assets.
