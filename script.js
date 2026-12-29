(() => {
  const canvas = document.getElementById("workshop");
  const ctx = canvas.getContext("2d");

  const windSlider = document.getElementById("wind-slider");
  const windValueEl = document.getElementById("wind-value");
  const elevationSlider = document.getElementById("elevation-slider");
  const elevationValueEl = document.getElementById("elevation-value");
  const rpmAEl = document.getElementById("rpm-a");
  const rpmBEl = document.getElementById("rpm-b");
  const alignBadgeEl = document.getElementById("align-badge");
  const gustBtn = document.getElementById("gust-btn");
  const valveBtn = document.getElementById("valve-btn");
  const timeBtn = document.getElementById("time-btn");
  const soundBtn = document.getElementById("sound-btn");
  const levelBanner = document.getElementById("level-banner");
  const levelTitleEl = document.getElementById("level-title");
  const levelGoalEl = document.getElementById("level-goal");
  const levelFillEl = document.getElementById("level-fill");
  const PHYS = window.WorkshopPhysics;

  // Virtual coordinate system (16:9 composition scaled cleanly to fill viewport)
  const VW = 1440;
  const VH = 820;

  let viewScale = 1;
  let offsetX = 0;
  let offsetY = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Cover/fit hybrid so the full workshop stays visible with nice framing
    viewScale = Math.min(w / VW, h / VH);
    if (w / h > VW / VH) {
      // Slightly zoom so sky/cliff extend nicely
      viewScale = Math.min(w / VW, h / VH);
    }
    offsetX = (w - VW * viewScale) * 0.5;
    offsetY = (h - VH * viewScale) * 0.5;
  }
  window.addEventListener("resize", resize);
  resize();

  // Lighting themes
  const MOODS = [
    {
      name: "Morning",
      skyTop: "#6ca6c4",
      skyMid: "#bcd9dd",
      skyBot: "#f6e4bf",
      sunColor: "#fff4d2",
      sunGlow: "rgba(255, 224, 150, 0.45)",
      sunX: 1120,
      sunY: 165,
      hillFar: "#9ab5be",
      hillMid: "#809fa0",
      hillNear: "#6f8d7b",
      cloud: "rgba(255, 250, 238, 0.85)",
      tint: "rgba(255, 236, 194, 0.06)",
      lanternGlow: 0.25,
    },
    {
      name: "Noon",
      skyTop: "#4f93c2",
      skyMid: "#9ed0e6",
      skyBot: "#e9f3ee",
      sunColor: "#fffdf0",
      sunGlow: "rgba(255, 250, 220, 0.4)",
      sunX: 760,
      sunY: 115,
      hillFar: "#8baec2",
      hillMid: "#729aa8",
      hillNear: "#638c76",
      cloud: "rgba(255, 255, 255, 0.88)",
      tint: "rgba(255, 255, 255, 0.0)",
      lanternGlow: 0.12,
    },
    {
      name: "Sunset",
      skyTop: "#4e5b82",
      skyMid: "#c88673",
      skyBot: "#f5c582",
      sunColor: "#ffd28a",
      sunGlow: "rgba(255, 160, 88, 0.55)",
      sunX: 290,
      sunY: 210,
      hillFar: "#7f6e86",
      hillMid: "#6f5d6c",
      hillNear: "#5c594f",
      cloud: "rgba(255, 212, 178, 0.78)",
      tint: "rgba(235, 130, 62, 0.12)",
      lanternGlow: 0.92,
    },
  ];

  // Workshop simulation state
  const state = {
    time: 0,
    moodIndex: 0,
    baseWind: 0.58,
    gustEnergy: 0,
    wind: 0.58,
    valveOpen: true,
    cisternLevelLeft: 0.78,
    cisternLevelRight: 0.68,
    channelFlow: 0.9,
    basinLevel: 0.62,
    rotorAngle: 0,
    rotorVel: 0.8,
    wheelAngle: 0,
    wheelVel: 0.4,
    screwPhase: 0,
    screwElevation: 56, // degrees, adjustable via Lift slider
    screwEfficiency: 1,
    levelIndex: 0,
    levelCompleteTimer: 0,
    allLevelsDone: false,
    parcels: [],
    parcelSpawnA: 0,
    parcelSpawnB: 0,
    pumps: {
      a: {
        label: "A",
        crankX: 344,
        crankY: 572,
        angle: 0,
        vel: 1.4,
        alpha: 0,
        inertia: 1.15,
        damping: 0.86,
        phase: 0,
        flow: 0.65,
        hover: false,
      },
      b: {
        label: "B",
        crankX: 1118,
        crankY: 572,
        angle: 0.6,
        vel: 1.1,
        alpha: 0,
        inertia: 1.05,
        damping: 0.85,
        phase: 0.35,
        flow: 0.55,
        hover: false,
      },
    },
    dragPump: null,
    lastDragAngle: 0,
    keys: new Set(),
    wavePhase: 0,
    pendulumAngle: 0,
    pendulumVel: 0,
    chimeEnergy: 0,
    lanterns: [
      { x: 405, y: 405, len: 38, angle: 0.1, vel: 0 },
      { x: 735, y: 318, len: 42, angle: -0.05, vel: 0 },
      { x: 1090, y: 432, len: 34, angle: 0.08, vel: 0 },
    ],
    ripples: [],
    soundOn: false,
  };

  // Optional gentle Web Audio chime & wind hiss
  let audioCtx = null;
  let windGain = null;

  function toggleSound() {
    state.soundOn = !state.soundOn;
    soundBtn.textContent = state.soundOn ? "Sound: On" : "Sound: Off";
    soundBtn.classList.toggle("active", state.soundOn);

    if (state.soundOn && !audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();

      // Soft filtered noise for wind
      const bufferSize = audioCtx.sampleRate * 2;
      const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 340;
      filter.Q.value = 1.6;

      windGain = audioCtx.createGain();
      windGain.gain.value = 0.015;

      noise.connect(filter);
      filter.connect(windGain);
      windGain.connect(audioCtx.destination);
      noise.start();
    } else if (audioCtx && windGain) {
      windGain.gain.setTargetAtTime(state.soundOn ? 0.015 + state.wind * 0.035 : 0, audioCtx.currentTime, 0.25);
    }
  }

  function playChime(freq = 587.33) {
    if (!state.soundOn || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 1.45);
  }

  // Controls
  windSlider.addEventListener("input", () => {
    state.baseWind = Number(windSlider.value) / 100;
    windValueEl.textContent = `${windSlider.value}%`;
  });

  elevationSlider.addEventListener("input", () => {
    state.screwElevation = Number(elevationSlider.value);
    elevationValueEl.textContent = `${state.screwElevation}°`;
  });

  gustBtn.addEventListener("click", () => {
    state.gustEnergy = Math.min(state.gustEnergy + 0.95, 1.35);
    playChime(659.25);
  });

  valveBtn.addEventListener("click", () => {
    state.valveOpen = !state.valveOpen;
    valveBtn.textContent = state.valveOpen ? "Cistern: Open" : "Cistern: Closed";
    valveBtn.classList.toggle("active", state.valveOpen);
    playChime(state.valveOpen ? 523.25 : 392.0);
  });

  timeBtn.addEventListener("click", () => {
    state.moodIndex = (state.moodIndex + 1) % MOODS.length;
    timeBtn.textContent = `Sun: ${MOODS[state.moodIndex].name}`;
  });

  soundBtn.addEventListener("click", toggleSound);

  function toVirtual(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - offsetX) / viewScale,
      y: (clientY - rect.top - offsetY) / viewScale,
    };
  }

  // Keyboard momentum crank controls
  window.addEventListener("keydown", (e) => {
    const code = e.code;
    state.keys.add(code);
    if (code === "Space") {
      e.preventDefault();
      state.gustEnergy = Math.min(state.gustEnergy + 0.95, 1.35);
      playChime(659.25);
    } else if (code === "KeyR") {
      state.pumps.a.vel *= 0.25;
      state.pumps.b.vel *= 0.25;
      playChime(392.0);
    } else if (code === "ArrowLeft" || code === "ArrowRight") {
      e.preventDefault();
    }
  });
  window.addEventListener("keyup", (e) => {
    state.keys.delete(e.code);
  });

  // Pointer interaction in virtual coordinates
  canvas.addEventListener("pointerdown", (e) => {
    const { x: vx, y: vy } = toVirtual(e.clientX, e.clientY);

    // Check momentum crank handles first
    for (const key of ["a", "b"]) {
      const p = state.pumps[key];
      if (Math.hypot(vx - p.crankX, vy - p.crankY) < 48) {
        state.dragPump = key;
        state.lastDragAngle = Math.atan2(vy - p.crankY, vx - p.crankX);
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = "grabbing";
        playChime(key === "a" ? 523.25 : 659.25);
        return;
      }
    }

    // Windmill rotor push
    if (Math.hypot(vx - 620, vy - 255) < 160) {
      state.rotorVel += 2.2;
      state.gustEnergy = Math.min(state.gustEnergy + 0.45, 1.2);
      playChime(587.33);
      return;
    }

    // Lantern swing
    for (const l of state.lanterns) {
      if (Math.hypot(vx - l.x, vy - (l.y + l.len)) < 38) {
        l.vel += (vx < l.x ? 1 : -1) * 4.5;
        playChime(783.99);
        return;
      }
    }

    // Basin ripple
    if (vy > 605 && vy < 745 && vx > 250 && vx < 1200) {
      state.ripples.push({ x: vx, y: Math.min(Math.max(vy, 640), 710), r: 4, alpha: 0.9 });
      playChime(440);
      return;
    }

    // Kinetic wave sculpture ping
    if (vx > 890 && vx < 1230 && vy > 250 && vy < 460) {
      state.chimeEnergy = 1.0;
      playChime(698.46);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const { x: vx, y: vy } = toVirtual(e.clientX, e.clientY);

    if (state.dragPump) {
      const p = state.pumps[state.dragPump];
      const ang = Math.atan2(vy - p.crankY, vx - p.crankX);
      let delta = ang - state.lastDragAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      state.lastDragAngle = ang;

      p.angle += delta;
      p.vel = p.vel * 0.45 + delta * 24;
      p.vel = Math.max(-10, Math.min(10, p.vel));
      return;
    }

    let hovering = false;
    for (const key of ["a", "b"]) {
      const p = state.pumps[key];
      p.hover = Math.hypot(vx - p.crankX, vy - p.crankY) < 48;
      if (p.hover) hovering = true;
    }
    canvas.style.cursor = hovering ? "grab" : "pointer";
  });

  const endDrag = () => {
    state.dragPump = null;
    canvas.style.cursor = "pointer";
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // Ambient particles
  const clouds = Array.from({ length: 6 }, (_, i) => ({
    x: i * 280 + 60,
    y: 90 + (i % 3) * 58,
    scale: 0.72 + (i % 4) * 0.22,
    speed: 10 + (i % 3) * 5,
  }));

  const windRibbons = Array.from({ length: 9 }, (_, i) => ({
    x: Math.random() * VW,
    y: 90 + i * 68,
    len: 90 + Math.random() * 140,
    phase: Math.random() * Math.PI * 2,
    speed: 120 + Math.random() * 130,
  }));

  const pollen = Array.from({ length: 28 }, () => ({
    x: Math.random() * VW,
    y: Math.random() * VH * 0.85,
    r: 1.4 + Math.random() * 2.2,
    drift: 0.6 + Math.random() * 1.1,
    phase: Math.random() * Math.PI * 2,
  }));

  const droplets = [];
  const screwDrops = Array.from({ length: 10 }, (_, i) => i / 10);

  // Drawing helpers
  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawWoodBeam(x, y, w, h, dark = "#6d492d", light = "#8e623d") {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, light);
    grad.addColorStop(1, dark);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(45, 27, 14, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    // Subtle grain lines
    ctx.strokeStyle = "rgba(255, 224, 182, 0.14)";
    ctx.lineWidth = 1;
    const count = Math.max(1, Math.floor(h / 7));
    for (let i = 1; i <= count; i++) {
      const gy = y + (i * h) / (count + 1);
      ctx.beginPath();
      ctx.moveTo(x + 4, gy);
      ctx.lineTo(x + w - 4, gy + (i % 2 === 0 ? 1 : -1));
      ctx.stroke();
    }
  }

  function drawRivet(x, y, r = 2.6) {
    ctx.fillStyle = "#3f3833";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 240, 210, 0.35)";
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGear(cx, cy, outerR, teeth, angle, fill = "#c89948", inner = "#7c5722") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    const innerR = outerR - 8;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 0.25) / teeth) * Math.PI * 2;
      const a2 = ((i + 0.5) / teeth) * Math.PI * 2;
      const a3 = ((i + 0.75) / teeth) * Math.PI * 2;
      if (i === 0) ctx.moveTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
      ctx.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
    }
    ctx.closePath();

    const g = ctx.createRadialGradient(-outerR * 0.25, -outerR * 0.25, 4, 0, 0, outerR);
    g.addColorStop(0, "#f2cf7c");
    g.addColorStop(0.65, fill);
    g.addColorStop(1, inner);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "#4d3515";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Spokes
    ctx.strokeStyle = "#5c3f18";
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * (innerR - 6), Math.sin(a) * (innerR - 6));
      ctx.stroke();
    }

    // Center hub
    ctx.fillStyle = "#5e4324";
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(7, outerR * 0.22), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e3c072";
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(3.5, outerR * 0.1), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawSkyAndBackdrop(mood) {
    // Full-screen sky background
    const sky = ctx.createLinearGradient(0, -100, 0, VH + 100);
    sky.addColorStop(0, mood.skyTop);
    sky.addColorStop(0.56, mood.skyMid);
    sky.addColorStop(1, mood.skyBot);
    ctx.fillStyle = sky;
    ctx.fillRect(-offsetX / viewScale - 40, -offsetY / viewScale - 40, VW + (offsetX / viewScale) * 2 + 80, VH + (offsetY / viewScale) * 2 + 80);

    // Sun glow
    const sg = ctx.createRadialGradient(mood.sunX, mood.sunY, 12, mood.sunX, mood.sunY, 210);
    sg.addColorStop(0, mood.sunColor);
    sg.addColorStop(0.28, mood.sunGlow);
    sg.addColorStop(1, "rgba(255, 220, 150, 0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(mood.sunX, mood.sunY, 210, 0, Math.PI * 2);
    ctx.fill();

    // Clouds
    ctx.fillStyle = mood.cloud;
    for (const c of clouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.arc(32, -10, 42, 0, Math.PI * 2);
      ctx.arc(70, -2, 30, 0, Math.PI * 2);
      ctx.arc(-28, 8, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Far ridges
    ctx.fillStyle = mood.hillFar;
    ctx.beginPath();
    ctx.moveTo(-220, VH + 80);
    ctx.lineTo(-220, 470);
    ctx.quadraticCurveTo(180, 340, 460, 450);
    ctx.quadraticCurveTo(790, 310, 1080, 430);
    ctx.quadraticCurveTo(1360, 330, 1680, 460);
    ctx.lineTo(1680, VH + 80);
    ctx.closePath();
    ctx.fill();

    // Mid hills
    ctx.fillStyle = mood.hillMid;
    ctx.beginPath();
    ctx.moveTo(-220, VH + 80);
    ctx.lineTo(-220, 540);
    ctx.quadraticCurveTo(220, 440, 540, 535);
    ctx.quadraticCurveTo(920, 420, 1280, 520);
    ctx.quadraticCurveTo(1500, 460, 1680, 530);
    ctx.lineTo(1680, VH + 80);
    ctx.closePath();
    ctx.fill();

    // Near rolling meadow
    ctx.fillStyle = mood.hillNear;
    ctx.beginPath();
    ctx.moveTo(-220, VH + 100);
    ctx.lineTo(-220, 620);
    ctx.quadraticCurveTo(360, 575, 760, 625);
    ctx.quadraticCurveTo(1180, 560, 1680, 635);
    ctx.lineTo(1680, VH + 100);
    ctx.closePath();
    ctx.fill();
  }

  function drawTerraceFoundation() {
    // Ground stone terrace
    const stoneGrad = ctx.createLinearGradient(0, 610, 0, 820);
    stoneGrad.addColorStop(0, "#b8a78c");
    stoneGrad.addColorStop(0.5, "#9c896d");
    stoneGrad.addColorStop(1, "#7b6a52");
    ctx.fillStyle = stoneGrad;
    ctx.beginPath();
    ctx.moveTo(110, 820);
    ctx.lineTo(130, 628);
    ctx.lineTo(1310, 628);
    ctx.lineTo(1335, 820);
    ctx.closePath();
    ctx.fill();

    // Stone block seams
    ctx.strokeStyle = "rgba(65, 50, 35, 0.25)";
    ctx.lineWidth = 1.5;
    for (let row = 0; row < 4; row++) {
      const y = 640 + row * 42;
      ctx.beginPath();
      ctx.moveTo(130, y);
      ctx.lineTo(1315, y);
      ctx.stroke();
      for (let col = 0; col < 14; col++) {
        const x = 155 + col * 86 + (row % 2 === 0 ? 0 : 40);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 42);
        ctx.stroke();
      }
    }

    // Left elevated cliff/masonry pier supporting upper cistern
    const pier = ctx.createLinearGradient(150, 260, 340, 640);
    pier.addColorStop(0, "#c8b79c");
    pier.addColorStop(1, "#8e7b62");
    ctx.fillStyle = pier;
    roundRectPath(150, 275, 190, 355, [8, 8, 0, 0]);
    ctx.fill();
    ctx.strokeStyle = "rgba(68, 52, 36, 0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Moss patches on stone
    ctx.fillStyle = "rgba(89, 128, 76, 0.62)";
    ctx.beginPath();
    ctx.ellipse(195, 280, 34, 8, 0, 0, Math.PI * 2);
    ctx.ellipse(295, 282, 26, 7, 0, 0, Math.PI * 2);
    ctx.ellipse(185, 628, 42, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(1255, 628, 48, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWoodenPlatforms() {
    // Support posts
    drawWoodBeam(372, 385, 22, 250, "#5c3d24", "#7a5232");
    drawWoodBeam(505, 385, 20, 250, "#5c3d24", "#7a5232");
    drawWoodBeam(748, 305, 24, 330, "#5c3d24", "#7a5232");
    drawWoodBeam(925, 420, 20, 215, "#5c3d24", "#7a5232");
    drawWoodBeam(1195, 420, 22, 215, "#5c3d24", "#7a5232");

    // Diagonal cross-bracing
    ctx.strokeStyle = "#69462a";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(384, 520);
    ctx.lineTo(514, 415);
    ctx.moveTo(762, 540);
    ctx.lineTo(934, 435);
    ctx.moveTo(936, 560);
    ctx.lineTo(1204, 435);
    ctx.stroke();

    // Middle-left platform
    drawWoodBeam(340, 388, 220, 18, "#6b472b", "#9a6c44");
    // Railing
    drawWoodBeam(350, 348, 200, 7, "#765031", "#a3744b");
    for (let x = 360; x <= 540; x += 45) {
      drawWoodBeam(x, 348, 6, 40, "#624126", "#875c38");
    }

    // Upper central platform (windmill deck)
    drawWoodBeam(500, 298, 285, 20, "#684429", "#9b6d45");
    drawWoodBeam(512, 258, 260, 7, "#765031", "#a3744b");
    for (let x = 520; x <= 760; x += 48) {
      drawWoodBeam(x, 258, 6, 40, "#624126", "#875c38");
    }

    // Right kinetic sculpture terrace
    drawWoodBeam(865, 416, 380, 18, "#6b472b", "#9b6d45");
    drawWoodBeam(880, 378, 350, 6, "#765031", "#a3744b");
    for (let x = 890; x <= 1220; x += 55) {
      drawWoodBeam(x, 378, 6, 38, "#624126", "#875c38");
    }

    // Iron brackets & rivets
    const rivets = [
      [382, 396], [514, 396], [760, 308], [935, 424], [1206, 424],
      [512, 308], [640, 308], [1070, 424],
    ];
    for (const [rx, ry] of rivets) drawRivet(rx, ry);

    // Small workshop props (wooden crate, terracotta pot)
    drawWoodBeam(912, 382, 36, 34, "#7d5331", "#a8764b");
    ctx.strokeStyle = "#4d311b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(912, 382);
    ctx.lineTo(948, 416);
    ctx.stroke();

    // Terracotta pot on left deck
    ctx.fillStyle = "#c06e48";
    ctx.beginPath();
    ctx.moveTo(356, 388);
    ctx.lineTo(361, 368);
    ctx.lineTo(381, 368);
    ctx.lineTo(386, 388);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#5c8c53";
    ctx.beginPath();
    ctx.ellipse(366, 362, 10, 6, -0.5, 0, Math.PI * 2);
    ctx.ellipse(377, 360, 9, 6, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawUpperCisternsAndChannels() {
    // Left upper cistern (main stone basin)
    const cx = 164;
    const cy = 196;
    const cw = 162;
    const ch = 82;

    // Back interior wall
    ctx.fillStyle = "#5e574d";
    ctx.fillRect(cx + 10, cy + 8, cw - 20, ch - 12);

    // Live water inside left cistern
    const lwH = (ch - 20) * state.cisternLevelLeft;
    const lwY = cy + ch - 8 - lwH;
    const wg = ctx.createLinearGradient(0, lwY, 0, cy + ch);
    wg.addColorStop(0, "#5ad1d6");
    wg.addColorStop(1, "#257b94");
    ctx.fillStyle = wg;
    ctx.fillRect(cx + 10, lwY, cw - 20, lwH);

    // Water surface shimmer
    ctx.strokeStyle = "rgba(230, 255, 255, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = cx + 12; x <= cx + cw - 12; x += 8) {
      const sy = lwY + Math.sin(state.time * 4 + x * 0.09) * 1.8;
      if (x === cx + 12) ctx.moveTo(x, sy);
      else ctx.lineTo(x, sy);
    }
    ctx.stroke();

    // Stone outer rim
    ctx.fillStyle = "#c9b89c";
    ctx.fillRect(cx, cy, 14, ch);
    ctx.fillRect(cx + cw - 14, cy, 14, ch);
    ctx.fillRect(cx, cy + ch - 12, cw, 12);
    ctx.fillRect(cx - 5, cy - 6, cw + 10, 10);
    ctx.strokeStyle = "#62503a";
    ctx.lineWidth = 2;
    ctx.strokeRect(cx, cy, cw, ch);

    // Brass sluice gate / valve on right side of cistern
    const gateLift = state.valveOpen ? 16 : 0;
    ctx.fillStyle = "#8a6830";
    ctx.fillRect(cx + cw - 2, cy + 36 - gateLift, 10, 34);
    ctx.fillStyle = "#e0b75e";
    ctx.beginPath();
    ctx.arc(cx + cw + 3, cy + 28 - gateLift, 6, 0, Math.PI * 2);
    ctx.fill();

    // Secondary right upper cistern (smaller perched tank)
    const rx = 1095;
    const ry = 212;
    const rw = 112;
    const rh = 62;
    ctx.fillStyle = "#5a5348";
    ctx.fillRect(rx + 8, ry + 8, rw - 16, rh - 12);
    const rwH = (rh - 18) * state.cisternLevelRight;
    ctx.fillStyle = "#3ba9b8";
    ctx.fillRect(rx + 8, ry + rh - 8 - rwH, rw - 16, rwH);
    ctx.fillStyle = "#c4b296";
    ctx.fillRect(rx, ry, 10, rh);
    ctx.fillRect(rx + rw - 10, ry, 10, rh);
    ctx.fillRect(rx, ry + rh - 10, rw, 10);
    ctx.strokeStyle = "#5f4c38";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    // Timber supports for right cistern
    drawWoodBeam(1108, 274, 14, 144, "#5c3d24", "#7d5535");
    drawWoodBeam(1180, 274, 14, 144, "#5c3d24", "#7d5535");

    // Wooden aqueduct trough from left cistern toward waterwheel
    ctx.save();
    ctx.fillStyle = "#7a5232";
    ctx.strokeStyle = "#472c18";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(324, 250);
    ctx.lineTo(540, 278);
    ctx.lineTo(540, 294);
    ctx.lineTo(324, 266);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Flowing water stream inside trough
    if (state.channelFlow > 0.04) {
      ctx.strokeStyle = `rgba(92, 214, 222, ${0.35 + state.channelFlow * 0.6})`;
      ctx.lineWidth = 7 * state.channelFlow;
      ctx.beginPath();
      ctx.moveTo(328, 255);
      ctx.lineTo(536, 282);
      ctx.stroke();

      // Animated white foam dashes
      ctx.strokeStyle = `rgba(235, 255, 255, ${0.75 * state.channelFlow})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 14]);
      ctx.lineDashOffset = -state.time * 110 * state.channelFlow;
      ctx.beginPath();
      ctx.moveTo(328, 254);
      ctx.lineTo(536, 281);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Waterfall cascading off trough onto waterwheel
    if (state.channelFlow > 0.05) {
      const streamAlpha = 0.25 + state.channelFlow * 0.65;
      const wg2 = ctx.createLinearGradient(540, 282, 540, 628);
      wg2.addColorStop(0, `rgba(116, 228, 232, ${streamAlpha})`);
      wg2.addColorStop(1, `rgba(48, 162, 184, ${streamAlpha})`);
      ctx.fillStyle = wg2;
      const wWidth = 8 + state.channelFlow * 11;
      ctx.beginPath();
      ctx.moveTo(536, 282);
      ctx.quadraticCurveTo(564, 340, 566, 440);
      ctx.quadraticCurveTo(568, 545, 560, 636);
      ctx.lineTo(560 - wWidth, 636);
      ctx.quadraticCurveTo(558 - wWidth, 540, 554 - wWidth, 435);
      ctx.quadraticCurveTo(550 - wWidth, 345, 534, 286);
      ctx.closePath();
      ctx.fill();
    }

    // Overflow trickle from right cistern into basin
    if (state.cisternLevelRight > 0.25) {
      ctx.strokeStyle = "rgba(102, 218, 228, 0.72)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(1095, 258);
      ctx.quadraticCurveTo(1060, 320, 1058, 638);
      ctx.stroke();
    }

    // Lower stone catch basin
    const bx = 250;
    const by = 630;
    const bw = 960;
    const bh = 86;
    ctx.fillStyle = "#3f5b63";
    roundRectPath(bx, by, bw, bh, 10);
    ctx.fill();

    const waterTop = by + 16;
    const basinGrad = ctx.createLinearGradient(0, waterTop, 0, by + bh);
    basinGrad.addColorStop(0, "#49b7c4");
    basinGrad.addColorStop(1, "#1e6176");
    ctx.fillStyle = basinGrad;
    roundRectPath(bx + 6, waterTop, bw - 12, bh - 20, 6);
    ctx.fill();

    // Animated ripples on basin surface
    ctx.strokeStyle = "rgba(225, 252, 255, 0.42)";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const rx2 = bx + 55 + ((i * 155 + state.time * 28) % (bw - 120));
      const ry2 = waterTop + 12 + (i % 3) * 16;
      ctx.beginPath();
      ctx.moveTo(rx2 - 22, ry2);
      ctx.quadraticCurveTo(rx2, ry2 - 2.5, rx2 + 22, ry2);
      ctx.stroke();
    }

    // Interactive click ripples
    for (let i = state.ripples.length - 1; i >= 0; i--) {
      const rp = state.ripples[i];
      ctx.strokeStyle = `rgba(235, 255, 255, ${rp.alpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r * 1.9, rp.r * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
      rp.r += 1.4;
      rp.alpha -= 0.018;
      if (rp.alpha <= 0) state.ripples.splice(i, 1);
    }

    // Basin rim
    ctx.strokeStyle = "#8a7a62";
    ctx.lineWidth = 6;
    roundRectPath(bx, by, bw, bh, 10);
    ctx.stroke();

    // Splash droplets under waterfall
    for (let i = droplets.length - 1; i >= 0; i--) {
      const d = droplets[i];
      ctx.fillStyle = `rgba(222, 250, 255, ${d.alpha})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      d.x += d.vx;
      d.y += d.vy;
      d.vy += 0.16;
      d.alpha -= 0.022;
      if (d.alpha <= 0 || d.y > 670) droplets.splice(i, 1);
    }
  }

  function drawSingleArchimedesScrew({
    pivotX,
    pivotY,
    length,
    elevationDeg,
    dir, // -1 tilts up-left, +1 tilts up-right
    radius,
    coils,
    phase,
    flowAmount,
    label,
  }) {
    const rad = (elevationDeg * Math.PI) / 180;
    const dx = Math.cos(rad) * dir;
    const dy = -Math.sin(rad);
    const topX = pivotX + dx * length;
    const topY = pivotY + dy * length;
    const angle = Math.atan2(topY - pivotY, topX - pivotX);

    // Mid-upper attachment point for the A-frame elevation mechanism
    const supportT = 0.62;
    const supX = pivotX + dx * (length * supportT);
    const supY = pivotY + dy * (length * supportT);
    const groundY = 632;

    // 1. Heavy timber A-frame trestle & elevation winch
    ctx.save();
    ctx.strokeStyle = "#5c3d24";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    // Rear & front legs
    ctx.beginPath();
    ctx.moveTo(supX - 42 * dir, groundY);
    ctx.lineTo(supX - 4 * dir, supY - 82);
    ctx.lineTo(supX + 34 * dir, groundY);
    ctx.stroke();

    // Crossbeam near base
    ctx.strokeStyle = "#7a5232";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(supX - 30 * dir, groundY - 62);
    ctx.lineTo(supX + 24 * dir, groundY - 62);
    ctx.stroke();

    // Winch drum & pulley block at apex of A-frame
    const apexX = supX - 4 * dir;
    const apexY = supY - 82;
    // Tension cable holding the screw casing
    ctx.strokeStyle = "#3f3224";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(apexX, apexY);
    ctx.lineTo(supX, supY);
    ctx.stroke();

    // Brass pulley wheel
    ctx.fillStyle = "#cfa252";
    ctx.beginPath();
    ctx.arc(apexX, apexY, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4d3515";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = "#4d3515";
    ctx.beginPath();
    ctx.arc(apexX, apexY, 3, 0, Math.PI * 2);
    ctx.fill();

    // Adjustable ratchet strut supporting the lower-mid barrel
    const strutX = pivotX + dx * (length * 0.36);
    const strutY = pivotY + dy * (length * 0.36);
    ctx.strokeStyle = "#69462a";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(strutX + 18 * dir, groundY);
    ctx.lineTo(strutX, strutY + 10);
    ctx.stroke();

    // Lower submerged trunnion pivot block
    ctx.fillStyle = "#4d453d";
    ctx.beginPath();
    ctx.roundRect(pivotX - 18, pivotY - 12, 36, 24, 5);
    ctx.fill();
    ctx.strokeStyle = "#2b241f";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    // 2. Discharge spout at top pouring into upper cistern
    if (flowAmount > 0.08) {
      const spoutDir = dir;
      ctx.save();
      ctx.fillStyle = "#9c7838";
      ctx.strokeStyle = "#4d3515";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(topX, topY - 4);
      ctx.lineTo(topX + 34 * spoutDir, topY + 6);
      ctx.lineTo(topX + 32 * spoutDir, topY + 16);
      ctx.lineTo(topX - 4 * spoutDir, topY + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Pouring water arc from discharge spout
      const pourW = 4 + flowAmount * 6.5;
      ctx.strokeStyle = `rgba(94, 218, 228, ${0.35 + flowAmount * 0.58})`;
      ctx.lineWidth = pourW;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(topX + 30 * spoutDir, topY + 12);
      ctx.quadraticCurveTo(topX + 44 * spoutDir, topY + 26, topX + 46 * spoutDir, topY + 46);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Screw barrel assembly (in local rotated space)
    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(angle);

    // Back half of cutaway wooden cylinder casing
    const barrelGrad = ctx.createLinearGradient(0, -radius, 0, radius);
    barrelGrad.addColorStop(0, "#4f321b");
    barrelGrad.addColorStop(0.5, "#6b472a");
    barrelGrad.addColorStop(1, "#3d2514");
    ctx.fillStyle = barrelGrad;
    ctx.beginPath();
    ctx.roundRect(0, -radius - 4, length, (radius + 4) * 2, 6);
    ctx.fill();

    // Inner dark cavity showing depth
    ctx.fillStyle = "rgba(28, 18, 10, 0.45)";
    ctx.fillRect(6, -radius + 2, length - 12, (radius - 2) * 2);

    // Back half of helical blades (behind central axle)
    const step = (length - 24) / coils;
    for (let i = -1; i <= coils; i++) {
      const hx = 12 + (i + (phase % 1)) * step;
      if (hx < 4 || hx > length - 4) continue;
      ctx.strokeStyle = "#8a6630";
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(hx - step * 0.25, -radius + 4);
      ctx.quadraticCurveTo(hx, 0, hx + step * 0.25, radius - 4);
      ctx.stroke();
    }

    // Trapped turquoise water pockets ascending between flights
    if (flowAmount > 0.05) {
      for (let i = 0; i < coils; i++) {
        const px = 14 + (i + (phase % 1)) * step;
        if (px < 10 || px > length - 16) continue;
        ctx.fillStyle = `rgba(82, 214, 224, ${0.42 + flowAmount * 0.5})`;
        ctx.beginPath();
        ctx.ellipse(px, radius * 0.34, step * 0.28, radius * 0.36, 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(225, 255, 255, ${0.55 * flowAmount})`;
        ctx.beginPath();
        ctx.ellipse(px - 2, radius * 0.2, step * 0.12, radius * 0.12, 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Forged central axle shaft
    const axleGrad = ctx.createLinearGradient(0, -6, 0, 6);
    axleGrad.addColorStop(0, "#f0d28b");
    axleGrad.addColorStop(0.5, "#b98b3c");
    axleGrad.addColorStop(1, "#6b4d1d");
    ctx.fillStyle = axleGrad;
    ctx.fillRect(-10, -5.5, length + 22, 11);
    ctx.strokeStyle = "#453013";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(-10, -5.5, length + 22, 11);

    // Front half of helical blades (in front of central axle, bright burnished brass)
    for (let i = -1; i <= coils; i++) {
      const hx = 12 + (i + (phase % 1)) * step;
      if (hx < 4 || hx > length - 4) continue;
      ctx.strokeStyle = "#ebd08a";
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(hx - step * 0.25, radius - 4);
      ctx.quadraticCurveTo(hx, 0, hx + step * 0.25, -radius + 4);
      ctx.stroke();

      // Specular edge highlight
      ctx.strokeStyle = "rgba(255, 250, 224, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(hx - step * 0.23, radius - 6);
      ctx.quadraticCurveTo(hx, -2, hx + step * 0.23, -radius + 6);
      ctx.stroke();
    }

    // Cutaway barrel side rails & iron hoop bands
    ctx.strokeStyle = "#402815";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -radius - 4);
    ctx.lineTo(length, -radius - 4);
    ctx.moveTo(0, radius + 4);
    ctx.lineTo(length, radius + 4);
    ctx.stroke();

    const bands = 5;
    for (let b = 0; b <= bands; b++) {
      const bx = (b / bands) * (length - 8) + 4;
      ctx.fillStyle = "#453f3a";
      ctx.fillRect(bx - 3, -radius - 7, 6, (radius + 7) * 2);
      ctx.fillStyle = "rgba(255, 240, 210, 0.22)";
      ctx.fillRect(bx - 1, -radius - 6, 2, (radius + 6) * 2);
    }

    // Upper journal bearing cap & drive gear hub
    ctx.fillStyle = "#3f3833";
    ctx.beginPath();
    ctx.arc(length + 4, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d9ad58";
    ctx.beginPath();
    ctx.arc(length + 4, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    // Lower submerged bearing cap
    ctx.fillStyle = "#3f3833";
    ctx.beginPath();
    ctx.arc(-4, 0, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Subtle brass plaque label on A-frame crossbeam
    if (label) {
      ctx.save();
      ctx.fillStyle = "rgba(48, 34, 20, 0.72)";
      ctx.beginPath();
      ctx.roundRect(supX - 30, groundY - 72, 60, 16, 4);
      ctx.fill();
      ctx.fillStyle = "#f2dfb3";
      ctx.font = "600 9px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(label, supX, groundY - 61);
      ctx.restore();
    }
  }

  function drawMomentumCrank(pump, accentColor) {
    const { crankX: x, crankY: y, angle, vel, hover, label } = pump;
    const active = state.dragPump === label.toLowerCase();
    const speedNorm = Math.min(1, Math.abs(vel) / 8);

    ctx.save();
    ctx.translate(x, y);

    // Subtle mounting post
    ctx.fillStyle = "#5a3d25";
    ctx.fillRect(-7, 0, 14, 62);

    // Outer momentum arc gauge
    ctx.strokeStyle = "rgba(48, 34, 20, 0.25)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 42, -Math.PI * 0.8, Math.PI * 0.8);
    ctx.stroke();

    if (speedNorm > 0.02) {
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, 42, -Math.PI * 0.8, -Math.PI * 0.8 + speedNorm * Math.PI * 1.6);
      ctx.stroke();
    }

    // Hover / drag ring highlight
    if (hover || active) {
      ctx.strokeStyle = active ? "#fff2c6" : "rgba(255, 232, 168, 0.8)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Heavy cast-brass flywheel
    ctx.rotate(angle);
    ctx.strokeStyle = "#4d3515";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, 29, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#d9ad58";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 29, 0, Math.PI * 2);
    ctx.stroke();

    // Spokes
    ctx.strokeStyle = "#b58638";
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 26, Math.sin(a) * 26);
      ctx.stroke();
    }

    // Crank arm & wooden grip handle
    ctx.fillStyle = "#5c3d24";
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(24, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#3f2814";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();

    // Label below crank
    ctx.save();
    ctx.fillStyle = "rgba(48, 34, 20, 0.78)";
    ctx.beginPath();
    ctx.roundRect(x - 28, y + 48, 56, 16, 4);
    ctx.fill();
    ctx.fillStyle = "#f4e3bd";
    ctx.font = "600 9px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`CRANK ${label}`, x, y + 59);
    ctx.restore();
  }

  function drawArchimedesScrew() {
    // Primary Left Archimedes Screw (Lower Basin → Upper Left Cistern)
    drawSingleArchimedesScrew({
      pivotX: 482,
      pivotY: 646,
      length: 410,
      elevationDeg: state.screwElevation,
      dir: -1,
      radius: 22,
      coils: 9,
      phase: state.pumps.a.phase,
      flowAmount: state.pumps.a.flow,
      label: `PUMP A · ${Math.round(state.screwElevation)}°`,
    });

    // Secondary Right Archimedes Screw (Lower Basin → Upper Right Cistern)
    // In Level 1 Tutorial Chamber, Pump B is dimmed as a preview blueprint
    const isTutorial = state.levelIndex === 0 && !state.allLevelsDone;
    ctx.save();
    if (isTutorial) ctx.globalAlpha = 0.28;
    drawSingleArchimedesScrew({
      pivotX: 985,
      pivotY: 646,
      length: 390,
      elevationDeg: Math.max(46, state.screwElevation - 4),
      dir: 1,
      radius: 19,
      coils: 8,
      phase: state.pumps.b.phase,
      flowAmount: isTutorial ? 0 : state.pumps.b.flow,
      label: isTutorial ? "LVL 2 · PUMP B" : `PUMP B · ${Math.round(Math.max(46, state.screwElevation - 4))}°`,
    });
    ctx.restore();

    // Interactive momentum crank flywheels
    drawMomentumCrank(state.pumps.a, "#c96e35");
    if (!isTutorial) {
      drawMomentumCrank(state.pumps.b, "#2c7a88");
    }
  }

  function drawWaterwheel() {
    const cx = 562;
    const cy = 505;
    const r = 74;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.wheelAngle);

    // Outer wheel ring
    ctx.strokeStyle = "#5c3d22";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Inner ring
    ctx.strokeStyle = "#7a5330";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, r - 18, 0, Math.PI * 2);
    ctx.stroke();

    // Spokes & paddles
    const paddles = 12;
    for (let i = 0; i < paddles; i++) {
      const a = (i / paddles) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = "#8d623b";
      ctx.fillRect(0, -3, r + 6, 6);
      ctx.fillStyle = "#624125";
      ctx.fillRect(r - 12, -10, 18, 20);
      ctx.restore();
    }

    // Center hub
    ctx.fillStyle = "#d4a654";
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4d3515";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }

  function drawGearTrain() {
    // Meshing brass gears connecting wind tower to waterwheel/screw
    const baseA = state.rotorAngle * 0.55;
    drawGear(640, 412, 42, 14, baseA, "#d1a14d", "#7d5822");
    drawGear(698, 452, 28, 10, -baseA * 1.4 + 0.25, "#be8c3c", "#6c481c");
    drawGear(620, 478, 26, 9, -baseA * 1.55 + 0.12, "#e0b762", "#876128");

    // Belt connecting upper rotor shaft to gear
    ctx.strokeStyle = "rgba(62, 42, 26, 0.72)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(616, 255);
    ctx.lineTo(626, 405);
    ctx.moveTo(632, 255);
    ctx.lineTo(652, 405);
    ctx.stroke();
  }

  function drawMainWindmill() {
    const cx = 624;
    const cy = 250;

    // Tower frame
    drawWoodBeam(612, 250, 24, 150, "#5c3d24", "#8a603b");
    ctx.strokeStyle = "#5c3d24";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(575, 300);
    ctx.lineTo(624, 245);
    ctx.lineTo(672, 300);
    ctx.stroke();

    // Rotating sail blades
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.rotorAngle);

    const blades = 6;
    for (let i = 0; i < blades; i++) {
      ctx.save();
      ctx.rotate((i / blades) * Math.PI * 2);

      // Wooden spar
      ctx.fillStyle = "#6c4729";
      ctx.fillRect(-4, -148, 8, 148);

      // Linen sail canvas with slight billow based on wind
      const billow = 10 + state.wind * 18;
      const sailGrad = ctx.createLinearGradient(0, -140, 46, -34);
      sailGrad.addColorStop(0, "#fdf6e4");
      sailGrad.addColorStop(1, "#e7d3ad");
      ctx.fillStyle = sailGrad;
      ctx.beginPath();
      ctx.moveTo(4, -140);
      ctx.quadraticCurveTo(36 + billow * 0.4, -110, 38, -36);
      ctx.lineTo(4, -36);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#a3835a";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Accent stripe
      ctx.fillStyle = i % 2 === 0 ? "#c96e35" : "#2c7a88";
      ctx.beginPath();
      ctx.moveTo(4, -64);
      ctx.lineTo(36, -64);
      ctx.lineTo(38, -46);
      ctx.lineTo(4, -46);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    // Brass center boss
    ctx.fillStyle = "#d9ad58";
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4d3515";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "#5c3d24";
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawKineticWaveSculpture() {
    const startX = 918;
    const baseY = 416;
    const count = 11;
    const spacing = 26;

    // Horizontal brass rail
    ctx.fillStyle = "#a9813c";
    ctx.fillRect(startX - 18, baseY - 12, (count - 1) * spacing + 36, 7);

    for (let i = 0; i < count; i++) {
      const x = startX + i * spacing;
      const wave = Math.sin(state.wavePhase - i * 0.55);
      const height = 84 + wave * (28 + state.wind * 26 + state.chimeEnergy * 18);
      const topY = baseY - height;

      // Brass stem
      ctx.strokeStyle = "#b88f46";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, baseY - 8);
      ctx.lineTo(x, topY);
      ctx.stroke();

      // Painted kinetic vane / feather
      const tilt = wave * (0.28 + state.wind * 0.35);
      ctx.save();
      ctx.translate(x, topY);
      ctx.rotate(tilt);
      ctx.fillStyle = i % 3 === 0 ? "#c96e35" : i % 3 === 1 ? "#2c7a88" : "#d9a94e";
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(50, 32, 16, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawSecondaryPinwheel() {
    const px = 428;
    const py = 276;
    drawWoodBeam(px - 3, py, 6, 112, "#5c3d24", "#7e5636");

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(state.rotorAngle * 2.1);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = i % 2 === 0 ? "#2c7a88" : "#e3b864";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(24, -10);
      ctx.lineTo(18, -28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#5c3d24";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawLanterns(mood) {
    for (const l of state.lanterns) {
      const bx = l.x + Math.sin(l.angle) * l.len;
      const by = l.y + Math.cos(l.angle) * l.len;

      // Chain
      ctx.strokeStyle = "#3f3228";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Warm glow
      const glowR = 26 + mood.lanternGlow * 28;
      const lg = ctx.createRadialGradient(bx, by + 6, 2, bx, by + 6, glowR);
      lg.addColorStop(0, `rgba(255, 224, 130, ${0.28 + mood.lanternGlow * 0.55})`);
      lg.addColorStop(1, "rgba(255, 190, 90, 0)");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(bx, by + 6, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Lantern body
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-l.angle * 0.7);
      ctx.fillStyle = "#4d3828";
      ctx.fillRect(-7, -2, 14, 4);
      ctx.fillStyle = `rgba(255, 228, 150, ${0.65 + mood.lanternGlow * 0.35})`;
      ctx.fillRect(-6, 2, 12, 14);
      ctx.strokeStyle = "#4d3828";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-6, 2, 12, 14);
      ctx.fillStyle = "#4d3828";
      ctx.fillRect(-8, 16, 16, 3);
      ctx.restore();
    }
  }

  function drawWindStreaksAndPollen() {
    // Wind ribbons
    const alpha = 0.08 + state.wind * 0.24;
    ctx.strokeStyle = `rgba(255, 252, 242, ${alpha})`;
    ctx.lineWidth = 1.6 + state.wind * 1.1;
    ctx.lineCap = "round";

    for (const r of windRibbons) {
      ctx.beginPath();
      const yWave = Math.sin(state.time * 2 + r.phase) * 9;
      ctx.moveTo(r.x, r.y + yWave);
      ctx.bezierCurveTo(
        r.x + r.len * 0.35,
        r.y - 12 + yWave,
        r.x + r.len * 0.65,
        r.y + 12 + yWave,
        r.x + r.len,
        r.y + yWave
      );
      ctx.stroke();
    }

    // Floating sunlit pollen motes
    ctx.fillStyle = "rgba(255, 248, 222, 0.7)";
    for (const p of pollen) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Update simulation
  let lastTs = performance.now();
  function update(dt) {
    state.time += dt;

    // Gust decay, layered turbulence & effective wind force
    state.gustEnergy = Math.max(0, state.gustEnergy - dt * 0.42);
    const naturalBreeze =
      Math.sin(state.time * 0.9) * 0.045 +
      Math.sin(state.time * 2.1) * 0.025 +
      Math.sin(state.time * 5.7) * 0.018 * (0.4 + state.baseWind);
    const targetWind = Math.max(0, Math.min(1.6, state.baseWind + naturalBreeze + state.gustEnergy));
    state.wind += (targetWind - state.wind) * Math.min(1, dt * 3.5);

    // Subtle unstable wind turbulence for crosswind buffeting
    const turbulence = Math.sin(state.time * 7.3) * Math.cos(state.time * 3.9) * state.wind * 0.35;

    if (audioCtx && windGain && state.soundOn) {
      windGain.gain.setTargetAtTime(0.012 + state.wind * 0.042, audioCtx.currentTime, 0.1);
    }

    // Windmill rotor: quadratic wind drive torque vs. aerodynamic drag & bearing friction
    const windDriveTorque = state.wind * state.wind * 3.2 + turbulence * 0.45;
    const rotorSign = Math.abs(state.rotorVel) > 0.02 ? Math.sign(state.rotorVel) : 0;
    const aeroDrag = rotorSign * state.rotorVel * state.rotorVel * 0.24;
    const rotorFriction = rotorSign * 0.18;
    state.rotorVel += (windDriveTorque - aeroDrag - rotorFriction) * dt;
    state.rotorVel = Math.max(0, Math.min(4.8, state.rotorVel));
    state.rotorAngle += state.rotorVel * dt;

    // Cistern & channel flow
    const targetFlow = state.valveOpen && state.cisternLevelLeft > 0.12 ? 1.0 : 0.0;
    state.channelFlow += (targetFlow - state.channelFlow) * Math.min(1, dt * 2.2);

    // Keyboard input torque for individual momentum cranks
    const inputTorqueMag = state.keys.has("ShiftLeft") || state.keys.has("ShiftRight") ? 13.5 : 8.2;
    const torqueInput = { a: 0, b: 0 };
    if (state.keys.has("KeyD") || state.keys.has("KeyE")) torqueInput.a += inputTorqueMag;
    if (state.keys.has("KeyA") || state.keys.has("KeyQ")) torqueInput.a -= inputTorqueMag;
    if (state.keys.has("ArrowRight") || state.keys.has("KeyL")) torqueInput.b += inputTorqueMag;
    if (state.keys.has("ArrowLeft") || state.keys.has("KeyJ")) torqueInput.b -= inputTorqueMag;

    // Elevation angle increases hydrodynamic lifting resistance: sin(elevation)
    const liftFactor = Math.sin((state.screwElevation * Math.PI) / 180);

    // Update both independent pump flywheels using rigid-body rotational momentum
    for (const key of ["a", "b"]) {
      const p = state.pumps[key];
      const windAssistTorque = (state.rotorVel * (key === "a" ? 0.55 : 0.42)) * 0.65;

      if (state.dragPump !== key) {
        // Resistance torques: bearing Coulomb friction + quadratic water-load drag
        const sign = Math.abs(p.vel) > 0.02 ? Math.sign(p.vel) : 0;
        const bearingFriction = sign * (0.28 + 0.14 * liftFactor);
        const waterLoadDrag = sign * (p.vel * p.vel) * (0.048 * liftFactor);
        const netTorque = torqueInput[key] + windAssistTorque - bearingFriction - waterLoadDrag;

        if (PHYS && PHYS.integrateRotor) {
          PHYS.integrateRotor(p, netTorque, dt);
        } else {
          p.vel += (netTorque / (p.inertia || 1.1)) * dt;
          p.vel *= Math.pow(0.92, dt);
          p.vel = Math.max(-10, Math.min(10, p.vel));
          p.angle += p.vel * dt;
        }
        // Clean dead-zone stop when nearly stationary with no input
        if (Math.abs(torqueInput[key]) < 0.01 && Math.abs(windAssistTorque) < 0.05 && Math.abs(p.vel) < 0.03) {
          p.vel = 0;
        }
      }

      const pumpSpeed = Math.max(0, p.vel);
      p.phase = (p.phase + pumpSpeed * dt * 0.85) % 12;
      const targetPumpFlow = Math.min(1, pumpSpeed / 3.6);
      p.flow += (targetPumpFlow - p.flow) * Math.min(1, dt * 3.0);
    }

    // Update live RPM readouts & mechanical alignment status badge
    rpmAEl.textContent = `${Math.round(Math.abs(state.pumps.a.vel) * 9.5)} rpm`;
    rpmBEl.textContent = `${Math.round(Math.abs(state.pumps.b.vel) * 9.5)} rpm`;

    const angleOk = state.screwElevation >= 54 && state.screwElevation <= 60;
    const revA = state.pumps.a.vel < -0.25;
    const revB = state.pumps.b.vel < -0.25;
    if (alignBadgeEl) {
      if (!angleOk) {
        alignBadgeEl.textContent = `Align Lift (54–60°)`;
        alignBadgeEl.classList.add("warn");
        alignBadgeEl.classList.remove("ok");
      } else if (revA || revB) {
        alignBadgeEl.textContent = `Reverse Spin`;
        alignBadgeEl.classList.add("warn");
        alignBadgeEl.classList.remove("ok");
      } else {
        alignBadgeEl.textContent = `Aligned`;
        alignBadgeEl.classList.remove("warn");
        alignBadgeEl.classList.add("ok");
      }
    }

    // Archimedes screws refill their respective cisterns independently
    const refillLeft = state.pumps.a.flow * 0.045;
    const refillRight = state.pumps.b.flow * 0.032;
    const drain = state.channelFlow * 0.028;
    state.cisternLevelLeft = Math.max(0.15, Math.min(0.92, state.cisternLevelLeft + (refillLeft - drain) * dt));
    state.cisternLevelRight = Math.max(0.28, Math.min(0.90, state.cisternLevelRight + (refillRight - 0.014) * dt));

    // Legacy screwPhase sync for any secondary visuals
    state.screwPhase = state.pumps.a.phase;
    for (let i = 0; i < screwDrops.length; i++) {
      screwDrops[i] = (screwDrops[i] + state.rotorVel * dt * 0.12) % 1;
    }

    // Waterwheel driven by waterfall
    const targetWheelVel = state.channelFlow * 1.55;
    state.wheelVel += (targetWheelVel - state.wheelVel) * Math.min(1, dt * 1.6);
    state.wheelAngle += state.wheelVel * dt;

    // Splash droplets under waterfall
    if (state.channelFlow > 0.15 && Math.random() < 0.45 * state.channelFlow) {
      droplets.push({
        x: 552 + (Math.random() - 0.5) * 20,
        y: 636,
        vx: (Math.random() - 0.5) * 2.8,
        vy: -1.6 - Math.random() * 2.6,
        r: 1.8 + Math.random() * 2.2,
        alpha: 0.85,
      });
    }

    // Water Parcel System: spawn at submerged intake, ride helical chambers, arc into upper cisterns
    const pumpMeta = {
      a: { pivotX: 482, pivotY: 646, len: 410, deg: state.screwElevation, dir: -1, targetY: 252, refill: "cisternLevelLeft" },
      b: { pivotX: 985, pivotY: 646, len: 390, deg: Math.max(46, state.screwElevation - 4), dir: 1, targetY: 258, refill: "cisternLevelRight" },
    };

    for (const key of ["a", "b"]) {
      const p = state.pumps[key];
      const spawnKey = key === "a" ? "parcelSpawnA" : "parcelSpawnB";
      if (p.vel > 0.25 && state.parcels.length < 44) {
        state[spawnKey] += p.vel * dt;
        if (state[spawnKey] >= 0.85) {
          state[spawnKey] = 0;
          const m = pumpMeta[key];
          state.parcels.push({
            pumpKey: key,
            stage: "chamber",
            s: 0.02,
            x: m.pivotX,
            y: m.pivotY,
            vx: 0,
            vy: 0,
            radius: 4.4 + Math.random() * 1.4,
            alpha: 0.92,
          });
        }
      }
    }

    const g = PHYS ? PHYS.CONFIG.gravity : 470;
    for (let i = state.parcels.length - 1; i >= 0; i--) {
      const pc = state.parcels[i];
      const p = state.pumps[pc.pumpKey];
      const m = pumpMeta[pc.pumpKey];
      const rad = (m.deg * Math.PI) / 180;
      const dx = Math.cos(rad) * m.dir;
      const dy = -Math.sin(rad);
      const isAligned = state.screwElevation >= 54 && state.screwElevation <= 60;

      if (pc.stage === "chamber") {
        // Advance through rotating helical chamber based on pump angular velocity
        pc.s += Math.max(0, p.vel) * dt * 0.14;
        const bob = Math.sin(pc.s * 24 - p.phase * 2) * 5;
        pc.x = m.pivotX + dx * (pc.s * m.len) + dy * bob;
        pc.y = m.pivotY + dy * (pc.s * m.len) - dx * bob;

        // Eject from upper brass discharge spout
        if (pc.s >= 1.0) {
          pc.stage = "airborne";
          pc.x = m.pivotX + dx * m.len + 28 * m.dir;
          pc.y = m.pivotY + dy * m.len + 10;
          pc.vx = (isAligned ? 48 + p.flow * 36 : 95) * m.dir;
          pc.vy = isAligned ? -12 + Math.random() * 18 : 22;
          pc.willCollect = isAligned;
        }
      } else {
        // Free-fall arc into elevated collection cistern (or spill if misaligned)
        pc.vy += g * dt;
        pc.x += pc.vx * dt;
        pc.y += pc.vy * dt;
        pc.alpha = Math.max(0.2, pc.alpha - dt * 0.35);

        if (pc.y >= m.targetY + 24 || pc.alpha <= 0.22) {
          if (pc.willCollect) {
            state[m.refill] = Math.min(0.92, state[m.refill] + 0.0045);
          }
          state.parcels.splice(i, 1);
        }
      }
    }

    // Kinetic wave sculpture
    state.wavePhase += (1.2 + state.wind * 3.8) * dt;
    state.chimeEnergy = Math.max(0, state.chimeEnergy - dt * 0.65);

    // Swaying lanterns
    for (const l of state.lanterns) {
      const targetAngle = 0.06 + state.wind * 0.24;
      const accel = (targetAngle - l.angle) * 14 - l.vel * 2.2;
      l.vel += accel * dt;
      l.angle += l.vel * dt;
    }

    // Clouds & wind streaks
    for (const c of clouds) {
      c.x += (c.speed + state.wind * 26) * dt;
      if (c.x > VW + 180) c.x = -180;
    }
    for (const r of windRibbons) {
      r.x += (r.speed + state.wind * 220) * dt;
      if (r.x > VW + 80) {
        r.x = -r.len - Math.random() * 140;
        r.y = 70 + Math.random() * 540;
      }
    }
    for (const p of pollen) {
      p.x += (18 + state.wind * 95) * p.drift * dt;
      p.y += Math.sin(state.time * 1.8 + p.phase) * 18 * dt;
      if (p.x > VW + 30) p.x = -30;
      if (p.y > VH) p.y = 40;
      if (p.y < 0) p.y = VH * 0.7;
    }

    // Level progression evaluation
    if (PHYS && !state.allLevelsDone) {
      const lvl = PHYS.LEVELS[state.levelIndex];
      const res = lvl.check(state);
      levelTitleEl.textContent = lvl.name;
      levelGoalEl.textContent = lvl.goalText;
      levelFillEl.style.width = `${Math.round(res.progress * 100)}%`;

      if (res.done) {
        if (state.levelCompleteTimer === 0) {
          levelBanner.classList.add("complete");
          playChime(783.99);
        }
        state.levelCompleteTimer += dt;
        if (state.levelCompleteTimer > 1.6) {
          state.levelCompleteTimer = 0;
          levelBanner.classList.remove("complete");
          if (state.levelIndex + 1 < PHYS.LEVELS.length) {
            state.levelIndex += 1;
          } else {
            state.allLevelsDone = true;
            levelTitleEl.textContent = "All Levels Complete";
            levelGoalEl.textContent = "Free-play workshop unlocked — enjoy!";
            levelFillEl.style.width = "100%";
          }
        }
      } else {
        state.levelCompleteTimer = 0;
        levelBanner.classList.remove("complete");
      }
    }
  }

  function drawWaterParcels() {
    for (const pc of state.parcels) {
      const r = pc.radius;
      ctx.save();
      ctx.globalAlpha = pc.alpha;
      ctx.fillStyle = pc.stage === "chamber" ? "#47d1dc" : "#78eaf2";
      ctx.beginPath();
      ctx.arc(pc.x, pc.y, r, 0, Math.PI * 2);
      ctx.fill();

      // Glossy highlight dot
      ctx.fillStyle = "rgba(240, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(pc.x - r * 0.28, pc.y - r * 0.28, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function render() {
    const mood = MOODS[state.moodIndex];
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(viewScale, viewScale);

    drawSkyAndBackdrop(mood);
    drawTerraceFoundation();
    drawWoodenPlatforms();
    drawArchimedesScrew();
    drawWaterParcels();
    drawUpperCisternsAndChannels();
    drawWaterwheel();
    drawGearTrain();
    drawSecondaryPinwheel();
    drawMainWindmill();
    drawKineticWaveSculpture();
    drawLanterns(mood);
    drawWindStreaksAndPollen();

    // Subtle atmospheric lighting tint
    if (mood.tint !== "rgba(255, 255, 255, 0.0)") {
      ctx.fillStyle = mood.tint;
      ctx.fillRect(-offsetX / viewScale, -offsetY / viewScale, VW + (offsetX / viewScale) * 2, VH + (offsetY / viewScale) * 2);
    }

    ctx.restore();
  }

  // Fixed-timestep physics accumulator for deterministic rotational stability
  let accumulator = 0;
  function loop(ts) {
    const frameDt = Math.min((ts - lastTs) / 1000, PHYS ? PHYS.CONFIG.maxFrameDt : 0.05);
    lastTs = ts;
    const step = PHYS ? PHYS.CONFIG.fixedDt : 1 / 60;
    accumulator += frameDt;
    while (accumulator >= step) {
      update(step);
      accumulator -= step;
    }
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
