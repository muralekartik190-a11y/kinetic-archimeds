// Phase 4: Physics Simulation Architecture
// Centralizes physics constants, object states, rotational integration,
// collision detection, water simulation, and level progression.

window.WorkshopPhysics = (() => {
  const CONFIG = {
    fixedDt: 1 / 120,
    maxFrameDt: 0.05,
    gravity: 9.81 * 48, // virtual px/s^2
    airDensity: 1.225,
    windTorqueCoeff: 3.1,
    waterDensity: 1.0,
    cisternCapacity: 1.0,
    maxOmega: 10.5,
  };

  const LEVELS = [
    {
      id: 1,
      name: "Level 1 · Apprentice Flow",
      goalText: "Fill Left Cistern to 78% & spin Pump A above 30 rpm",
      check(state) {
        const rpmA = Math.abs(state.pumps.a.vel) * 9.5;
        const p1 = Math.min(1, state.cisternLevelLeft / 0.78);
        const p2 = Math.min(1, rpmA / 30);
        return {
          done: state.cisternLevelLeft >= 0.78 && rpmA >= 30,
          progress: p1 * 0.55 + p2 * 0.45,
        };
      },
    },
    {
      id: 2,
      name: "Level 2 · Dual Equilibrium",
      goalText: "Keep both cisterns above 76% at the same time",
      check(state) {
        const p1 = Math.min(1, state.cisternLevelLeft / 0.76);
        const p2 = Math.min(1, state.cisternLevelRight / 0.76);
        return {
          done: state.cisternLevelLeft >= 0.76 && state.cisternLevelRight >= 0.76,
          progress: p1 * 0.5 + p2 * 0.5,
        };
      },
    },
    {
      id: 3,
      name: "Level 3 · Master of Momentum",
      goalText: "Reach 55 rpm on both cranks with full flow",
      check(state) {
        const rpmA = Math.abs(state.pumps.a.vel) * 9.5;
        const rpmB = Math.abs(state.pumps.b.vel) * 9.5;
        const p1 = Math.min(1, rpmA / 55);
        const p2 = Math.min(1, rpmB / 55);
        return {
          done: rpmA >= 55 && rpmB >= 55 && state.channelFlow > 0.75,
          progress: p1 * 0.45 + p2 * 0.45 + (state.channelFlow > 0.75 ? 0.1 : state.channelFlow * 0.1),
        };
      },
    },
  ];

  /**
   * Rigid-body rotational integration:
   * alpha = torque / inertia
   * omega = clamp(omega + alpha * dt, -maxOmega, maxOmega) * damping^dt
   * theta = theta + omega * dt
   */
  function integrateRotor(body, netTorque, dt) {
    const inertia = body.inertia || 1.0;
    const damping = body.damping || 0.86;
    const maxW = body.maxOmega || CONFIG.maxOmega;

    body.alpha = netTorque / inertia;
    body.vel += body.alpha * dt;
    body.vel *= Math.pow(damping, dt);
    body.vel = Math.max(-maxW, Math.min(maxW, body.vel));
    body.angle += body.vel * dt;
    return body.vel;
  }

  /**
   * Simple circle-vs-rect collision helper for water droplets & props.
   */
  function circleIntersectsRect(cx, cy, r, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= r * r;
  }

  /**
   * Circle-vs-circle collision helper for waterwheel paddle impulses.
   */
  function circleIntersectsCircle(x1, y1, r1, x2, y2, r2) {
    const dx = x1 - x2;
    const dy = y1 - y2;
    const rr = r1 + r2;
    return dx * dx + dy * dy <= rr * rr;
  }

  return {
    CONFIG,
    LEVELS,
    integrateRotor,
    circleIntersectsRect,
    circleIntersectsCircle,
  };
})();
