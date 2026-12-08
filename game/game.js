'use strict';
/* NEON NIGHTS PINBALL — original table, custom 2D physics, Canvas 2D only.
   No external assets, no network requests, no libraries. */
(function () {
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 720, H = 960, BALL_R = 11;
  var GRAV = 1500;                 // px / s^2
  var FIXED = 1 / 120;             // fixed physics step

  // ---------- deterministic pseudo-random (fixed seed, for stable screenshots) ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rng = mulberry32(20261208);
  var stars = [];
  for (var i = 0; i < 130; i++) {
    stars.push({ x: rng() * W, y: rng() * H, r: 0.6 + rng() * 1.9, tw: rng() * 6.28, c: rng() < 0.7 ? '#ffffff' : (rng() < 0.5 ? '#22e6ff' : '#ffd166') });
  }

  // ---------- DOM ----------
  function $(id) { return document.getElementById(id); }
  var hudScore = $('hud-score'), hudHi = $('hud-hi'), hudMult = $('hud-mult'),
      hudBonus = $('hud-bonus'), hudBalls = $('hud-balls'), hudCombo = $('hud-combo'),
      btnSound = $('btn-sound'), btnPause = $('btn-pause'), btnStart = $('btn-start');

  // ---------- audio: synthesized WebAudio, OFF by default ----------
  var soundOn = false, actx = null;
  function audio() {
    if (!soundOn) return null;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch (e) { return null; }
  }
  function tone(freq, dur, type, vol, slideTo) {
    var ac = audio(); if (!ac) return;
    try {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.08, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur + 0.02);
    } catch (e) {}
  }
  function sfx(name) {
    if (!soundOn) return;
    if (name === 'bumper') tone(520 + Math.random() * 120, 0.09, 'square', 0.09, 900);
    else if (name === 'sling') tone(220, 0.07, 'square', 0.07, 320);
    else if (name === 'flipper') tone(180, 0.05, 'triangle', 0.06, 260);
    else if (name === 'lane') tone(880, 0.12, 'sine', 0.09, 1320);
    else if (name === 'target') tone(660, 0.08, 'square', 0.08, 440);
    else if (name === 'launch') tone(200, 0.35, 'sawtooth', 0.07, 900);
    else if (name === 'drain') { tone(320, 0.5, 'sawtooth', 0.08, 70); }
    else if (name === 'jackpot') { tone(523, 0.12, 'square', 0.1); setTimeout(function () { tone(659, 0.12, 'square', 0.1); }, 110); setTimeout(function () { tone(784, 0.12, 'square', 0.1); }, 220); setTimeout(function () { tone(1046, 0.3, 'square', 0.11); }, 330); }
    else if (name === 'multiball') { tone(392, 0.1, 'square', 0.1); setTimeout(function () { tone(523, 0.1, 'square', 0.1); }, 100); setTimeout(function () { tone(659, 0.22, 'square', 0.1); }, 200); }
    else if (name === 'tilt') tone(140, 0.6, 'sawtooth', 0.1, 55);
    else if (name === 'save') { tone(784, 0.1, 'sine', 0.09); setTimeout(function () { tone(988, 0.18, 'sine', 0.09); }, 100); }
  }
  function setSound(on) {
    soundOn = !!on;
    btnSound.textContent = 'SOUND: ' + (soundOn ? 'ON' : 'OFF');
    if (soundOn) audio();
  }

  // ---------- high score ----------
  var HI_KEY = 'neonNightsPinballHi';
  function loadHi() { try { return parseInt(localStorage.getItem(HI_KEY) || '0', 10) || 0; } catch (e) { return 0; } }
  function saveHi(v) { try { localStorage.setItem(HI_KEY, String(v)); } catch (e) {} }

  // ---------- game state ----------
  var state = 'menu';            // menu | playing | drain | gameover
  var paused = false;
  var score = 0, displayedScore = 0, hiScore = loadHi();
  var bonus = 0, multiplier = 1, multTimer = 0;
  var currentBall = 1, ballsPerGame = 3;
  var ballSaveUntil = 0, now = 0;         // now = seconds since page load (game clock)
  var skillArmed = false, skillTimer = 0;
  var combo = 0, comboTimer = 0;
  var tiltUntil = 0, tiltWarn = 0;
  var nudges = [];                          // timestamps of recent nudges
  var shake = 0;
  var plungerPower = 0, plungerCharging = false;
  var drainTimer = 0, drainInfo = null;
  var multiball = { active: false, until: 0, balls: 0 };
  var rampLit = false;                      // jackpot ramp lit during multiball
  var neoCompletions = 0, dropCompletions = 0;
  var banners = [];                         // {text, sub, t, dur}
  var particles = [], popups = [];
  var time = 0;

  // feature lights
  var neo = [false, false, false];          // N E O top lanes
  var drops = [true, true, true];           // drop targets up?
  var inlanes = [false, false];             // left, right inlane lit
  var flash = { bumpers: [0, 0, 0], spinner: 0 };

  // ---------- table geometry ----------
  var ARC_C = { x: 360, y: 320 }, ARC_R = 320;
  // wall segments (physical). x=40 left, x=640 plunger divider, x=680 right.
  var walls = [
    { x1: 40, y1: 320, x2: 40, y2: 720 },      // left wall
    { x1: 680, y1: 320, x2: 680, y2: 905 },    // right outer wall
    { x1: 640, y1: 320, x2: 640, y2: 905 },    // plunger lane divider
    { x1: 40, y1: 720, x2: 260, y2: 862 },     // left funnel -> left flipper pivot
    { x1: 640, y1: 720, x2: 460, y2: 862 },    // right funnel -> right flipper pivot
    { x1: 40, y1: 905, x2: 40, y2: 935 },      // left drain lip
    { x1: 680, y1: 905, x2: 680, y2: 935 },
    { x1: 640, y1: 905, x2: 680, y2: 905 },    // plunger lane floor (ball rests here)
    { x1: 108, y1: 690, x2: 108, y2: 775 },    // left lane dividers
    { x1: 178, y1: 705, x2: 178, y2: 790 },
    { x1: 612, y1: 690, x2: 612, y2: 775 },    // right lane dividers
    { x1: 542, y1: 705, x2: 542, y2: 790 }
  ];
  var bumpers = [
    { x: 275, y: 415, r: 27, flash: 0 },
    { x: 445, y: 415, r: 27, flash: 0 },
    { x: 360, y: 325, r: 27, flash: 0 }
  ];
  var posts = [ { x: 205, y: 600, r: 8 }, { x: 515, y: 600, r: 8 }, { x: 360, y: 690, r: 8 } ];
  var slings = [
    { x1: 190, y1: 750, x2: 252, y2: 812, kickX: 300, kickY: 60, flash: 0 },   // left
    { x1: 530, y1: 750, x2: 468, y2: 812, kickX: -300, kickY: 60, flash: 0 }   // right
  ];
  // drop targets: left bank, rects
  var dropTargets = [
    { x: 56, y: 545, w: 30, h: 16, up: true },
    { x: 56, y: 605, w: 30, h: 16, up: true },
    { x: 56, y: 665, w: 30, h: 16, up: true }
  ];
  var neoLanes = [
    { x: 270, y: 285, r: 22, letter: 'N' },
    { x: 360, y: 270, r: 22, letter: 'E' },
    { x: 450, y: 285, r: 22, letter: 'O' }
  ];
  var spinner = { x: 600, y: 505, angle: 0, spin: 0, cool: 0 };
  // sensor rects: {x,y,w,h, cool, onEnter}
  var sensors = [];
  function sensor(x, y, w, h, kind) { return { x: x, y: y, w: w, h: h, kind: kind, cool: 0, inside: false }; }
  sensors.push(sensor(48, 395, 55, 75, 'orbit'));      // left orbit lane
  sensors.push(sensor(545, 400, 78, 58, 'ramp'));      // ramp gate (upper right)
  sensors.push(sensor(575, 472, 52, 66, 'spinner'));   // spinner
  sensors.push(sensor(48, 730, 55, 62, 'outL'));       // left outlane
  sensors.push(sensor(122, 762, 55, 62, 'inL'));       // left inlane
  sensors.push(sensor(543, 762, 55, 62, 'inR'));       // right inlane
  sensors.push(sensor(598, 730, 38, 58, 'outR'));      // right outlane

  // flippers
  function makeFlipper(px, py, side) {
    return { px: px, py: py, side: side, len: 88, angle: side === 'L' ? -0.49 : Math.PI + 0.49,
             rest: side === 'L' ? -0.49 : Math.PI + 0.49,
             active: side === 'L' ? -1.08 : Math.PI + 1.08,
             pressed: false, omega: 0, prevAngle: side === 'L' ? -0.49 : Math.PI + 0.49 };
  }
  var flipL = makeFlipper(260, 862, 'L');
  var flipR = makeFlipper(460, 862, 'R');
  function flipperTip(f) { return { x: f.px + Math.cos(f.angle) * f.len, y: f.py + Math.sin(f.angle) * f.len }; }

  // balls
  function makeBall(x, y, vx, vy) { return { x: x, y: y, vx: vx || 0, vy: vy || 0, r: BALL_R, trail: [], stuck: 0 }; }
  var balls = [makeBall(660, 878, 0, 0)];   // parked in plunger lane
  var ballInPlunger = true;

  // ---------- helpers ----------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
  function addScore(base, x, y, label) {
    var pts = Math.round(base * multiplier * (multiball.active ? 2 : 1));
    score += pts;
    if (x !== undefined) popups.push({ x: x, y: y, text: '+' + pts + (label ? ' ' + label : ''), life: 1.1, max: 1.1 });
    bumpCombo();
    return pts;
  }
  function bumpCombo() {
    if (comboTimer > 0) combo++; else combo = 1;
    comboTimer = 2.5;
  }
  function banner(text, sub, dur) {
    banners.push({ text: text, sub: sub || '', t: 0, dur: dur || 1.8 });
    if (banners.length > 3) banners.shift();
  }
  function burst(x, y, color, n, speed) {
    for (var i = 0; i < (n || 14); i++) {
      var a = rng() * 6.283, s = (speed || 260) * (0.4 + rng() * 0.8);
      particles.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.5 + rng() * 0.5, max: 1, color: color, size: 2 + rng() * 3 });
    }
  }
  function tilted() { return now < tiltUntil; }
  function nudge(dir) {
    if (state !== 'playing' || paused || tilted()) return;
    var t = now;
    nudges = nudges.filter(function (n) { return t - n < 5; });
    nudges.push(t);
    if (nudges.length >= 3) {
      tiltUntil = t + 3; nudges = [];
      banner('TILT!', 'flippers dead — 3s', 2.2); sfx('tilt'); shake = 10;
      return;
    }
    if (nudges.length === 2) banner('TILT WARNING', 'one more nudge = TILT', 1.4);
    for (var i = 0; i < balls.length; i++) { balls[i].vx += dir * 300; balls[i].vy -= 90; }
    shake = Math.max(shake, 3);
  }

  // ---------- physics helpers ----------
  function collideSegment(b, s, rest, kick) {
    var dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((b.x - s.x1) * dx + (b.y - s.y1) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    var cx = s.x1 + dx * t, cy = s.y1 + dy * t;
    var nx = b.x - cx, ny = b.y - cy;
    var d = Math.sqrt(nx * nx + ny * ny);
    if (d >= b.r || d === 0) return false;
    nx /= d; ny /= d;
    b.x = cx + nx * b.r; b.y = cy + ny * b.r;
    var vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + rest) * vn * nx; b.vy -= (1 + rest) * vn * ny;
      if (kick) { b.vx += kick.x; b.vy += kick.y; }
    }
    return true;
  }
  function collideCircle(b, c, rest, kickSpeed) {
    var nx = b.x - c.x, ny = b.y - c.y;
    var d = Math.sqrt(nx * nx + ny * ny), min = b.r + c.r;
    if (d >= min || d === 0) return false;
    nx /= d; ny /= d;
    b.x = c.x + nx * min; b.y = c.y + ny * min;
    var vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + rest) * vn * nx; b.vy -= (1 + rest) * vn * ny;
      var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (kickSpeed && sp < kickSpeed) { b.vx = nx * kickSpeed; b.vy = ny * kickSpeed; }
    }
    return true;
  }
  function collideFlipper(b, f) {
    var tip = flipperTip(f);
    var dx = tip.x - f.px, dy = tip.y - f.py;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((b.x - f.px) * dx + (b.y - f.py) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    var cx = f.px + dx * t, cy = f.py + dy * t;
    var nx = b.x - cx, ny = b.y - cy;
    var d = Math.sqrt(nx * nx + ny * ny), min = b.r + 12;
    if (d >= min || d === 0) return false;
    nx /= d; ny /= d;
    b.x = cx + nx * min; b.y = cy + ny * min;
    // surface point velocity from flipper rotation: v = omega x r
    var rx = cx - f.px, ry = cy - f.py;
    var pvx = -f.omega * ry, pvy = f.omega * rx;
    var rvx = b.vx - pvx, rvy = b.vy - pvy;
    var vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      b.vx -= 1.25 * vn * nx; b.vy -= 1.25 * vn * ny;
      // add a share of the flipper's own motion so a flip really launches the ball
      b.vx += pvx * 0.55; b.vy += pvy * 0.55;
    }
    return true;
  }
  function collideDropTarget(b, tg) {
    if (!tg.up) return false;
    var cx = clamp(b.x, tg.x, tg.x + tg.w), cy = clamp(b.y, tg.y, tg.y + tg.h);
    var nx = b.x - cx, ny = b.y - cy;
    var d = Math.sqrt(nx * nx + ny * ny);
    if (d >= b.r) return false;
    if (d === 0) { ny = -1; d = 1; } else { nx /= d; ny /= d; }
    b.x = cx + nx * b.r; b.y = cy + ny * b.r;
    var vn = b.vx * nx + b.vy * ny;
    if (vn < 0) { b.vx -= 1.4 * vn * nx; b.vy -= 1.4 * vn * ny; }
    hitDropTarget(tg, b.x, b.y);
    return true;
  }

  // ---------- feature hits ----------
  function hitBumper(i, b) {
    var bp = bumpers[i];
    bp.flash = 1;
    addScore(100, bp.x, bp.y - 34, 'BUMPER');
    burst(bp.x, bp.y, i === 2 ? '#ffd166' : '#22e6ff', 16, 300);
    shake = Math.max(shake, 4);
    sfx('bumper');
  }
  function hitDropTarget(tg, x, y) {
    tg.up = false;
    addScore(250, x, y - 20, 'TARGET');
    burst(x, y, '#ffd166', 12, 240);
    sfx('target');
    if (dropTargets.every(function (t) { return !t.up; })) {
      dropCompletions++;
      addScore(5000, 180, 600, 'BANK BONUS');
      banner('BANK CLEAR!', '+5000  ·  JACKPOT lit', 2);
      dropTargets.forEach(function (t) { t.up = true; });
      if (dropCompletions >= 2 && !multiball.active) startMultiball('DROP TARGETS x2');
    }
  }
  function hitNeoLane(i, b) {
    if (neo[i]) return;
    neo[i] = true;
    addScore(500, neoLanes[i].x, neoLanes[i].y - 28, neoLanes[i].letter);
    burst(neoLanes[i].x, neoLanes[i].y, '#b537f2', 10, 200);
    sfx('lane');
    if (skillArmed) {
      skillArmed = false;
      addScore(2000, 360, 240, 'SKILL SHOT');
      banner('SKILL SHOT!', '+2000', 1.8); sfx('jackpot');
    }
    if (neo.every(function (v) { return v; })) {
      neoCompletions++;
      neo = [false, false, false];
      multiplier = Math.min(5, multiplier + 1);
      multTimer = 10;
      banner('N-E-O COMPLETE!', 'multiplier x' + multiplier, 1.8);
      sfx('multiball');
      if (neoCompletions >= 2 && !multiball.active) startMultiball('N-E-O x2');
    }
  }
  function startMultiball(reason) {
    multiball.active = true; multiball.until = now + 30; multiball.balls = 2;
    rampLit = true;
    banner('MULTIBALL!', reason + ' · scoring x2 · 30s', 2.4);
    sfx('multiball');
    burst(360, 480, '#ff4fd8', 30, 420);
    var extra = makeBall(360, 300, 140, -260);
    balls.push(extra);
    ballInPlunger = false;
  }
  function onSensor(s, b) {
    if (s.cool > 0) return;
    if (s.kind === 'orbit') {
      if (b.vy <= 0) return;               // only count the downward left-orbit pass
      s.cool = 2; addScore(1000, 90, 430, 'ORBIT'); banner('ORBIT!', '+1000', 1.2); sfx('lane');
    } else if (s.kind === 'ramp') {
      if (b.vy >= -40) return;             // ramp shot is an upward shot
      s.cool = 1.5;
      if (multiball.active && rampLit) {
        rampLit = false;
        addScore(10000, 580, 420, 'JACKPOT');
        banner('JACKPOT!', '+10000', 2.4); sfx('jackpot');
        burst(580, 420, '#ffd166', 36, 460); shake = 9;
      } else {
        addScore(1500, 580, 420, 'RAMP');
        bonus += 500;
        banner('RAMP!', '+1500', 1.2); sfx('lane');
        burst(580, 420, '#ffd166', 14, 260);
      }
    } else if (s.kind === 'spinner') {
      s.cool = 0.45; spinner.spin = Math.min(28, spinner.spin + 9);
      addScore(100, 600, 505, 'SPIN'); sfx('sling');
    } else if (s.kind === 'outL' || s.kind === 'outR') {
      s.cool = 1; addScore(250, b.x, b.y - 20, s.kind === 'outL' ? 'OUTLANE' : 'OUTLANE'); sfx('lane');
    } else if (s.kind === 'inL' || s.kind === 'inR') {
      s.cool = 1;
      var idx = s.kind === 'inL' ? 0 : 1;
      addScore(250, b.x, b.y - 20, 'INLANE'); sfx('lane');
      if (!inlanes[idx]) {
        inlanes[idx] = true;
        if (inlanes[0] && inlanes[1]) {
          inlanes = [false, false];
          multiplier = Math.min(5, multiplier + 1); multTimer = 10;
          banner('INLANES LIT!', 'multiplier x' + multiplier, 1.6);
        }
      }
    }
  }
  function checkSensors(b) {
    // NEO rollover lanes (circles, pass-through)
    for (var i = 0; i < neoLanes.length; i++) {
      var L = neoLanes[i];
      if (dist2(b.x, b.y, L.x, L.y) < (L.r + b.r) * (L.r + b.r)) hitNeoLane(i, b);
    }
    for (var j = 0; j < sensors.length; j++) {
      var s = sensors[j];
      var inside = b.x > s.x && b.x < s.x + s.w && b.y > s.y && b.y < s.y + s.h;
      if (inside && !s.inside) onSensor(s, b);
      s.inside = inside;
    }
  }

  // ---------- physics step ----------
  function stepBall(b, dt) {
    b.vy += GRAV * dt;
    // mild air drag so the ball never accelerates forever
    b.vx *= 0.9995; b.vy *= 0.9995;
    b.x += b.vx * dt; b.y += b.vy * dt;
    // top dome arc: only above the arc centre height
    if (b.y < ARC_C.y) {
      var dx = b.x - ARC_C.x, dy = b.y - ARC_C.y;
      var d = Math.sqrt(dx * dx + dy * dy), max = ARC_R - b.r;
      if (d > max && d > 0) {
        var nx = dx / d, ny = dy / d;
        b.x = ARC_C.x + nx * max; b.y = ARC_C.y + ny * max;
        var vn = b.vx * nx + b.vy * ny;
        if (vn > 0) { b.vx -= 1.5 * vn * nx; b.vy -= 1.5 * vn * ny; }
      }
    }
    // walls
    for (var i = 0; i < walls.length; i++) collideSegment(b, walls[i], 0.35);
    // slingshots (kick faces)
    for (var k = 0; k < slings.length; k++) {
      var sg = slings[k];
      if (collideSegment(b, sg, 0.3, { x: sg.kickX, y: sg.kickY })) {
        sg.flash = 1;
        addScore(50, b.x, b.y - 20, 'SLING');
        burst(b.x, b.y, '#ff4fd8', 8, 200);
        sfx('sling');
      }
    }
    // bumpers
    for (var m = 0; m < bumpers.length; m++) {
      if (collideCircle(b, bumpers[m], 0.55, 430)) hitBumper(m, b);
    }
    // posts
    for (var p = 0; p < posts.length; p++) collideCircle(b, posts[p], 0.6, 0);
    // drop targets
    for (var t = 0; t < dropTargets.length; t++) collideDropTarget(b, dropTargets[t]);
    // flippers
    collideFlipper(b, flipL); collideFlipper(b, flipR);
    // sensors
    checkSensors(b);
    // hard table bounds (safety net — the drain is y > 935, handled by caller)
    if (b.x < 40 + b.r) { b.x = 40 + b.r; if (b.vx < 0) b.vx = -b.vx * 0.35; }
    if (b.x > 680 - b.r) { b.x = 680 - b.r; if (b.vx > 0) b.vx = -b.vx * 0.35; }
    // trail
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 14) b.trail.shift();
    // stuck detection (not in plunger)
    var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (sp < 6 && !(b.x > 640 && b.y > 840)) { b.stuck += dt; if (b.stuck > 4) { b.vy = -260; b.vx = (rng() - 0.5) * 160; b.stuck = 0; } }
    else b.stuck = 0;
  }
  function stepBalls(dt) {
    // ball-ball collision (multiball)
    for (var i = 0; i < balls.length; i++) {
      for (var j = i + 1; j < balls.length; j++) {
        var a = balls[i], c = balls[j];
        var dx = c.x - a.x, dy = c.y - a.y;
        var d = Math.sqrt(dx * dx + dy * dy), min = a.r + c.r;
        if (d > 0 && d < min) {
          var nx = dx / d, ny = dy / d, push = (min - d) / 2;
          a.x -= nx * push; a.y -= ny * push; c.x += nx * push; c.y += ny * push;
          var vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
          if (vn < 0) { var imp = -vn; a.vx -= imp * nx; a.vy -= imp * ny; c.vx += imp * nx; c.vy += imp * ny; }
        }
      }
    }
    for (var k = 0; k < balls.length; k++) stepBall(balls[k], dt);
    // drain check
    for (var d2 = balls.length - 1; d2 >= 0; d2--) {
      if (balls[d2].y > 935) {
        balls.splice(d2, 1);
        if (balls.length === 0 && state === 'playing') onDrain();
        else if (balls.length === 0 && state !== 'playing') { /* menu/gameover: ignore */ }
      }
    }
    if (balls.length === 0 && state === 'playing') { /* onDrain already ran */ }
  }
  function updateFlippers(dt) {
    [flipL, flipR].forEach(function (f) {
      var target = (f.pressed && !tilted()) ? f.active : f.rest;
      var prev = f.angle;
      var speed = 22; // rad/s — fast snap
      var diff = target - f.angle;
      var step = clamp(diff, -speed * dt, speed * dt);
      f.angle += step;
      f.omega = (f.angle - prev) / dt;
      f.prevAngle = prev;
      if (Math.abs(diff) < 0.001) f.omega = 0;
    });
  }

  // ---------- game flow ----------
  function resetFeatures() {
    neo = [false, false, false]; drops = [true, true, true];
    dropTargets.forEach(function (t) { t.up = true; });
    inlanes = [false, false];
    multiplier = 1; multTimer = 0; bonus = 0;
    neoCompletions = 0; dropCompletions = 0;
    multiball = { active: false, until: 0, balls: 0 }; rampLit = false;
    combo = 0; comboTimer = 0; tiltUntil = 0; nudges = [];
    particles = []; popups = []; banners = [];
  }
  function parkBallInPlunger() {
    balls = [makeBall(660, 878, 0, 0)];
    ballInPlunger = true; plungerPower = 0; plungerCharging = false;
    skillArmed = true; skillTimer = 0;
    ballSaveUntil = 0;
  }
  function startGame() {
    score = 0; displayedScore = 0; currentBall = 1;
    resetFeatures();
    parkBallInPlunger();
    state = 'playing'; paused = false;
    banner('BALL 1', 'good luck — skill shot armed', 1.6);
    updateHUD();
  }
  function launchBall() {
    if (state !== 'playing' || paused || !ballInPlunger || balls.length === 0) return false;
    var b = balls[0];
    if (b.x < 640) return false;
    var power = plungerCharging ? plungerPower : 0.55;
    b.vy = -(620 + 980 * power);
    b.vx = 0;
    ballInPlunger = false;
    plungerCharging = false; plungerPower = 0;
    ballSaveUntil = now + 10;
    skillArmed = true; skillTimer = 15;
    sfx('launch');
    return true;
  }
  function onDrain() {
    if (state !== 'playing') return;
    // end-of-ball bonus
    var bonusPts = bonus;
    if (bonusPts > 0) { score += bonusPts; }
    displayedScore = score;
    bonus = 0; multiplier = 1; multTimer = 0;
    multiball.active = false; rampLit = false;
    if (now < ballSaveUntil) {
      banner('BALL SAVE!', 'ball returned — no ball lost', 1.8); sfx('save');
      if (bonusPts > 0) banner('BONUS +' + bonusPts, 'ball save', 1.6);
      parkBallInPlunger();
      state = 'playing';
      updateHUD();
      return;
    }
    if (bonusPts > 0) banner('BONUS +' + bonusPts, '', 1.4);
    sfx('drain');
    state = 'drain'; drainTimer = 1.4;
    drainInfo = { saved: false };
    updateHUD();
  }
  function afterDrain() {
    if (currentBall < ballsPerGame) {
      currentBall++;
      resetFeatures();
      parkBallInPlunger();
      state = 'playing';
      banner('BALL ' + currentBall, currentBall === ballsPerGame ? 'last ball!' : '', 1.6);
    } else {
      state = 'gameover';
      displayedScore = score;
      if (score > hiScore) { hiScore = score; saveHi(score); }
    }
    updateHUD();
  }
  function togglePause() {
    if (state !== 'playing' && !paused) return;
    paused = !paused;
    btnPause.textContent = paused ? 'RESUME' : 'PAUSE';
  }

  // ---------- input ----------
  var keys = {};
  function setFlipper(side, down) {
    var f = side === 'L' ? flipL : flipR;
    if (down && !f.pressed) sfx('flipper');
    f.pressed = down;
  }
  function pressFlipperPulse(side, ms) {
    setFlipper(side, true);
    setTimeout(function () { setFlipper(side, false); }, ms || 180);
  }
  function chargePlunger(on) {
    if (state !== 'playing' || !ballInPlunger) return;
    plungerCharging = on;
    if (!on && plungerPower > 0) launchBall();
    if (!on) plungerPower = 0;
  }
  window.addEventListener('keydown', function (e) {
    var k = e.key;
    if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', '/'].indexOf(k) >= 0) e.preventDefault();
    if (e.repeat) { keys[k] = true; return; }
    keys[k] = true;
    if (k === ' ') {
      if (state === 'menu') startGame();
      else if (state === 'gameover') startGame();
      else if (state === 'playing') chargePlunger(true);
    } else if (k === 'Enter') {
      if (state === 'menu' || state === 'gameover') startGame();
    } else if (k === 'z' || k === 'Z' || k === 'a' || k === 'A' || k === 'ArrowLeft') setFlipper('L', true);
    else if (k === '/' || k === 'd' || k === 'D' || k === 'ArrowRight') setFlipper('R', true);
    else if (k === 'ArrowDown') chargePlunger(true);
    else if (k === 'Shift') nudge(e.location === 2 || k === 'Shift' ? (e.code === 'ShiftRight' ? 1 : -1) : -1);
    else if (k === 'p' || k === 'P') togglePause();
    else if (k === 'm' || k === 'M') setSound(!soundOn);
    else if (k === 'r' || k === 'R') { if (state === 'gameover' || state === 'playing' || state === 'menu') startGame(); }
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key;
    keys[k] = false;
    if (k === ' ') chargePlunger(false);
    else if (k === 'z' || k === 'Z' || k === 'a' || k === 'A' || k === 'ArrowLeft') setFlipper('L', false);
    else if (k === '/' || k === 'd' || k === 'D' || k === 'ArrowRight') setFlipper('R', false);
    else if (k === 'ArrowDown') chargePlunger(false);
  });
  // mouse: left half = left flipper, right half = right flipper; plunger lane drag = charge
  var mousePlunger = false;
  function canvasPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }
  canvas.addEventListener('mousedown', function (e) {
    var p = canvasPos(e);
    if (state === 'menu' || state === 'gameover') { startGame(); return; }
    if (state !== 'playing' || paused) return;
    if (ballInPlunger && p.x > 640) { mousePlunger = true; plungerCharging = true; return; }
    if (p.x < W / 2) setFlipper('L', true); else setFlipper('R', true);
  });
  window.addEventListener('mouseup', function () {
    if (mousePlunger) { mousePlunger = false; chargePlunger(false); }
    setFlipper('L', false); setFlipper('R', false);
  });
  canvas.addEventListener('mousemove', function (e) {
    if (!mousePlunger) return;
    var p = canvasPos(e);
    plungerPower = clamp((878 - p.y) / 320, 0, 1);
  });
  btnSound.addEventListener('click', function () { setSound(!soundOn); });
  btnPause.addEventListener('click', function () { togglePause(); });
  btnStart.addEventListener('click', function () { startGame(); });

  // ---------- HUD ----------
  function updateHUD() {
    hudHi.textContent = hiScore.toLocaleString('en-US');
    hudMult.textContent = 'x' + multiplier + (multiball.active ? ' · 2BALL' : '');
    hudBonus.textContent = bonus.toLocaleString('en-US');
    hudCombo.textContent = combo > 1 ? combo + 'x' : '—';
    var dots = hudBalls.children;
    for (var i = 0; i < dots.length; i++) dots[i].className = 'dot' + (i < ballsPerGame - currentBall + 1 && state !== 'gameover' ? ' on' : '');
  }

  // ---------- update ----------
  function update(dt) {
    now += dt; time += dt;
    if (state === 'menu' || state === 'gameover') {
      // idle attract: gentle bumper twinkle + spinner drift
      spinner.angle += dt * 0.4;
      return;
    }
    if (paused) return;
    if (state === 'drain') {
      drainTimer -= dt;
      if (drainTimer <= 0) afterDrain();
      return;
    }
    if (state !== 'playing') return;
    // plunger charge
    if (plungerCharging) plungerPower = clamp(plungerPower + dt * 1.4, 0, 1);
    // timers
    if (multTimer > 0) { multTimer -= dt; if (multTimer <= 0) multiplier = 1; }
    if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) combo = 0; }
    if (skillTimer > 0) { skillTimer -= dt; if (skillTimer <= 0) skillArmed = false; }
    if (multiball.active && now > multiball.until) {
      multiball.active = false; rampLit = false;
      banner('MULTIBALL OVER', '', 1.4);
    }
    for (var i = 0; i < sensors.length; i++) if (sensors[i].cool > 0) sensors[i].cool -= dt;
    for (var b = 0; b < bumpers.length; b++) if (bumpers[b].flash > 0) bumpers[b].flash = Math.max(0, bumpers[b].flash - dt * 4);
    for (var s = 0; s < slings.length; s++) if (slings[s].flash > 0) slings[s].flash = Math.max(0, slings[s].flash - dt * 4);
    spinner.spin = Math.max(0, spinner.spin - dt * 6);
    spinner.angle += spinner.spin * dt + dt * 0.3;
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
    // particles / popups / banners
    for (var p = particles.length - 1; p >= 0; p--) {
      var pt = particles[p];
      pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 300 * dt;
      if (pt.life <= 0) particles.splice(p, 1);
    }
    for (var q = popups.length - 1; q >= 0; q--) {
      popups[q].life -= dt; popups[q].y -= 34 * dt;
      if (popups[q].life <= 0) popups.splice(q, 1);
    }
    for (var bn = banners.length - 1; bn >= 0; bn--) {
      banners[bn].t += dt;
      if (banners[bn].t > banners[bn].dur) banners.splice(bn, 1);
    }
    // skill shot disarms once the ball drops low without a lane
    if (skillArmed && balls.length && balls[0].y > 520) skillArmed = false;
    // physics substeps
    updateFlippers(dt);
    var steps = Math.max(1, Math.round(dt / FIXED));
    for (var st = 0; st < steps; st++) stepBalls(FIXED);
    // ball parked in plunger lane (fell back in during play): let the player relaunch
    if (balls.length === 1 && !ballInPlunger && balls[0].x > 644 && balls[0].y > 850) {
      var v = Math.sqrt(balls[0].vx * balls[0].vx + balls[0].vy * balls[0].vy);
      if (v < 40) { balls[0].x = 660; balls[0].y = 878; balls[0].vx = 0; balls[0].vy = 0; ballInPlunger = true; ballSaveUntil = now + 10; skillArmed = true; }
    }
    // HUD count-up
    if (displayedScore < score) displayedScore = Math.min(score, displayedScore + Math.max(1, Math.ceil((score - displayedScore) * 0.25)));
    else displayedScore = score;
    updateHUD();
  }

  // ---------- rendering ----------
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function glow(color, blur) { ctx.shadowColor = color; ctx.shadowBlur = blur; }
  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#12082e'); g.addColorStop(0.45, '#0a0420'); g.addColorStop(1, '#070312');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(time * 1.5 + s.tw);
      ctx.fillStyle = s.c;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawTable() {
    // playfield surface
    ctx.save();
    rr(28, 8, 664, 944, 46);
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1b0f3d'); g.addColorStop(0.5, '#150a30'); g.addColorStop(1, '#0d0620');
    ctx.fillStyle = g; ctx.fill();
    ctx.clip();
    // faint grid / star dust inside table
    ctx.globalAlpha = 0.10; ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 1;
    for (var gy = 120; gy < H; gy += 80) { ctx.beginPath(); ctx.moveTo(28, gy); ctx.lineTo(692, gy); ctx.stroke(); }
    ctx.globalAlpha = 1;
    // backglass title art in the dome
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    glow('#b537f2', 22);
    ctx.fillStyle = '#e9d5ff';
    ctx.font = '900 40px "Segoe UI", Arial, sans-serif';
    ctx.fillText('NEON NIGHTS', 360, 52);
    glow('#22e6ff', 14);
    ctx.fillStyle = '#67e8f9';
    ctx.font = '700 15px "Segoe UI", Arial, sans-serif';
    ctx.fillText('霓 虹 之 夜  ·  NEON ARCADE', 360, 84);
    ctx.shadowBlur = 0;
    // orbit guide (left) + ramp (right)
    ctx.strokeStyle = '#22e6ff'; ctx.lineWidth = 3; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(150, 470, 105, Math.PI * 0.55, Math.PI * 1.45); ctx.stroke();
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath(); ctx.moveTo(505, 500); ctx.quadraticCurveTo(560, 430, 628, 372); ctx.stroke();
    ctx.globalAlpha = 1;
    // NEO lanes
    for (var i = 0; i < neoLanes.length; i++) {
      var L = neoLanes[i];
      ctx.beginPath(); ctx.arc(L.x, L.y, L.r, 0, 6.283);
      ctx.fillStyle = neo[i] ? '#22e6ff' : 'rgba(34,230,255,0.12)';
      if (neo[i]) glow('#22e6ff', 18); else ctx.shadowBlur = 0;
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = neo[i] ? '#e0faff' : '#22e6ff'; ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = neo[i] ? '#062a33' : '#9beaff';
      ctx.font = '900 22px "Segoe UI", Arial, sans-serif';
      ctx.fillText(L.letter, L.x, L.y + 1);
    }
    // bumpers
    for (var b = 0; b < bumpers.length; b++) {
      var bp = bumpers[b];
      var bg = ctx.createRadialGradient(bp.x - 8, bp.y - 10, 4, bp.x, bp.y, bp.r);
      if (bp.flash > 0) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.5, '#ffd166'); bg.addColorStop(1, '#f59e0b'); }
      else { bg.addColorStop(0, '#fdf4ff'); bg.addColorStop(0.45, '#c026d3'); bg.addColorStop(1, '#7e22ce'); }
      ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r, 0, 6.283);
      ctx.fillStyle = bg; if (bp.flash > 0) glow('#ffd166', 26); else glow('#c026d3', 14);
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.lineWidth = 3; ctx.strokeStyle = '#f0abfc'; ctx.stroke();
      ctx.beginPath(); ctx.arc(bp.x, bp.y, 11, 0, 6.283);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
    }
    // posts
    for (var p = 0; p < posts.length; p++) {
      ctx.beginPath(); ctx.arc(posts[p].x, posts[p].y, posts[p].r, 0, 6.283);
      ctx.fillStyle = '#e5e7eb'; glow('#ffffff', 8); ctx.fill(); ctx.shadowBlur = 0;
    }
    // drop targets
    ctx.font = '700 10px "Segoe UI", Arial, sans-serif';
    for (var t = 0; t < dropTargets.length; t++) {
      var tg = dropTargets[t];
      rr(tg.x, tg.y, tg.w, tg.h, 4);
      ctx.fillStyle = tg.up ? '#ffd166' : '#3f2d12';
      if (tg.up) glow('#ffd166', 12); else ctx.shadowBlur = 0;
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.5; ctx.stroke();
      if (tg.up) { ctx.fillStyle = '#7c2d12'; ctx.fillText('250', tg.x + tg.w / 2, tg.y + tg.h / 2 + 1); }
    }
    ctx.fillStyle = '#ffd166'; ctx.font = '700 12px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('DROP BANK', 52, 525);
    // spinner
    ctx.save();
    ctx.translate(spinner.x, spinner.y);
    ctx.rotate(spinner.angle);
    ctx.fillStyle = '#ff4fd8'; glow('#ff4fd8', 12);
    rr(-4, -26, 8, 52, 4); ctx.fill(); ctx.shadowBlur = 0;
    ctx.restore();
    ctx.fillStyle = '#ff9de2'; ctx.font = '700 11px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SPIN', spinner.x, spinner.y + 40);
    // ramp / orbit labels
    ctx.fillStyle = rampLit ? '#ffd166' : '#a78bfa';
    ctx.font = '900 13px "Segoe UI", Arial, sans-serif';
    ctx.fillText(rampLit ? '★ JACKPOT RAMP ★' : 'RAMP', 580, 388);
    ctx.fillStyle = '#67e8f9'; ctx.fillText('ORBIT', 82, 380);
    // slingshots
    for (var s = 0; s < slings.length; s++) {
      var sg = slings[s];
      ctx.beginPath();
      if (s === 0) { ctx.moveTo(190, 748); ctx.lineTo(258, 812); ctx.lineTo(206, 838); ctx.closePath(); }
      else { ctx.moveTo(530, 748); ctx.lineTo(462, 812); ctx.lineTo(514, 838); ctx.closePath(); }
      ctx.fillStyle = sg.flash > 0 ? '#ff4fd8' : '#7c3aed';
      if (sg.flash > 0) glow('#ff4fd8', 18); else glow('#7c3aed', 8);
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#e9d5ff'; ctx.lineWidth = 2; ctx.stroke();
    }
    // lane lights (in/out)
    var laneDefs = [
      { x: 76, y: 760, on: false, label: 'OUT' }, { x: 150, y: 792, on: inlanes[0], label: 'IN' },
      { x: 571, y: 792, on: inlanes[1], label: 'IN' }, { x: 617, y: 758, on: false, label: 'OUT' }
    ];
    for (var li = 0; li < laneDefs.length; li++) {
      var ld = laneDefs[li];
      ctx.beginPath(); ctx.arc(ld.x, ld.y, 9, 0, 6.283);
      ctx.fillStyle = ld.on ? '#22e6ff' : 'rgba(34,230,255,0.15)';
      if (ld.on) glow('#22e6ff', 14); else ctx.shadowBlur = 0;
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = '#9beaff'; ctx.font = '700 9px "Segoe UI", Arial, sans-serif';
      ctx.fillText(ld.label, ld.x, ld.y - 16);
    }
    // walls / rails with neon glow
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#22e6ff'; ctx.lineWidth = 5; glow('#22e6ff', 12);
    ctx.beginPath(); ctx.arc(ARC_C.x, ARC_C.y, ARC_R, Math.PI, 2 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, 320); ctx.lineTo(40, 720); ctx.lineTo(260, 862); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(680, 320); ctx.lineTo(680, 905); ctx.stroke();
    ctx.strokeStyle = '#b537f2';
    ctx.beginPath(); ctx.moveTo(640, 320); ctx.lineTo(640, 905); ctx.lineTo(460, 862); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(640, 905); ctx.lineTo(680, 905); ctx.stroke();
    ctx.shadowBlur = 0;
    // lane dividers
    ctx.strokeStyle = '#8b5cf6'; ctx.lineWidth = 3;
    [[108, 690, 108, 775], [178, 705, 178, 790], [612, 690, 612, 775], [542, 705, 542, 790]].forEach(function (seg) {
      ctx.beginPath(); ctx.moveTo(seg[0], seg[1]); ctx.lineTo(seg[2], seg[3]); ctx.stroke();
    });
    // plunger: lane, spring, power meter
    ctx.fillStyle = '#1e1040'; ctx.fillRect(644, 700, 32, 200);
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(660, 905); ctx.lineTo(660, 905 - 26 - plungerPower * 60); ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(652, 898 - plungerPower * 60, 16, 8);
    if (plungerCharging) {
      ctx.fillStyle = '#1e1040'; rr(644, 660, 32, 8, 4); ctx.fill();
      ctx.fillStyle = plungerPower > 0.66 ? '#ef4444' : (plungerPower > 0.33 ? '#ffd166' : '#22e6ff');
      rr(644, 660, 32 * plungerPower, 8, 4); ctx.fill();
    }
    ctx.fillStyle = '#ffd166'; ctx.font = '700 11px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('LAUNCH', 660, 930);
    ctx.restore();
  }
  function drawFlipper(f) {
    var tip = flipperTip(f);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = f.side === 'L' ? '#22e6ff' : '#ff4fd8';
    ctx.lineWidth = 24; glow(ctx.strokeStyle, 14);
    ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    ctx.beginPath(); ctx.arc(f.px, f.py, 12, 0, 6.283);
    ctx.fillStyle = '#e5e7eb'; ctx.fill();
    ctx.restore();
  }
  function drawBall(b) {
    // trail
    for (var i = 0; i < b.trail.length; i++) {
      var t = b.trail[i], a = (i / b.trail.length) * 0.35;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#22e6ff';
      ctx.beginPath(); ctx.arc(t.x, t.y, b.r * (0.4 + 0.6 * i / b.trail.length), 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var g = ctx.createRadialGradient(b.x - 4, b.y - 5, 2, b.x, b.y, b.r + 2);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#a5f3fc'); g.addColorStop(1, '#0891b2');
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283);
    ctx.fillStyle = g; glow('#22e6ff', 16); ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#e0faff'; ctx.stroke();
  }
  function drawFx() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    for (var j = 0; j < popups.length; j++) {
      var pp = popups[j];
      ctx.globalAlpha = Math.min(1, pp.life / pp.max * 1.6);
      ctx.font = '800 16px "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#ffd166'; glow('#ffd166', 8);
      ctx.fillText(pp.text, pp.x, pp.y);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    // banners
    for (var k = 0; k < banners.length; k++) {
      var bn = banners[k];
      var prog = bn.t / bn.dur;
      var alpha = prog < 0.15 ? prog / 0.15 : (prog > 0.75 ? (1 - prog) / 0.25 : 1);
      var scale = 1 + 0.25 * Math.max(0, 1 - bn.t * 4);
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(360, 480 - k * 64);
      ctx.scale(scale, scale);
      ctx.font = '900 44px "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#ffd166'; glow('#f59e0b', 24);
      ctx.fillText(bn.text, 0, 0);
      ctx.shadowBlur = 0;
      if (bn.sub) { ctx.font = '700 18px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#e0faff'; ctx.fillText(bn.sub, 0, 30); }
      ctx.restore();
    }
    // status line: ball save / tilt / multiball countdown
    ctx.textAlign = 'left'; ctx.font = '700 14px "Segoe UI", Arial, sans-serif';
    if (state === 'playing' && now < ballSaveUntil) {
      ctx.fillStyle = '#22e6ff'; glow('#22e6ff', 8);
      ctx.fillText('BALL SAVE ' + Math.ceil(ballSaveUntil - now) + 's', 52, 940);
      ctx.shadowBlur = 0;
    }
    if (tilted()) {
      ctx.fillStyle = '#ef4444'; glow('#ef4444', 10);
      ctx.fillText('TILT! flippers dead ' + Math.ceil(tiltUntil - now) + 's', 52, 940);
      ctx.shadowBlur = 0;
    }
    if (multiball.active) {
      ctx.fillStyle = '#ff4fd8'; glow('#ff4fd8', 10);
      ctx.fillText('MULTIBALL ' + Math.ceil(multiball.until - now) + 's  ·  scoring x2', 380, 940);
      ctx.shadowBlur = 0;
    }
    if (skillArmed && state === 'playing') {
      ctx.fillStyle = '#ffd166';
      ctx.fillText('SKILL SHOT armed — hit N·E·O', 52, 130);
    }
  }
  function drawOverlay(title, lines, cta) {
    ctx.fillStyle = 'rgba(5,2,18,0.78)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    glow('#b537f2', 26);
    ctx.fillStyle = '#fff'; ctx.font = '900 54px "Segoe UI", Arial, sans-serif';
    ctx.fillText(title, 360, 330);
    ctx.shadowBlur = 0;
    ctx.font = '400 18px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#e8e6ff';
    for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], 360, 400 + i * 32);
    if (cta) {
      var pulse = 0.7 + 0.3 * Math.sin(time * 4);
      ctx.globalAlpha = pulse;
      ctx.font = '800 24px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = '#ffd166';
      glow('#ffd166', 14);
      ctx.fillText(cta, 360, 400 + lines.length * 32 + 44);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
  }
  function render() {
    ctx.save();
    if (shake > 0) ctx.translate((rng() - 0.5) * shake, (rng() - 0.5) * shake);
    drawBackground();
    drawTable();
    drawFlipper(flipL); drawFlipper(flipR);
    for (var i = 0; i < balls.length; i++) drawBall(balls[i]);
    drawFx();
    ctx.restore();
    if (state === 'menu') {
      drawOverlay('NEON NIGHTS', [
        '霓虹之夜弹珠台 — an original neon arcade table',
        '',
        'Flippers:  Z / ←  and  / or →  (A / D, or mouse)',
        'Plunger:  hold SPACE and release  ·  Nudge: SHIFT',
        'Bumpers 100 · Slings 50 · Drop bank 250 · N-E-O 500',
        'Ramp 1500 · Orbit 1000 · Skill shot 2000 · Jackpot 10000',
        '',
        'HIGH SCORE: ' + hiScore.toLocaleString('en-US')
      ], 'INSERT COIN — press SPACE or click START');
    } else if (state === 'gameover') {
      drawOverlay('GAME OVER', [
        'Final score:  ' + score.toLocaleString('en-US'),
        'High score:  ' + hiScore.toLocaleString('en-US'),
        score >= hiScore && score > 0 ? '★ NEW HIGH SCORE! ★' : ''
      ], 'Press R or click START to play again');
    } else if (paused) {
      drawOverlay('PAUSED', ['Press P to resume'], '');
    } else if (state === 'drain') {
      ctx.textAlign = 'center';
      ctx.font = '900 36px "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#e8e6ff'; glow('#b537f2', 18);
      ctx.fillText('BALL DRAINED', 360, 480);
      ctx.shadowBlur = 0;
    }
    hudScore.textContent = displayedScore.toLocaleString('en-US');
  }

  // ---------- main loop ----------
  var last = performance.now(), acc = 0;
  function frame(t) {
    var dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    acc += dt;
    var step = 1 / 60;
    while (acc >= step) { update(step); acc -= step; }
    render();
    requestAnimationFrame(frame);
  }

  // ---------- URL scenes / test hooks ----------
  var params = new URLSearchParams(location.search);
  function applyScene(scene) {
    if (scene === 'menu') { state = 'menu'; paused = false; parkBallInPlunger(); score = 0; displayedScore = 0; resetFeatures(); }
    else if (scene === 'play') {
      startGame();
      score = 2450; displayedScore = 2450; bonus = 500; multiplier = 2; multTimer = 8;
      neo = [true, false, false];
      balls = [makeBall(360, 360, 180, -140)];
      ballInPlunger = false; ballSaveUntil = now + 8; skillArmed = false;
      burst(360, 360, '#22e6ff', 10, 200);
    } else if (scene === 'gameover') {
      score = 18450; displayedScore = 18450; hiScore = Math.max(hiScore, 18450);
      currentBall = 3; state = 'gameover'; paused = false;
      balls = [];
    }
    updateHUD();
  }
  window.__pinball = {
    get state() { return state; },
    get score() { return score; },
    get balls() { return ballsPerGame - currentBall + 1; },
    get currentBall() { return currentBall; },
    get multiplier() { return multiplier; },
    get ballCount() { return balls.length; },
    get paused() { return paused; },
    launch: launchBall,
    start: startGame,
    setBall: function (x, y, vx, vy) {
      if (!balls.length) balls = [makeBall(x, y, vx, vy)];
      else { balls[0].x = x; balls[0].y = y; balls[0].vx = vx || 0; balls[0].vy = vy || 0; }
      ballInPlunger = false;
      return balls[0];
    },
    pressFlipper: function (side, ms) { pressFlipperPulse(side, ms || 180); },
    flipper: setFlipper,
    expireBallSave: function () { ballSaveUntil = 0; },
    setScore: function (v) { score = v; displayedScore = v; },
    getState: function () {
      return {
        state: state, score: score, hiScore: hiScore, ballsLeft: ballsPerGame - currentBall + 1,
        currentBall: currentBall, multiplier: multiplier, multiball: multiball.active,
        ballSave: now < ballSaveUntil, tilted: tilted(),
        ball: balls.length ? { x: balls[0].x, y: balls[0].y, vx: balls[0].vx, vy: balls[0].vy } : null,
        ballCount: balls.length, paused: paused,
        neo: neo.slice(), dropsUp: dropTargets.filter(function (t) { return t.up; }).length,
        flipLAngle: flipL.angle, flipRAngle: flipR.angle, flipLRest: flipL.rest, flipRRest: flipR.rest
      };
    }
  };

  // init
  setSound(false);
  updateHUD();
  var scene = params.get('scene');
  if (scene) applyScene(scene);
  requestAnimationFrame(frame);
  if (params.get('autotest') === '1') {
    setTimeout(function () { startGame(); }, 300);
    setTimeout(function () { plungerPower = 0.9; launchBall(); }, 800);
    var flipSide = 'L';
    setInterval(function () {
      if (state !== 'playing' || paused) return;
      pressFlipperPulse(flipSide, 160);
      flipSide = flipSide === 'L' ? 'R' : 'L';
    }, 380);
  }
})();
