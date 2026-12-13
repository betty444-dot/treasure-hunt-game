import * as THREE from 'three';

// First-person controls: drag or arrow keys to look, wheel or pinch to zoom, WASD or tap to walk.

const EYE_HEIGHT = 1.55;
const WALK_SPEED = 1.6; // m/s
const DAMPING = 9;
const FOV_MIN = 35;
const MIN_HORIZONTAL_FOV = 70; // degrees visible left-to-right, even on a tall phone screen

// 65° vertical is enough on landscape; portrait screens need more to keep MIN_HORIZONTAL_FOV.
export function fovForAspect(aspect) {
  const needed = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HORIZONTAL_FOV / 2)) / aspect));
  return THREE.MathUtils.clamp(Math.max(65, needed), 65, 100);
}
const TAP_SLOP_PX = 6;
const PLAYER_RADIUS = 0.25;

// obstacles: circles { x, z, r } or boxes { minX, maxX, minZ, maxZ }.
export function createControls(camera, canvas, { bounds, obstacles = [], onTap }) {
  camera.rotation.order = 'YXZ';
  let fovMax = fovForAspect(camera.aspect) + 10;

  const state = {
    yaw: 0, pitch: 0, fov: camera.fov,
    yawTarget: 0, pitchTarget: -0.05, fovTarget: camera.fov,
    position: new THREE.Vector2(camera.position.x, camera.position.z), // x, z
    walkTarget: null,
    dragging: false,
    enabled: true, // false before Start and during room changes
  };
  const keys = new Set();
  const pointers = new Map();
  let drag = null;
  let pinch = null;
  let time = 0;

  const radPerPx = () => THREE.MathUtils.degToRad(camera.fov) / window.innerHeight;
  const pinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (!state.enabled) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, yaw: state.yawTarget, pitch: state.pitchTarget, moved: false };
    } else if (pointers.size === 2) {
      drag = null;
      pinch = { distance: pinchDistance(), fov: state.fovTarget };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      state.fovTarget = THREE.MathUtils.clamp(pinch.fov * (pinch.distance / pinchDistance()), FOV_MIN, fovMax);
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > TAP_SLOP_PX) drag.moved = true;
      // The picture follows your finger: dragging right turns you left.
      state.yawTarget = drag.yaw + dx * radPerPx();
      state.pitchTarget = THREE.MathUtils.clamp(drag.pitch + dy * radPerPx(), -1.2, 1.2);
    }
    state.dragging = !!(drag && drag.moved);
  });

  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (e.type === 'pointerup' && drag && !drag.moved && !pinch) onTap(e.clientX, e.clientY);
    if (pointers.size < 2) pinch = null;
    drag = null;
    state.dragging = false;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.fovTarget = THREE.MathUtils.clamp(state.fovTarget + e.deltaY * 0.03, FOV_MIN, fovMax);
  }, { passive: false });

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  window.addEventListener('keydown', (e) => {
    if (!MOVE_KEYS.includes(e.code) || !state.enabled) return;
    keys.add(e.code);
    state.walkTarget = null;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function collide(p) {
    p.x = THREE.MathUtils.clamp(p.x, bounds.minX + PLAYER_RADIUS, bounds.maxX - PLAYER_RADIUS);
    p.y = THREE.MathUtils.clamp(p.y, bounds.minZ + PLAYER_RADIUS, bounds.maxZ - PLAYER_RADIUS);
    for (const o of obstacles) {
      if (o.r !== undefined) {
        const dx = p.x - o.x, dz = p.y - o.z;
        const min = o.r + PLAYER_RADIUS;
        const d = Math.hypot(dx, dz);
        if (d < min && d > 1e-6) {
          p.x = o.x + (dx / d) * min;
          p.y = o.z + (dz / d) * min;
        }
      } else {
        const cx = THREE.MathUtils.clamp(p.x, o.minX, o.maxX);
        const cz = THREE.MathUtils.clamp(p.y, o.minZ, o.maxZ);
        const dx = p.x - cx, dz = p.y - cz;
        const d = Math.hypot(dx, dz);
        if (d > 1e-6 && d < PLAYER_RADIUS) {
          p.x = cx + (dx / d) * PLAYER_RADIUS;
          p.y = cz + (dz / d) * PLAYER_RADIUS;
        } else if (d <= 1e-6) {
          // center inside the box: leave through the nearest side
          const exits = [
            [o.minX - PLAYER_RADIUS - p.x, 0], [o.maxX + PLAYER_RADIUS - p.x, 0],
            [0, o.minZ - PLAYER_RADIUS - p.y], [0, o.maxZ + PLAYER_RADIUS - p.y],
          ].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
          p.x += exits[0][0];
          p.y += exits[0][1];
        }
      }
    }
  }

  const move = new THREE.Vector2();
  function update(dt) {
    time += dt;
    const ease = 1 - Math.exp(-DAMPING * dt);

    if (!state.enabled) { keys.clear(); state.walkTarget = null; }

    if (keys.has('ArrowLeft')) state.yawTarget += 1.6 * dt;
    if (keys.has('ArrowRight')) state.yawTarget -= 1.6 * dt;

    move.set(0, 0);
    const forward = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    if (forward || strafe) {
      const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
      move.set(-s * forward + c * strafe, -c * forward - s * strafe).normalize().multiplyScalar(WALK_SPEED * dt);
    } else if (state.walkTarget) {
      const to = state.walkTarget.clone().sub(state.position);
      const dist = to.length();
      if (dist < 0.05) state.walkTarget = null;
      else move.copy(to).multiplyScalar(Math.min(1, (WALK_SPEED * dt) / dist));
    }
    state.position.add(move);
    collide(state.position);

    state.yaw += (state.yawTarget - state.yaw) * ease;
    state.pitch += (state.pitchTarget - state.pitch) * ease;
    state.fov += (state.fovTarget - state.fov) * ease;
    if (Math.abs(camera.fov - state.fov) > 1e-3) {
      camera.fov = state.fov;
      camera.updateProjectionMatrix();
    }

    // Idle sway keeps a little parallax when standing still, so the view never looks like a still picture.
    const swayX = Math.sin(time * 0.45) * 0.012;
    const swayY = Math.sin(time * 0.9) * 0.006;
    camera.position.set(state.position.x + swayX * Math.cos(state.yaw), EYE_HEIGHT + swayY, state.position.y - swayX * Math.sin(state.yaw));
    camera.rotation.set(state.pitch, state.yaw, 0);
  }

  return {
    update,
    state,
    onResize() {
      fovMax = fovForAspect(camera.aspect) + 10;
      state.fovTarget = fovForAspect(camera.aspect);
    },
    walkTo(x, z) {
      state.walkTarget = new THREE.Vector2(x, z);
      collide(state.walkTarget);
    },
    setWorld(world) {
      bounds = world.bounds;
      obstacles = world.obstacles ?? [];
    },
    // No easing; clears any walk target.
    teleport(x, z, yaw = state.yaw, pitch = -0.05) {
      state.position.set(x, z);
      state.walkTarget = null;
      state.yaw = state.yawTarget = yaw;
      state.pitch = state.pitchTarget = pitch;
      collide(state.position);
    },
    lookAt(x, y, z) {
      const dx = x - state.position.x, dz = z - state.position.y;
      state.yaw = state.yawTarget = Math.atan2(-dx, -dz);
      state.pitch = state.pitchTarget = Math.atan2(y - EYE_HEIGHT, Math.hypot(dx, dz));
    },
  };
}
