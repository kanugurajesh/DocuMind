import gsap from "gsap";
import {
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Matrix4,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";
import { PAGES, printPages } from "@/lib/paper-text";

// Pages of the sample documents, adrift, with a highlighter going over them.
// Near ones can be read. They come from a pile, make way for the pointer, turn
// over now and then, and drop to the desk as the reader scrolls on.

export interface PaperSceneOptions {
  near: Array<[x: number, y: number, z: number, size: number]>;
  far: number; // pages lost in the distance
  // Where text lies over the scene, and the pages must stay faint: how far a
  // point (-1 to 1) is past the line ax + by + c = 0
  calm?: [a: number, b: number, c: number];
  still: boolean; // for people who ask for less motion
}

export interface PaperScene {
  dropTo: (progress: number) => void;
  dispose: () => void;
}

const DISTANCE = 14; // from the camera to the middle of the scene
const TURN = 1.3; // seconds a page takes to turn over
const SHOWN = 11; // seconds between two turns of a page

const vertexShader = /* glsl */ `
  attribute vec3 aMarker;
  attribute float aPage;
  attribute float aPhase;
  attribute float aCurl;
  attribute float aSweep;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vMarker;
  varying float vPage;
  varying float vSweep;
  varying float vDepth;
  varying vec3 vPlace;

  // Rolls the sheet around an axis of its own, then lets the air ripple it
  vec3 bend(vec3 p) {
    float angle = aPhase * 6.28;
    vec2 across = normalize(vec2(cos(angle), 1.2 + 0.4 * sin(angle)));
    float along = dot(p.xy, across);
    float curl = aCurl * (1.0 + 0.3 * sin(uTime * 0.7 + angle));
    curl = abs(curl) < 0.02 ? 0.02 : curl;
    p.xy += across * (sin(curl * along) / curl - along);
    p.z += (1.0 - cos(curl * along)) / curl;
    p.z += 0.016 * sin(along * 5.0 + uTime * 1.6 + angle * 3.0);
    return p;
  }

  void main() {
    vec3 here = bend(position);
    vec3 right = bend(position + vec3(0.02, 0.0, 0.0)) - here;
    vec3 up = bend(position + vec3(0.0, 0.02, 0.0)) - here;
    vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(here, 1.0);
    vNormal = mat3(viewMatrix) * mat3(modelMatrix) * mat3(instanceMatrix)
      * cross(right, up);
    vUv = uv;
    vMarker = aMarker;
    vPage = aPage;
    vSweep = aSweep;
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
    vPlace = vec3(gl_Position.xy, gl_Position.w);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uPrint;
  uniform sampler2D uGrain;
  uniform vec3 uInk;
  uniform vec3 uAir;
  uniform vec2 uHaze;
  uniform vec3 uCalm;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vMarker;
  varying float vPage;
  varying float vSweep;
  varying float vDepth;
  varying vec3 vPlace;

  void main() {
    vec2 cell = vec2(mod(vPage, 2.0), 1.0 - floor(vPage / 2.0 + 0.01));
    vec3 print = texture2D(uPrint, (cell + vUv) * 0.5).rgb;

    // What is printed shows through a little on the back
    float side = gl_FrontFacing ? 1.0 : 0.1;
    float swept = step(print.g / max(print.b, 0.01), vSweep);
    float marked = smoothstep(0.35, 0.65, print.b) * swept * step(0.001, vSweep);
    vec3 color = mix(vec3(1.0), vMarker, marked * (gl_FrontFacing ? 1.0 : 0.4));
    color = mix(color, uInk, print.r * side * 0.92);

    vec3 grain = texture2D(uGrain, vUv * vec2(1.0, 1.414) * 1.6).rgb - 0.5;
    vec3 normal = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    normal = normalize(normal + vec3(grain.xy, 0.0) * 0.22);
    float light = dot(normal, normalize(vec3(-0.45, 0.75, 0.75)));
    vec3 shade = mix(vec3(0.60, 0.67, 0.86), vec3(1.0), smoothstep(-0.35, 0.8, light));
    color *= shade;

    // A cut edge, so that white on white still reads as two sheets
    vec2 rim = min(vUv, 1.0 - vUv) / fwidth(vUv);
    color *= mix(0.80, 1.0, smoothstep(0.0, 1.6, min(rim.x, rim.y)));

    float haze = smoothstep(uHaze.x, uHaze.y, vDepth);
    float past = dot(uCalm, vec3(vPlace.xy / vPlace.z, 1.0));
    haze = max(haze, 0.86 * smoothstep(0.0, 0.3, past));
    color = mix(color, uAir, haze);
    gl_FragColor = vec4(color, 1.0);
  }
`;

interface Sheet {
  home: Vector3; // in halves of the view for near pages
  size: number;
  tilt: Euler;
  near: boolean;
  delay: number;
  random: number;
  push: Vector3;
  turned: number;
}

// The same scene on every visit
function randomizer(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

export async function createPaperScene(
  container: HTMLElement,
  { near, far, calm, still }: PaperSceneOptions,
): Promise<PaperScene> {
  const css = getComputedStyle(container);
  const value = (name: string) => css.getPropertyValue(name).trim();
  // Colours go to the screen as they are written in CSS
  const color = (css: string) => new Color().setStyle(css, "");

  const [print, grain] = await Promise.all([
    printPages({
      heading: value("--font-ui"),
      body: value("--font-document"),
    }),
    new TextureLoader().loadAsync("/textures/paper-grain.webp"),
  ]);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%";

  const printed = new CanvasTexture(print);
  printed.minFilter = LinearMipmapLinearFilter;
  printed.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  grain.wrapS = RepeatWrapping;
  grain.wrapT = RepeatWrapping;

  const count = near.length + far;
  const random = randomizer(20251);
  const sheets: Sheet[] = Array.from({ length: count }, (_, index) => {
    const isNear = index < near.length;
    const [x, y, z, size] = near[index] ?? [];
    const angle = random() * Math.PI * 2;
    return {
      near: isNear,
      home: isNear
        ? new Vector3(x, y, z)
        : new Vector3(
            Math.cos(angle) * (3 + random() * 12),
            (random() - 0.5) * 15,
            -4 - random() * 17,
          ),
      size: isNear ? size : 1.5 + random() * 0.9,
      tilt: isNear
        ? new Euler(
            (random() - 0.5) * 0.5,
            (random() - 0.5) * 0.7,
            (random() - 0.5) * 0.5,
          )
        : new Euler(random() * 6, random() * 6, random() * 6),
      delay: isNear ? 0.25 + index * 0.09 : random() * 0.5,
      random: random(),
      push: new Vector3(),
      turned: 0,
    };
  });

  const geometry = new PlaneGeometry(1, 1.414, 14, 20);
  const markers = [1, 2, 3, 4, 5].map((n) =>
    color(value(`--color-marker-${n}`)),
  );
  const attribute = (size: number, of: (index: number) => number[]) =>
    new InstancedBufferAttribute(
      new Float32Array(sheets.flatMap((_, index) => of(index))),
      size,
    );
  geometry.setAttribute(
    "aMarker",
    attribute(3, (index) => markers[index % markers.length].toArray()),
  );
  geometry.setAttribute(
    "aPhase",
    attribute(1, (index) => [sheets[index].random]),
  );
  geometry.setAttribute(
    "aCurl",
    attribute(1, (index) => {
      const { near, random } = sheets[index];
      return [(near ? 0.45 : 1.3) * (random > 0.5 ? 1 : -1) * (0.5 + random)];
    }),
  );
  const pages = attribute(1, (index) => [index % PAGES]);
  const sweeps = attribute(1, () => [still ? 1 : 0]);
  sweeps.setUsage(DynamicDrawUsage);
  geometry.setAttribute("aPage", pages);
  geometry.setAttribute("aSweep", sweeps);

  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPrint: { value: printed },
      uGrain: { value: grain },
      uInk: { value: color(value("--color-foreground")) },
      uAir: { value: color(css.backgroundColor) },
      uHaze: { value: [DISTANCE - 1, DISTANCE + 13] },
      uCalm: { value: calm ?? [0, 0, -1] },
    },
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const camera = new PerspectiveCamera(35, 1, 0.1, 60);
  camera.position.z = DISTANCE;

  // Changed by GSAP, read on every frame
  const state = { open: still ? 1 : 0, drop: 0, x: 0, y: 0 };
  const pointer = new Vector3(99, 99, 0);
  const half = { width: 1, height: 1 };

  const place = {
    at: new Vector3(),
    turn: new Quaternion(),
    extra: new Quaternion(),
    euler: new Euler(),
    size: new Vector3(),
    matrix: new Matrix4(),
    away: new Vector3(),
  };

  const draw = (time: number, seconds: number) => {
    material.uniforms.uTime.value = time;
    camera.position.x = state.x * 0.55;
    camera.position.y = state.y * 0.35;
    camera.lookAt(0, 0, 0);

    sheets.forEach((sheet, index) => {
      const { home, tilt, random, push } = sheet;
      const { at, turn, extra, euler, size, matrix, away } = place;

      if (sheet.near) {
        at.set(home.x * half.width, home.y * half.height, home.z);
      } else {
        // Far pages circle slowly
        const angle = time * 0.025;
        at.set(
          home.x * Math.cos(angle) - home.z * 0.35 * Math.sin(angle),
          home.y,
          home.z + home.x * 0.35 * Math.sin(angle),
        );
      }
      at.y += Math.sin(time * 0.5 + random * 20) * 0.16;
      at.x += Math.cos(time * 0.37 + random * 30) * 0.1;

      euler.set(
        tilt.x + Math.sin(time * 0.43 + random * 9) * 0.09,
        tilt.y + Math.cos(time * 0.36 + random * 7) * 0.13,
        tilt.z + Math.sin(time * 0.29 + random * 5) * 0.05,
      );
      turn.setFromEuler(euler);

      // Near pages: mark, wait, turn over to the next page, mark again
      if (sheet.near && !still) {
        const clock = time - 1.5 - index * (SHOWN / near.length);
        const round = Math.floor(clock / SHOWN);
        const since = clock - round * SHOWN;
        const turning = round > 0 ? gsap.utils.clamp(0, 1, since / TURN) : 1;
        if (round > sheet.turned && turning > 0.5) {
          sheet.turned = round;
          pages.setX(index, (index + round) % PAGES);
          pages.needsUpdate = true;
        }
        const swept = gsap.utils.clamp(0, 1, (since - TURN) / 1.7);
        const stays = round > 0 && turning < 0.5; // still the old marks
        sweeps.setX(index, clock < 0 ? 0 : stays ? 1 : swept);
        if (turning < 1) {
          extra.setFromEuler(
            euler.set(
              0,
              gsap.parseEase("power2.inOut")(turning) * Math.PI * 2,
              0,
            ),
          );
          turn.multiply(extra);
        }
      }

      // Make way for the pointer
      if (sheet.near && !still) {
        away.copy(at).add(push).sub(pointer).setZ(0);
        const distance = Math.max(away.length(), 0.001);
        const force = Math.max(0, 1 - distance / 3.2) * 0.75;
        away.multiplyScalar(force / distance).setZ(force * 0.5);
        push.lerp(away, 1 - Math.exp(-seconds * 4));
        at.add(push);
      }

      // Out of the pile
      const opened = gsap.utils.clamp(0, 1, state.open * 1.6 - sheet.delay);
      if (opened < 1) {
        const out = 1 - (1 - opened) ** 3;
        away.set(half.width * 0.3, -half.height * 1.5 + index * 0.02, 0);
        at.lerpVectors(away, at, out);
        extra.setFromEuler(euler.set(-1.35, 0, random * 0.5 - 0.25));
        turn.slerpQuaternions(extra, turn, out);
      }

      // Down to the desk
      if (state.drop > 0) {
        const fall = Math.max(0, state.drop * (1.15 + random * 0.6) - 0.1);
        at.y -= fall * fall * half.height * 2.6;
        at.z += fall * 1.6;
        extra.setFromEuler(
          euler.set(
            -fall * 1.1,
            (random - 0.5) * fall * 2,
            (random - 0.5) * fall,
          ),
        );
        turn.premultiply(extra);
      }

      size.setScalar(sheet.size);
      mesh.setMatrixAt(index, matrix.compose(at, turn, size));
    });

    mesh.instanceMatrix.needsUpdate = true;
    sweeps.needsUpdate = true;
    renderer.render(scene, camera);
  };

  const resize = () => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    half.height = Math.tan((camera.fov * Math.PI) / 360) * DISTANCE;
    half.width = half.height * camera.aspect;
    if (still) draw(4, 0);
  };

  // Only while it can be seen
  let visible = false;
  let last = 0;
  let time = 0;
  const tick = () => {
    if (!visible || document.hidden) return;
    const now = performance.now() / 1000;
    const seconds = Math.min(now - last, 0.05);
    last = now;
    time += seconds;
    draw(time, seconds);
  };

  const follow = gsap.quickTo(state, "x", { duration: 1.2, ease: "power3" });
  const rise = gsap.quickTo(state, "y", { duration: 1.2, ease: "power3" });
  const handlePointer = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const box = container.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 2 - 1;
    const y = 1 - ((event.clientY - box.top) / box.height) * 2;
    follow(gsap.utils.clamp(-1, 1, x));
    rise(gsap.utils.clamp(-1, 1, y));
    pointer.set(x * half.width, y * half.height, 0);
  };

  container.append(canvas);
  const sizes = new ResizeObserver(resize);
  sizes.observe(container);
  const views = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  views.observe(container);
  resize();

  let opening: gsap.core.Tween | undefined;
  if (!still) {
    gsap.ticker.add(tick);
    window.addEventListener("pointermove", handlePointer, { passive: true });
    opening = gsap.to(state, { open: 1, duration: 2.4, ease: "power1.inOut" });
  }

  return {
    dropTo: (progress) => {
      state.drop = progress;
    },
    dispose: () => {
      gsap.ticker.remove(tick);
      window.removeEventListener("pointermove", handlePointer);
      opening?.kill();
      gsap.killTweensOf(state);
      sizes.disconnect();
      views.disconnect();
      geometry.dispose();
      material.dispose();
      printed.dispose();
      grain.dispose();
      mesh.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
