# Ground launch

Version 0.8.0 adds wind, gusts and reverse inflation to the simplified ground launch at the existing air-start location with a fixed launch axis. The separate air start and landing practice remain available. This is a game model, not flight training. ISSUE-0006 and the wind part of ISSUE-0007 are partially implemented. Wing classes, rescue, further weather and human acceptance remain open. Later thermal and valley-wind work is described in [thermals](thermals.md).

In the game at 1×, choose forward or reverse and set wind speed from 0 to 5 m/s, direction from −180° to 180° relative to the launch heading and gust strength from +0 to +3 m/s. In forward launch W raises the wing while walking and ↑ adds a run. In reverse W raises the wing in place, ↓ steps back and ↑ moves towards the wing. Release W before turning to stay in place. Holding W after the turn makes you walk, which can be enough to lift off in strong headwinds. Tap X once to turn the harness around over about one second, then hold ↑ to run. Side steps with ← / → and weight shift with Q / E follow the pilot. A / D stay with the left and right brake lines, which cross in reverse. R restarts with the same seed. The gust field varies with position and time, so moving through it can change what is experienced.

Model `lago/7` uses profile version 5. Airflow and riser input affect filling, and filling, alignment, brakes and airflow affect support. Terrain supports the pilot until the modelled lift and clearance conditions permit takeoff. Pilot and wing velocities carry into flight. Flight time begins at takeoff. The model uses simplified forces and geometry, not measured fabric or individual line dynamics.

While the lines are slack and the wing is laid out, a sidestep translates the fabric with the pilot. The model omits independent sliding and friction of loose fabric. Stepping under the wing changes its relative position once airflow loads the rising canopy.

## Local evidence

For 0.8.0 on Node 24.24.0, `npm ci`, Prettier on the changed files, typecheck, lint, all 64 Vitest tests, areas, the Python 3.12 import test, benchmark, browser exercise, web build and `dist:win` passed. The benchmark replays matched over 63822 and 64554 ticks. In a German browser spot check, the gusty preset and R repeated 4.9 m/s, 6° from the right and 38% lift at tick 480. Takeoff after X and ↑ was observed. The unsigned portable Windows x64 EXE had SHA-256 `e5b1ad1835f6a81595661ee60c187b1dfcc542915a31d13c6c5902a8f9b63aad`. On the developer machine, with the harness connection timeout extended to 120 seconds, the exercise used an initially empty profile and ran again after moving the EXE. No matching network events or proxy connections were recorded, and web and desktop traces were byte-identical. An independent offline first start on clean Windows remains open.

The following evidence is from 0.7.0.

A targeted local run passed 36 tests in five files. The launch tests cover ground support, abort and raising again, lateral correction, counterexamples and the transition to flight. The local web exercise passed.

In a separate captured game run, W was held from tick 0 and ↑ added at tick 480. The 120 Hz captures show the laid-out wing at tick 0, raising at 120, overhead at 480, running at 560 and flight at 840. Takeoff occurred at tick 605. Pilot height minus wing height was −6.49 m at both tick 480 and tick 840. At tick 840 the pilot was 3.91 m above ground. Recorded half-wing filling rose from 0 to about 0.80 at tick 120 and nearly 1 at tick 480. Normalized tension rose from 0 to about 0.15 at tick 480 and 0.61 at tick 560. These values describe this simulated run, not real measurements.

The external, cockpit and lookup captures show the wing moving from the ground to overhead and then into flight. Compared with the local third-person and first-person design reference images, the wing and lines are recognisable but the pilot, terrain and fabric are visibly simplified. The references depict flight rather than launch and cannot validate ground dynamics.

A separate headless timed keyboard benchmark exchanged W for ↑ at 4 s and reached flight at tick 604. It landed after 527.84 s of simulation time, 1.17 m from the target centre. Replay of 63822 recorded control ticks matched contacts and final state. This input history differs from the captured run.
