import { CAR, SIMULATION } from '../config.js';
import { buildArenaColliderGeometry, clamp, smoothstep01 } from '../arena/profile.js';

// Rapier interaction groups: high 16 bits = membership, low 16 bits = filter.
// Cars use a dedicated chassis collider (bowl only) and bumper collider
// (other cars only). That lets the bowl be completely non-bouncy while
// car-to-car bumpers stay springy and energetic.
const GROUP_BOWL = 0b0001;
const GROUP_CHASSIS = 0b0010;
const GROUP_BUMPER = 0b0100;

const groups = (membership, filter) => ((membership << 16) | filter) >>> 0;

const COLLISION_GROUPS = Object.freeze({
  BOWL: groups(GROUP_BOWL, GROUP_CHASSIS),
  CHASSIS: groups(GROUP_CHASSIS, GROUP_BOWL),
  BUMPER: groups(GROUP_BUMPER, GROUP_BUMPER),
});

export class PhysicsWorld {
  constructor(RAPIER) {
    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: SIMULATION.GRAVITY, z: 0 });
    this.world.timestep = SIMULATION.FIXED_DT;
    this.cars = new Map();
    this.bowlCollider = null;
    this.addBowl();
  }

  addBowl() {
    const { RAPIER, world } = this;
    const { vertices, indices } = buildArenaColliderGeometry(96);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.0)
      .setRestitution(0.0)
      .setCollisionGroups(COLLISION_GROUPS.BOWL);
    this.bowlCollider = world.createCollider(desc, body);
  }

  /**
   * Create the shared physics body for one bumper car.
   * The body's position is the centre of the car's spherical collider.
   */
  createCar(playerId) {
    const { RAPIER, world } = this;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 20, 0)
        .lockRotations()
        .setLinearDamping(0)
        .setCcdEnabled(true),
    );

    const chassis = world.createCollider(
      RAPIER.ColliderDesc.ball(CAR.radius)
        .setDensity(CAR.density)
        .setFriction(0.0)
        .setRestitution(0.0)
        .setCollisionGroups(COLLISION_GROUPS.CHASSIS),
      body,
    );

    // Rapier only detects / blocks car-to-car contact. The energetic bounce is
    // applied by resolveCarImpact() so restitution is exact and predictable
    // even when both cars are also resting on the bowl.
    const bumper = world.createCollider(
      RAPIER.ColliderDesc.ball(CAR.radius)
        .setDensity(0.001)
        .setFriction(0.0)
        .setRestitution(0.0)
        .setCollisionGroups(COLLISION_GROUPS.BUMPER),
      body,
    );

    const handle = { body, chassis, bumper };
    this.cars.set(playerId, handle);
    return handle;
  }

  /**
   * Equal-mass, frictionless bumper impact using the velocities captured just
   * before the physics step. Also pushes overlapping bumpers apart so the
   * one-step detection latency never looks like interpenetration.
   *
   * @returns {{approach:number, point:{x:number,y:number,z:number}}|null}
   */
  resolveCarImpact(vehicleA, vehicleB, restitution = CAR.bumperRestitution) {
    const pa = vehicleA.body.translation();
    const pb = vehicleB.body.translation();
    let nx = pb.x - pa.x;
    let ny = pb.y - pa.y;
    let nz = pb.z - pa.z;
    const dist = Math.hypot(nx, ny, nz);
    if (dist < 1e-5) return null;
    nx /= dist;
    ny /= dist;
    nz /= dist;

    const vRelX = vehicleA.prevVel.x - vehicleB.prevVel.x;
    const vRelY = vehicleA.prevVel.y - vehicleB.prevVel.y;
    const vRelZ = vehicleA.prevVel.z - vehicleB.prevVel.z;
    // n points from A to B, so a positive value means the bumpers are closing.
    const approach = vRelX * nx + vRelY * ny + vRelZ * nz;
    if (approach <= 0.01) return null;

    const bonus = CAR.bumpBonus * smoothstep01(clamp(approach / CAR.bumpBonusFullSpeed, 0, 1));
    const impulse = ((1 + restitution) * approach) / 2 + bonus;
    vehicleA.body.setLinvel(
      {
        x: vehicleA.prevVel.x - impulse * nx,
        y: vehicleA.prevVel.y - impulse * ny,
        z: vehicleA.prevVel.z - impulse * nz,
      },
      true,
    );
    vehicleB.body.setLinvel(
      {
        x: vehicleB.prevVel.x + impulse * nx,
        y: vehicleB.prevVel.y + impulse * ny,
        z: vehicleB.prevVel.z + impulse * nz,
      },
      true,
    );

    const minDist = CAR.radius * 2;
    if (dist < minDist) {
      const push = (minDist - dist) * 0.5;
      const ax = pa.x - nx * push;
      const ay = pa.y - ny * push;
      const az = pa.z - nz * push;
      const bx = pb.x + nx * push;
      const by = pb.y + ny * push;
      const bz = pb.z + nz * push;
      vehicleA.body.setTranslation({ x: ax, y: ay, z: az }, true);
      vehicleB.body.setTranslation({ x: bx, y: by, z: bz }, true);
    }

    return {
      approach,
      point: {
        x: pa.x + nx * dist * 0.5,
        y: pa.y + ny * dist * 0.5 + 0.25,
        z: pa.z + nz * dist * 0.5,
      },
    };
  }

  /**
   * Advance the simulation by one fixed step and return every pair of cars
   * whose bumpers are touching (or just barely touching this step).
   *
   * Contact is detected from centre distance rather than one-shot collision
   * events: a pair that rests bumper-to-bumper keeps reporting contact, so
   * slowly pushing into a rival still produces a bounce instead of a dead
   * shove. resolveCarImpact() ignores pairs that are already separating.
   */
  step() {
    this.world.step();

    const collisions = [];
    const ids = [...this.cars.keys()];
    const maxDist = CAR.radius * 2 + 0.14;
    const maxDistSq = maxDist * maxDist;
    for (let i = 0; i < ids.length; i++) {
      const pa = this.cars.get(ids[i]).body.translation();
      for (let j = i + 1; j < ids.length; j++) {
        const pb = this.cars.get(ids[j]).body.translation();
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dz = pb.z - pa.z;
        if (dx * dx + dy * dy + dz * dz <= maxDistSq) {
          collisions.push({ a: ids[i], b: ids[j] });
        }
      }
    }
    return collisions;
  }
}
