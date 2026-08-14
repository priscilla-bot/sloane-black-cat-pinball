(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const restartButton = document.querySelector('#restart');
  const musicToggle = document.querySelector('#music-toggle');
  const backgroundMusic = document.querySelector('#background-music');
  const activeMusic = document.querySelector('#active-music');
  const accessLock = document.querySelector('#access-lock');
  const spaceControlNode = document.querySelector('#space-control');
  const questObjectiveNode = document.querySelector('#quest-objective');
  const questPhaseNode = document.querySelector('#quest-phase');
  const questBoostNode = document.querySelector('#quest-boost');
  const questScoreNode = document.querySelector('#quest-score');
  const statusNode = document.querySelector('#ball-status');
  const journeyStatusNode = document.querySelector('#journey-status');
  const flipperStatusNode = document.querySelector('#flipper-status');
  const objectiveStatusNode = document.querySelector('#objective-status');
  const bossStatusNode = document.querySelector('#boss-status');
  const currentStatusNode = document.querySelector('#current-status');
  const luckyStatusNode = document.querySelector('#lucky-status');
  const mysticStatusNode = document.querySelector('#mystic-status');
  const scoreNode = document.querySelector('#score');
  const messageNode = document.querySelector('#message');

  const W = canvas.width;
  const H = canvas.height;
  const STEP = 1 / 120;
  // C3 table-energy tuning, retained for the O-1.2 objective layer.
  const GRAVITY = 520;
  const MAX_SPEED = 1320;
  const AIR_DAMPING = 0.9996;
  const RAIL_RESTITUTION = 0.95;
  const RAMP_RESTITUTION = 0.99;
  const TARGET_RESTITUTION = 0.93;
  const BUMPER_KICK = 285;
  const TARGET_KICK = 88;
  const FLIPPER_KICK = 335;
  const FLIPPER_LIFT = 182;
  const NUDGE_SIDE_KICK = 120;
  const NUDGE_LIFT = 110;
  // Cosmetic only: both held flippers make the table art rumble by at most two pixels.
  const TABLE_RUMBLE_AMOUNT = 2;
  const BALL_RADIUS = 13;
  // Deliberately gentle: 38 px/s² is far below gravity and does not remove a drain path.
  const CURRENT_ACCELERATION = 38;
  const BOSS_KICK = 170;
  const MYSTIC_BOOST_MAX_CHARGES = 3;
  const MYSTIC_BOOST_SCORE_STEP = 1000;
  // The lower rails begin at y=894; recovery stops above that true drain gutter.
  const MYSTIC_BOOST_LOW_SPEED = 520;
  const MYSTIC_BOOST_SAFE_Y = 884;
  const MYSTIC_BOOST_UPWARD = 720;
  const MYSTIC_BOOST_CENTER_NUDGE = 220;
  const RESERVE_SPARK_UPWARD = 540;
  const RESERVE_SPARK_CENTER_NUDGE = 150;
  const RESERVE_SPARK_COOLDOWN = 850;
  const KEYS = new Set();
  const ball = { x: 699, y: 842, vx: 0, vy: 0, radius: BALL_RADIUS, state: 'waiting' };
  let scene = 'intro';
  const world = { playerX: 170, reachedShrine: false, restored: false, openingExchange: true, message: 'Elder Cat: Sloane, I need your help. Follow the path to the Waterfall Shrine and defeat Gloamfin to restore the river.' };
  const game = {
    score: 0,
    lastTime: performance.now(),
    accumulator: 0,
    lastNudge: -Infinity,
    lastReserveSpark: -Infinity,
    nudgeDirection: 1,
    message: 'Press Space to launch',
    collisions: 0,
    crystals: 0,
    bossPhase: 'crystals',
    currentDirection: 0,
    luckyBounceUsed: false,
    fishReveal: 0,
    bossIntro: false,
    hitFlash: 0,
    shake: 0,
    mysticBoostCharges: 0,
    mysticBoostEarned: 0,
    mysticBoostFlare: 0,
    mysticBoostKind: null,
    rumbleAudio: false,
  };

  // Approved, local-only visual layers. Every gameplay object remains Canvas-drawn above them.
  const art = {
    table: new Image(),
    boss: new Image(),
    crystals: new Image(),
    overworld: new Image(),
    blackCat: new Image(),
    elderCat: new Image(),
  };
  art.table.src = 'assets/generated/forest-pinball-table-v1.png';
  art.boss.src = 'assets/generated/river-fish-boss-v1.png';
  art.crystals.src = 'assets/generated/forest-ui-crystals-victory-v1.png';
  art.overworld.src = 'assets/generated/forest-overworld-v1.png';
  art.blackCat.src = 'assets/generated/black-cat-sprite-sheet-v2.png';
  art.elderCat.src = 'assets/generated/elder-cat-sprite-sheet-v2.png';

  // Owner-selected local AIVA tracks; synthesis remains SFX-only.
  const music = {
    armed: false,
    muted: true,
    userMuted: false,
    starting: false,
    available: true,
    blocked: false,
    context: null,
    master: null,
    tracks: { forest: backgroundMusic, active: activeMusic },
    track: backgroundMusic,
    trackName: 'forest',
    fadeTimer: null,
    trackGain: 0.78,
    crossfadeMilliseconds: 520,
    unmutedGain: 0.22,
    lastEffect: {},
    lastEffectKind: '',
    effectCount: 0,
    updateControl() {
      if (!this.available) {
        musicToggle.disabled = true;
        musicToggle.textContent = 'Music unavailable';
        musicToggle.dataset.audioState = 'unavailable';
        return;
      }
      musicToggle.disabled = !this.armed;
      musicToggle.textContent = !this.armed ? 'Music: starting…'
        : this.starting ? 'Music: starting…'
          : this.blocked ? 'Sound blocked — press any key or click to enable'
          : this.muted ? 'Music: muted — unmute' : 'Music: playing — mute';
      musicToggle.setAttribute?.('aria-pressed', String(!this.muted));
      musicToggle.dataset.audioState = !this.track ? 'unavailable' : this.track.paused ? 'paused' : 'playing';
      musicToggle.dataset.trackTime = this.track ? this.track.currentTime.toFixed(2) : '0';
      musicToggle.dataset.track = this.trackName;
      musicToggle.dataset.outputGain = String(this.muted || this.blocked ? 0 : this.unmutedGain);
      musicToggle.dataset.lastEffect = this.lastEffectKind;
      musicToggle.dataset.effectCount = String(this.effectCount);
    },
    arm() {
      if (this.armed) {
        if (!this.userMuted && (this.muted || this.blocked)) {
          this.starting = true;
          void this.setMuted(false, false);
        }
        return;
      }
      this.armed = true;
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        this.available = false;
        this.updateControl();
        return;
      }
      try {
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.setValueAtTime(0.0001, this.context.currentTime);
        this.master.connect(this.context.destination);
        Object.values(this.tracks).forEach((track) => {
          track.loop = true;
          track.volume = track === this.track ? this.trackGain : 0.0001;
        });
        if (!this.userMuted) {
          this.starting = true;
          void this.setMuted(false, false);
        }
      } catch {
        this.available = false;
      }
      this.updateControl();
    },
    attemptAutoplay() {
      // This is deliberately an honest best effort. Most browsers keep the context
      // suspended here; the opening control then tells the player how to enable it.
      if (!this.userMuted) {
        this.arm();
        window.setTimeout(() => {
          if (this.starting && (this.context?.state !== 'running' || this.track?.paused)) {
            this.starting = false;
            this.blocked = true;
            this.muted = true;
            this.updateControl();
          }
        }, 180);
      }
    },
    async setMuted(muted, userChoice = true) {
      if (!this.armed || !this.available || !this.context || !this.master || !this.track) return false;
      if (userChoice) this.userMuted = muted;
      if (muted && this.fadeTimer) {
        window.clearInterval(this.fadeTimer);
        this.fadeTimer = null;
      }
      if (!muted) {
        try {
          // This is the user-gesture path: do not claim playback until resume succeeds.
          await this.context.resume?.();
          this.track.muted = false;
          await this.track.play();
        } catch {
          this.blocked = true;
          this.muted = true;
          this.starting = false;
          this.updateControl();
          return false;
        }
        if (this.context.state !== 'running' || this.track.paused) {
          this.blocked = true;
          this.muted = true;
          this.starting = false;
          this.updateControl();
          return false;
        }
      }
      this.blocked = false;
      this.starting = false;
      this.muted = muted;
      if (muted) Object.values(this.tracks).forEach((track) => track.pause());
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      // Short envelopes and the 0.22 master keep the brighter cue audible without clipping.
      this.master.gain.linearRampToValueAtTime(muted ? 0.0001 : this.unmutedGain, now + 0.08);
      this.updateControl();
      return true;
    },
    async selectTrack(name, restart = false) {
      const next = this.tracks[name];
      if (!next || this.track === next) {
        if (restart && next) next.currentTime = 0;
        return;
      }
      const previous = this.track;
      this.track = next;
      this.trackName = name;
      if (this.fadeTimer) window.clearInterval(this.fadeTimer);
      if (restart) next.currentTime = 0;
      if (this.muted || this.blocked) {
        previous.volume = 0.0001;
        next.volume = this.trackGain;
        previous.pause();
        next.pause();
        this.updateControl();
        return;
      }
      try {
        next.muted = false;
        next.volume = 0.0001;
        await next.play();
      } catch {
        this.available = false;
        this.blocked = false;
        this.muted = true;
        this.updateControl();
        return;
      }
      const started = performance.now();
      const duration = this.crossfadeMilliseconds;
      this.fadeTimer = window.setInterval(() => {
        const progress = Math.min(1, (performance.now() - started) / duration);
        next.volume = Math.max(0.0001, this.trackGain * progress);
        previous.volume = Math.max(0.0001, this.trackGain * (1 - progress));
        if (progress === 1) {
          window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
          previous.pause();
          previous.volume = 0.0001;
          this.updateControl();
        }
      }, 24);
      this.updateControl();
    },
    tone(frequency, duration, volume, type = 'triangle', offset = 0, attack = 0.025) {
      if (!frequency || !this.context || !this.master || this.muted || this.context.state !== 'running') return;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const start = this.context.currentTime + offset;
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain); gain.connect(this.master);
      oscillator.start(start); oscillator.stop(start + duration + 0.02);
    },
    effect(kind) {
      if (!this.context || this.muted || this.context.state !== 'running') return false;
      const now = performance.now();
      const definitions = {
        launch: [523.25, 0.15, 0.055, 'triangle', 90], rail: [392, 0.07, 0.025, 'triangle', 55], ramp: [659.25, 0.12, 0.032, 'triangle', 90], bumper: [783.99, 0.1, 0.038, 'sine', 75], target: [587.33, 0.12, 0.035, 'triangle', 100], crystal: [1046.5, 0.26, 0.055, 'sine', 180], flipper: [246.94, 0.05, 0.022, 'triangle', 45], rumble: [110, 0.14, 0.04, 'triangle', 200], boost: [880, 0.14, 0.042, 'sine', 180], reserve: [659.25, 0.09, 0.028, 'sine', 220], boss: [698.46, 0.14, 0.045, 'triangle', 120], drain: [164.81, 0.22, 0.045, 'sine', 220], victory: [1046.5, 0.32, 0.06, 'triangle', 300],
      };
      const definition = definitions[kind];
      if (!definition || now - (this.lastEffect[kind] ?? -Infinity) < definition[4]) return false;
      this.lastEffect[kind] = now;
      this.lastEffectKind = kind;
      this.effectCount += 1;
      this.tone(definition[0], definition[1], definition[2], definition[3]);
      if (kind === 'crystal' || kind === 'victory') this.tone(definition[0] * 1.25, definition[1] * 0.7, definition[2] * 0.55, 'sine', 0.07);
      this.updateControl();
      return true;
    },
  };
  Object.values(music.tracks).forEach((track) => track.addEventListener('error', () => {
    music.available = false;
    music.blocked = false;
    music.updateControl();
  }));
  music.updateControl();

  const bumpers = [
    { x: 304, y: 335, radius: 33, label: 'Moss bumper', color: '#a8e25b' },
    { x: 448, y: 315, radius: 35, label: 'Moon bumper', color: '#aee9e6' },
    { x: 376, y: 440, radius: 38, label: 'Sun bumper', color: '#f6c85c' },
  ];
  const targets = [
    { x: 145, y: 260, w: 28, h: 62, objective: true, lit: false, sparkle: 0, label: 'Sacred crystal', color: '#b9f4ef', core: '#7be8e1' },
    { x: 604, y: 250, w: 28, h: 62, objective: false, lit: false, sparkle: 0, label: 'Lavender ornament', color: '#d7d2ff', core: '#b69cff' },
    { x: 520, y: 542, w: 28, h: 62, objective: false, lit: false, sparkle: 0, label: 'Gold ornament', color: '#ffe3a5', core: '#ffd168' },
  ];
  const bossParts = [
    { id: 'leftFin', x: 264, y: 205, radius: 34, cooldown: 0, label: 'left fin' },
    { id: 'rightFin', x: 536, y: 205, radius: 34, cooldown: 0, label: 'right fin' },
    { id: 'forehead', x: 400, y: 162, radius: 29, cooldown: 0, label: 'forehead' },
  ];
  const ramp = [
    { x1: 115, y1: 670, x2: 235, y2: 535, restitution: RAMP_RESTITUTION, label: 'Ramp rebound!' },
    { x1: 235, y1: 535, x2: 305, y2: 610, restitution: RAMP_RESTITUTION, label: 'Ramp rebound!' },
  ];
  const fixedRails = [
    { x1: 64, y1: 108, x2: 64, y2: 894, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    { x1: 736, y1: 108, x2: 736, y2: 894, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    { x1: 64, y1: 108, x2: 736, y2: 108, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    { x1: 64, y1: 894, x2: 345, y2: 894, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    { x1: 455, y1: 894, x2: 736, y2: 894, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    { x1: 651, y1: 176, x2: 651, y2: 510, restitution: RAIL_RESTITUTION, label: 'Forest rail rebound!' },
    ...ramp,
  ];
  const LEFT_FLIPPER_REST = -0.3;
  const LEFT_FLIPPER_ACTIVE = -0.92;
  const FLIPPER_LENGTH = 120;
  const LEFT_FLIPPER_PIVOT_X = 260;
  const RIGHT_FLIPPER_PIVOT_X = W - LEFT_FLIPPER_PIVOT_X;
  const flippers = [
    { name: 'left', pivotX: LEFT_FLIPPER_PIVOT_X, pivotY: 795, length: FLIPPER_LENGTH, rest: LEFT_FLIPPER_REST, active: LEFT_FLIPPER_ACTIVE, angle: LEFT_FLIPPER_REST, held: false },
    // Mirrored across x = 400; this is the accepted C3 no-overlap geometry.
    { name: 'right', pivotX: RIGHT_FLIPPER_PIVOT_X, pivotY: 795, length: FLIPPER_LENGTH, rest: Math.PI - LEFT_FLIPPER_REST, active: Math.PI - LEFT_FLIPPER_ACTIVE, angle: Math.PI - LEFT_FLIPPER_REST, held: false },
  ];

  function bossFightActive() {
    return ['leftFin', 'rightFin', 'forehead'].includes(game.bossPhase);
  }

  function triggerFeedback(flash = 0.18, shake = 0.12) {
    game.hitFlash = Math.max(game.hitFlash, flash);
    game.shake = Math.max(game.shake, shake);
  }

  function startJourney() {
    void music.selectTrack('forest', true);
    scene = 'world';
    world.playerX = 170;
    world.reachedShrine = false;
    world.restored = false;
    world.openingExchange = true;
    world.message = 'Elder Cat: Sloane, I need your help. Follow the path to the Waterfall Shrine and defeat Gloamfin to restore the river.';
    game.score = 0;
    game.mysticBoostCharges = 0;
    game.mysticBoostEarned = 0;
    game.mysticBoostFlare = 0;
    game.mysticBoostKind = null;
    game.lastReserveSpark = -Infinity;
    game.rumbleAudio = false;
    game.luckyBounceUsed = false;
    game.fishReveal = 0;
    game.bossIntro = false;
    resetBall();
  }

  function walk(direction) {
    if (world.restored) return;
    world.openingExchange = false;
    world.playerX = Math.max(150, Math.min(640, world.playerX + direction * 42));
    if (world.playerX >= 640) {
      world.reachedShrine = true;
      world.message = 'Waterfall Shrine reached. A luminous gate waits where the lantern path ends.';
    } else if (world.playerX > 410) {
      world.message = 'Sloane, the shrine lanterns are ahead — keep following the path.';
    } else {
      world.message = 'Sloane follows the lantern path east with Left / Right Arrow.';
    }
    updateHud();
  }

  function enterTable() {
    if (!world.reachedShrine) {
      world.message = 'The Waterfall Shrine is east along the lantern path.';
      updateHud();
      return;
    }
    void music.selectTrack('active', true);
    scene = 'table';
    resetBall();
    game.message = 'Forest Quest: light the Sacred Crystal to reveal Gloamfin.';
    updateHud();
  }

  function restoreRiver() {
    // O-42 has no victory asset yet: return gently to the forest track for restoration.
    void music.selectTrack('forest');
    scene = 'restoration';
    world.restored = true;
    world.message = 'Sloane calmed Gloamfin. Lucky Bounce shone once; the Waterfall Shrine flows again.';
    updateHud();
  }

  function resetBall() {
    ball.x = 699;
    ball.y = 842;
    ball.vx = 0;
    ball.vy = 0;
    ball.state = 'waiting';
    game.message = 'Press Space to launch';
    game.score = 0;
    game.mysticBoostCharges = 0;
    game.mysticBoostEarned = 0;
    game.mysticBoostFlare = 0;
    game.mysticBoostKind = null;
    game.lastReserveSpark = -Infinity;
    game.rumbleAudio = false;
    game.crystals = 0;
    game.bossPhase = 'crystals';
    game.currentDirection = 0;
    game.luckyBounceUsed = false;
    game.fishReveal = 0;
    game.hitFlash = 0;
    game.shake = 0;
    targets.forEach((target) => { target.lit = false; target.sparkle = 0; });
    bossParts.forEach((part) => { part.cooldown = 0; });
    updateHud();
  }

  function launch() {
    if (ball.state !== 'waiting') return;
    ball.state = 'active';
    ball.vx = -250;
    ball.vy = -930;
    game.message = 'Firefly launched!';
    music.effect('launch');
    updateHud();
  }

  function nudge() {
    const now = performance.now();
    if (ball.state !== 'active' || now - game.lastNudge < 350) return;
    game.lastNudge = now;
    ball.vx += NUDGE_SIDE_KICK * game.nudgeDirection;
    ball.vy -= NUDGE_LIFT;
    game.nudgeDirection *= -1;
    game.message = 'Gentle table nudge';
  }

  function refreshMysticBoostCharges() {
    const earned = Math.floor(game.score / MYSTIC_BOOST_SCORE_STEP);
    if (earned <= game.mysticBoostEarned) return;
    game.mysticBoostCharges = Math.min(MYSTIC_BOOST_MAX_CHARGES, game.mysticBoostCharges + earned - game.mysticBoostEarned);
    game.mysticBoostEarned = earned;
  }

  function capBallSpeed() {
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > MAX_SPEED) {
      ball.vx = (ball.vx / speed) * MAX_SPEED;
      ball.vy = (ball.vy / speed) * MAX_SPEED;
    }
  }

  function rescueEligible() {
    return scene === 'table'
      && ball.state === 'active'
      && !game.bossIntro
      && ball.y <= MYSTIC_BOOST_SAFE_Y
      && Math.hypot(ball.vx, ball.vy) < MYSTIC_BOOST_LOW_SPEED;
  }

  function centerwardNudge(amount) {
    const direction = Math.sign((W / 2) - ball.x);
    ball.vx += direction * amount;
    return direction;
  }

  function rescuePrompt() {
    if (!rescueEligible()) return '';
    const direction = Math.sign((W / 2) - ball.x);
    return direction === 0 ? ' · Up Arrow: Rescue Spark' : ` · Up Arrow: Rescue Spark ${direction > 0 ? '→' : '←'} center`;
  }

  function activateMysticBoost() {
    refreshMysticBoostCharges();
    if (!rescueEligible()) return false;
    if (game.mysticBoostCharges > 0) {
      game.mysticBoostCharges -= 1;
      ball.vy = Math.min(ball.vy, 0) - MYSTIC_BOOST_UPWARD;
      centerwardNudge(MYSTIC_BOOST_CENTER_NUDGE);
      game.mysticBoostKind = 'charge';
      game.message = 'Mystic Boost! A strong centerward lift restores momentum.';
    } else if (performance.now() - game.lastReserveSpark >= RESERVE_SPARK_COOLDOWN) {
      ball.vy = Math.min(ball.vy, 0) - RESERVE_SPARK_UPWARD;
      centerwardNudge(RESERVE_SPARK_CENTER_NUDGE);
      game.lastReserveSpark = performance.now();
      game.mysticBoostKind = 'reserve';
      game.message = 'Reserve spark! A centerward lift returns the ball to play.';
    } else {
      return false;
    }
    capBallSpeed();
    game.mysticBoostFlare = 0.42;
    music.effect(game.mysticBoostKind === 'reserve' ? 'reserve' : 'boost');
    return true;
  }

  function setKey(event, isDown) {
    const names = [event.code, event.key].filter(Boolean).map((value) => value.toLowerCase());
    const action = names.some((name) => ['arrowleft', 'left'].includes(name)) ? 'left'
      : names.some((name) => ['arrowright', 'right'].includes(name)) ? 'right'
        : names.some((name) => ['arrowup', 'up'].includes(name)) ? 'boost'
        : names.some((name) => ['enter', 'return'].includes(name)) ? 'enter'
          : names.some((name) => ['space', ' '].includes(name)) ? 'launch'
          : names.some((name) => ['shiftleft', 'shiftright', 'shift'].includes(name)) ? 'nudge'
            : null;
    if (!action) return;
    event.preventDefault();
    if (isDown && !event.repeat) music.arm();
    if (scene === 'intro') {
      if (isDown && !event.repeat && action === 'launch') startJourney();
      return;
    }
    if (scene === 'world') {
      if (isDown && !event.repeat && action === 'left') walk(-1);
      if (isDown && !event.repeat && action === 'right') walk(1);
      if (isDown && !event.repeat && action === 'enter') enterTable();
      return;
    }
    if (scene === 'restoration') {
      if (isDown && !event.repeat && action === 'launch') startJourney();
      return;
    }
    if (scene === 'table' && game.bossPhase === 'defeated' && isDown && !event.repeat && action === 'launch') {
      restoreRiver();
      return;
    }
    if (scene === 'table' && game.bossIntro) {
      if (isDown && !event.repeat && action === 'enter') {
        game.bossIntro = false;
        game.message = 'Gloamfin rises — left fin first.';
      }
      KEYS.clear();
      flippers.forEach((flipper) => { flipper.held = false; });
      updateHud();
      return;
    }
    if (action === 'boost') {
      if (isDown && !event.repeat) activateMysticBoost();
      updateHud();
      return;
    }
    if (isDown) KEYS.add(action); else KEYS.delete(action);
    flippers[0].held = KEYS.has('left');
    flippers[1].held = KEYS.has('right');
    if (isDown && action === 'left') game.message = 'Left flipper engaged';
    if (isDown && action === 'right') game.message = 'Right flipper engaged';
    if (isDown && action === 'launch' && !event.repeat) launch();
    if (isDown && action === 'nudge' && !event.repeat) nudge();
    updateHud();
  }

  function updateFlippers() {
    flippers[0].held = KEYS.has('left');
    flippers[1].held = KEYS.has('right');
    for (const flipper of flippers) {
      const target = flipper.held ? flipper.active : flipper.rest;
      flipper.angle += (target - flipper.angle) * 0.32;
    }
    const bothHeld = flippers[0].held && flippers[1].held;
    if (bothHeld && !game.rumbleAudio) music.effect('rumble');
    game.rumbleAudio = bothHeld;
  }

  function endPoint(flipper) {
    return { x: flipper.pivotX + Math.cos(flipper.angle) * flipper.length, y: flipper.pivotY + Math.sin(flipper.angle) * flipper.length };
  }

  function closestPoint(x, y, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSq)) : 0;
    return { x: x1 + dx * t, y: y1 + dy * t };
  }

  function bounceFromPoint(px, py, force, label) {
    const dx = ball.x - px;
    const dy = ball.y - py;
    const distance = Math.hypot(dx, dy) || 0.001;
    const nx = dx / distance;
    const ny = dy / distance;
    const overlap = ball.radius - distance;
    if (overlap > 0) {
      ball.x += nx * (overlap + 0.5);
      ball.y += ny * (overlap + 0.5);
      const speedAlongNormal = ball.vx * nx + ball.vy * ny;
      if (speedAlongNormal < 0) {
        ball.vx -= ((1 + RAIL_RESTITUTION) * speedAlongNormal) * nx;
        ball.vy -= ((1 + RAIL_RESTITUTION) * speedAlongNormal) * ny;
      }
      ball.vx += nx * force;
      ball.vy += ny * force;
      game.collisions += 1;
      if (label) game.message = label;
      music.effect('bumper');
      return true;
    }
    return false;
  }

  function collideSegment(segment, flipper = null) {
    const point = closestPoint(ball.x, ball.y, segment.x1, segment.y1, segment.x2, segment.y2);
    const dx = ball.x - point.x;
    const dy = ball.y - point.y;
    const distance = Math.hypot(dx, dy) || 0.001;
    const railRadius = flipper ? 13 : 7;
    const minDistance = ball.radius + railRadius;
    if (distance >= minDistance) return false;
    const nx = dx / distance;
    const ny = dy / distance;
    ball.x += nx * (minDistance - distance + 0.5);
    ball.y += ny * (minDistance - distance + 0.5);
    const towardSurface = ball.vx * nx + ball.vy * ny;
    if (towardSurface < 0) {
      const restitution = flipper ? RAIL_RESTITUTION : (segment.restitution ?? RAIL_RESTITUTION);
      ball.vx -= (1 + restitution) * towardSurface * nx;
      ball.vy -= (1 + restitution) * towardSurface * ny;
    }
    if (flipper && flipper.held) {
      ball.vx += nx * FLIPPER_KICK;
      ball.vy += ny * FLIPPER_KICK - FLIPPER_LIFT;
      game.message = `${flipper.name === 'left' ? 'Left' : 'Right'} flipper strike!`;
      triggerFeedback(0.1, 0.04);
      music.effect('flipper');
    } else if (segment.label) {
      game.message = segment.label;
      music.effect(segment.label.startsWith('Ramp') ? 'ramp' : 'rail');
    }
    game.collisions += 1;
    return true;
  }

  function activateCrystal(target) {
    if (game.bossPhase !== 'crystals') return;
    if (!target.objective) {
      target.sparkle = 0.18;
      game.message = `${target.label} reflects the ball — the marked Sacred Crystal reveals Gloamfin.`;
      music.effect('target');
      return;
    }
    if (target.lit) return;
    target.lit = true;
    target.sparkle = 1.35;
    game.crystals = 1;
    game.score += 300;
    triggerFeedback(0.24, 0.1);
    music.effect('crystal');
    game.bossPhase = 'leftFin';
    game.currentDirection = 1;
    game.fishReveal = 0.85;
    game.bossIntro = true;
    KEYS.clear();
    flippers.forEach((flipper) => { flipper.held = false; });
    game.message = 'Gloamfin rises — Return or Enter continues the quest.';
  }

  function collideTarget(target) {
    const nearestX = Math.max(target.x, Math.min(ball.x, target.x + target.w));
    const nearestY = Math.max(target.y, Math.min(ball.y, target.y + target.h));
    const dx = ball.x - nearestX;
    const dy = ball.y - nearestY;
    const distance = Math.hypot(dx, dy) || 0.001;
    if (distance >= ball.radius) return;
    const nx = dx / distance;
    const ny = dy / distance;
    ball.x += nx * (ball.radius - distance + 1);
    ball.y += ny * (ball.radius - distance + 1);
    const normalVelocity = ball.vx * nx + ball.vy * ny;
    if (normalVelocity < 0) {
      ball.vx -= (1 + TARGET_RESTITUTION) * normalVelocity * nx;
      ball.vy -= (1 + TARGET_RESTITUTION) * normalVelocity * ny;
    }
    ball.vx += nx * TARGET_KICK;
    ball.vy += ny * TARGET_KICK;
    activateCrystal(target);
    game.collisions += 1;
  }

  function registerBossHit(part) {
    triggerFeedback(0.28, 0.15);
    if (part.id === 'leftFin') {
      if (game.bossPhase === 'leftFin') {
        game.bossPhase = 'rightFin';
        game.score += 500;
        refreshMysticBoostCharges();
        game.message = 'Left fin registered — right fin next.';
        music.effect('boss');
      } else if (game.bossPhase === 'rightFin') {
        game.message = 'Left fin already registered — strike the right fin.';
      } else if (game.bossPhase === 'forehead') {
        game.message = 'Fins are complete — strike the glowing forehead.';
      } else if (game.bossPhase === 'defeated') {
        game.message = 'Gloamfin calmed — no further boss progress.';
      }
      return;
    }
    if (part.id === 'rightFin') {
      if (game.bossPhase === 'leftFin') {
        game.message = 'Right fin rejects the hit — left fin first.';
      } else if (game.bossPhase === 'rightFin') {
        game.bossPhase = 'forehead';
        game.score += 500;
        refreshMysticBoostCharges();
        game.message = 'Right fin registered — forehead exposed. One strike will calm Gloamfin.';
        music.effect('boss');
      } else if (game.bossPhase === 'forehead') {
        game.message = 'Right fin already registered — strike the forehead.';
      } else if (game.bossPhase === 'defeated') {
        game.message = 'Gloamfin calmed — no further boss progress.';
      }
      return;
    }
    if (game.bossPhase === 'forehead') {
      game.score += 750;
      refreshMysticBoostCharges();
      game.bossPhase = 'defeated';
      game.currentDirection = 0;
      // The single MVP reward effect: the final successful rebound gets one favourable lift.
      if (!game.luckyBounceUsed) {
        ball.vy -= 90;
        ball.vx *= 0.9;
        game.luckyBounceUsed = true;
      }
      game.message = 'Gloamfin calmed! Lucky Bounce shines once.';
      music.effect('victory');
      ball.state = 'won';
      ball.vx = 0;
      ball.vy = 0;
      KEYS.clear();
      flippers.forEach((flipper) => { flipper.held = false; });
      restoreRiver();
    } else if (game.bossPhase === 'leftFin') {
      game.message = 'Forehead sealed — left fin, then right fin.';
    } else if (game.bossPhase === 'rightFin') {
      game.message = 'Forehead sealed — right fin still needed.';
    } else if (game.bossPhase === 'defeated') {
      game.message = 'Gloamfin calmed — no further boss progress.';
    }
  }

  function collideBossPart(part) {
    if (!bossFightActive() || part.cooldown > 0) return;
    const distance = Math.hypot(ball.x - part.x, ball.y - part.y);
    if (distance >= ball.radius + part.radius) return;
    const dx = ball.x - part.x;
    const dy = ball.y - part.y;
    const length = Math.hypot(dx, dy) || 0.001;
    const nx = dx / length;
    const ny = dy / length;
    ball.x = part.x + nx * (ball.radius + part.radius + 1);
    ball.y = part.y + ny * (ball.radius + part.radius + 1);
    const normalVelocity = ball.vx * nx + ball.vy * ny;
    if (normalVelocity < 0) {
      ball.vx -= (1 + RAIL_RESTITUTION) * normalVelocity * nx;
      ball.vy -= (1 + RAIL_RESTITUTION) * normalVelocity * ny;
    }
    ball.vx += nx * BOSS_KICK;
    ball.vy += ny * BOSS_KICK;
    part.cooldown = 0.24;
    game.collisions += 1;
    registerBossHit(part);
  }

  function update() {
    updateFlippers();
    game.hitFlash = Math.max(0, game.hitFlash - STEP);
    game.fishReveal = Math.max(0, game.fishReveal - STEP);
    game.shake = Math.max(0, game.shake - STEP);
    game.mysticBoostFlare = Math.max(0, game.mysticBoostFlare - STEP);
    targets.forEach((target) => { target.sparkle = Math.max(0, target.sparkle - STEP); });
    bossParts.forEach((part) => { part.cooldown = Math.max(0, part.cooldown - STEP); });
    if (game.bossIntro) {
      updateHud();
      return;
    }
    if (ball.state !== 'active') return;
    ball.vy += GRAVITY * STEP;
    if (bossFightActive()) ball.vx += game.currentDirection * CURRENT_ACCELERATION * STEP;
    ball.vx *= AIR_DAMPING;
    ball.vy *= AIR_DAMPING;
    ball.x += ball.vx * STEP;
    ball.y += ball.vy * STEP;
    capBallSpeed();
    for (const rail of fixedRails) collideSegment(rail);
    for (const bumper of bumpers) {
      const distance = Math.hypot(ball.x - bumper.x, ball.y - bumper.y);
      if (distance < ball.radius + bumper.radius) {
        bounceFromPoint(bumper.x, bumper.y, BUMPER_KICK, `${bumper.label}!`);
        game.score += 100;
      }
    }
    for (const target of targets) collideTarget(target);
    for (const part of bossParts) collideBossPart(part);
    if (scene !== 'table') {
      updateHud();
      return;
    }
    for (const flipper of flippers) {
      const end = endPoint(flipper);
      collideSegment({ x1: flipper.pivotX, y1: flipper.pivotY, x2: end.x, y2: end.y }, flipper);
    }
    if (ball.y > 932 || ball.x < 10 || ball.x > W - 10) {
      ball.state = 'drained';
      ball.vx = 0;
      ball.vy = 0;
      game.message = 'River drain! Restart to try again.';
      music.effect('drain');
    }
    refreshMysticBoostCharges();
    updateHud();
  }

  function bossStatus() {
    if (game.bossPhase === 'crystals') return 'Gloamfin dormant';
    if (game.bossPhase === 'leftFin') return 'Gloamfin: left fin first';
    if (game.bossPhase === 'rightFin') return 'Gloamfin: right fin next';
    if (game.bossPhase === 'forehead') return 'Gloamfin: forehead exposed';
    return 'Gloamfin calmed';
  }

  function updateHud() {
    if (scene === 'intro') {
      document.body.dataset.scene = 'intro';
      questObjectiveNode.textContent = 'Begin Sloane’s quest';
      questPhaseNode.textContent = 'Intro';
      questBoostNode.textContent = 'Mystic Boost 0/3';
      questScoreNode.textContent = 'Score 0';
      statusNode.textContent = 'Sloane’s quest begins';
      journeyStatusNode.textContent = 'River stopped';
      flipperStatusNode.textContent = 'Forest Quest ahead';
      objectiveStatusNode.textContent = 'Reach Waterfall Shrine';
      bossStatusNode.textContent = 'Gloamfin awaits';
      currentStatusNode.textContent = 'River still';
      luckyStatusNode.textContent = 'Lucky Bounce locked';
      mysticStatusNode.textContent = 'Mystic Boost 0/3';
      scoreNode.textContent = 'Score 0';
      messageNode.textContent = 'Press Space to begin Sloane’s journey.';
      restartButton.textContent = 'Begin journey';
      spaceControlNode.innerHTML = '<kbd>Space</kbd> Begin journey';
      return;
    }
    if (scene === 'world') {
      document.body.dataset.scene = 'world';
      questObjectiveNode.textContent = 'Reach the Waterfall Shrine';
      questPhaseNode.textContent = world.reachedShrine ? 'Shrine reached' : world.playerX > 410 ? 'Forest path' : 'Village';
      questBoostNode.textContent = 'Mystic Boost 0/3';
      questScoreNode.textContent = 'Score 0';
      statusNode.textContent = 'Forest journey';
      journeyStatusNode.textContent = world.reachedShrine ? 'Waterfall Shrine' : world.playerX > 410 ? 'Forest path' : 'Village';
      flipperStatusNode.textContent = 'Flippers await the shrine';
      objectiveStatusNode.textContent = 'Find the Waterfall Shrine';
      bossStatusNode.textContent = 'Gloamfin awaits';
      currentStatusNode.textContent = 'River still';
      luckyStatusNode.textContent = 'Lucky Bounce locked';
      mysticStatusNode.textContent = 'Mystic Boost 0/3';
      scoreNode.textContent = 'Score 0';
      messageNode.textContent = world.message;
      restartButton.textContent = 'Restart journey';
      spaceControlNode.innerHTML = '<kbd>Space</kbd> Launch pinball';
      return;
    }
    if (scene === 'restoration') {
      document.body.dataset.scene = 'restoration';
      questObjectiveNode.textContent = 'Forest World won';
      questPhaseNode.textContent = 'River restored';
      questBoostNode.textContent = `Mystic Boost ${game.mysticBoostCharges}/3`;
      questScoreNode.textContent = `Score ${game.score}`;
      statusNode.textContent = 'Forest World complete';
      journeyStatusNode.textContent = 'Waterfall Shrine restored';
      flipperStatusNode.textContent = 'Flippers at rest';
      objectiveStatusNode.textContent = 'Sacred crystal shining';
      bossStatusNode.textContent = 'Gloamfin calmed';
      currentStatusNode.textContent = 'River restored';
      luckyStatusNode.textContent = 'Lucky Bounce used once';
      mysticStatusNode.textContent = `Mystic Boost ${game.mysticBoostCharges}/3`;
      scoreNode.textContent = `Score ${game.score}`;
      messageNode.textContent = world.message;
      restartButton.textContent = 'Restart journey';
      spaceControlNode.innerHTML = '<kbd>Space</kbd> Replay journey';
      return;
    }
    document.body.dataset.scene = 'table';
    if (game.bossPhase === 'crystals') {
      questObjectiveNode.textContent = 'Light the Sacred Crystal';
      questPhaseNode.textContent = `Crystal ${game.crystals}/1`;
    } else if (game.bossPhase === 'leftFin') {
      questObjectiveNode.textContent = 'Strike Gloamfin’s left fin';
      questPhaseNode.textContent = 'Gloamfin: left fin';
    } else if (game.bossPhase === 'rightFin') {
      questObjectiveNode.textContent = 'Strike Gloamfin’s right fin';
      questPhaseNode.textContent = 'Gloamfin: right fin';
    } else if (game.bossPhase === 'forehead') {
      questObjectiveNode.textContent = 'Strike Gloamfin’s glowing forehead';
      questPhaseNode.textContent = 'Gloamfin: one forehead strike';
    } else {
      questObjectiveNode.textContent = 'Forest World won';
      questPhaseNode.textContent = 'River restored';
    }
    questScoreNode.textContent = `Score ${game.score}`;
    questBoostNode.textContent = `Mystic Boost ${game.mysticBoostCharges}/3`;
    statusNode.textContent = ball.state === 'waiting' ? 'Ball waiting' : ball.state === 'active' ? 'Ball in play' : 'Ball drained';
    journeyStatusNode.textContent = 'Forest Quest';
    const bothFlippersHeld = flippers[0].held && flippers[1].held;
    flipperStatusNode.textContent = `Flippers: L ${flippers[0].held ? 'HELD' : 'idle'} · R ${flippers[1].held ? 'HELD' : 'idle'}${bothFlippersHeld ? ' · table rumble' : ''}`;
    objectiveStatusNode.textContent = `Crystal ${game.crystals}/1`;
    bossStatusNode.textContent = bossStatus();
    currentStatusNode.textContent = bossFightActive() ? 'Current east · gentle' : game.bossPhase === 'defeated' ? 'Current calmed' : 'Current dormant';
    luckyStatusNode.textContent = game.luckyBounceUsed ? 'Lucky Bounce used once' : game.bossPhase === 'defeated' ? 'Lucky Bounce ready' : 'Lucky Bounce locked';
    mysticStatusNode.textContent = `Mystic Boost ${game.mysticBoostCharges}/3${rescuePrompt()}`;
    scoreNode.textContent = `Score ${game.score}`;
    messageNode.textContent = game.message;
    restartButton.textContent = 'Restart ball';
    spaceControlNode.innerHTML = game.bossIntro ? '<kbd>Return/Enter</kbd> Continue Gloamfin' : '<kbd>Space</kbd> Launch ball';
  }

  function drawPixelText(text, x, y, size, color, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px ui-monospace, monospace`;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  }

  function drawWrappedPixelText(text, x, y, maxWidth, lineHeight, size, color, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px ui-monospace, monospace`;
    ctx.textAlign = align;
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    lines.forEach((wrappedLine, index) => ctx.fillText(wrappedLine, x, y + index * lineHeight));
    return lines.length;
  }

  function drawCrystal(target, index) {
    if (art.crystals.complete && art.crystals.naturalWidth) {
      const sourceW = art.crystals.naturalWidth * 0.48;
      const sourceH = art.crystals.naturalHeight * 0.48;
      ctx.save();
      ctx.globalAlpha = target.lit ? 0.4 : 0.18;
      ctx.drawImage(art.crystals, 0, 0, sourceW, sourceH, target.x - 17, target.y - 14, target.w + 34, target.h + 28);
      ctx.restore();
    }
    const cx = target.x + target.w / 2;
    ctx.save();
    const activationBurst = target.objective ? Math.min(1, target.sparkle / 1.35) : 0;
    const glow = target.lit ? 28 + Math.sin(performance.now() * 0.018) * 7 + activationBurst * 18 : 8;
    if (target.lit) {
      const ray = 35 + Math.sin(performance.now() * 0.012) * 10 + activationBurst * 34;
      ctx.globalAlpha = 0.38 + activationBurst * 0.4;
      ctx.strokeStyle = target.core;
      ctx.lineWidth = 2 + activationBurst * 2;
      for (const angle of [-1.45, -1.02, -0.55, 0.1, 0.62, 1.05]) {
        ctx.beginPath();
        ctx.moveTo(cx, target.y + 30);
        ctx.lineTo(cx + Math.cos(angle) * ray, target.y + 30 + Math.sin(angle) * ray);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.shadowColor = target.core;
    ctx.shadowBlur = glow;
    ctx.beginPath();
    ctx.moveTo(cx, target.y - 10);
    ctx.lineTo(cx + 18, target.y + 15);
    ctx.lineTo(cx + 12, target.y + 62);
    ctx.lineTo(cx, target.y + 76);
    ctx.lineTo(cx - 12, target.y + 62);
    ctx.lineTo(cx - 18, target.y + 15);
    ctx.closePath();
    ctx.fillStyle = target.lit ? '#f6ffff' : target.color;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#eaffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, target.y + 7);
    ctx.lineTo(cx + 7, target.y + 26);
    ctx.lineTo(cx + 2, target.y + 58);
    ctx.lineTo(cx - 7, target.y + 29);
    ctx.closePath();
    ctx.fillStyle = target.core;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Original angular rune-like facets: decorative highlights, not a borrowed game symbol.
    ctx.strokeStyle = target.lit ? '#ffffff' : '#d5ffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 12, target.y + 20); ctx.lineTo(cx - 5, target.y + 29); ctx.lineTo(cx - 10, target.y + 38);
    ctx.moveTo(cx + 12, target.y + 20); ctx.lineTo(cx + 5, target.y + 29); ctx.lineTo(cx + 10, target.y + 38);
    ctx.stroke();
    if (target.sparkle > 0) {
      const life = Math.min(1, target.sparkle / (target.objective ? 1.35 : 0.18));
      const flicker = 0.7 + Math.sin(performance.now() * 0.027) * 0.3;
      ctx.fillStyle = '#ffffff';
      for (const [dx, dy, size] of [[-34, -2, 4], [29, 11, 6], [-27, 29, 3], [26, 43, 5], [-20, 66, 6], [18, 76, 3], [0, -27, 5]]) {
        const star = (size + life * 7) * flicker;
        ctx.fillRect(cx + dx - star / 2, target.y + dy - 1, star, 2);
        ctx.fillRect(cx + dx - 1, target.y + dy - star / 2, 2, star);
      }
    }
    ctx.restore();
    drawPixelText(target.objective ? 'SACRED' : 'ORNAMENT', cx, target.y + 44, target.objective ? 9 : 8, '#092b2b', 'center');
  }

  function drawBossPart(part) {
    const isCurrent = game.bossPhase === part.id;
    const completed = (part.id === 'leftFin' && ['rightFin', 'forehead', 'defeated'].includes(game.bossPhase))
      || (part.id === 'rightFin' && ['forehead', 'defeated'].includes(game.bossPhase));
    const locked = part.id === 'forehead' && game.bossPhase !== 'forehead' && game.bossPhase !== 'defeated';
    const pulse = isCurrent ? 5 + Math.sin(performance.now() * 0.014) * 3 : 0;
    ctx.save();
    ctx.beginPath();
    ctx.arc(part.x, part.y, part.radius + (isCurrent ? 12 + pulse : 5), 0, Math.PI * 2);
    ctx.fillStyle = isCurrent ? '#fff39d55' : completed ? '#5fbf9a35' : '#061823c9';
    ctx.fill();
    ctx.strokeStyle = isCurrent ? '#fff7ba' : completed ? '#95e9c9' : locked ? '#516377' : '#8ba5b2';
    ctx.lineWidth = isCurrent ? 5 : 3;
    ctx.shadowColor = isCurrent ? '#d9a6ff' : '#000000';
    ctx.shadowBlur = isCurrent ? 18 : 0;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(part.x, part.y, part.radius, 0, Math.PI * 2);
    ctx.fillStyle = completed ? '#489b7d' : locked ? '#263544' : isCurrent ? '#d58cff' : '#476878';
    ctx.fill();
    ctx.strokeStyle = isCurrent ? '#fff6b1' : completed ? '#b7f5dc' : locked ? '#728697' : '#c7eaf0';
    ctx.lineWidth = isCurrent ? 4 : 3;
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (locked) {
      ctx.strokeStyle = '#8aa1ad'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(part.x - 11, part.y - 11); ctx.lineTo(part.x + 11, part.y + 11); ctx.moveTo(part.x + 11, part.y - 11); ctx.lineTo(part.x - 11, part.y + 11); ctx.stroke();
    }
    ctx.restore();
    const label = part.id === 'leftFin' ? 'LEFT FIN' : part.id === 'rightFin' ? 'RIGHT FIN' : locked ? 'SEALED' : 'FOREHEAD';
    drawPixelText(label, part.x, part.y + 3, part.id === 'forehead' ? 10 : 11, isCurrent ? '#1b1230' : '#effffd', 'center');
    if (isCurrent) drawPixelText('HIT NOW', part.x, part.y + part.radius + 21, 9, '#fff5b6', 'center');
  }

  function drawBossIntroTransition() {
    if (!game.bossIntro) return;
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = '#061d25e8';
    ctx.fillRect(115, 590, 570, 145);
    ctx.strokeStyle = '#8cf4f5';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#4dd8e4'; ctx.shadowBlur = 12;
    ctx.strokeRect(115, 590, 570, 145);
    ctx.shadowBlur = 0;
    drawPixelText('GLOAMFIN', 400, 616, 18, '#bffcff', 'center');
    drawWrappedPixelText('“Turn back, little cat. I will choke this river dry and let your village fade.”', 400, 640, 500, 21, 14, '#e8ffff', 'center');
    drawWrappedPixelText('Hit left fin once, then right fin once, then exposed forehead once.', 400, 680, 500, 21, 14, '#fff2ad', 'center');
    drawPixelText('Return/Enter to continue', 400, 719, 12, '#bdf4df', 'center');
    ctx.restore();
  }

  function drawCurrent() {
    if (!bossFightActive()) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(86, 480, 550, 235); ctx.clip();
    const drift = (performance.now() * 0.075) % 112;
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#86eaf2';
    ctx.lineWidth = 4;
    for (let y = 515; y < 700; y += 46) {
      ctx.beginPath();
      for (let x = 80 - drift; x < 665; x += 18) {
        const waveY = y + Math.sin((x + drift) * 0.045 + y * 0.03) * 7;
        if (x === 80 - drift) ctx.moveTo(x, waveY); else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = '#e4ffff';
    for (let x = 105 - drift; x < 640; x += 112) {
      const y = 535 + ((x + drift) % 3) * 48;
      ctx.fillRect(x, y, 5, 5);
    }
    drawPixelText('GENTLE EASTWARD WATER FLOW', 400, 482, 13, '#c4fbff', 'center');
    ctx.restore();
  }

  function drawTable() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (game.shake > 0) {
      const amount = Math.ceil(game.shake * 18);
      ctx.translate(Math.sin(performance.now() * 0.055) * amount, Math.cos(performance.now() * 0.072) * amount);
    }
    if (flippers[0].held && flippers[1].held) {
      ctx.translate(Math.sin(performance.now() * 0.09) * TABLE_RUMBLE_AMOUNT, Math.cos(performance.now() * 0.12) * TABLE_RUMBLE_AMOUNT);
    }
    ctx.fillStyle = '#0b2d2a';
    ctx.fillRect(0, 0, W, H);
    for (let y = 95; y < 910; y += 42) {
      for (let x = 58 + ((y / 42) % 2) * 18; x < 750; x += 58) {
        ctx.fillStyle = '#16443a'; ctx.fillRect(x, y, 18, 8);
        ctx.fillStyle = '#225c45'; ctx.fillRect(x + 6, y - 6, 6, 20);
      }
    }
    ctx.fillStyle = '#113e38';
    ctx.fillRect(64, 108, 672, 786);
    if (art.table.complete && art.table.naturalWidth) {
      ctx.save();
      ctx.beginPath(); ctx.rect(64, 108, 672, 786); ctx.clip();
      ctx.globalAlpha = 0.31;
      ctx.drawImage(art.table, 64, 108, 672, 786);
      ctx.restore();
    }
    // Restrained original table dressing: carved border, moss motes, and warm lantern pools.
    ctx.save();
    ctx.strokeStyle = '#6e4e2d99';
    ctx.lineWidth = 5;
    ctx.strokeRect(76, 120, 648, 762);
    ctx.fillStyle = '#88c45b99';
    for (let x = 95; x < 710; x += 52) {
      ctx.fillRect(x, 124 + (x % 3) * 3, 9, 4);
      ctx.fillRect(x + 15, 876 - (x % 4) * 2, 6, 3);
    }
    for (const [x, y] of [[104, 142], [694, 142], [105, 855]]) {
      ctx.shadowColor = '#ffd46d'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#ffc965'; ctx.fillRect(x - 4, y - 4, 8, 10);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#5d3923'; ctx.fillRect(x - 6, y - 8, 12, 3);
    }
    ctx.restore();
    ctx.fillStyle = '#17524acc';
    ctx.fillRect(651, 176, 85, 718);
    drawPixelText('FOREST QUEST', 400, 154, 24, '#fff0a9', 'center');
    drawPixelText('FIREFLY LAUNCH', 693, 208, 12, '#d4f29a', 'center');

    if (bossFightActive() || game.bossPhase === 'defeated') {
      // Decorative crystals intentionally sit behind the guardian during every combat phase.
      targets.filter((target) => !target.objective).forEach(drawCrystal);
      if (art.boss.complete && art.boss.naturalWidth) {
        ctx.save();
        const reveal = Math.min(1, game.fishReveal / 0.85);
        const livingAlpha = 0.9 + reveal * 0.07 + Math.sin(performance.now() * 0.012) * 0.02;
        ctx.globalAlpha = game.bossPhase === 'defeated' ? 0.1 : livingAlpha;
        // Elliptical clipping removes the source image's rectangular card silhouette.
        ctx.beginPath(); ctx.ellipse(400, 246, 222, 152, 0, 0, Math.PI * 2); ctx.clip();
        const sourceW = art.boss.naturalWidth * 0.9;
        const sourceH = art.boss.naturalHeight * 0.82;
        ctx.drawImage(art.boss, art.boss.naturalWidth * 0.05, art.boss.naturalHeight * 0.025, sourceW, sourceH, 180, 105, 440, 315);
        ctx.restore();
      }
      if (game.fishReveal > 0) {
        const reveal = Math.min(1, game.fishReveal / 0.85);
        ctx.save();
        ctx.globalAlpha = reveal * 0.55;
        ctx.strokeStyle = '#d9ffff';
        ctx.lineWidth = 3;
        for (let radius = 38; radius < 175; radius += 28) {
          ctx.beginPath(); ctx.arc(400, 220, radius + Math.sin(performance.now() * 0.025 + radius) * 5, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = '#f0ffff';
        for (let x = 240; x < 570; x += 38) {
          ctx.fillRect(x, 155 + ((x * 7) % 70), 4, 4);
        }
        ctx.restore();
      }
      for (const part of bossParts) drawBossPart(part);
    } else {
      drawPixelText('LIGHT THE SACRED CRYSTAL TO REVEAL GLOAMFIN', 400, 208, 13, '#b8e6d0', 'center');
    }

    ctx.strokeStyle = '#f1ca65';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    for (const rail of fixedRails.slice(0, 6)) { ctx.beginPath(); ctx.moveTo(rail.x1, rail.y1); ctx.lineTo(rail.x2, rail.y2); ctx.stroke(); }
    ctx.strokeStyle = '#79d2b1'; ctx.lineWidth = 13;
    for (const rail of ramp) { ctx.beginPath(); ctx.moveTo(rail.x1, rail.y1); ctx.lineTo(rail.x2, rail.y2); ctx.stroke(); }
    ctx.strokeStyle = '#e8f6c9'; ctx.lineWidth = 3;
    for (const rail of ramp) { ctx.beginPath(); ctx.moveTo(rail.x1, rail.y1); ctx.lineTo(rail.x2, rail.y2); ctx.stroke(); }
    drawPixelText('RAMP', 160, 580, 12, '#d5ffe6', 'center');

    for (const bumper of bumpers) {
      ctx.beginPath(); ctx.arc(bumper.x, bumper.y, bumper.radius + 8, 0, Math.PI * 2); ctx.fillStyle = '#173b38'; ctx.fill();
      ctx.beginPath(); ctx.arc(bumper.x, bumper.y, bumper.radius, 0, Math.PI * 2); ctx.fillStyle = bumper.color; ctx.fill();
      ctx.beginPath(); ctx.arc(bumper.x - 9, bumper.y - 9, 8, 0, Math.PI * 2); ctx.fillStyle = '#fff8c9'; ctx.fill();
    }
    if (bossFightActive()) {
      // Keep only the still-relevant Sacred objective above Gloamfin; ornaments remain behind it.
      targets.filter((target) => target.objective).forEach(drawCrystal);
    } else {
      targets.forEach(drawCrystal);
    }
    drawCurrent();
    // Narrative panel comes after current/rails but below the ball, leaving all three boss regions clear above it.
    drawBossIntroTransition();

    ctx.fillStyle = '#0a1d22'; ctx.fillRect(345, 894, 110, 55);
    drawPixelText('RIVER', 400, 930, 13, '#8ac9e7', 'center');
    for (const flipper of flippers) {
      const end = endPoint(flipper);
      ctx.strokeStyle = flipper.held ? '#fff29c' : '#e08054';
      ctx.lineWidth = 25;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(flipper.pivotX, flipper.pivotY); ctx.lineTo(end.x, end.y); ctx.stroke();
      ctx.fillStyle = '#513c30'; ctx.beginPath(); ctx.arc(flipper.pivotX, flipper.pivotY, 18, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#254b42'; ctx.fillRect(650, 700, 88, 194);
    ctx.strokeStyle = '#f1ca65'; ctx.lineWidth = 4; ctx.strokeRect(650, 700, 88, 194);

    if (game.mysticBoostFlare > 0 && ball.state === 'active') {
      const flare = game.mysticBoostFlare / 0.42;
      ctx.save();
      ctx.globalAlpha = flare * 0.75;
      const reserveSpark = game.mysticBoostKind === 'reserve';
      ctx.strokeStyle = reserveSpark ? '#ffe7a6' : '#e7c5ff';
      ctx.lineWidth = 3;
      ctx.shadowColor = reserveSpark ? '#ffcc63' : '#9ef5e8'; ctx.shadowBlur = 12;
      for (let radius = 23; radius < (reserveSpark ? 42 : 52); radius += 12) {
        ctx.beginPath(); ctx.arc(ball.x, ball.y, radius + (1 - flare) * 16, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = reserveSpark ? '#fff0a8' : '#fff6c7';
      for (let angle = 0; angle < Math.PI * 2; angle += reserveSpark ? Math.PI / 2 : Math.PI / 3) {
        ctx.fillRect(ball.x + Math.cos(angle) * 37 - 2, ball.y + Math.sin(angle) * 37 - 2, 4, 4);
      }
      ctx.restore();
    }
    if (ball.state !== 'drained') {
      ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.radius + 5, 0, Math.PI * 2); ctx.fillStyle = '#ffffbd66'; ctx.fill();
      ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2); ctx.fillStyle = '#fff6a3'; ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ball.x - 4, ball.y - 5, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (game.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 248, 190, ${Math.min(0.22, game.hitFlash * 0.75)})`;
      ctx.fillRect(64, 108, 672, 786);
    }
    if (ball.state === 'drained') {
      ctx.fillStyle = '#071817bb'; ctx.fillRect(160, 465, 480, 95);
      drawPixelText('BALL DRAINED', 400, 505, 30, '#fff0a9', 'center');
      drawPixelText('Use Restart ball to return to the launcher', 400, 537, 15, '#c5ebe4', 'center');
    }
    ctx.restore();
  }

  function drawWorldSprite(image, sx, sy, sw, sh, x, y, width, height, fallbackColor) {
    if (image.complete && image.naturalWidth) {
      ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
      return;
    }
    ctx.fillStyle = fallbackColor;
    ctx.beginPath(); ctx.arc(x + width / 2, y + height / 2, Math.min(width, height) * 0.32, 0, Math.PI * 2); ctx.fill();
  }

  function drawShrinePortal() {
    // Original visual destination marker: a small luminous gate nested in the waterfall shrine.
    const pulse = 0.72 + Math.sin(performance.now() * 0.006) * 0.18;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.shadowColor = '#a9ffff'; ctx.shadowBlur = 18;
    ctx.strokeStyle = '#d8ffff'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(672, 380); ctx.lineTo(672, 332);
    ctx.quadraticCurveTo(700, 296, 728, 332);
    ctx.lineTo(728, 380);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = pulse * 0.42;
    ctx.fillStyle = '#70e8ee';
    ctx.fill();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#fff1a6'; ctx.lineWidth = 2;
    for (let y = 338; y < 378; y += 12) {
      ctx.beginPath(); ctx.moveTo(679, y); ctx.quadraticCurveTo(700, y - 6, 721, y); ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    for (const [x, y] of [[662, 324], [738, 340], [682, 393], [722, 306]]) {
      ctx.fillRect(x, y, 4, 4);
    }
    ctx.restore();
  }

  function drawWorldScene(restored) {
    const time = performance.now();
    const breeze = Math.sin(time * 0.003);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = restored ? '#154c49' : '#102f32';
    ctx.fillRect(0, 0, W, H);
    if (art.overworld.complete && art.overworld.naturalWidth) {
      ctx.drawImage(art.overworld, 0, 78, W, 450);
    } else {
      ctx.fillStyle = '#1c594a'; ctx.fillRect(0, 78, W, 450);
    }
    // The approved forest/shrine image remains clean and unobscured; no waterfall effect layer is drawn over it.
    drawPixelText('VILLAGE', 135, 122, 15, '#fff1aa', 'center');
    drawPixelText('FOREST PATH', 400, 500, 14, '#d7ffd1', 'center');
    drawPixelText('WATERFALL SHRINE', 646, 122, 15, '#d9ffff', 'center');
    ctx.strokeStyle = restored ? '#bfffe6' : '#f3d474';
    ctx.lineWidth = 4;
    ctx.setLineDash([11, 10]);
    ctx.beginPath();
    ctx.moveTo(182, 540);
    ctx.quadraticCurveTo(400, 470, 642, 435);
    ctx.quadraticCurveTo(680, 412, 700, 380);
    ctx.stroke();
    ctx.setLineDash([]);
    // The lantern route visibly reaches the glowing waterfall-gate threshold.
    if (!restored) {
      for (const [x, y] of [[650, 430], [674, 411], [696, 388]]) {
        ctx.fillStyle = '#f7d879'; ctx.fillRect(x - 3, y - 3, 6, 6);
        ctx.fillStyle = '#fff6bc'; ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    if (world.reachedShrine && !restored) drawShrinePortal();

    // Foreground foliage and soft layered depth frame, but do not cover path labels or prompts.
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#0b342b';
    for (let x = 20; x < 790; x += 46) {
      const lift = Math.sin(time * 0.002 + x) * 3;
      ctx.beginPath(); ctx.ellipse(x, 548 + lift, 25, 14, -0.35, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    const catW = art.blackCat.naturalWidth || 1024;
    const catH = art.blackCat.naturalHeight || 1024;
    const elderW = art.elderCat.naturalWidth || 1024;
    const elderH = art.elderCat.naturalHeight || 1024;
    const catX = restored ? 254 : Math.min(520, world.playerX - 63);
    const catY = restored ? 390 + breeze * 3 : 414 - Math.min(62, Math.max(0, world.playerX - 170) * 0.18) + breeze * 3;
    drawWorldSprite(art.blackCat, 0, 0, catW / 2, catH / 2, catX, catY, 140, 172, '#202633');
    if (!restored) {
      const elderY = 382 - breeze * 2;
      drawWorldSprite(art.elderCat, 0, 0, elderW / 2, elderH / 2, 54, elderY, 120, 163, '#9da2a0');
      ctx.fillStyle = '#fff0b8'; ctx.fillRect(174, elderY + 35, 5, 5);
      ctx.fillRect(184, elderY + 27, 3, 3);
    }
    if (restored) drawWorldSprite(art.elderCat, elderW / 2, elderH / 2, elderW / 2, elderH / 2, 440, 374 - breeze * 2, 130, 162, '#9da2a0');

    const openingExchange = !restored && world.openingExchange;
    ctx.fillStyle = '#091c24e8';
    ctx.fillRect(52, 610, 696, restored ? 270 : openingExchange ? 260 : 205);
    ctx.strokeStyle = restored ? '#baffdb' : '#f4ce73';
    ctx.lineWidth = 4;
    ctx.strokeRect(52, 610, 696, restored ? 270 : openingExchange ? 260 : 205);
    if (restored) {
      drawPixelText('THE FOREST WORLD IS RESTORED', 400, 670, 28, '#fff3aa', 'center');
      drawWrappedPixelText('Elder Cat: Sloane, the river sings again. Your courage lit the shrine.', 400, 718, 610, 23, 15, '#d9fff2', 'center');
      drawWrappedPixelText('Lucky Bounce rang once on the final Gloamfin rebound.', 400, 766, 610, 22, 14, '#ffe581', 'center');
      drawWrappedPixelText('Sloane’s Forest journey is complete — press Space to begin again.', 400, 814, 610, 22, 14, '#c7f5d3', 'center');
      return;
    }
    drawPixelText(world.reachedShrine ? 'WATERFALL SHRINE' : 'ELDER CAT & SLOANE', 83, 646, 16, '#fff0aa');
    if (openingExchange) {
      drawWrappedPixelText('Elder Cat: Sloane, I need your help. Follow the path to the Waterfall Shrine and defeat Gloamfin to restore the river.', 83, 685, 620, 22, 15, '#d7f6dc');
      drawWrappedPixelText('Sloane: I’ll help, Elder. I won’t leave the river—or our friends—in trouble.', 83, 754, 620, 22, 15, '#fff2ad');
      drawWrappedPixelText('Use Left / Right Arrow to follow the lantern path.', 83, 824, 620, 22, 15, '#bdf4df');
    } else {
      drawWrappedPixelText(world.message, 83, 685, 620, 23, 15, '#d7f6dc');
      drawWrappedPixelText(world.reachedShrine ? 'The shrine gate glows at the end of the path.' : 'Use Left / Right Arrow to follow the lantern path.', 83, 757, 620, 22, 15, '#bdf4df');
    }
    drawPixelText(world.reachedShrine ? '✦' : '→', world.reachedShrine ? 705 : world.playerX + 5, world.reachedShrine ? 300 : 420, 28, '#fff1a6', 'center');
  }

  function drawIntro() {
    const time = performance.now();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b282b'; ctx.fillRect(0, 0, W, H);
    if (art.overworld.complete && art.overworld.naturalWidth) {
      ctx.save(); ctx.globalAlpha = 0.28;
      ctx.drawImage(art.overworld, 0, 78, W, 450);
      ctx.restore();
    }
    const halo = ctx.createRadialGradient(400, 360, 30, 400, 360, 300);
    halo.addColorStop(0, '#72ddd843'); halo.addColorStop(1, '#07191d00');
    ctx.fillStyle = halo; ctx.fillRect(80, 100, 640, 520);
    const catW = art.blackCat.naturalWidth || 1024;
    const catH = art.blackCat.naturalHeight || 1024;
    drawWorldSprite(art.blackCat, 0, 0, catW / 2, catH / 2, 315, 190 + Math.sin(time * 0.003) * 4, 170, 210, '#202633');
    drawPixelText('SLOANE’S FIRST QUEST', 400, 150, 29, '#fff2ad', 'center');
    drawPixelText('BLACK CAT PINBALL ADVENTURE', 400, 188, 14, '#bff6d3', 'center');
    ctx.fillStyle = '#07191de8'; ctx.fillRect(70, 540, 660, 228);
    ctx.strokeStyle = '#f4cf72'; ctx.lineWidth = 4; ctx.strokeRect(70, 540, 660, 228);
    drawWrappedPixelText('The Forest River has stopped.', 400, 580, 570, 26, 17, '#dffff5', 'center');
    drawWrappedPixelText('Across the world, places in need await Sloane’s courage.', 400, 622, 570, 26, 15, '#bdf4df', 'center');
    drawWrappedPixelText('First: reach the Waterfall Shrine, defeat Gloamfin, and restore the Forest River.', 400, 670, 570, 25, 16, '#fff2ad', 'center');
    drawWrappedPixelText('Press Space to begin journey.', 400, 734, 570, 26, 16, '#bdf4df', 'center');
  }

  function draw() {
    if (scene === 'intro') {
      drawIntro();
      return;
    }
    if (scene === 'world') {
      drawWorldScene(false);
      return;
    }
    if (scene === 'restoration') {
      drawWorldScene(true);
      return;
    }
    drawTable();
  }

  function frame(now) {
    const elapsed = Math.min(0.1, (now - game.lastTime) / 1000);
    game.lastTime = now;
    game.accumulator += elapsed;
    while (game.accumulator >= STEP) {
      update();
      game.accumulator -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  }

  // O-26: attempt before play; any first page gesture retries only if the player
  // has not deliberately muted. This does not consume or change game controls.
  music.attemptAutoplay();
  // The full-screen lock intentionally prevents all gameplay input.
  if (accessLock) {
    const blockGameInput = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', blockGameInput, { capture: true, passive: false });
    window.addEventListener('keyup', blockGameInput, { capture: true, passive: false });
  }
  window.addEventListener('pointerdown', (event) => {
    music.arm();
    if (event.target === canvas) canvas.focus();
  }, { passive: true });
  window.addEventListener('keydown', (event) => {
    if (!event.repeat) music.arm();
  }, { passive: true });
  window.addEventListener('keydown', (event) => setKey(event, true), { passive: false });
  window.addEventListener('keyup', (event) => setKey(event, false), { passive: false });
  window.addEventListener('blur', () => { KEYS.clear(); updateHud(); });
  restartButton.addEventListener('click', () => {
    if (scene === 'intro') return;
    if (scene === 'table') resetBall(); else startJourney();
    canvas.focus();
  });
  musicToggle.addEventListener('click', () => { void music.setMuted(!music.muted); });
  resetBall();
  requestAnimationFrame(frame);
})();
