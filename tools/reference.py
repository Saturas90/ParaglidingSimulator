"""Optional development comparison. Run with uv run --python 3.12 --with pfh.glidersim==2022.3.0a0 --with 'numpy<2' --with scipy==1.13.1 tools/reference.py"""
from importlib.metadata import version
import numpy as np
import pfh.glidersim as g

print(version("pfh.glidersim"))
wing = g.extras.wings.niviuk_hook3(size=25, num_control_points=21, verbose=False)
payload = g.paraglider_harness.Spherical(mass=85, z_riser=0.5, S=0.55, CD=0.4, kappa_w=0.15)
system = g.paraglider.ParagliderSystemDynamics6a(wing, payload)
for l, r in [(0, 0), (0.4, 0.4), (0, 0.35)]:
    def ramp(x):
        return lambda t: x * min(1., max(0., t - 1))
    model = g.simulator.ParagliderStateDynamics6a(
        system, delta_bl=ramp(l), delta_br=ramp(r), rho_air=1.225
    )
    times, states = g.simulator.simulate(model, model.starting_equilibrium(), 30, 0.1)
    assert times[-1] >= 29.99
    v = states["v_RM2e"][times >= 25]
    speed = np.linalg.norm(v[:, :2], axis=1).mean()
    sink = v[:, 2].mean()
    track = np.unwrap(np.arctan2(v[:, 1], v[:, 0]))
    print("RESULT", l, r, speed, sink, speed/sink, np.degrees(np.diff(track)).mean()/0.1)

