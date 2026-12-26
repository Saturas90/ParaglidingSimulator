# Terrain wind

Version 0.9.0 adds optional terrain wind to ground handling and airborne flight. In **Wind & ground handling**, enable **Terrain wind** or select **Windward 0°** or **Leeward 180°**. These examples use the Monte Baldo launch axis, 5 m/s of wind and zero gusts. A level test area has no slope to produce either effect. The HUD shows local vertical wind and labels lee conditions. R restarts the selected conditions.

This bounded game model slows wind near the surface, projects flow onto a smoothed terrain slope and models shelter and fluctuations downwind of terrain. Lee fluctuations are idealized superimposed waves. It is not CFD or a real wind prediction. Version 0.10.0 adds a separate [thermal and valley-wind model](thermals.md) that can be combined with this field.

In one local Monte Baldo windward sample, E was held for 3.1 seconds after 9 seconds. At 55 seconds the flight was 15.5 m above its starting MSL altitude and 381.9 m horizontally from its start, without contact. This is one input history, not a general soaring guarantee. The sample and output are recorded locally in `.gate-logs/ISSUE-0007/v9-soaring.ts` and `.gate-logs/ISSUE-0007/v9-soaring.log`.
