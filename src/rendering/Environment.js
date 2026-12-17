import * as THREE from 'three';
import { ARENA } from '../arena/profile.js';

function createSkyDome() {
  const geometry = new THREE.SphereGeometry(190, 24, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color('#160a48') },
      uMid: { value: new THREE.Color('#9b2bff') },
      uHorizon: { value: new THREE.Color('#ff6a5c') },
      uBottom: { value: new THREE.Color('#12072f') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDirection;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uBottom;
      void main() {
        float h = normalize(vDirection).y;
        vec3 col = mix(uBottom, uHorizon, smoothstep(-0.04, 0.04, h));
        col = mix(col, uMid, smoothstep(0.03, 0.2, h));
        col = mix(col, uTop, smoothstep(0.2, 0.62, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

function createStars() {
  const count = 420;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [new THREE.Color('#fff6dc'), new THREE.Color('#8fe6ff'), new THREE.Color('#ffd23f')];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const y = 0.02 + rand() * 0.95;
    const rad = Math.sqrt(1 - y * y);
    const r = 172;
    positions[i * 3] = Math.cos(theta) * rad * r;
    positions[i * 3 + 1] = y * r;
    positions[i * 3 + 2] = Math.sin(theta) * rad * r;
    const c = palette[Math.floor(rand() * palette.length)];
    const brightness = 0.55 + rand() * 0.45;
    colors[i * 3] = c.r * brightness;
    colors[i * 3 + 1] = c.g * brightness;
    colors[i * 3 + 2] = c.b * brightness;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 2.4,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -9;
  return points;
}

function createSunTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createLinearGradient(0, 20, 0, 236);
  gradient.addColorStop(0, '#ffe45c');
  gradient.addColorStop(0.45, '#ff9a33');
  gradient.addColorStop(1, '#ff3d8a');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.fill();

  // Retro horizontal cut-outs in the lower half.
  ctx.globalCompositeOperation = 'destination-out';
  const stripeHeights = [5, 8, 12, 16, 21];
  let y = 140;
  for (const h of stripeHeights) {
    ctx.fillRect(0, y, 256, h);
    y += h + 15;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSun() {
  const material = new THREE.MeshBasicMaterial({
    map: createSunTexture(),
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(32, 32), material);
  mesh.position.set(32, 7, -126);
  mesh.renderOrder = -8;
  return mesh;
}

function createFloor() {
  const group = new THREE.Group();

  const planeMat = new THREE.MeshBasicMaterial({ color: '#130735', fog: true });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), planeMat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = ARENA.GRID_Y - 0.04;
  group.add(plane);

  const grid = new THREE.GridHelper(360, 90, new THREE.Color('#8b6aff'), new THREE.Color('#4536d6'));
  grid.position.y = ARENA.GRID_Y;
  grid.material.transparent = true;
  grid.material.opacity = 0.44;
  grid.material.depthWrite = false;
  grid.material.toneMapped = false;
  group.add(grid);

  // Soft pool of light underneath the floating bowl.
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const g = glowCanvas.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 142, 66, 0.5)');
  grad.addColorStop(0.35, 'rgba(140, 74, 255, 0.32)');
  grad.addColorStop(1, 'rgba(30, 12, 90, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glowCanvas);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(86, 86),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = ARENA.GRID_Y + 0.03;
  group.add(glow);

  return group;
}

function createFloatingProps() {
  const group = new THREE.Group();
  const props = [];

  const add = (geometry, color, position, rotation, spin, scale = 1) => {
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.6,
      metalness: 0.08,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.scale.setScalar(scale);
    mesh.castShadow = false;
    group.add(mesh);
    props.push({ mesh, spin, baseY: position[1], phase: Math.random() * Math.PI * 2 });
  };

  add(new THREE.TorusGeometry(4.2, 1.4, 5, 12), '#ff7a24', [-40, -5.5, -16], [1.05, 0.3, 0.3], [0.08, 0.16, 0.05]);
  add(new THREE.OctahedronGeometry(4.2, 0), '#27d7ff', [38, -0.5, -36], [0.2, 0.5, 0.1], [0, -0.15, 0.06]);
  add(new THREE.TetrahedronGeometry(4.0, 0), '#ffd23f', [-31, 5.5, -46], [0.3, 0.2, 0.5], [0.12, 0.18, 0]);
  add(new THREE.IcosahedronGeometry(2.7, 0), '#8dff36', [26, -8.5, -14], [0.4, 0.4, 0.2], [0.1, 0.22, 0.08]);
  add(new THREE.TorusGeometry(3.0, 1.0, 5, 10), '#7c45ff', [46, -7.5, -54], [0.7, 0.2, 0.9], [-0.06, 0.13, 0.08]);
  add(new THREE.OctahedronGeometry(2.8, 0), '#ff5aa8', [-48, -9.5, -50], [0.1, 0.4, 0.3], [0.09, -0.18, 0.05]);
  add(new THREE.TetrahedronGeometry(2.6, 0), '#1f8cff', [34, 4.0, -68], [0.4, 0.7, 0.1], [0.14, 0.1, 0.05]);
  add(new THREE.TorusGeometry(2.4, 0.8, 5, 10), '#ffd23f', [-26, -9.5, 6], [1.2, 0.4, 0.6], [0.06, 0.12, 0.1]);

  return { group, props };
}

/** Sky, stars, retro sun, neon floor grid and distant low-poly floating props. */
export function createEnvironment() {
  const group = new THREE.Group();
  group.name = 'Environment';

  group.add(createSkyDome());
  group.add(createStars());
  group.add(createSun());
  group.add(createFloor());

  const props = createFloatingProps();
  group.add(props.group);

  let time = 0;
  const update = (dt) => {
    time += dt;
    for (const p of props.props) {
      p.mesh.rotation.x += p.spin[0] * dt;
      p.mesh.rotation.y += p.spin[1] * dt;
      p.mesh.rotation.z += p.spin[2] * dt;
      p.mesh.position.y = p.baseY + Math.sin(time * 0.45 + p.phase) * 0.6;
    }
  };

  return { group, update };
}
