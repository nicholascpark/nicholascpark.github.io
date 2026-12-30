/**
 * Three.js dodecahedron scene — silver wireframe with pentagon vertices
 * Fixed full-viewport canvas behind all content.
 * Mouse parallax + scroll-driven rotation.
 * Content-aware opacity: the solid dims evenly behind the text column.
 *
 * Entrance: a Penrose tiling and a dodecahedron share five-fold symmetry and the
 * golden ratio. Seen flat along a five-fold axis, the solid's 20 vertices form
 * two rings with radii in the ratio phi, and all 20 fall on vertices of the
 * tiling. The entrance starts from that coincidence, then lets the solid gain
 * depth and turn into its resting pose while the tiles fold away.
 */

(function () {
  function readSiteCapabilities() {
    if (window.getSiteCapabilities) return window.getSiteCapabilities();

    var width = window.innerWidth || document.documentElement.clientWidth || 0;
    var touch = window.matchMedia('(hover: none)').matches ||
      window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints || 0) > 0;
    var compact = width <= 820;
    var handset = width <= 640;
    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    return {
      width: width,
      touch: touch,
      compact: compact,
      handset: handset,
      reducedMotion: reducedMotion,
      mobileLite: touch || compact,
    };
  }

  // The scene is a few hundred line segments, so phones can afford clean lines too.
  function getScenePixelRatio() {
    return Math.min(window.devicePixelRatio || 1, 2);
  }

  var capabilities = readSiteCapabilities();
  var mobileLite = capabilities.mobileLite;
  var prefersReducedMotion = capabilities.reducedMotion;
  // Preserve text legibility for both animated and static backgrounds.
  var useContentMask = true;
  var baseRotationSpeed = mobileLite ? 0.00135 : 0.002;
  const DEFAULT_CONTAINED_SCALE = 0.78;
  var sceneScaleProfile = getSceneScaleProfile(capabilities);

  function getSceneScaleProfile(currentCapabilities) {
    if (!currentCapabilities.mobileLite) {
      return {
        contained: DEFAULT_CONTAINED_SCALE,
        settleBase: 0.9,
        breatheAmplitude: 0.115,
      };
    }

    var root = document.getElementById('root');
    var viewportWidth = Math.max(window.innerWidth || 1, 1);
    var rootWidth = root
      ? root.getBoundingClientRect().width
      : Math.min(viewportWidth - 32, 680);
    var widthRatio = THREE.MathUtils.clamp(rootWidth / viewportWidth, 0.72, 0.94);

    var contained = currentCapabilities.handset
      ? THREE.MathUtils.clamp(widthRatio * 0.7, 0.58, 0.66)
      : THREE.MathUtils.clamp(widthRatio * 0.86, 0.66, 0.75);

    var settleBase = currentCapabilities.handset
      ? THREE.MathUtils.clamp(contained + 0.04, 0.62, 0.7)
      : THREE.MathUtils.clamp(contained + 0.05, 0.72, 0.82);

    var breatheAmplitude = currentCapabilities.handset ? 0.04 : 0.065;
    var breatheRangeBoost = currentCapabilities.handset ? 0.018 : 0.014;

    return {
      contained: contained,
      // Keep the same maximum radius on mobile, but let the form contract more
      // between breaths so the breathing reads more clearly on small screens.
      settleBase: settleBase - breatheRangeBoost,
      breatheAmplitude: breatheAmplitude + breatheRangeBoost,
    };
  }

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 6;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);

  const canvas = renderer.domElement;
  canvas.id = 'scene-canvas';
  canvas.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;height:100lvh;z-index:0;pointer-events:none;';
  canvas.dataset.mode = mobileLite ? 'lite' : 'full';
  document.body.prepend(canvas);

  // The solid is framed by the small viewport (100svh), so it keeps its size when
  // a phone's address bar slides away. The canvas covers the large one (100lvh),
  // so its lines still run on to the edge of the screen.
  const smallViewport = document.createElement('div');
  smallViewport.style.cssText = 'position:fixed;top:0;height:100vh;height:100svh;visibility:hidden;pointer-events:none;';
  document.body.appendChild(smallViewport);

  let viewWidth = 0;
  let viewHeight = 0;
  let canvasHeight = 0;
  function fitToViewport() {
    const ratio = getScenePixelRatio();
    // Resizing wipes the canvas, so skip it when nothing changed.
    if (canvas.clientWidth === viewWidth && canvas.clientHeight === canvasHeight &&
        smallViewport.clientHeight === viewHeight && renderer.getPixelRatio() === ratio) return;
    viewWidth = canvas.clientWidth;
    viewHeight = smallViewport.clientHeight;
    canvasHeight = canvas.clientHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(viewWidth, canvasHeight, false);
    camera.aspect = viewWidth / viewHeight;
    camera.setViewOffset(viewWidth, viewHeight, 0, 0, viewWidth, canvasHeight);
  }
  fitToViewport();

  /* --- Shared look --- */
  const PHI = (1 + Math.sqrt(5)) / 2;
  const SOLID_RADIUS = 3.16;
  const CAMERA_DISTANCE = camera.position.z;
  const HALF_HEIGHT = CAMERA_DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

  function getThemeHex() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 0xc9a84c : 0x4a4640;
  }

  // The shaders write display values directly, so skip the linear conversion.
  function setThemeColor(color) {
    color.setHex(getThemeHex(), THREE.LinearSRGBColorSpace);
  }

  // One uniform object for every material: a theme change is a single write.
  const themeColor = { value: new THREE.Color() };
  setThemeColor(themeColor.value);

  function createMaterial(uniforms, vertexShader, fragmentShader) {
    return new THREE.ShaderMaterial({
      uniforms: Object.assign({ uColor: themeColor }, uniforms),
      vertexShader: vertexShader,
      fragmentShader: 'uniform vec3 uColor;\n' + fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  /* --- Dodecahedron group --- */
  const group = new THREE.Group();
  scene.add(group);

  const geo = new THREE.DodecahedronGeometry(SOLID_RADIUS, 0);

  const solidUniforms = {
    uOpacity: { value: 0.5 },
    uTrace: { value: 1 },       // 0..1, how much of the wireframe is drawn
    uDepth: { value: 1 },       // 0 = flat figure, 1 = far side recedes
    uRadius: { value: SOLID_RADIUS },
    uFace: { value: 0 },
    uGlint: { value: 0 },
  };

  // A wireframe with equal front and back lines is ambiguous: the eye flips it
  // inside out. Dimming the far side settles which way it faces.
  const DEPTH_CUE = `
    uniform float uDepth;
    uniform float uRadius;
    float depthCue(float viewZ) {
      float nearness = clamp((viewZ - modelViewMatrix[3].z) / uRadius, -1.0, 1.0);
      return mix(1.0, mix(0.42, 1.12, 0.5 + 0.5 * nearness), uDepth);
    }
  `;

  const uniqueVertices = [];
  const seen = new Set();
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(geo.attributes.position, i);
    const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueVertices.push(v);
    }
  }

  // Turning by atan(1/phi) about the vertical axis swings the resting pose's
  // near edge aside and brings one pentagonal face square to the viewer.
  const FACE_ON_TURN = Math.atan(1 / PHI);
  const faceOnRadii = uniqueVertices.map(function (v) {
    const turned = v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), FACE_ON_TURN);
    return Math.hypot(turned.x, turned.y);
  });
  const outerRingRadius = Math.max.apply(null, faceOnRadii);

  // Order in which the wireframe is traced: from the middle of each pentagon
  // side to its corners, along the spokes, then around the rim until the lines
  // meet. The value is continuous over the figure, so the pen never jumps.
  const vertexTrace = faceOnRadii.map(function (r) {
    return r < outerRingRadius * 0.8 ? 0.3 : 0.65;
  });

  const edgeLength = (SOLID_RADIUS * 4) / (Math.sqrt(3) * (1 + Math.sqrt(5)));
  const edgePositions = [];
  const edgeTrace = [];

  uniqueVertices.forEach(function (a, i) {
    uniqueVertices.forEach(function (b, j) {
      if (j <= i || Math.abs(a.distanceTo(b) - edgeLength) > 0.01) return;

      const ta = vertexTrace[i];
      const tb = vertexTrace[j];
      const tm = ta !== tb ? (ta + tb) / 2 : (ta < 0.5 ? 0 : 1);
      const m = a.clone().add(b).multiplyScalar(0.5);
      edgePositions.push(a.x, a.y, a.z, m.x, m.y, m.z, m.x, m.y, m.z, b.x, b.y, b.z);
      edgeTrace.push(ta, tm, tm, tb);
    });
  });

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  edgeGeo.setAttribute('aTrace', new THREE.Float32BufferAttribute(edgeTrace, 1));

  const wireframe = new THREE.LineSegments(edgeGeo, createMaterial(solidUniforms, `
    attribute float aTrace;
    varying float vTrace;
    varying float vCue;
    ${DEPTH_CUE}
    void main() {
      vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
      vTrace = aTrace;
      vCue = depthCue(viewPosition.z);
      gl_Position = projectionMatrix * viewPosition;
    }
  `, `
    uniform float uOpacity;
    uniform float uTrace;
    varying float vTrace;
    varying float vCue;
    void main() {
      float drawn = clamp((uTrace * 1.08 - vTrace) / 0.08, 0.0, 1.0);
      float alpha = min(uOpacity * vCue, 1.0) * drawn;
      gl_FragColor = vec4(uColor * alpha, alpha);
    }
  `));
  group.add(wireframe);

  // Faint fill. At this opacity a face adds one or two 8-bit steps, which would
  // round to a reddish tint, so the value is dithered to stay on hue.
  const faceMesh = new THREE.Mesh(geo, createMaterial(solidUniforms, `
    varying vec3 vNormal;
    void main() {
      vNormal = normalize(normalMatrix * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `, `
    uniform float uFace;
    uniform float uGlint;
    varying vec3 vNormal;
    void main() {
      float facing = max(dot(normalize(vNormal), normalize(vec3(-0.35, 0.45, 0.82))), 0.0);
      float alpha = uFace + uGlint * pow(facing, 6.0);
      float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      gl_FragColor = max(vec4(uColor * alpha, alpha) + (noise - 0.5) / 255.0, 0.0);
      gl_FragColor.a = max(gl_FragColor.a, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)));
    }
  `));
  group.add(faceMesh);

  // --- Pentagon vertices ---
  const pentRadius = 0.017;
  const pentShape = new THREE.Shape();
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const px = Math.cos(angle) * pentRadius;
    const py = Math.sin(angle) * pentRadius;
    if (i === 0) pentShape.moveTo(px, py);
    else pentShape.lineTo(px, py);
  }
  pentShape.closePath();

  const pentGeo = new THREE.ShapeGeometry(pentShape);
  pentGeo.setAttribute('aTrace', new THREE.InstancedBufferAttribute(new Float32Array(vertexTrace), 1));

  // Billboarded in the shader. Size falls off with the square root of distance:
  // full perspective would make the nearest marks read as blobs.
  const pentMesh = new THREE.InstancedMesh(pentGeo, createMaterial(solidUniforms, `
    attribute float aTrace;
    varying float vAlpha;
    uniform float uTrace;
    ${DEPTH_CUE}
    void main() {
      vec4 viewCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float drawn = clamp((uTrace * 1.08 - aTrace) / 0.08, 0.0, 1.0);
      vAlpha = drawn * min(depthCue(viewCenter.z), 1.0);
      viewCenter.xy += position.xy * length(modelViewMatrix[0].xyz) * drawn
        * sqrt(viewCenter.z / modelViewMatrix[3].z);
      gl_Position = projectionMatrix * viewCenter;
    }
  `, `
    varying float vAlpha;
    void main() {
      gl_FragColor = vec4(uColor * vAlpha, vAlpha);
    }
  `), uniqueVertices.length);
  pentMesh.frustumCulled = false;

  const instanceMatrix = new THREE.Matrix4();
  uniqueVertices.forEach(function (v, i) {
    pentMesh.setMatrixAt(i, instanceMatrix.makeTranslation(v.x, v.y, v.z));
  });
  group.add(pentMesh);

  /* --- Penrose tiling --- */
  // In a tiling grown from a unit decagon, vertices sit in all ten directions at
  // this radius and again at phi times it: exactly the solid's two rings.
  // The tiling is self-similar, so the match survives scaling the patch by phi
  // squared with two more subdivisions, which is enough to cover ultrawide screens.
  const TILING_RING = 2 * Math.pow(PHI, -3) * Math.cos(Math.PI / 10);
  var tiling = null;

  const tilingUniforms = {
    uReveal: { value: 0 },
    uRelease: { value: 0 },
  };

  const TILE_VERTEX = `
    attribute vec2 aCenter;
    attribute vec2 aFold;
    uniform float uReveal;
    uniform float uRelease;
    varying float vLine;
    varying float vSheen;

    float ease(float t) {
      t = clamp(t, 0.0, 1.0);
      return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    }

    void main() {
      // One wavefront leaves the centre, and each tile it reaches turns edge-on
      // about its own diagonal. A rhomb narrowed along its diagonal always stays
      // inside its original outline, so no tile can ever cross another.
      float turn = ease((uRelease * (FADE_RADIUS + WAVE_WIDTH) - length(aCenter)) / WAVE_WIDTH);
      vec2 offset = position.xy - aCenter;
      vec2 folded = position.xy - aFold * dot(offset, aFold) * (1.0 - cos(turn * 1.5707963));

      // Strongest around the solid, gone before the patch ends on any screen.
      float reach = length(position.xy);
      float vignette = 1.0 - smoothstep(2.4, FADE_RADIUS, reach);
      float arrive = ease((uReveal * 1.6 - reach / FADE_RADIUS) / 0.6);

      vLine = vignette * arrive * (1.0 - turn);
      vSheen = vignette * pow(sin(3.14159265 * turn), 2.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(folded, 0.0, 1.0);
    }
  `.replace(/WAVE_WIDTH/g, '1.9').replace(/FADE_RADIUS/g, '6.8');

  function createTiling() {
    const radius = outerRingRadius * sceneScaleProfile.contained * PHI / TILING_RING;
    const rhombs = generatePenroseTiling({ radius: radius, iterations: 6 });
    const lines = { position: [], center: [], fold: [] };
    const fills = { position: [], center: [], fold: [] };

    // Unit vector along whichever diagonal points more nearly outward.
    function foldDirection(rhomb) {
      const v = rhomb.vertices;
      const c = rhomb.center;
      const candidates = [[v[0], v[2]], [v[1], v[3]]].map(function (ends) {
        const dx = ends[1][0] - ends[0][0];
        const dy = ends[1][1] - ends[0][1];
        const length = Math.hypot(dx, dy);
        return { x: dx / length, y: dy / length, outward: Math.abs(dx * c[0] + dy * c[1]) / length };
      });
      return candidates[0].outward >= candidates[1].outward ? candidates[0] : candidates[1];
    }

    function push(target, rhomb, fold, corners) {
      corners.forEach(function (corner) {
        const v = rhomb.vertices[corner];
        target.position.push(v[0], v[1], 0);
        target.center.push(rhomb.center[0], rhomb.center[1]);
        target.fold.push(fold.x, fold.y);
      });
    }

    function toGeometry(source) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(source.position, 3));
      geometry.setAttribute('aCenter', new THREE.Float32BufferAttribute(source.center, 2));
      geometry.setAttribute('aFold', new THREE.Float32BufferAttribute(source.fold, 2));
      return geometry;
    }

    rhombs.forEach(function (rhomb) {
      const fold = foldDirection(rhomb);
      push(lines, rhomb, fold, [0, 1, 1, 2, 2, 3, 3, 0]);
      push(fills, rhomb, fold, [0, 1, 2, 0, 2, 3]);
    });

    // The whole tiling is two draw calls; the motion runs on the GPU.
    const tilingGroup = new THREE.Group();
    tilingGroup.add(new THREE.LineSegments(toGeometry(lines), createMaterial(tilingUniforms, TILE_VERTEX, `
      varying float vLine;
      varying float vSheen;
      void main() {
        float alpha = 0.34 * vLine + 0.14 * vSheen;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `)));
    tilingGroup.add(new THREE.Mesh(toGeometry(fills), createMaterial(tilingUniforms, TILE_VERTEX, `
      varying float vLine;
      varying float vSheen;
      void main() {
        float alpha = 0.06 * vSheen;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `)));
    tilingGroup.children.forEach(function (mesh) { mesh.frustumCulled = false; });
    return tilingGroup;
  }

  function removeTiling() {
    if (!tiling) return;
    scene.remove(tiling);
    tiling.children.forEach(function (mesh) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
    tiling = null;
  }

  /* --- Mouse tracking for parallax --- */
  let mouseX = 0;
  let mouseY = 0;
  let targetMouseX = 0;
  let targetMouseY = 0;

  if (!capabilities.touch) {
    document.addEventListener('mousemove', (e) => {
      targetMouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetMouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    });
  }

  /* --- Content-aware opacity mask --- */
  const maskCanvas = document.createElement('canvas');
  const maskCtx = maskCanvas.getContext('2d');

  function clearContentMask() {
    canvas.style.maskImage = 'none';
    canvas.style.webkitMaskImage = 'none';
    canvas.style.maskSize = '';
    canvas.style.webkitMaskSize = '';
    canvas.style.maskRepeat = '';
    canvas.style.webkitMaskRepeat = '';
    canvas.style.maskPosition = '';
    canvas.style.webkitMaskPosition = '';
  }

  function buildContentMask() {
    if (!useContentMask) {
      clearContentMask();
      return;
    }

    const root = document.getElementById('root');
    if (!root) return;

    const vw = window.innerWidth;
    const docH = document.documentElement.scrollHeight;
    const scrollY = window.scrollY;
    const scale = 0.3;

    maskCanvas.width = Math.round(vw * scale);
    maskCanvas.height = Math.round(docH * scale);
    const ctx = maskCtx;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

    // Veil the whole column once, so an edge changes brightness only with depth.
    // The soft edge is a shadow cast from off-canvas: Safari ignores ctx.filter.
    const header = root.querySelector('.site-header');
    const footer = root.querySelector('.site-footer');
    if (header && footer) {
      const pad = 20;
      const top = header.getBoundingClientRect();
      const bottom = footer.getBoundingClientRect().bottom;
      const offset = maskCanvas.width * 2;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 44 * scale;
      ctx.shadowOffsetX = offset;
      ctx.fillRect((top.left - pad) * scale - offset, (top.top + scrollY - pad) * scale,
        (top.width + pad * 2) * scale, (bottom - top.top + pad * 2) * scale);
      ctx.shadowColor = 'transparent';
    }

    ctx.globalCompositeOperation = 'source-over';

    var dataUrl = maskCanvas.toDataURL('image/png');

    canvas.style.maskImage = 'url(' + dataUrl + ')';
    canvas.style.webkitMaskImage = canvas.style.maskImage;
    canvas.style.maskSize = vw + 'px ' + docH + 'px';
    canvas.style.webkitMaskSize = canvas.style.maskSize;
    canvas.style.maskRepeat = 'no-repeat';
    canvas.style.webkitMaskRepeat = 'no-repeat';

    updateMaskScroll();
  }

  function updateMaskScroll() {
    if (!useContentMask) return;
    var y = -window.scrollY;
    canvas.style.maskPosition = '0px ' + y + 'px';
    canvas.style.webkitMaskPosition = canvas.style.maskPosition;
  }

  // Several things can ask for a new mask in one frame; build it once.
  let maskFrame = 0;
  function queueContentMask() {
    if (maskFrame) return;
    maskFrame = requestAnimationFrame(function () {
      maskFrame = 0;
      buildContentMask();
    });
  }

  window.addEventListener('scroll', updateMaskScroll, { passive: true });
  if (useContentMask) {
    queueContentMask();
    // Content and web fonts arrive later and change the height of the column.
    if (window.ResizeObserver) {
      new ResizeObserver(queueContentMask).observe(document.getElementById('root'));
    }
  } else {
    clearContentMask();
  }
  window.rebuildContentMask = function () {
    if (!useContentMask) {
      clearContentMask();
      return;
    }

    queueContentMask();
  };

  function refreshSceneCapabilities(nextCapabilities) {
    capabilities = nextCapabilities || readSiteCapabilities();
    mobileLite = capabilities.mobileLite;
    prefersReducedMotion = capabilities.reducedMotion;
    useContentMask = true;
    baseRotationSpeed = mobileLite ? 0.00135 : 0.002;
    sceneScaleProfile = getSceneScaleProfile(capabilities);
    fitToViewport();
    canvas.dataset.mode = mobileLite ? 'lite' : 'full';

    if (mobileLite || capabilities.touch) {
      targetMouseX = 0;
      targetMouseY = 0;
    }

    if (useContentMask) queueContentMask();
    else clearContentMask();
    queueNextFrame();
  }

  /* --- Resize --- */
  // Everything that depends on width follows from site:capabilitieschange.
  window.addEventListener('resize', () => {
    fitToViewport();
    lastRenderedTimestamp = 0;
    queueNextFrame();
  });

  window.addEventListener('site:capabilitieschange', function (event) {
    refreshSceneCapabilities(event.detail);
  });

  /* --- Entrance animation --- */
  // Every value below is a function of elapsed time, with no per-frame
  // accumulation, so the motion is identical at any refresh rate.
  const REVEAL_DURATION = 1.1;   // tiling fades in from the centre
  const TRACE_START = 0.3;       // the solid is drawn on the tiling's vertices
  const TRACE_DURATION = 1.1;
  const EMERGE_START = 1.3;      // one move: gain depth, turn, grow, release tiles
  const EMERGE_DURATION = 2.4;
  const ENTRANCE_DURATION = EMERGE_START + EMERGE_DURATION;

  // Play it on arrival and on reload, but not when coming back from another page
  // of this site: by then the visitor wants the links, not the show.
  function isReturningVisitor() {
    const navigation = performance.getEntriesByType('navigation')[0];
    const type = navigation ? navigation.type : 'navigate';
    if (type === 'reload') return false;
    if (type === 'back_forward') return true;
    return document.referrer.indexOf(window.location.origin + '/') === 0;
  }

  const playEntrance = !prefersReducedMotion && !isReturningVisitor();
  let entranceElapsed = playEntrance ? 0 : ENTRANCE_DURATION;

  if (!playEntrance && !prefersReducedMotion) {
    // The stylesheet's opacity transition turns this into a short fade-in.
    canvas.style.opacity = '0';
    canvas.getBoundingClientRect();
    requestAnimationFrame(function () { canvas.style.opacity = ''; });
  }

  if (playEntrance && !mobileLite && typeof generatePenroseTiling === 'function') {
    tiling = createTiling();
    scene.add(tiling);
  }

  // Zero velocity and zero acceleration at both ends: nothing starts or stops
  // with a jerk.
  function ease(t) {
    t = THREE.MathUtils.clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  // Dolly zoom. At depth 0 the lens is so long that the solid is flat and lines
  // up with the tiling; at depth 1 it is the normal camera. The size of the
  // plane through the centre stays constant throughout.
  function applyLens(depth) {
    const distance = 1 / THREE.MathUtils.lerp(1 / 2000, 1 / CAMERA_DISTANCE, depth);
    camera.position.z = distance;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(HALF_HEIGHT / distance));
    camera.near = Math.max(0.1, distance - 10);
    camera.far = distance + 100;
    camera.updateProjectionMatrix();
  }

  /* --- Animation loop --- */
  let time = 0;
  let lastTimestamp = 0;
  let lastRenderedTimestamp = 0;
  let animationFrameId = 0;

  function queueNextFrame() {
    if (!animationFrameId && !document.hidden) {
      animationFrameId = requestAnimationFrame(animate);
    }
  }

  function stopAnimationLoop() {
    if (!animationFrameId) return;
    cancelAnimationFrame(animationFrameId);
    animationFrameId = 0;
  }

  function startAnimationLoop() {
    lastTimestamp = 0;
    lastRenderedTimestamp = 0;
    queueNextFrame();
  }

  function animate(timestamp) {
    animationFrameId = 0;
    if (!prefersReducedMotion) queueNextFrame();

    if (!prefersReducedMotion && mobileLite && lastRenderedTimestamp && timestamp - lastRenderedTimestamp < (1000 / 30)) {
      return;
    }

    lastRenderedTimestamp = timestamp;

    if (!lastTimestamp) lastTimestamp = timestamp;
    var dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05); // cap dt
    lastTimestamp = timestamp;

    time = prefersReducedMotion ? 0 : time + dt * 0.6;

    // --- Entrance progress ---
    entranceElapsed = prefersReducedMotion ? ENTRANCE_DURATION : entranceElapsed + dt;
    var settled = entranceElapsed >= ENTRANCE_DURATION;
    var emergeT = THREE.MathUtils.clamp((entranceElapsed - EMERGE_START) / EMERGE_DURATION, 0, 1);
    var emergence = ease(emergeT);

    // Smooth mouse lerp
    mouseX += (targetMouseX - mouseX) * 0.05;
    mouseY += (targetMouseY - mouseY) * 0.05;

    // Rotation: face-on and still at first, then one turn into the resting pose,
    // where the slow drift, mouse and scroll take over.
    if (prefersReducedMotion) {
      group.rotation.set(0, 0, 0);
    } else {
      var mouseInfluence = capabilities.touch ? 0 : (mobileLite ? 0.16 : 0.3);
      // Rolls with the page: near edges travel the way the text does, at a fixed
      // fraction of its speed on every screen.
      var radius = SOLID_RADIUS * sceneScaleProfile.contained / (2 * HALF_HEIGHT) * viewHeight;
      var roll = 0.35 * window.scrollY / radius;
      group.rotation.x = (time * baseRotationSpeed * 0.7 + mouseY * mouseInfluence - roll) * emergence;
      group.rotation.y = (time * baseRotationSpeed + mouseX * mouseInfluence + roll * 0.6) * emergence
        + FACE_ON_TURN * (1 - emergence);
      group.rotation.z = (time * baseRotationSpeed * (mobileLite ? 0.18 : 0.3)) * emergence;
    }

    // Human breathing
    var breatheEased = breathe(time / 0.6);
    var breatheScale = sceneScaleProfile.settleBase + breatheEased * sceneScaleProfile.breatheAmplitude;

    // Holds the size at which it matches the tiling, then eases into the breath.
    var finalScale = THREE.MathUtils.lerp(sceneScaleProfile.contained, breatheScale, emergence);
    group.scale.setScalar(finalScale);

    // --- Dodecahedron ---
    var baseEdgeOpacity = (mobileLite ? 0.58 : 0.5) + Math.sin(time * 0.3) * (mobileLite ? 0.06 : 0.11);
    solidUniforms.uOpacity.value = THREE.MathUtils.lerp(0.85, baseEdgeOpacity, emergence);
    solidUniforms.uTrace.value = ease((entranceElapsed - TRACE_START) / TRACE_DURATION);
    solidUniforms.uDepth.value = emergence;
    solidUniforms.uRadius.value = SOLID_RADIUS * finalScale;
    solidUniforms.uFace.value = (mobileLite ? 0.002 : 0.004) * emergence;
    solidUniforms.uGlint.value = 0.05 * Math.pow(Math.sin(Math.PI * emergence), 2);

    // --- Tiling and lens ---
    if (!settled) {
      applyLens(emergence);
      tilingUniforms.uReveal.value = THREE.MathUtils.clamp(entranceElapsed / REVEAL_DURATION, 0, 1);
      tilingUniforms.uRelease.value = THREE.MathUtils.clamp(emergeT / 0.85, 0, 1);
    } else if (camera.position.z !== CAMERA_DISTANCE || tiling) {
      applyLens(1);
      camera.position.z = CAMERA_DISTANCE;
      removeTiling();
    }

    setThemeColor(themeColor.value);

    renderer.render(scene, camera);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopAnimationLoop();
      return;
    }

    refreshSceneCapabilities();
    startAnimationLoop();
  });

  window.addEventListener('site:themechange', queueNextFrame);
  startAnimationLoop();
})();
