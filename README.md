# ParaglidingSimulator

Fly a paraglider over Lake Garda, find rising air around Monte Baldo and land manually on the landing field. This solo game offers an air start, landing practice and a ground launch.

This test version is a game and is neither a certified simulator nor flight training. Scenery, weather and instruments are simplified and must not be used for real navigation. Solo play needs no account and personal flight data stays local. No public game or download has been released.

Fliege allein über den Gardasee, suche Aufwind am Monte Baldo und lande deinen Schirm selbst auf der Landewiese. Das Spiel ist eine Testversion und dient weder als zertifizierter Simulator noch als Flugausbildung. Gelände, Wetter und Instrumente sind vereinfacht und nicht für die reale Navigation geeignet. Du brauchst kein Konto, persönliche Flugdaten bleiben lokal. Ein öffentliches Spiel und ein Download sind noch nicht veröffentlicht.

[Quick start / Schnellstart](#quick-start--schnellstart)

![Paraglider flying above Monte Baldo and Lake Garda / Gleitschirm über Monte Baldo und Gardasee](docs/screenshots/monte-baldo.jpg)

*Monte Baldo and Lake Garda / Monte Baldo und Gardasee*

## Quick start / Schnellstart

Install Git and Node.js **24.14.0 or newer** with npm. You also need a browser with **WebGL 2** and graphics acceleration. The `main` branch contains this guide and screenshots. Run the commands below in a terminal to clone the code branch into a free `ParaglidingSimulator` folder.

Installiere Git und Node.js **ab 24.14.0** mit npm. Du brauchst außerdem einen Browser mit **WebGL 2** und aktivierter Grafikbeschleunigung. Der Branch `main` enthält diese Anleitung und Screenshots. Führe die Befehle im Terminal aus, um den Code-Branch in einen freien Ordner `ParaglidingSimulator` zu klonen.

```sh
git clone --branch issue-0008-thermal-assistant --single-branch https://github.com/Saturas90/ParaglidingSimulator.git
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

Gameplay 0.23.0 · [Scenery credits / Quellen der Landschaftsdaten](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/THIRD_PARTY_NOTICES.md) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · Regione del Veneto · Modified elevation data / veränderte Höhendaten – TINITALY 1.1 (INGV), Copernicus GLO-30

If the game opens in German, select EN to switch to English, then choose **Start flight in the air** or **Practice landing**. Try a gentle turn with Q or E. Hold 1, 3 or S to release the brakes until you reach the desired setting. Releasing a brake key keeps its current setting.

Das Spiel startet auf Deutsch. Falls Englisch gewählt ist, schalte mit DE auf Deutsch um. Wähle dann **Flug starten · in der Luft** oder **Landung üben**. Probiere mit Q oder E eine sanfte Kurve. Halte 1, 3 oder S zum Lösen der Bremsen bis zum gewünschten Bremswert. Beim Loslassen einer Bremstaste bleibt der aktuelle Bremswert erhalten.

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
| P / Escape | Pause · Pause |
| R | Restart flight · Flug neu starten |

Pause or loss of focus clears the inputs. Pause oder Fokusverlust setzt die Eingaben zurück.

The game models thermals and terrain wind. A harness map and thermal assistant provide simplified information while you steer the flight yourself. More controls and instructions are available in the game and in the [full guide](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/README.md).

## Windows build

On Windows x64, run `npm run dist:win` in the cloned code folder after `npm ci`. This builds `release/ParaglidingSimulator.exe` and its SHA-256 file. Double-click the EXE to start it. The build is unsigned and SmartScreen may warn about it. Keep system protections enabled. Windows acceptance, including the offline first start, remains open.

## Project information

See the code branch for [development and checks](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/README.md#development), [validation](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/docs/validation.md), [contributing](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/CONTRIBUTING.md) and [third-party notices](https://github.com/Saturas90/ParaglidingSimulator/blob/issue-0008-thermal-assistant/THIRD_PARTY_NOTICES.md). The owner has not chosen a license for the project code and original assets.
