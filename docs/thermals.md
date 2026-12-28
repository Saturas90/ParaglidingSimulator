# Thermals and valley wind

These fields are game assumptions based on published descriptions of the two flying areas. They are not measurements or a forecast and must not be used to plan a real flight.

## Thermals through the day

Since version 0.42.0 a thermal stands at its place for hours instead of releasing separate bubbles. Each area has 150 trigger points in the `day` block of its `area.json`. Between 16 and about twenty of them are named sites, the others come from the shape of the terrain: prominent, sunny shoulders outside water and flat ground. `npx tsx tools/triggers.ts` places them from `tools/thermals.json` and has to run again after each import of an area.

- **Time of day.** The sun's course on 15 July is calculated for the area. A slope starts to work when the sun has warmed it, with a delay for heating and cooling. East slopes come first, south slopes around noon, west slopes in the afternoon and until the evening. The clock goes on during the flight. A thermal flight can start once the slope below the start works, in Fassatal from 11:00, at Monte Baldo with its west-facing start from 13:00, in Bassano from 10:00 and at the Nebelhorn from 12:00. The last start is at 18:00, in Bassano at 17:00.
- **Strength.** The strength of a trigger is the best climb a pilot sees in the core at trim speed, from about 1 to 6 m/s. The air itself rises faster by the wing's own sink of 1.1 m/s. Each thermal breathes slowly, so that the mean climb of a 6 m/s thermal is about 5 m/s, and less in changing weather.
- **Height.** The top of the thermals rises through the day, in Fassatal from 3,100 m at 10:30 over about 3,500 m at 13:00 to 3,800 m from 16:00, at Monte Baldo from 2,250 m at 10:30 to 2,650 m at 16:00, in Bassano from 1,650 m at 10:30 to 2,350 m at 16:00 and at the Nebelhorn from 2,350 m at 10:30 to 2,800 m at 16:00. Lift fades in the last few hundred metres below the top. A cloud stands over a thermal with a usable climb. High triggers therefore start later in the day than low ones.
- **Shape.** The section of a thermal is a rounded polygon around a line. The line follows the terrain edge where the air leaves the ground, so that a thermal can be nearly round or a long band. Higher up the section grows and takes the shape of the cloud. Wind leans the column. A weak sinking rim surrounds the lift. Strong thermals have a sharper edge than weak ones.
- **Changing weather.** The wind swings slowly, and thermals and clouds lean with it.

The research behind the times and heights: reports from Col Rodella name a cloud base of 3,000 to 4,000 m and climbs of 2 to more than 6 m/s ([Cross Country](https://xcmag.com/?p=37808)). Descriptions of Monte Baldo name the east side for the morning and the west side for the afternoon, with the Peler wind until late morning and the Ora from midday. No published figures for its cloud base or climbs were found, so those of the game are assumptions. The delay of the slopes behind the sun follows articles of the German association DHV on sun angle and valley wind.

### How the wing reacts

The difference between lift and still air tilts the wing. Flying in, it falls back behind the pilot, flying out, it surges ahead. If only one half meets the lift, that half rises, and the wing rolls and turns away. The kick follows the change of lift, so that a weak thermal causes a gentle nod and a strong one a clear swing. The wing classes damp it differently. See [validation](validation.md) for the angles. The pilot has to answer with brakes and weight shift; without input the swing settles by itself.

## Thermal flights and trainer

**Free flight in thermals · XC points** starts in the air with these thermals. At Monte Baldo fly straight for about 23 seconds at 1×, in Fassatal and at the Nebelhorn for about 25 seconds, in Bassano for about 20 seconds, until the vario shows a climb, then hold E for a right turn. **Free cross-country** uses the same air for an open route or a triangle. The map shows lift in teal and the sinking rim in orange at canopy height if the option is on. In the planner, circles mark the triggers with a usable climb at the chosen start time.

**Thermals** under **Wind & ground handling** uses the same model with adjustable strength, time of day, wind, gusts and valley wind. The **Valley wind** demo selects an air start with terrain wind enabled and a reference speed of 4 m/s towards north. The separate **Valley wind** slider sets a reference speed towards north or south, in Fassatal towards east or west. Local flow varies with position and time.

The **Thermal trainer** keeps its earlier air: land sources along and beside the launch path release repeated bubbles. The trainer's cross-country course has three thermals that fade and return in a cycle. The wing reaction above also acts there, which changes the height after 90 seconds by about a metre. Results are stored per flight model, so the trainer and the logbook start empty with this version.

## Valley wind

The valley model fits a corridor to low ground and changes flow with bends, width, distance, height and time. Terrain wind, gusts, thermals and valley wind can be combined.

## Records of version 0.10.0

Version 0.10.0 introduced the bubble field with model `lago/9`. In one local air-start run with the thermal preset, the pilot held E from 21 seconds. At 12 seconds the sampled thermal was −0.6 m/s and vario −1.5 m/s. At 25 seconds they were +3.5 and +2.2 m/s. At 90 seconds altitude was 62.7 m above the start. This result applies to one input history. The automated weather test checks a related turn, lift and snapshot continuation. The local run is recorded in `.gate-logs/ISSUE-0007/v10-route.log`. German HUD samples are in `v10-german.log`.

In separate neutral-input Monte Baldo crossings with terrain wind enabled, valley reference speeds +4, 0 and −4 m/s yielded north coordinates 494.9, 52.7 and −373.5 m respectively at 400 seconds. These positions use the local coordinate system. See `.gate-logs/ISSUE-0007/v10-cross.log`. They illustrate these particular simulated conditions.
