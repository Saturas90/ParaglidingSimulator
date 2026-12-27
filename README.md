# ParaglidingSimulator

**Playable test version / Spielbare Testversion 0.40.0** · [Play in the browser / Im Browser spielen](https://saturas90.github.io/ParaglidingSimulator/)

Fly a paraglider over Lake Garda, find rising air around Monte Baldo and land manually on the landing field. Aerial imagery shows paths and olive groves on the slopes. Sunlight shines through the canopy.

This test version is a game and is neither a certified simulator nor flight training. Scenery, weather and instruments are simplified and must not be used for real navigation. Solo play needs no account and personal flight data stays local. The online version needs a browser with WebGL 2 and graphics acceleration. An EXE download is not yet available.

Fliege allein über den Gardasee, suche Aufwind am Monte Baldo und lande deinen Schirm selbst auf der Landewiese. Luftbilder zeigen Wege und Olivenhaine am Hang. Im Gegenlicht scheint die Sonne durch das Schirmtuch. Das Spiel ist eine Testversion und dient weder als zertifizierter Simulator noch als Flugausbildung. Gelände, Wetter und Instrumente sind vereinfacht und nicht für die reale Navigation geeignet. Du brauchst kein Konto, persönliche Flugdaten bleiben lokal. Die Onlineversion braucht einen Browser mit WebGL 2 und aktivierter Grafikbeschleunigung. Ein EXE-Download steht noch aus.

[Quick start / Schnellstart](#quick-start--schnellstart)

![Paraglider flying above Monte Baldo and Lake Garda / Gleitschirm über Monte Baldo und Gardasee](docs/screenshots/monte-baldo.jpg)

*Monte Baldo and Lake Garda / Monte Baldo und Gardasee*

## Quick start / Schnellstart

Install Git and Node.js **24.14.0 or newer** with npm. You also need a browser with **WebGL 2** and graphics acceleration. Run the commands below in a terminal to clone the project into a free `ParaglidingSimulator` folder.

Installiere Git und Node.js **ab 24.14.0** mit npm. Du brauchst außerdem einen Browser mit **WebGL 2** und aktivierter Grafikbeschleunigung. Führe die Befehle im Terminal aus, um das Projekt in einen freien Ordner `ParaglidingSimulator` zu klonen.

```sh
git clone https://github.com/Saturas90/ParaglidingSimulator.git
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

Gameplay 0.32.0 · [Scenery credits / Quellen der Landschaftsdaten](THIRD_PARTY_NOTICES.md) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · Regione del Veneto · Modified elevation data / veränderte Höhendaten – TINITALY 1.1 (INGV), Copernicus GLO-30 · Modified AGEA orthophotos / angepasste AGEA-Orthofotos [2024](https://geodati.gov.it/geoportal-catalog/rest/metadata/item/agea%3AOI%3AORTOIMMAGINI%3Am005%2B-%2B%2B-%2B2026-09-25%2B13%3A30%3A51/html), [2023](https://geodati.gov.it/geoportale/visualizzazione-metadati/scheda-metadati?metadataid=agea%3AOI%3AORTOIMMAGINI%3Am004+-++-+2026-09-25+13%3A18%3A27) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

If the game opens in German, select EN to switch to English, then choose **Start flight in the air** or **Practice landing**. Try a gentle turn with Q or E. Hold 1, 3 or S to release the brakes until you reach the desired setting. Releasing a brake key keeps its current setting. You can also choose [**Ground launch**](docs/ground-launch.md).

Das Spiel startet auf Deutsch. Falls Englisch gewählt ist, schalte mit DE auf Deutsch um. Wähle dann **Flug starten · in der Luft** oder **Landung üben**. Probiere mit Q oder E eine sanfte Kurve. Halte 1, 3 oder S zum Lösen der Bremsen bis zum gewünschten Bremswert. Beim Loslassen einer Bremstaste bleibt der aktuelle Bremswert erhalten. Du kannst auch [**Bodenstart**](docs/ground-launch.md) wählen.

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

The game models thermals and terrain wind. A harness map and thermal assistant provide simplified information while you steer the flight yourself. More controls and instructions are available in the game and in the [full guide](#full-guide--ausführliche-anleitung).

## Windows build

On Windows x64, run `npm run dist:win` in the cloned code folder after `npm ci`. This builds `release/ParaglidingSimulator.exe` and its SHA-256 file. Double-click the EXE to start it. The build is unsigned and SmartScreen may warn about it. Keep system protections enabled. Windows acceptance, including the offline first start, remains open.

## Full guide / Ausführliche Anleitung

**Fassatal (source version 0.41.0)** — Improved local ground imagery covers the flight area from Rosengarten to Marmolada and Belvedere. Building heights and vegetation use regional LiDAR and satellite-derived canopy estimates. Roofs, balconies and tree positions remain estimates. Select **Fassatal** under **Flying area** in the main menu, then choose **Free flight with thermals**. The air start is southeast of Col Rodella and the game landing field is at Ischia near Campitello. Free cross-country has area-specific route templates and three cycling example clouds up to 3,800 m. The fixed cross-country course remains at Monte Baldo. Switching areas reloads the game. Temporary results and in-session graphics and controller settings are lost. The area also opens with `?area=fassatal`. [Area data and limitations](docs/area-data.md)

**Fassatal (Quellstand 0.41.0)** — Verbesserte lokale Bodentexturen zeigen das Fluggebiet vom Rosengarten bis zur Marmolada und zum Belvedere. Regionale Laserscans und Satellitendaten bestimmen die Gebäudehöhen und den Verlauf der Waldgrenzen. Dächer, Balkone und Baumpositionen bleiben Schätzungen. Wähle im Startmenü unter **Fluggebiet → Fassatal** den **Freiflug mit Thermik**. Du startest in der Luft südöstlich des Col Rodella und landest auf dem Spielziel Ischia bei Campitello. Für den freien Streckenflug gibt es eigene Vorlagen. Beim Gebietswechsel lädt das Spiel neu. Temporäre Ergebnisse sowie Grafik- und Geräteeinstellungen der laufenden Sitzung gehen dabei verloren. Das Gebiet lässt sich auch mit `?area=fassatal` öffnen. [Gebietsdaten und Grenzen](docs/area-data.md)

**English**
1. Open the [online version](https://saturas90.github.io/ParaglidingSimulator/) in the browser. No account is required. Once an EXE is released, you can also download `ParaglidingSimulator.exe` for Windows x64 and double-click it.
2. Choose **Ground launch**, **Start flight in the air** or **Practice landing**.
3. Hold A/D to pull the left/right brake and 1/3 on the top number row to release each separately. Space pulls both and S releases both. Releasing a key holds the current brake setting. Hold Shift for finer adjustment. Pause or loss of focus clears the inputs. Orange shows brake input and the white marker shows the delayed wing response.
4. Use Q/E for weight shift and drag to look. C switches camera, H HUD, V vario sound, G flight sounds, P/Escape pause, R restart, F centers view and T changes time scale. Adjust vario and flight sound volumes independently in the pause menu for the current session. Both continue with the HUD hidden and stop during pause. Wind follows airspeed, while line and canopy sounds respond to the simulated flight state.

**Flight instrument (0.19.0)** — Press C for the harness view, H to hide the HUD and I for a closer look at the instrument and back. It shows climb or sink, altitude above sea level and ground, airspeed and ground speed. HDG is wing heading. The arrow points towards the landing field centre relative to the wing, with bearing and distance below. The flag turns green over the field. The bearing arrow has no wind correction and does not steer the flight. V toggles the vario sound even with the HUD hidden.

**Gamepad (0.15.0)** — Connect a controller, press a button on it and open **Gamepad / USB** in the main or pause menu. Standard controllers use LT/L2 and RT/R2 for the brakes and the left stick for weight shift. To calibrate, hold each control in position and click **Released** and **Full pull** for each brake or **Left**, **Centre** and **Right** for weight shift. Adjust each dead zone and select **Use gamepad**. The gamepad replaces brake and weight keys while other keys remain active. A disconnect pauses the flight. Calibration is saved locally per device and slot when possible. Restarting a flight with R keeps the gamepad active. Select it again after reopening the game.

**Aerial imagery (0.26.0)** — The Monte Baldo flight now uses local AGEA orthophotos. Look for paths across the launch meadow and olive groves above Malcesine. The sharpest imagery around takeoff and landing shows 46 cm per pixel. Local shadow reduction and photo-guided roof colours and olive placement improve the scenery. Remaining shadows and differences between source years can still be visible. The photos are included in the Windows build. [Coverage and sources](docs/area-data.md)

**Mapped vegetation (0.22.0)** — Monte Baldo uses local Veneto forest, agricultural and tree data for scenery. Tree sizes, stand density and planting rows are estimates. Mapped individual trees appear at their original positions where clearance allows. Outside the mapped area vegetation remains procedural. Vegetation does not affect flight physics. Use HTTPS or `localhost` in the browser. Plain HTTP over a LAN address lacks the Web Crypto API needed to verify the vegetation file. See [area data](docs/area-data.md) and [credits](THIRD_PARTY_NOTICES.md).

**Harness map (0.21.0)** — Press M to switch between the flight instrument and the north-up terrain map, N to switch between near view and overview, and I to enlarge the instrument or return. The pink track covers the last ten flight minutes. The wind number gives its source direction and the arrow shows where it blows. Optional thermal circles show lift in teal and sinking edges in orange at canopy height. ARR estimates arrival height over the field centre on a direct trim glide with constant horizontal wind, including crosswind compensation. A negative value means a shortfall and a dash means no estimate. Terrain and vertical air along the route are excluded. This is a simplified game display, not real-world navigation. The local browser check passed. Windows and pilot acceptance remain open.

**Thermal assistant (0.23.0)** — Press B to open the assistant or return to the previous page, even with the HUD hidden and the thermal map off. Its heading-up trail uses measured vario readings and measured horizontal wind. Green points show climb and red points sink. After a suitable circle, the blue marker shows its centre and TURN AVG the mean climb. With sustained, uneven lift, a gold ring marks the estimated core. The gold arrow shows which way to shift the circle and by roughly how many metres. Gusts, ridge lift and manoeuvres can distort the estimate. Insufficient or uniform lift gives no core fix. This centring aid does not control flight.

**Thermal trainer (0.27.0)** — Choose **Thermal trainer** in the main menu to compare flights with and without the assistant at each difficulty. Standard retains the original exercise. The other two levels have different nominal core radii and pulsating lift, with stronger wind drift at Expert. Radius and strength vary with height and time. Both modes start under the same conditions and last 90 seconds including the approach. The thermal map is off and B is disabled without the assistant. Ground contact or leaving the flight area invalidates the attempt. The comparison shows height gain, mean climb, best 20 seconds, time in lift and time in the core, evaluated afterwards as the inner half of the model thermal radius at pilot altitude. Up to five completed flights per level and mode remain available until reload or closing. My progress keeps local counts, averages and personal bests as well as height gain and core time from the last ten scored flights for each difficulty and mode. The game saves no flight tracks or controls. If storage fails, progress for that level remains available for the session only.

**Free cross-country (0.30.0)** — Choose **Free cross-country** in the main menu for an air start in the selected area. Click the map to add waypoints, drag them to move them, clear them or change their order. Plan an open route with one to eight points or a free triangle A → B → C → A. This is not official FAI scoring. Choose a 100, 150 or 250 m radius and a 10, 20 or 30 minute limit from air start. Enter the circles in order. Goal, ground contact, leaving the area or the deadline ends the attempt. The 2 Hz evaluation measures distances between circle centres. The approach to A counts towards the limit but not the triangle distance or task time. Choose Calm, Thermals or Variable. Only Variable changes wind direction and strength on a five-minute cycle. My routes keeps the last 30 finished attempts locally per area, model, profile and rule version and can reload their plans. Flight tracks and controls are not saved. If storage fails, results remain available only for the session. The fixed exercises remain unchanged.

**Cross-country trainer (0.29.0)** — Choose **Thermal trainer → Cross-country** to start the Monte Baldo v2 course. Three thermal sources and their clouds cycle at different times, with a cloud base at 2,160 m. Gain 65 m inside each marked zone in order, then reach the goal cylinder over the field at or above 1,650 m within 15 minutes. The course is evaluated from the 2 Hz flight track. Ground contact or leaving the area ends the attempt. Results are shown until you leave the debrief screen. The separate 90-second centring exercise and its progress statistics remain available.



**Separate USB devices (0.17.0)** — Connect both brake handles and the independent weight sensor. Each must appear through the Gamepad API as a gamepad or joystick with an analog axis. Open **Gamepad / USB** and select **Separate USB devices**. Move each handle on its own and check **Last movement** for the device and axis numbers. Assign the inputs and capture both brake endpoints and all three weight positions. Check the preview and select **Use USB devices**. Device numbers can change after reconnecting, so check the preview again. The last combination is stored locally when possible. This path has been exercised with emulated controllers. Physical hardware and Windows acceptance remain open.

**Deutsch**
1. Die [Onlineversion](https://saturas90.github.io/ParaglidingSimulator/) im Browser öffnen. Ein Konto ist nicht erforderlich. Sobald eine EXE veröffentlicht ist, kannst du auch `ParaglidingSimulator.exe` für Windows x64 herunterladen und doppelklicken.
2. Wähle **Bodenstart**, **Flug starten · in der Luft** oder **Landung üben**.
3. A/D halten, um die linke/rechte Bremse zu ziehen, und 1/3 in der oberen Zahlenreihe, um sie getrennt zu lösen. Leertaste zieht beide, S löst beide. Beim Loslassen bleibt der aktuelle Bremswert erhalten. Umschalt erlaubt feineres Dosieren. Pause oder Fokusverlust setzt die Eingaben zurück. Orange zeigt den Bremszug, der weiße Strich die verzögerte Kappenreaktion.
4. Q/E steuern die Gewichtsverlagerung, mit gedrückter Maustaste umsehen. C Kamera, H HUD, V Varioton, G Fluggeräusche, P/Escape Pause, R Neustart, F Blick zentrieren, T Zeitraffer. Die Lautstärken von Vario und Fluggeräuschen lassen sich im Pausenmenü für die laufende Sitzung getrennt einstellen. Beide bleiben bei ausgeblendetem HUD hörbar und stoppen in der Pause. Wind folgt der Fahrt durch die Luft, Leinen und Schirm reagieren auf den simulierten Flugzustand.

**Fluginstrument (0.19.0)** — C wählt die Gurtzeugansicht, H blendet das HUD aus und I zeigt das Instrument aus der Nähe und führt zurück. Es zeigt Steigen oder Sinken, Höhe über Meer und Grund sowie Luft- und Grundgeschwindigkeit. HDG ist die Schirmrichtung. Der Pfeil zeigt relativ zum Schirm zur Landewiesenmitte, darunter stehen Peilung und Entfernung. Über der Wiese wird die Fahne grün. Der Peilungspfeil hat keinen Windvorhalt und steuert den Flug nicht. V schaltet den Varioton auch bei ausgeblendetem HUD um.

**Gamepad (0.15.0)** — Verbinde den Controller, drücke eine Taste darauf und öffne **Gamepad / USB** im Haupt- oder Pausenmenü. Bei Standardgeräten bremsen LT/L2 und RT/R2. Mit dem linken Stick verlagerst du dein Gewicht. Zum Kalibrieren halte jede Position und klicke für jede Bremse auf **Offen** und **Vollzug**, für das Gewicht auf **Links**, **Mitte** und **Rechts**. Stelle die Totzonen ein und klicke auf **Gamepad verwenden**. Das Gamepad ersetzt Brems- und Gewichtstasten, die übrigen Tasten bleiben aktiv. Bei einer Trennung pausiert der Flug. Die Kalibrierung wird nach Möglichkeit lokal pro Gerät und Anschluss gespeichert. Beim Flugneustart mit R bleibt das Gamepad aktiv. Wähle es erneut aus, wenn du das Spiel wieder öffnest.

**Luftbilder (0.26.0)** — Am Monte Baldo zeigen Orthofotos der AGEA die Wege auf der Startwiese und die Olivenhaine oberhalb von Malcesine. An Start und Landeplatz beträgt die Auflösung 46 cm pro Bildpunkt. Lokale Schattenminderung sowie bildgestützte Dachfarben und Olivenpositionen verbessern die Darstellung. Verbleibende Schatten und Abweichungen zwischen den Aufnahmejahren können sichtbar sein. Die Windows-Version bringt alle Bilder lokal mit. [Abdeckung und Quellen](docs/area-data.md)

**Kartierte Vegetation (0.22.0)** — Am Monte Baldo nutzt die Darstellung lokale Wald-, Landwirtschafts- und Baumdaten aus Venetien. Baumgrößen und Bestandsdichte sowie Pflanzreihen sind geschätzt. Kartierte Einzelbäume stehen am Originalort, soweit die Abstände es erlauben. Außerhalb des kartierten Gebiets bleibt die Vegetation prozedural. Sie beeinflusst die Flugphysik nicht. Öffne das Spiel im Browser über HTTPS oder `localhost`. Bei unverschlüsseltem HTTP über eine LAN-Adresse fehlt Web Crypto für die Prüfung der Vegetationsdatei. Siehe [Gebietsdaten](docs/area-data.md) und [Quellennachweise](THIRD_PARTY_NOTICES.md).

**Gurtzeugkarte (0.21.0)** — M wechselt zwischen Fluginstrument und genordeter Geländekarte, N zwischen Nahansicht und Übersicht und I vergrößert das Instrument oder führt zurück. Die pinke Spur zeigt die letzten zehn Flugminuten. Die Windzahl gibt die Herkunftsrichtung an und der Pfeil zeigt, wohin der Wind weht. Optionale Thermikkreise zeigen Aufwind türkis und Randabwind orange auf Kappenhöhe. ARR schätzt die Ankunftshöhe über der Wiesenmitte für einen direkten Trimmgleitflug bei gleichbleibendem Horizontalwind einschließlich Seitenwindausgleich. Ein Minus bedeutet fehlende Höhe und ein Strich keine Schätzung. Gelände und Vertikalwind auf der Strecke sind nicht eingerechnet. Die vereinfachte Spielanzeige ist nicht für die reale Navigation geeignet. Die lokale Browserprüfung bestand. Windows- und Pilotenabnahme sind offen.

**Thermikassistent (0.23.0)** — Mit B wechselst du zum Assistenten und wieder zurück, auch bei ausgeblendetem HUD und ausgeschalteter Thermikkarte. Die Schirmrichtung zeigt nach oben. Der Wind versetzt deine Messpunkte. Grüne Punkte zeigen Steigen, rote Sinken. Nach einem vollständigen Kreis siehst du dessen Mitte in Blau und unter KREIS Ø das mittlere Steigen. Bei anhaltendem, unterschiedlich starkem Steigen markiert der goldene Ring den geschätzten Kern. Der goldene Pfeil zeigt, in welche Richtung und um wie viele Meter du den Kreis ungefähr verschieben kannst. Böen, Hangaufwind und Manöver können die Schätzung verfälschen. Bei zu schwachem oder gleichförmigem Steigen bleibt die Kernmarkierung aus. Du steuerst den Schirm jederzeit selbst.

**Thermiktrainer (0.27.0)** — Wähle im Hauptmenü **Thermiktrainer**, um Flüge mit und ohne Assistenten je Schwierigkeitsstufe zu vergleichen. Standard behält die bisherige Übung bei. Die beiden anderen Stufen haben unterschiedliche nominelle Kernradien und pulsierenden Aufwind, bei Profi mit stärkerem Windversatz. Radius und Stärke ändern sich mit Höhe und Zeit. Beide Modi beginnen unter gleichen Bedingungen und dauern 90 Sekunden einschließlich Anflug. Die Thermikkarte ist ausgeschaltet und B ist ohne Assistenz gesperrt. Bodenkontakt oder das Verlassen des Fluggebiets macht den Versuch ungültig. Der Vergleich zeigt Höhengewinn, mittleres Steigen, die besten 20 Sekunden, Zeit im Steigen und Zeit im Kern. Der Kern wird im Nachhinein als innere Hälfte des Modell-Thermikradius auf Pilotenhöhe ausgewertet. Bis zu fünf vollständige Flüge je Stufe und Modus bleiben bis zum Neuladen oder Schließen verfügbar. Unter „Mein Fortschritt“ findest du Anzahl, Mittelwerte und Bestleistungen je Stufe und Modus. Das Spiel speichert diese Statistik sowie Höhengewinn und Kernzeit der letzten zehn gewerteten Flüge lokal im jeweiligen Profil. Flugspuren und Steuereingaben bleiben ungespeichert. Bei Speicherfehlern bleibt der Fortschritt für diese Stufe nur für die Sitzung verfügbar.

**Freier Streckenflug (0.30.0)** — Wähle im Startmenü **Freier Streckenflug** für einen Luftstart im gewählten Gebiet. Setze Punkte per Kartenklick, ziehe sie zum Verschieben, leere die Karte oder ändere ihre Reihenfolge. Plane eine offene Strecke mit einem bis acht Punkten oder ein freies Dreieck A → B → C → A. Es gibt keine offizielle FAI-Wertung. Wähle 100, 150 oder 250 m Radius und ein Zeitlimit von 10, 20 oder 30 Minuten ab Luftstart. Fliege die Kreise der Reihe nach an. Ziel, Bodenkontakt, Gebietsrand oder Zeitablauf beenden den Versuch. Die Wertung nutzt die Flugspur mit 2 Hz und misst die Entfernungen zwischen den Kreismitten. Der Anflug zu A zählt zum Zeitlimit, aber nicht zur Dreieckslänge oder Wertungszeit. Wähle Windstill, Thermik oder Wechselhaft. Nur bei Wechselhaft ändern sich Windrichtung und Stärke im Fünf-Minuten-Zyklus. Unter **Meine Strecken** bleiben die letzten 30 beendeten Versuche lokal je Gebiet, Modell, Profil und Regelversion verfügbar und ihre Aufgabenpläne lassen sich laden. Flugspur und Steuerwerte werden nicht gespeichert. Bei Speicherfehlern bleiben Ergebnisse nur für die Sitzung verfügbar. Die festen Übungen bleiben unverändert.

**Streckenflugtrainer (0.29.0)** — Wähle **Thermiktrainer → Streckenflug** für den Kurs am Monte Baldo v2. Drei Thermikquellen und ihre Wolken durchlaufen zeitversetzte Zyklen bei einer Wolkenbasis von 2.160 m. Gewinne in jeder markierten Zone der Reihe nach 65 m Höhe und erreiche innerhalb von 15 Minuten den Zielzylinder über der Wiese auf mindestens 1.650 m. Die Wertung nutzt die Flugspur mit 2 Hz. Bei Bodenkontakt oder beim Verlassen des Fluggebiets endet der Versuch. Die Auswertung wird nur bis zum Verlassen der Ergebnisseite angezeigt. Die separate 90-Sekunden-Zentrierübung und ihre Fortschrittsstatistik bleiben verfügbar.


**Separate USB-Geräte (0.17.0)** — Verbinde beide Bremsgriffe und den unabhängigen Gewichtssensor. Jeder muss über die Gamepad API als Gamepad oder Joystick mit analoger Achse sichtbar sein. Öffne **Gamepad / USB** und wähle **Separate USB-Geräte**. Bewege jeden Griff einzeln. Unter **Zuletzt bewegt** siehst du die Geräte- und Achsennummer. Ordne die Eingänge zu und kalibriere die Griffe mit **Offen** und **Vollzug**, das Gewicht mit **Links**, **Mitte** und **Rechts**. Prüfe die Vorschau und wähle **USB-Geräte verwenden**. Nach dem Umstecken können sich die Gerätenummern ändern. Prüfe dann links und rechts erneut. Die letzte Kombination wird nach Möglichkeit lokal gespeichert. Dieser Weg wurde mit emulierten Controllern erprobt. Die Abnahme mit Hardware und unter Windows ist offen.

At 1× choose forward or reverse ground launch and set wind and gusts. For forward launch hold W to raise the wing and walk, then add ↑ to run. Facing the wing in reverse, W raises it in place, ↓ steps back and ↑ moves towards the wing. Release W before turning to stay in place. Holding W after the turn makes you walk, which can be enough to lift off in strong headwinds. Tap X once to turn around, then hold ↑ to run. Side steps with ← / → and weight shift with Q / E follow the pilot. A / D stay with the left and right brake lines, which cross in reverse. R restarts with the same gust seed. See [ground launch](docs/ground-launch.md).

Für den Bodenstart bei 1× Vorwärts oder Rückwärts sowie Wind und Böen wählen. Vorwärts zieht W beim Gehen auf, ↑ ergänzt den Startlauf. Rückwärts zieht W im Stand auf, ↓ geht zurück und ↑ zur Kappe. Zum Stehenbleiben W vor dem Ausdrehen mit X loslassen. Mit gehaltenem W gehst du nach der Drehung vorwärts und kannst bei starkem Gegenwind bereits abheben. ↑ startet den Lauf. Seitenschritte mit ← / → und Gewichtsverlagerung mit Q / E gelten aus Pilotensicht. A / D bleiben an der linken und rechten Bremsleine, die sich beim Rückwärtsaufziehen kreuzen. R startet mit demselben Böen-Seed neu. Siehe [Bodenstart](docs/ground-launch.md).

In **Wind & ground handling**, choose **Thermals** for an air start in the selected area. At Monte Baldo at 1× fly straight for about 21 seconds, then hold E for a right turn and watch the vario. **Thermal strength** adjusts the lift. The optional **Thermals on map** overlay shows lift in teal and sinking edges in orange at canopy height. Disable it to search with the vario. In rising flight its sound becomes higher and more frequent as climb increases. Moving **Valley wind** right sets the flow towards north at Monte Baldo or east in Fassatal. Moving it left reverses the flow. The conditions use a simplified game model. See [thermals and valley wind](docs/thermals.md).

Unter **Wind & Groundhandling** wählt **Thermik** einen Luftstart im gewählten Gebiet. Am Monte Baldo bei 1× etwa 21 Sekunden geradeaus fliegen, dann E für einen Rechtskreis halten und das Vario beobachten. **Thermikstärke** verändert den Aufwind. Die optionale Anzeige **Thermik auf Karte** zeigt Aufwind türkis und Randabwind orange auf Kappenhöhe. Ohne Anzeige lässt sich mit dem Vario suchen. Im steigenden Flug wird sein Ton bei stärkerem Steigen höher und häufiger. Schiebe den Regler **Talwind** nach rechts für eine Strömung am Monte Baldo nach Norden oder im Fassatal nach Osten. Nach links kehrt sich die Richtung um. Die Bedingungen beruhen auf einem vereinfachten Spielmodell. Siehe [Thermik und Talwind](docs/thermals.md).

In **Wind & ground handling**, enable **Terrain wind** for ground handling or an air start. **Windward 0°** and **Leeward 180°** select an air start with terrain wind, 5 m/s wind and no gusts. Start the flight and watch the HUD for local vertical wind and the lee indication. R restarts the selected conditions. The effects are a simplified game model. See [terrain wind](docs/terrain-wind.md).

Unter **Wind & Groundhandling** lässt sich **Geländewind** für den Bodenstart oder Luftstart aktivieren. **Luv 0°** und **Lee 180°** wählen einen Luftstart mit Geländewind, 5 m/s Wind und ohne Böen. Den Flug starten und im HUD den lokalen vertikalen Wind und die Lee-Anzeige beobachten. R startet mit den gewählten Bedingungen neu. Die Effekte sind ein vereinfachtes Spielmodell. Siehe [Geländewind](docs/terrain-wind.md).

**Wing classes (0.37.0)** — Choose the wing in the main menu. The choice is stored locally. On the **Lago A**, holding A or D pulls that brake and releasing the key opens it again. The brakes alone cannot stall it, and its swings die out sooner. The **Lago B** keeps the previous controls: a brake stays where you release the key. The **Lago C** and **D** use the same controls, swing more and stall after about 87% and 75% of the brake travel. The classes are game settings, not certified ratings.

For pitch swings in the game, pull both brakes with Space as the wing swings back through the vertical above you, and open them with S when it is furthest behind. The swing builds up slowly over several cycles. Pulling already when the wing is furthest ahead builds it up much further. To stop it, pull Space firmly for about 0.3 s as the wing surges ahead over you, then open with S. Holding it longer pulls the wing back again. For roll, alternate D+1 with E and A+3 with Q each time the wing starts to swing back. Press the brake only briefly, about 0.6 s on the Lago B, 0.5 s on the C and 0.4 s on the D, and keep 1 or 3 and E or Q held until the next change. Holding it to the stop spins the wing. Moderate roll keeps the flight line. Large wingovers run into the pitch axis, and the unloaded upper side folds unless you hold about 25% to 35% brake on it. On the Lago A releasing the key opens the brake, so 1, 3 and S are not needed.

**Schirmklassen (0.37.0)** — Den Schirm wählst du im Startmenü, die Auswahl wird lokal gespeichert. Beim **Lago A** zieht gehaltenes A oder D die Bremse, beim Loslassen öffnet sie wieder. Mit den Bremsen allein reißt er nicht ab, und Pendelbewegungen klingen schneller ab. Der **Lago B** behält die bisherige Steuerung: Die Bremse bleibt beim Loslassen stehen. **Lago C** und **D** steuern sich genauso, schaukeln stärker und reißen nach etwa 87 % und 75 % des Bremswegs ab. Die Klassen sind Spieleinstellungen und keine Zulassung.

Zum Nicken im Spiel beide Bremsen mit der Leertaste ziehen, wenn der Schirm über dir nach hinten durch die Senkrechte schwingt, und mit S öffnen, wenn er am weitesten hinten ist. Das Nicken baut sich über mehrere Schwünge langsam auf, wer schon am vordersten Punkt zieht, schaukelt deutlich stärker auf. Zum Stoppen die Leertaste etwa 0,3 s kräftig ziehen, wenn der Schirm über dir nach vorne schießt, dann mit S öffnen. Längeres Ziehen holt ihn wieder nach hinten. Zum Rollen D+1 mit E und A+3 mit Q abwechseln, jeweils wenn der Schirm zurückzuschwingen beginnt. Die Bremse nur kurz ziehen, beim Lago B etwa 0,6 s, beim C 0,5 s und beim D 0,4 s, und 1 oder 3 sowie E oder Q bis zum nächsten Wechsel gehalten lassen. Bis zum Anschlag gehalten trudelt der Schirm. Moderates Rollen behält die Fluglinie. Große Wingover gehen in eine Nickbewegung über, und die entlastete obere Seite klappt ein, wenn du dort nicht etwa 25 bis 35 % Bremse hältst. Beim Lago A öffnet schon das Loslassen die Bremse, 1, 3 und S sind dort nicht nötig.

For these game manoeuvres, use the Lago B at 1× speed high over the lake. For a steep spiral, hold E and pull D to about 60%, then keep that setting for one or two turns. About 80% with the outside brake open sinks at more than 16 m/s. About 70% inside with 15% outside brake settles near 10 to 12 m/s. With about 30% outside brake (A) you sink less but stay in the spiral, with about 60% it runs out. To leave it, let go of E and ease D off slowly with Shift+3 over about one turn. Let go too quickly from a deep spiral, the wing climbs, and with some outside brake it then surges well ahead. Classes C and D stay in the spiral after the release, so add about 20% outside brake. Pulling D straight to 100% stalls the inside half and leads to a spin. For a SAT, enter the spiral with D at about 60% and E, then pull D through to 100% after four to six seconds. Mirror with A and Q. In the SAT display, the signs indicate forward or backward air-relative motion.

Für diese Spielmanöver mit dem Lago B bei 1× hoch über dem See fliegen. Für die Steilspirale E halten, D auf etwa 60 % ziehen und die Einstellung ein bis zwei Umdrehungen stehen lassen. Etwa 80 % bei offener Außenbremse sinken mit mehr als 16 m/s. Etwa 70 % innen und 15 % außen pendeln sich bei rund 10 bis 12 m/s ein. Mit rund 30 % Außenbremse (A) sinkst du weniger, bleibst aber in der Spirale, mit etwa 60 % läuft sie aus. Zum Ausleiten E loslassen und D mit Umschalt+3 über rund eine Umdrehung langsam lösen. Löst du aus einer tiefen Spirale zu schnell, steigt der Schirm, und mit etwas Außenbremse schießt er danach deutlich vor. C und D bleiben nach dem Lösen in der Spirale, dann etwa 20 % Außenbremse dazunehmen. D direkt auf 100 % reißt die Innenseite ab und führt zum Trudeln. Für den SAT die Spirale mit D auf etwa 60 % und E einleiten und D nach vier bis sechs Sekunden auf 100 % durchziehen. Mit A und Q spiegeln. Die Vorzeichen in der SAT-Anzeige zeigen die Vorwärts- oder Rückwärtsbewegung relativ zur Luft.

For parachutal stall in the game, fly the Lago B at 1× with plenty of height. Hold Shift+Space to about 85%, release the keys and wait a few seconds. S releases the brakes. Pulling further can produce a fullstall.

Für Sackflug im Spiel mit dem Lago B bei 1× mit viel Höhe fliegen. Umschalt+Leertaste bis etwa 85 % halten, die Tasten loslassen und einige Sekunden warten. S löst die Bremsen. Weiteres Durchziehen kann einen Fullstall bewirken.

To induce an asymmetric collapse in the game, hold J or L for left or right, or use the HUD slider. Release it and observe wing filling and the response to subsequent inputs.

Für einen asymmetrischen Klapper im Spiel J oder L für links oder rechts halten oder den HUD-Regler nutzen. Nach dem Loslassen auf die Füllung des Schirms und seine Reaktion auf weitere Eingaben achten.

The controls and language switch are also available in the game. The Windows build is unsigned; SmartScreen may warn about a new or unsigned application. Keep system protections enabled. The browser requires WebGL 2 with graphics acceleration; the Windows test target is Windows 10/11 x64. No public EXE download is available yet.

Version 0.20.0 adds decorative trees, vines, young growth, low shrubs and short cypress rows to Monte Baldo. Their procedural positions are estimates. Plant placement keeps roads, village paths, visible facades, roof edges and bridges clear at every detail level. Shadows may cross paths. Flight collision and source data remain unchanged. Human acceptance is open.

Version 0.20.0 ergänzt am Monte Baldo dekorative Bäume, Reben, Jungwuchs, niedrige Sträucher und kurze Zypressenreihen. Ihre prozeduralen Positionen sind geschätzt. Die Platzierung hält Straßen, Dorfwege, sichtbare Fassaden, Dachkanten und Brücken in allen Detailstufen frei. Schatten dürfen auf Wege fallen. Flugkollision und Quelldaten bleiben unverändert. Die menschliche Abnahme ist offen.

Version 0.18.0 refines the Monte Baldo scenery with individual building parts and locally adjusts road display around footprints. Roofs remain estimates and the independent source datasets are unchanged. The scene is not suitable for navigation. See [area data](docs/area-data.md).

In Version 0.18.0 folgen Straßen und Wege am Monte Baldo den freien Flächen zwischen den Häusern. Gebäudeteile erhalten eigene Höhen und Dächer. Dächer bleiben Schätzungen und die unabhängigen Quelldaten bleiben unverändert. Die Darstellung ist nicht zur Navigation geeignet. Siehe [Gebietsdaten](docs/area-data.md).

Version 0.16.0 adds local OpenStreetMap roads and paths and Veneto building heights to Monte Baldo. Roof shapes and other details are estimates. The scene is not suitable for navigation. Sources and the editable derived road layer are available offline under **Sources & licenses**. See [area data](docs/area-data.md) and [credits](THIRD_PARTY_NOTICES.md).

Version 0.16.0 ergänzt lokale Straßen und Wege aus OpenStreetMap und Gebäudehöhen aus Venetien am Monte Baldo. Dachformen und weitere Details sind geschätzt. Die Darstellung ist nicht zur Navigation geeignet. Quellen und die bearbeitbare abgeleitete Straßenebene sind offline unter **Quellen & Lizenzen** verfügbar. Siehe [Gebietsdaten](docs/area-data.md) und [Quellennachweise](THIRD_PARTY_NOTICES.md).

Version 0.14.0 locally adds TINITALY 1.1 relief in the Monte Baldo flight corridor and Veneto building footprints. The 10 m terrain data are sampled on a 5 m grid. Buildings are visual only and their details are estimated. See [validation](docs/validation.md) and [credits](THIRD_PARTY_NOTICES.md) for sources and limitations. Human acceptance remains open.

Version 0.14.0 ergänzt lokal TINITALY-1.1-Relief im Flugkorridor am Monte Baldo und Gebäudegrundrisse aus Venetien. Die 10-m-Geländedaten werden auf einem 5-m-Gitter abgetastet. Gebäude dienen nur der Darstellung und ihre Details sind geschätzt. Quellen und Grenzen stehen in [Validierung](docs/validation.md) und [Quellennachweisen](THIRD_PARTY_NOTICES.md). Die menschliche Abnahme ist offen.

Version 0.13.0 adds a **Graphics** menu in the main and pause menus with Low, Medium, High and Ultra quality and Morning, Noon and Evening lighting. These settings change the view for the current session. Flight, wind and thermals stay the same. The scene includes procedural clouds, water, vegetation and equipment. Terrain and buildings remain approximations. Both views have been compared with the reference images. Human acceptance remains open. Version 0.12.0 added dynamic wind, line and canopy sounds alongside the vario.

Version 0.13.0 ergänzt das Menü **Grafik** im Haupt- und Pausenmenü mit den Qualitätsstufen Niedrig, Mittel, Hoch und Ultra sowie Morgen-, Mittags- und Abendlicht für die laufende Sitzung. Die Auswahl verändert nur die Darstellung. Flug, Wind und Thermik bleiben gleich. Die Szene umfasst prozedural erzeugte Wolken, Wasser, Vegetation und Ausrüstung. Gelände und Gebäude bleiben Näherungen. Beide Ansichten wurden mit den Referenzbildern verglichen. Die menschliche Abnahme ist offen. Version 0.12.0 ergänzte dynamische Wind-, Leinen- und Schirmgeräusche zum Varioton.

## Development

Node >=24.14.0 and npm are required. Run `npm ci`, then `npm run dev`. Checks: `npm run areas`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`; browser verification: install Chromium with `npx playwright install chromium`, then run `npm run test:browser` after the build. On a machine without a graphics card set `SOFTWARE_RENDERING=1`: the test then draws with Mesa (`libegl1`, `libegl-mesa0` and `libgl1-mesa-dri` on Ubuntu) at half the width and height, waits longer and checks the same things. For the portable desktop check run `node tools/windows.mjs` after the browser check; run `npm run bench` for the physics benchmark. Build Windows x64 with `npm run dist:win`; output is `release/ParaglidingSimulator.exe` and its `.sha256` file. `npm run build:desktop` builds the desktop assets. See [architecture](docs/architecture.md), [validation](docs/validation.md), [contributing](CONTRIBUTING.md), [project plan](projektplan.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

GitHub Actions runs on pull requests and on pushes to `main`, and can be started by hand for a branch once the workflows are on `main`. A newer push cancels the older run.

- [Checks](.github/workflows/checks.yml) runs `typecheck`, `lint`, `test`, `areas`, `bench` and `build` with Node 24, every `tools/test_*.py` importer test with Python 3.12, and the browser test. When the browser test fails, its pictures are kept for 7 days as the artifact `browser-test-results`.
- [Build portable Windows x64](.github/workflows/windows.yml) keeps the unsigned EXE, its `.sha256` file and the third-party notices for 14 days as the artifact `ParaglidingSimulator-win-x64`. It creates no release.
- [GitHub Pages](.github/workflows/pages.yml) only builds the site on pull requests. It is published solely by a manual run on the default branch.

The web build is written to `dist/`. The web build defaults to `/ParaglidingSimulator/`; set `VITE_BASE` to a fork's subpath at build time. Browser and Windows share the simulation and scene; Electron hosts local resources. Data and personal flight information stay local. The owner has not chosen a license for project code and original assets.

## Release procedure (only on explicit instruction)

Enable GitHub Pages with Actions as source, set repository variable `VITE_BASE` if needed, and run the GitHub Pages workflow by hand on the default branch once its checks are green. Separately take the portable EXE and checksum from the Windows workflow or a local build and verify them, then create a public release with the exact EXE filename, checksum, version, license notices and signature status. Link only actual released files; the stable direct download path is `/releases/latest/download/ParaglidingSimulator.exe` appended to the repository URL. After release verify the game link and download in a logged-out session, including filename and checksum. The Pages site was first published on 2026-12-26. No release has been made or verified.
