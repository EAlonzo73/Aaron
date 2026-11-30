/**
 * app.js
 * Main Game Loop (60 FPS requestAnimationFrame), 5200x5200 Arena,
 * Cigarettes, Vapes (3.5s Turbo), Healthy Saws ("Brócoli Fit"),
 * Multi-Cell Split/Merge (Spacebar + Mobile Top Button), Camera, Top 5 Leaderboard,
 * Minimap, Web Audio FX, and localStorage Persistence.
 */
(function (global) {
    'use strict';

    const WORLD_WIDTH = 5200;
    const WORLD_HEIGHT = 5200;
    const TARGET_FOOD_COUNT = 750;
    const TARGET_BOT_COUNT = 34;
    const TARGET_HAZARD_COUNT = 16;
    const TARGET_VAPE_COUNT = 10;
    const MAX_CELLS_PER_OWNER = 8;
    const STORAGE_KEY = 'aaron_io_broma_save_v1';

    class SoundFX {
        constructor() {
            this.ctx = null;
            this.muted = false;
        }

        ensureContext() {
            if (this.muted) return null;
            if (!this.ctx) {
                const AudioCtx = global.AudioContext || global.webkitAudioContext;
                if (AudioCtx) {
                    this.ctx = new AudioCtx();
                }
            }
            if (this.ctx && this.ctx.state === 'suspended') {
                this.ctx.resume().catch(() => {});
            }
            return this.ctx;
        }

        playTone(freq, duration, type = 'sine', volume = 0.08, slideTo = null) {
            const ctx = this.ensureContext();
            if (!ctx) return;
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, now);
            if (slideTo) {
                osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
            }
            gain.gain.setValueAtTime(volume, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + duration);
        }

        eatFood() {
            this.playTone(520 + Math.random() * 140, 0.06, 'sine', 0.045, 760);
        }

        eatPlayer() {
            this.playTone(240, 0.16, 'triangle', 0.12, 480);
        }

        split() {
            this.playTone(420, 0.11, 'sine', 0.09, 210);
        }

        vapeBoost() {
            this.playTone(380, 0.12, 'triangle', 0.09, 860);
            setTimeout(() => this.playTone(620, 0.16, 'sine', 0.08, 1080), 65);
        }

        hazardSlice() {
            this.playTone(190, 0.18, 'sawtooth', 0.1, 95);
            setTimeout(() => this.playTone(310, 0.14, 'square', 0.06, 150), 60);
        }

        evolve() {
            this.playTone(440, 0.12, 'triangle', 0.1);
            setTimeout(() => this.playTone(554.37, 0.12, 'triangle', 0.1), 85);
            setTimeout(() => this.playTone(659.25, 0.22, 'triangle', 0.12), 170);
        }

        gameOver() {
            this.playTone(300, 0.2, 'sawtooth', 0.09, 210);
            setTimeout(() => this.playTone(200, 0.35, 'sawtooth', 0.09, 110), 160);
        }
    }

    class GameApp {
        constructor() {
            this.canvas = document.getElementById('gameCanvas');
            this.ctx = this.canvas.getContext('2d');
            this.minimapCanvas = document.getElementById('minimapCanvas');
            this.minimapCtx = this.minimapCanvas.getContext('2d');

            // DOM Elements
            this.hud = document.getElementById('hud');
            this.hudStageBadge = document.getElementById('hudStageBadge');
            this.vapeHudPill = document.getElementById('vapeHudPill');
            this.vapeTimerText = document.getElementById('vapeTimerText');
            this.hudMass = document.getElementById('hudMass');
            this.hudKills = document.getElementById('hudKills');
            this.hudHighScore = document.getElementById('hudHighScore');
            this.hudNextStageText = document.getElementById('hudNextStageText');
            this.hudStageProgress = document.getElementById('hudStageProgress');
            this.leaderboardList = document.getElementById('leaderboardList');
            this.playerRankRow = document.getElementById('playerRankRow');
            this.splitBtn = document.getElementById('splitBtn');
            this.toastBanner = document.getElementById('toastBanner');
            this.muteBtn = document.getElementById('muteBtn');

            this.startModal = document.getElementById('startModal');
            this.startForm = document.getElementById('startForm');
            this.nicknameInput = document.getElementById('nicknameInput');
            this.lobbyHighScore = document.getElementById('lobbyHighScore');
            this.lobbyBestTime = document.getElementById('lobbyBestTime');
            this.lobbyBestKills = document.getElementById('lobbyBestKills');

            this.gameOverModal = document.getElementById('gameOverModal');
            this.newRecordBadge = document.getElementById('newRecordBadge');
            this.eliminatedByText = document.getElementById('eliminatedByText');
            this.finalMaxMass = document.getElementById('finalMaxMass');
            this.finalKills = document.getElementById('finalKills');
            this.finalTime = document.getElementById('finalTime');
            this.finalStage = document.getElementById('finalStage');
            this.retryBtn = document.getElementById('retryBtn');
            this.backLobbyBtn = document.getElementById('backLobbyBtn');

            // Game State
            this.mode = 'LOBBY'; // LOBBY | PLAYING | GAMEOVER
            this.playerCells = [];
            this.playerName = 'Jugador';
            this.playerKills = 0;
            this.playerHighestStage = 0;
            this.cellIdCounter = 1;

            this.bots = [];
            this.foods = [];
            this.hazards = [];
            this.vapes = [];
            this.particles = [];
            this.botIdCounter = 1;

            // Session stats
            this.sessionStartTime = 0;
            this.maxSessionMass = 0;
            this.toastTimeout = null;
            this.lastHudUpdate = 0;
            this.vapeSmokeCooldown = 0;

            // Camera state
            this.camera = {
                x: WORLD_WIDTH / 2,
                y: WORLD_HEIGHT / 2,
                scale: 0.85
            };

            // Input state
            this.pointerOffset = { x: 0, y: 0, active: false };
            this.touchControl = {
                active: false,
                originX: 0,
                originY: 0,
                currentX: 0,
                currentY: 0
            };
            this.keys = new Set();

            this.sfx = new SoundFX();
            this.saveData = this.loadSaveData();

            this.init();
        }

        // Backwards-friendly getter for primary/largest player cell
        get player() {
            if (this.playerCells.length === 0) return null;
            let largest = this.playerCells[0];
            for (let i = 1; i < this.playerCells.length; i++) {
                if (this.playerCells[i].mass > largest.mass) largest = this.playerCells[i];
            }
            return largest;
        }

        init() {
            this.resizeCanvas();
            global.addEventListener('resize', () => this.resizeCanvas());
            if (global.visualViewport) {
                global.visualViewport.addEventListener('resize', () => this.resizeCanvas());
            }

            this.bindInputs();
            this.applySaveDataToUI();

            global.loadStageImages();
            this.seedWorld();

            this.lastFrameTime = performance.now();
            requestAnimationFrame((ts) => this.loop(ts));
        }

        loadSaveData() {
            const defaults = {
                nickname: '',
                highScore: 0,
                bestKills: 0,
                bestTimeSec: 0,
                muted: false
            };
            try {
                const raw = global.localStorage.getItem(STORAGE_KEY);
                if (!raw) return defaults;
                return Object.assign(defaults, JSON.parse(raw));
            } catch (_) {
                return defaults;
            }
        }

        persistSaveData() {
            try {
                global.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.saveData));
            } catch (_) {
                // Ignore storage errors
            }
        }

        applySaveDataToUI() {
            // Ignora el viejo nombre por defecto guardado en navegadores que ya jugaron
            const savedName = this.saveData.nickname === 'Aaron' ? '' : this.saveData.nickname;
            this.nicknameInput.value = savedName || '';
            this.lobbyHighScore.textContent = `${Math.floor(this.saveData.highScore)} masa`;
            this.lobbyBestTime.textContent = `${Math.floor(this.saveData.bestTimeSec)}s`;
            this.lobbyBestKills.textContent = `${this.saveData.bestKills}`;
            this.hudHighScore.textContent = `${Math.floor(this.saveData.highScore)}`;
            this.sfx.muted = Boolean(this.saveData.muted);
            this.muteBtn.textContent = this.sfx.muted ? '🔇' : '🔊';
        }

        resizeCanvas() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const vv = global.visualViewport;
            this.viewportWidth = vv ? vv.width : window.innerWidth;
            this.viewportHeight = vv ? vv.height : window.innerHeight;
            this.canvas.width = Math.floor(this.viewportWidth * dpr);
            this.canvas.height = Math.floor(this.viewportHeight * dpr);
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        bindInputs() {
            this.canvas.addEventListener('mousemove', (e) => {
                if (this.touchControl.active) return;
                this.pointerOffset.x = e.clientX - this.viewportWidth / 2;
                this.pointerOffset.y = e.clientY - this.viewportHeight / 2;
                this.pointerOffset.active = true;
            });

            // Mobile floating virtual joystick + tap-to-steer
            this.canvas.addEventListener('touchstart', (e) => {
                if (this.mode === 'PLAYING') {
                    e.preventDefault();
                }
                if (e.touches.length > 0) {
                    const t = e.touches[0];
                    this.touchControl.active = true;
                    this.touchControl.originX = t.clientX;
                    this.touchControl.originY = t.clientY;
                    this.touchControl.currentX = t.clientX;
                    this.touchControl.currentY = t.clientY;
                    this.pointerOffset.active = false;
                }
            }, { passive: false });

            this.canvas.addEventListener('touchmove', (e) => {
                if (this.mode === 'PLAYING') {
                    e.preventDefault();
                }
                if (e.touches.length > 0 && this.touchControl.active) {
                    const t = e.touches[0];
                    this.touchControl.currentX = t.clientX;
                    this.touchControl.currentY = t.clientY;
                }
            }, { passive: false });

            const stopTouch = () => {
                this.touchControl.active = false;
            };
            this.canvas.addEventListener('touchend', stopTouch);
            this.canvas.addEventListener('touchcancel', stopTouch);

            // Keyboard steering + Spacebar Split
            global.addEventListener('keydown', (e) => {
                if (this.mode === 'PLAYING' && (e.code === 'Space' || e.key === ' ')) {
                    e.preventDefault();
                    if (!e.repeat) {
                        this.splitPlayer();
                    }
                    return;
                }
                const key = e.key.toLowerCase();
                if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
                    this.keys.add(key);
                }
            });
            global.addEventListener('keyup', (e) => {
                this.keys.delete(e.key.toLowerCase());
            });

            // Top Split Button (both touch and click without double firing)
            this.splitBtn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.splitPlayer();
            }, { passive: false });
            this.splitBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.splitPlayer();
            });

            this.startForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.startGame();
            });

            this.retryBtn.addEventListener('click', () => {
                this.startGame();
            });

            this.backLobbyBtn.addEventListener('click', () => {
                this.gameOverModal.classList.add('hidden');
                this.startModal.classList.remove('hidden');
                this.mode = 'LOBBY';
                this.applySaveDataToUI();
            });

            this.muteBtn.addEventListener('click', () => {
                this.sfx.muted = !this.sfx.muted;
                this.saveData.muted = this.sfx.muted;
                this.muteBtn.textContent = this.sfx.muted ? '🔇' : '🔊';
                this.persistSaveData();
            });
        }

        seedWorld() {
            this.foods = [];
            this.bots = [];
            this.hazards = [];
            this.vapes = [];
            this.particles = [];

            for (let i = 0; i < TARGET_FOOD_COUNT; i++) {
                this.foods.push(this.createFood());
            }
            for (let i = 0; i < TARGET_HAZARD_COUNT; i++) {
                this.hazards.push(this.createHazard());
            }
            for (let i = 0; i < TARGET_VAPE_COUNT; i++) {
                this.vapes.push(this.createVape());
            }
            for (let i = 0; i < TARGET_BOT_COUNT; i++) {
                this.spawnBot(true);
            }
        }

        createFood(x, y, customValue = null) {
            const isBonus = customValue === null && Math.random() < 0.065;
            const value = customValue !== null ? customValue : (isBonus ? 5.5 : 1.7);
            return {
                x: x !== undefined ? x : 45 + Math.random() * (WORLD_WIDTH - 90),
                y: y !== undefined ? y : 45 + Math.random() * (WORLD_HEIGHT - 90),
                radius: isBonus ? 13 : 9,
                value,
                color: isBonus ? '#facc15' : '#f8fafc',
                isBonus,
                active: true,
                angle: (Math.random() - 0.5) * 1.4 - 0.35,
                phase: Math.random() * Math.PI * 2
            };
        }

        createHazard() {
            return {
                x: 240 + Math.random() * (WORLD_WIDTH - 480),
                y: 240 + Math.random() * (WORLD_HEIGHT - 480),
                radius: 56,
                minMassToTrigger: 115,
                rotation: Math.random() * Math.PI * 2,
                active: true
            };
        }

        createVape() {
            return {
                x: 180 + Math.random() * (WORLD_WIDTH - 360),
                y: 180 + Math.random() * (WORLD_HEIGHT - 360),
                radius: 19,
                angle: -0.35 + (Math.random() - 0.5) * 0.4,
                phase: Math.random() * Math.PI * 2,
                active: true
            };
        }

        getSafeSpawnPosition(minDistanceFromPlayer = 480) {
            let bestX = 250 + Math.random() * (WORLD_WIDTH - 500);
            let bestY = 250 + Math.random() * (WORLD_HEIGHT - 500);

            const entities = this.getAllAliveEntities();
            for (let attempt = 0; attempt < 15; attempt++) {
                const cx = 250 + Math.random() * (WORLD_WIDTH - 500);
                const cy = 250 + Math.random() * (WORLD_HEIGHT - 500);

                let safe = true;
                for (let i = 0; i < entities.length; i++) {
                    const e = entities[i];
                    const d = global.Collisions.getDistance(cx, cy, e.x, e.y);
                    const minGap = e.isPlayer ? minDistanceFromPlayer : e.radius * 2.5 + 90;
                    if (d < minGap) {
                        safe = false;
                        break;
                    }
                }
                if (safe) {
                    return { x: cx, y: cy };
                }
                bestX = cx;
                bestY = cy;
            }
            return { x: bestX, y: bestY };
        }

        getUniqueBotOwnerCount() {
            const owners = new Set();
            for (let i = 0; i < this.bots.length; i++) {
                if (this.bots[i].alive) {
                    owners.add(this.bots[i].ownerId);
                }
            }
            return owners.size;
        }

        spawnBot(initialSeed = false) {
            const activeNames = new Set(this.bots.map((b) => b.name));
            if (this.playerCells.length > 0) {
                activeNames.add(this.playerName);
            }

            const pos = this.getSafeSpawnPosition(520);
            const mass = initialSeed
                ? 24 + Math.pow(Math.random(), 1.9) * 185
                : 26 + Math.random() * 34;

            const botId = `bot_${this.botIdCounter++}`;
            const bot = new global.Bot({
                id: botId,
                ownerId: botId,
                name: global.Bot.pickRandomName(activeNames),
                x: pos.x,
                y: pos.y,
                mass
            });
            this.bots.push(bot);
            return bot;
        }

        startGame() {
            const rawName = this.nicknameInput.value.trim();
            const nickname = rawName.length > 0 ? rawName : 'Jugador';
            this.saveData.nickname = nickname;
            this.persistSaveData();

            while (this.getUniqueBotOwnerCount() < TARGET_BOT_COUNT) {
                this.spawnBot(true);
            }

            const pos = this.getSafeSpawnPosition(350);
            this.playerName = nickname;
            this.playerKills = 0;
            this.playerHighestStage = 0;
            this.playerCells = [
                new global.Player({
                    id: `player_${this.cellIdCounter++}`,
                    ownerId: 'player',
                    name: nickname,
                    x: pos.x,
                    y: pos.y,
                    mass: 28
                })
            ];

            this.camera.x = pos.x;
            this.camera.y = pos.y;
            this.camera.scale = 1.0;

            this.sessionStartTime = performance.now();
            this.maxSessionMass = 28;
            this.pointerOffset.active = false;
            this.touchControl.active = false;
            this.keys.clear();

            this.startModal.classList.add('hidden');
            this.gameOverModal.classList.add('hidden');
            this.hud.classList.remove('hidden');
            this.mode = 'PLAYING';

            this.sfx.ensureContext();
            this.showToast(`¡Bienvenido, ${nickname}! Come cigarros y busca Vapes`);
            this.updateHUD();
        }

        /**
         * Splits all eligible player cells in half along the current aim vector.
         */
        splitPlayer() {
            if (this.mode !== 'PLAYING' || this.playerCells.length === 0) return;

            const currentCount = this.playerCells.length;
            if (currentCount >= MAX_CELLS_PER_OWNER) {
                this.showToast(`Máximo de ${MAX_CELLS_PER_OWNER} divisiones alcanzado`);
                return;
            }

            // Sort largest first so big cells get split priority
            const sorted = [...this.playerCells].sort((a, b) => b.mass - a.mass);
            const newCells = [];
            let slotsLeft = MAX_CELLS_PER_OWNER - currentCount;

            for (let i = 0; i < sorted.length && slotsLeft > 0; i++) {
                const cell = sorted[i];
                if (!cell.alive || cell.mass < global.MIN_SPLIT_MASS) continue;

                const halfMass = cell.mass * 0.5;
                cell.setMass(halfMass);

                const dirX = cell.targetDirX || 1;
                const dirY = cell.targetDirY || 0;
                const mergeCooldown = 12 + halfMass * 0.02;
                cell.mergeTimer = mergeCooldown;

                const spawnOffset = cell.radius * 0.85;
                const child = new global.Player({
                    id: `player_${this.cellIdCounter++}`,
                    ownerId: 'player',
                    name: this.playerName,
                    x: cell.x + dirX * spawnOffset,
                    y: cell.y + dirY * spawnOffset,
                    mass: halfMass
                });
                child.targetDirX = dirX;
                child.targetDirY = dirY;
                child.inputStrength = cell.inputStrength;
                child.vapeTimer = cell.vapeTimer;
                child.mergeTimer = mergeCooldown;
                child.applyLaunchBoost(dirX, dirY, 790, 0.42);

                global.Collisions.clampToWorld(child, WORLD_WIDTH, WORLD_HEIGHT);
                newCells.push(child);
                slotsLeft--;
            }

            if (newCells.length > 0) {
                this.playerCells.push(...newCells);
                this.sfx.split();
                this.updateHUD();
            }
        }

        showToast(message) {
            this.toastBanner.textContent = message;
            this.toastBanner.classList.remove('hidden');
            clearTimeout(this.toastTimeout);
            this.toastTimeout = setTimeout(() => {
                this.toastBanner.classList.add('hidden');
            }, 2400);
        }

        spawnBurst(x, y, color, count = 12) {
            for (let i = 0; i < count; i++) {
                const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
                const speed = 70 + Math.random() * 190;
                this.particles.push({
                    x,
                    y,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    radius: 3 + Math.random() * 4.5,
                    color,
                    life: 0.45 + Math.random() * 0.25,
                    maxLife: 0.7
                });
            }
        }

        getAllAliveEntities() {
            const list = [];
            for (let i = 0; i < this.playerCells.length; i++) {
                if (this.playerCells[i].alive) list.push(this.playerCells[i]);
            }
            for (let i = 0; i < this.bots.length; i++) {
                if (this.bots[i].alive) list.push(this.bots[i]);
            }
            return list;
        }

        getTotalPlayerMass() {
            let total = 0;
            for (let i = 0; i < this.playerCells.length; i++) {
                if (this.playerCells[i].alive) total += this.playerCells[i].mass;
            }
            return total;
        }

        getPlayerCenterOfMass() {
            let sumX = 0;
            let sumY = 0;
            let totalMass = 0;
            for (let i = 0; i < this.playerCells.length; i++) {
                const c = this.playerCells[i];
                if (!c.alive) continue;
                sumX += c.x * c.mass;
                sumY += c.y * c.mass;
                totalMass += c.mass;
            }
            if (totalMass <= 0) return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, totalMass: 0 };
            return { x: sumX / totalMass, y: sumY / totalMass, totalMass };
        }

        loop(now) {
            const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
            this.lastFrameTime = now;

            this.update(dt, now);
            this.render(now);

            requestAnimationFrame((ts) => this.loop(ts));
        }

        update(dt, now) {
            // 1. Update Player Cells
            if (this.mode === 'PLAYING' && this.playerCells.length > 0) {
                this.applyPlayerControls();
                for (let i = 0; i < this.playerCells.length; i++) {
                    const cell = this.playerCells[i];
                    if (cell.alive) {
                        cell.update(dt, WORLD_WIDTH, WORLD_HEIGHT);
                    }
                }

                // Emit cool vapor trail while Vape Turbo is active
                this.vapeSmokeCooldown -= dt;
                if (this.vapeSmokeCooldown <= 0) {
                    this.vapeSmokeCooldown = 0.09;
                    for (let i = 0; i < this.playerCells.length; i++) {
                        const c = this.playerCells[i];
                        if (c.alive && c.vapeTimer > 0) {
                            this.particles.push({
                                x: c.x + (Math.random() - 0.5) * c.radius * 0.7,
                                y: c.y + (Math.random() - 0.5) * c.radius * 0.7,
                                vx: -c.vx * 0.25 + (Math.random() - 0.5) * 35,
                                vy: -c.vy * 0.25 + (Math.random() - 0.5) * 35,
                                radius: 5 + Math.random() * 6,
                                color: Math.random() < 0.5 ? '#22d3ee' : '#c084fc',
                                life: 0.38,
                                maxLife: 0.38
                            });
                        }
                    }
                }

                const totalMass = this.getTotalPlayerMass();
                if (totalMass > this.maxSessionMass) {
                    this.maxSessionMass = totalMass;
                }
            }

            // 2. Update Bots (even in LOBBY for lively live background!)
            const entities = this.getAllAliveEntities();
            for (let i = 0; i < this.bots.length; i++) {
                const bot = this.bots[i];
                if (bot.alive) {
                    bot.update(dt, WORLD_WIDTH, WORLD_HEIGHT, entities, this.foods, this.hazards, this.vapes);
                }
            }

            // 3. Rotate Healthy Saws gently
            for (let i = 0; i < this.hazards.length; i++) {
                this.hazards[i].rotation += dt * 0.65;
            }

            // 4. Same-owner separation & re-merging
            this.handleSameOwnerInteractions(entities);

            // 5. Cigarettes & Vape pickups
            this.handleFoodCollisions(entities);
            this.handleVapeCollisions(entities);

            // 6. Healthy Saw ("Brócoli Fit") explosions
            this.handleHazardCollisions(entities);

            // 7. Entity vs Entity Collisions
            this.handleEntityCollisions(this.getAllAliveEntities());

            // 8. Cleanup dead cells & replenish bots
            for (let i = this.playerCells.length - 1; i >= 0; i--) {
                if (!this.playerCells[i].alive) {
                    this.playerCells.splice(i, 1);
                }
            }
            for (let i = this.bots.length - 1; i >= 0; i--) {
                if (!this.bots[i].alive) {
                    this.bots.splice(i, 1);
                }
            }
            while (this.getUniqueBotOwnerCount() < TARGET_BOT_COUNT) {
                this.spawnBot(false);
            }

            // 9. Update Particles
            for (let i = this.particles.length - 1; i >= 0; i--) {
                const p = this.particles[i];
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vx *= 0.94;
                p.vy *= 0.94;
                p.life -= dt;
                if (p.life <= 0) {
                    this.particles.splice(i, 1);
                }
            }

            // 10. Update Camera
            this.updateCamera(dt);

            // 11. Throttled HUD & Leaderboard Update
            if (this.mode === 'PLAYING' && now - this.lastHudUpdate > 130) {
                this.lastHudUpdate = now;
                this.updateHUD();
            }
        }

        applyPlayerControls() {
            let kx = 0;
            let ky = 0;
            if (this.keys.has('w') || this.keys.has('arrowup')) ky -= 1;
            if (this.keys.has('s') || this.keys.has('arrowdown')) ky += 1;
            if (this.keys.has('a') || this.keys.has('arrowleft')) kx -= 1;
            if (this.keys.has('d') || this.keys.has('arrowright')) kx += 1;

            const center = this.getPlayerCenterOfMass();

            for (let i = 0; i < this.playerCells.length; i++) {
                const cell = this.playerCells[i];
                if (!cell.alive) continue;

                if (kx !== 0 || ky !== 0) {
                    cell.setInputVector(kx * 120, ky * 120, 110);
                } else if (this.touchControl.active) {
                    const dx = this.touchControl.currentX - this.touchControl.originX;
                    const dy = this.touchControl.currentY - this.touchControl.originY;
                    if (Math.hypot(dx, dy) >= 10) {
                        cell.setInputVector(dx, dy, 65);
                    } else {
                        cell.setInputVector(
                            this.touchControl.currentX - this.viewportWidth / 2,
                            this.touchControl.currentY - this.viewportHeight / 2,
                            115
                        );
                    }
                } else if (this.pointerOffset.active) {
                    // Aim world point from camera center so split cells converge toward cursor
                    const worldTargetX = this.camera.x + this.pointerOffset.x / this.camera.scale;
                    const worldTargetY = this.camera.y + this.pointerOffset.y / this.camera.scale;
                    const offsetFromCenter = Math.hypot(center.x - cell.x, center.y - cell.y);
                    if (this.playerCells.length > 1 && offsetFromCenter > 5) {
                        cell.setInputVector(worldTargetX - cell.x, worldTargetY - cell.y, 115 / this.camera.scale);
                    } else {
                        cell.setInputVector(this.pointerOffset.x, this.pointerOffset.y, 115);
                    }
                } else {
                    cell.setInputVector(0, 0);
                }
            }
        }

        handleSameOwnerInteractions(entities) {
            const byOwner = new Map();
            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];
                if (!e.alive) continue;
                let group = byOwner.get(e.ownerId);
                if (!group) {
                    group = [];
                    byOwner.set(e.ownerId, group);
                }
                group.push(e);
            }

            byOwner.forEach((cells) => {
                if (cells.length < 2) return;
                for (let i = 0; i < cells.length; i++) {
                    const a = cells[i];
                    if (!a.alive) continue;
                    for (let j = i + 1; j < cells.length; j++) {
                        const b = cells[j];
                        if (!b.alive) continue;

                        const shouldMerge = global.Collisions.resolveSameOwnerCells(a, b);
                        if (shouldMerge) {
                            const big = a.mass >= b.mass ? a : b;
                            const small = big === a ? b : a;
                            small.alive = false;
                            big.addMass(small.mass);
                            big.vapeTimer = Math.max(big.vapeTimer, small.vapeTimer);
                        }
                    }
                }
            });
        }

        handleFoodCollisions(entities) {
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (!entity.alive) continue;

                for (let j = 0; j < this.foods.length; j++) {
                    const food = this.foods[j];
                    if (!food.active) continue;

                    if (global.Collisions.canAbsorbFood(entity, food)) {
                        food.active = false;
                        const evolvedStage = entity.addMass(food.value);

                        if (entity.isPlayer) {
                            this.sfx.eatFood();
                            this.checkPlayerEvolution(evolvedStage);
                        }

                        this.foods[j] = this.createFood();
                    }
                }
            }
        }

        handleVapeCollisions(entities) {
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (!entity.alive) continue;

                for (let j = 0; j < this.vapes.length; j++) {
                    const vape = this.vapes[j];
                    if (!vape.active) continue;

                    if (global.Collisions.canAbsorbFood(entity, vape)) {
                        vape.active = false;
                        this.spawnBurst(vape.x, vape.y, '#22d3ee', 16);

                        if (entity.isPlayer) {
                            for (let k = 0; k < this.playerCells.length; k++) {
                                if (this.playerCells[k].alive) {
                                    this.playerCells[k].activateVapeBoost(global.VAPE_DURATION_SEC);
                                }
                            }
                            this.sfx.vapeBoost();
                            this.showToast('⚡ ¡VAPE TURBO! 3.5s de velocidad superior');
                        } else {
                            entity.activateVapeBoost(global.VAPE_DURATION_SEC);
                        }

                        this.vapes[j] = this.createVape();
                    }
                }
            }
        }

        handleHazardCollisions(entities) {
            for (let i = 0; i < entities.length; i++) {
                const entity = entities[i];
                if (!entity.alive) continue;

                for (let j = 0; j < this.hazards.length; j++) {
                    const hazard = this.hazards[j];
                    if (!hazard.active) continue;

                    if (global.Collisions.hitsHazard(entity, hazard)) {
                        hazard.active = false;
                        this.triggerHazardSplit(entity, hazard);
                        this.hazards[j] = this.createHazard();
                        break;
                    }
                }
            }
        }

        triggerHazardSplit(entity, hazard) {
            const ownerList = entity.isPlayer ? this.playerCells : this.bots;
            let currentOwnerCells = 0;
            for (let i = 0; i < ownerList.length; i++) {
                if (ownerList[i].alive && ownerList[i].ownerId === entity.ownerId) {
                    currentOwnerCells++;
                }
            }

            this.spawnBurst(hazard.x, hazard.y, '#4ade80', 24);

            const availableSlots = Math.max(0, MAX_CELLS_PER_OWNER - currentOwnerCells);
            const piecesToSpawn = Math.min(availableSlots, Math.min(5, Math.floor(entity.mass / 24)));

            if (piecesToSpawn <= 0) {
                // Already at max split count; lose a bit of healthy fiber mass!
                entity.setMass(entity.mass * 0.85);
                if (entity.isPlayer) {
                    this.sfx.hazardSlice();
                    this.showToast('🥦 ¡Brócoli Fit! Te quitó masa');
                }
                return;
            }

            const totalPieces = piecesToSpawn + 1;
            const pieceMass = Math.max(16, entity.mass / totalPieces);
            const mergeCooldown = 14;
            entity.setMass(pieceMass);
            entity.mergeTimer = mergeCooldown;

            for (let k = 0; k < piecesToSpawn; k++) {
                const angle = (Math.PI * 2 * k) / piecesToSpawn + Math.random() * 0.35;
                const dirX = Math.cos(angle);
                const dirY = Math.sin(angle);
                const spawnDist = entity.radius * 0.9;

                let piece;
                if (entity.isPlayer) {
                    piece = new global.Player({
                        id: `player_${this.cellIdCounter++}`,
                        ownerId: 'player',
                        name: this.playerName,
                        x: entity.x + dirX * spawnDist,
                        y: entity.y + dirY * spawnDist,
                        mass: pieceMass
                    });
                } else {
                    piece = new global.Bot({
                        id: `bot_${this.botIdCounter++}`,
                        ownerId: entity.ownerId,
                        name: entity.name,
                        x: entity.x + dirX * spawnDist,
                        y: entity.y + dirY * spawnDist,
                        mass: pieceMass,
                        color: entity.color
                    });
                }

                piece.mergeTimer = mergeCooldown;
                piece.vapeTimer = entity.vapeTimer;
                piece.applyLaunchBoost(dirX, dirY, 640, 0.38);
                global.Collisions.clampToWorld(piece, WORLD_WIDTH, WORLD_HEIGHT);
                ownerList.push(piece);
            }

            if (entity.isPlayer) {
                this.sfx.hazardSlice();
                this.showToast('🥦 ¡TE PARTIÓ EL BRÓCOLI FIT! Demasiada vida sana');
            }
        }

        handleEntityCollisions(entities) {
            entities.sort((a, b) => b.mass - a.mass);

            for (let i = 0; i < entities.length; i++) {
                const predator = entities[i];
                if (!predator.alive) continue;

                for (let j = i + 1; j < entities.length; j++) {
                    const prey = entities[j];
                    if (!prey.alive) continue;

                    if (global.Collisions.canAbsorbEntity(predator, prey)) {
                        prey.alive = false;
                        predator.kills += 1;
                        const gainedMass = prey.mass * 0.78;
                        const evolvedStage = predator.addMass(gainedMass);

                        this.spawnBurst(prey.x, prey.y, prey.color, 16);

                        if (predator.isPlayer) {
                            this.playerKills += 1;
                            this.sfx.eatPlayer();
                            this.showToast(`¡Te comiste a ${prey.name}! (+${Math.round(gainedMass)} masa)`);
                            this.checkPlayerEvolution(evolvedStage);
                        } else if (prey.isPlayer) {
                            // Check if any player cell survives
                            const anyAlive = this.playerCells.some((c) => c.alive);
                            if (!anyAlive) {
                                this.onPlayerEliminated(predator);
                            } else {
                                this.sfx.hazardSlice();
                                this.showToast(`¡${predator.name} se comió una de tus mitades!`);
                            }
                        }
                    }
                }
            }
        }

        checkPlayerEvolution(stageIdx) {
            if (stageIdx > this.playerHighestStage) {
                this.playerHighestStage = stageIdx;
                const info = global.STAGE_CONFIG[stageIdx];
                const center = this.getPlayerCenterOfMass();
                this.sfx.evolve();
                this.spawnBurst(center.x, center.y, info.ringColor, 22);
                this.showToast(`¡EVOLUCIÓN! ${info.label}`);
            }
        }

        onPlayerEliminated(killer) {
            this.mode = 'GAMEOVER';
            this.sfx.gameOver();

            const elapsedSec = Math.max(1, Math.round((performance.now() - this.sessionStartTime) / 1000));
            const maxMass = Math.floor(this.maxSessionMass);
            const kills = this.playerKills;
            const stageInfo = global.STAGE_CONFIG[this.playerHighestStage];

            let isNewRecord = false;
            if (maxMass > this.saveData.highScore) {
                this.saveData.highScore = maxMass;
                isNewRecord = true;
            }
            if (kills > this.saveData.bestKills) {
                this.saveData.bestKills = kills;
            }
            if (elapsedSec > this.saveData.bestTimeSec) {
                this.saveData.bestTimeSec = elapsedSec;
            }
            this.persistSaveData();

            this.hud.classList.add('hidden');
            this.gameOverModal.classList.remove('hidden');

            this.newRecordBadge.classList.toggle('hidden', !isNewRecord);
            this.eliminatedByText.textContent = `${killer.name} (${Math.floor(killer.mass)} masa) te absorbió sin piedad.`;
            this.finalMaxMass.textContent = `${maxMass}`;
            this.finalKills.textContent = `${kills}`;
            this.finalTime.textContent = `${elapsedSec}s`;
            this.finalStage.textContent = stageInfo.shortLabel;
        }

        updateCamera(dt) {
            let targetX = WORLD_WIDTH / 2;
            let targetY = WORLD_HEIGHT / 2;
            let referenceMass = 65;

            if (this.playerCells.length > 0) {
                const center = this.getPlayerCenterOfMass();
                targetX = center.x;
                targetY = center.y;
                referenceMass = center.totalMass;
            } else if (this.bots.length > 0) {
                let leader = this.bots[0];
                for (let i = 1; i < this.bots.length; i++) {
                    if (this.bots[i].mass > leader.mass) leader = this.bots[i];
                }
                targetX = leader.x;
                targetY = leader.y;
                referenceMass = leader.mass;
            }

            const viewportFactor = Math.max(0.7, Math.min(1.2, Math.min(this.viewportWidth, this.viewportHeight) / 880));
            const splitZoomAdjust = this.playerCells.length > 1 ? Math.pow(0.95, Math.min(4, this.playerCells.length - 1)) : 1;
            const massScale = Math.max(0.3, Math.min(1.12, Math.pow(28 / Math.max(25, referenceMass), 0.27))) * splitZoomAdjust;
            const targetScale = massScale * viewportFactor;

            const camLerp = Math.min(1, dt * 8);
            this.camera.x += (targetX - this.camera.x) * camLerp;
            this.camera.y += (targetY - this.camera.y) * camLerp;
            this.camera.scale += (targetScale - this.camera.scale) * Math.min(1, dt * 4.5);
        }

        getAggregatedLeaderboard() {
            const groups = new Map();
            const all = this.getAllAliveEntities();
            for (let i = 0; i < all.length; i++) {
                const e = all[i];
                let entry = groups.get(e.ownerId);
                if (!entry) {
                    entry = {
                        ownerId: e.ownerId,
                        name: e.name,
                        mass: 0,
                        isPlayer: e.isPlayer,
                        x: e.x,
                        y: e.y,
                        radius: e.radius
                    };
                    groups.set(e.ownerId, entry);
                }
                entry.mass += e.mass;
                if (e.radius > entry.radius) {
                    entry.x = e.x;
                    entry.y = e.y;
                    entry.radius = e.radius;
                }
            }
            return Array.from(groups.values()).sort((a, b) => b.mass - a.mass);
        }

        updateHUD() {
            const primary = this.player;
            if (!primary) return;

            const totalMass = Math.floor(this.getTotalPlayerMass());
            const stageIdx = primary.stageIndex;
            const stageCfg = global.STAGE_CONFIG[stageIdx];

            this.hudStageBadge.textContent = stageCfg.label;
            this.hudStageBadge.style.borderColor = stageCfg.ringColor;
            this.hudMass.textContent = `${totalMass}`;
            this.hudKills.textContent = `${this.playerKills}`;

            // Vape Turbo Countdown Pill
            let maxVape = 0;
            let maxCellMass = 0;
            for (let i = 0; i < this.playerCells.length; i++) {
                const c = this.playerCells[i];
                if (c.alive) {
                    if (c.vapeTimer > maxVape) maxVape = c.vapeTimer;
                    if (c.mass > maxCellMass) maxCellMass = c.mass;
                }
            }
            if (maxVape > 0) {
                this.vapeHudPill.classList.remove('hidden');
                this.vapeTimerText.textContent = `${maxVape.toFixed(1)}s`;
            } else {
                this.vapeHudPill.classList.add('hidden');
            }

            // Enable/disable Split Button visually
            const canSplit = maxCellMass >= global.MIN_SPLIT_MASS && this.playerCells.length < MAX_CELLS_PER_OWNER;
            this.splitBtn.classList.toggle('disabled', !canSplit);

            const best = Math.max(this.saveData.highScore, Math.floor(this.maxSessionMass));
            this.hudHighScore.textContent = `${best}`;

            if (stageIdx < global.STAGE_CONFIG.length - 1) {
                const nextCfg = global.STAGE_CONFIG[stageIdx + 1];
                const prevMin = stageCfg.minMass;
                const span = nextCfg.minMass - prevMin;
                const pct = Math.max(0, Math.min(100, ((primary.mass - prevMin) / span) * 100));
                this.hudNextStageText.textContent = `Siguiente: ${nextCfg.shortLabel} (${nextCfg.minMass})`;
                this.hudStageProgress.style.width = `${pct.toFixed(1)}%`;
            } else {
                this.hudNextStageText.textContent = '¡Etapa Máxima Alcanzada!';
                this.hudStageProgress.style.width = '100%';
            }

            // Real-time Top 5 Leaderboard (grouped by owner)
            const sortedOwners = this.getAggregatedLeaderboard();
            const top5 = sortedOwners.slice(0, 5);

            this.leaderboardList.innerHTML = top5.map((entry, idx) => {
                const cls = entry.isPlayer ? 'leaderboard-item is-player' : 'leaderboard-item';
                return `
                    <li class="${cls}">
                        <span class="lb-left">
                            <span class="lb-rank">${idx + 1}</span>
                            <span class="lb-name">${this.escapeHtml(entry.name)}</span>
                        </span>
                        <span class="lb-mass">${Math.floor(entry.mass)}</span>
                    </li>
                `;
            }).join('');

            const playerRank = sortedOwners.findIndex((e) => e.isPlayer) + 1;
            if (playerRank > 5) {
                this.playerRankRow.classList.remove('hidden');
                this.playerRankRow.innerHTML = `<span>#${playerRank} ${this.escapeHtml(this.playerName)}</span><span>${totalMass}</span>`;
            } else {
                this.playerRankRow.classList.add('hidden');
            }

            this.renderMinimap(this.getAllAliveEntities());
        }

        escapeHtml(str) {
            return str
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        }

        render(now) {
            const ctx = this.ctx;
            const w = this.viewportWidth;
            const h = this.viewportHeight;

            ctx.fillStyle = '#090d16';
            ctx.fillRect(0, 0, w, h);

            ctx.save();
            ctx.translate(w / 2, h / 2);
            ctx.scale(this.camera.scale, this.camera.scale);
            ctx.translate(-this.camera.x, -this.camera.y);

            const halfW = (w / 2) / this.camera.scale + 200;
            const halfH = (h / 2) / this.camera.scale + 200;
            const minX = this.camera.x - halfW;
            const maxX = this.camera.x + halfW;
            const minY = this.camera.y - halfH;
            const maxY = this.camera.y + halfH;

            this.drawArenaGrid(ctx, minX, maxX, minY, maxY);
            this.drawFood(ctx, minX, maxX, minY, maxY, now);
            this.drawVapes(ctx, minX, maxX, minY, maxY, now);
            this.drawParticles(ctx);

            // Draw entities smaller-to-larger
            const entities = this.getAllAliveEntities().sort((a, b) => a.mass - b.mass);
            const playerTotalMass = this.getTotalPlayerMass();
            let hazardsDrawn = false;

            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];

                // Draw Healthy Saws above small cells (so small cells can hide under them!)
                // and below large cells (so large cells look like they hit them)
                if (!hazardsDrawn && e.mass >= 115) {
                    this.drawHazards(ctx, minX, maxX, minY, maxY);
                    hazardsDrawn = true;
                }

                if (
                    e.x + e.radius < minX || e.x - e.radius > maxX ||
                    e.y + e.radius < minY || e.y - e.radius > maxY
                ) {
                    continue;
                }
                e.draw(ctx, this.camera.scale);
            }

            if (!hazardsDrawn || playerTotalMass < 115) {
                if (!hazardsDrawn) {
                    this.drawHazards(ctx, minX, maxX, minY, maxY);
                }
            }

            ctx.restore();

            if (this.mode === 'PLAYING' && this.touchControl.active) {
                this.drawTouchJoystick(ctx);
            }
        }

        drawTouchJoystick(ctx) {
            const { originX, originY, currentX, currentY } = this.touchControl;
            const maxR = 54;
            const dx = currentX - originX;
            const dy = currentY - originY;
            const dist = Math.hypot(dx, dy);
            const clamped = Math.min(maxR, dist);
            const angle = Math.atan2(dy, dx);
            const knobX = dist > 0 ? originX + Math.cos(angle) * clamped : originX;
            const knobY = dist > 0 ? originY + Math.sin(angle) * clamped : originY;

            ctx.save();
            ctx.beginPath();
            ctx.arc(originX, originY, maxR, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(knobX, knobY, 22, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
            ctx.fill();
            ctx.restore();
        }

        drawArenaGrid(ctx, minX, maxX, minY, maxY) {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

            const gridSize = 90;
            const startX = Math.max(0, Math.floor(minX / gridSize) * gridSize);
            const endX = Math.min(WORLD_WIDTH, Math.ceil(maxX / gridSize) * gridSize);
            const startY = Math.max(0, Math.floor(minY / gridSize) * gridSize);
            const endY = Math.min(WORLD_HEIGHT, Math.ceil(maxY / gridSize) * gridSize);

            ctx.beginPath();
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
            ctx.lineWidth = 1.5;

            for (let x = startX; x <= endX; x += gridSize) {
                ctx.moveTo(x, startY);
                ctx.lineTo(x, endY);
            }
            for (let y = startY; y <= endY; y += gridSize) {
                ctx.moveTo(startX, y);
                ctx.lineTo(endX, y);
            }
            ctx.stroke();

            ctx.strokeStyle = '#ef4444';
            ctx.lineWidth = 10;
            ctx.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        }

        /**
         * Renders food items as stylized cigarettes (and golden cigars for bonus pellets).
         */
        drawFood(ctx, minX, maxX, minY, maxY, now) {
            const pulseTime = now * 0.005;
            for (let i = 0; i < this.foods.length; i++) {
                const f = this.foods[i];
                if (!f.active) continue;
                if (f.x < minX || f.x > maxX || f.y < minY || f.y > maxY) continue;

                const isBonus = f.isBonus;
                const scale = isBonus ? 1.38 + Math.sin(pulseTime + f.phase) * 0.08 : 1;
                const len = 24 * scale;
                const thick = 6 * scale;
                const halfL = len / 2;
                const halfT = thick / 2;

                ctx.save();
                ctx.translate(f.x, f.y);
                ctx.rotate(f.angle + Math.sin(pulseTime * 0.45 + f.phase) * 0.05);

                if (isBonus) {
                    ctx.beginPath();
                    ctx.arc(0, 0, 17, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(250, 204, 21, 0.5)';
                    ctx.lineWidth = 1.6;
                    ctx.stroke();
                }

                const filterW = len * 0.3;
                ctx.fillStyle = isBonus ? '#b45309' : '#d97706';
                ctx.fillRect(-halfL, -halfT, filterW, thick);

                ctx.fillStyle = '#facc15';
                ctx.fillRect(-halfL + filterW - 1.5, -halfT, 2, thick);

                const bodyW = len * 0.56;
                ctx.fillStyle = isBonus ? '#fef08a' : '#f8fafc';
                ctx.fillRect(-halfL + filterW, -halfT, bodyW, thick);

                ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
                ctx.fillRect(-halfL, 0.5, filterW + bodyW, halfT - 0.5);

                const ashX = -halfL + filterW + bodyW;
                const ashW = len * 0.09;
                ctx.fillStyle = '#64748b';
                ctx.fillRect(ashX, -halfT, ashW, thick);

                const emberPulse = 0.72 + Math.sin(pulseTime * 1.8 + f.phase) * 0.28;
                ctx.fillStyle = `rgba(239, 68, 68, ${emberPulse})`;
                ctx.fillRect(ashX + ashW, -halfT, len * 0.07, thick);

                ctx.beginPath();
                ctx.arc(ashX + ashW + 1.5, 0, thick * 0.65, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(251, 146, 60, ${0.35 * emberPulse})`;
                ctx.fill();

                ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
                ctx.lineWidth = 1.1;
                ctx.strokeRect(-halfL, -halfT, len, thick);

                const smokeOffset = ((pulseTime * 0.6 + f.phase) % 1);
                ctx.beginPath();
                ctx.arc(
                    ashX + ashW + 4 + smokeOffset * 8,
                    -3 - smokeOffset * 7,
                    (1.8 + smokeOffset * 2.2) * scale,
                    0,
                    Math.PI * 2
                );
                ctx.fillStyle = `rgba(226, 232, 240, ${(1 - smokeOffset) * 0.35})`;
                ctx.fill();

                ctx.restore();
            }
        }

        /**
         * Renders Vape power-ups that grant 3.5 seconds of superior speed.
         */
        drawVapes(ctx, minX, maxX, minY, maxY, now) {
            const t = now * 0.005;
            for (let i = 0; i < this.vapes.length; i++) {
                const v = this.vapes[i];
                if (!v.active) continue;
                if (v.x < minX || v.x > maxX || v.y < minY || v.y > maxY) continue;

                const bob = Math.sin(t * 1.1 + v.phase) * 3;
                ctx.save();
                ctx.translate(v.x, v.y + bob);

                // Pulsing cyan/violet turbo halo
                const haloR = 26 + Math.sin(t * 1.6 + v.phase) * 3;
                ctx.beginPath();
                ctx.arc(0, 0, haloR, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
                ctx.fill();
                ctx.lineWidth = 2;
                ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
                ctx.stroke();

                ctx.rotate(v.angle);

                // Sleek Vape Pod Body
                const bodyGrad = ctx.createLinearGradient(-8, -14, 8, 16);
                bodyGrad.addColorStop(0, '#06b6d4');
                bodyGrad.addColorStop(1, '#7c3aed');

                ctx.fillStyle = bodyGrad;
                ctx.strokeStyle = '#e0f2fe';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.roundRect(-8, -10, 16, 24, 5);
                ctx.fill();
                ctx.stroke();

                // Mouthpiece / Drip tip
                ctx.fillStyle = '#0f172a';
                ctx.strokeStyle = '#67e8f9';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.roundRect(-4.5, -18, 9, 9, 3);
                ctx.fill();
                ctx.stroke();

                // Glowing LED indicator
                ctx.beginPath();
                ctx.arc(0, 4, 2.8, 0, Math.PI * 2);
                ctx.fillStyle = '#67e8f9';
                ctx.fill();

                // Rising vapor clouds above mouthpiece
                const p = (t * 0.7 + v.phase) % 1;
                ctx.beginPath();
                ctx.arc(-2 + Math.sin(p * 6) * 3, -22 - p * 12, 3.5 + p * 4, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(165, 243, 252, ${(1 - p) * 0.48})`;
                ctx.fill();

                ctx.restore();
            }
        }

        /**
         * Renders Healthy Saws ("Brócoli Fit") inspired by Agar.io spiky viruses.
         */
        drawHazards(ctx, minX, maxX, minY, maxY) {
            for (let i = 0; i < this.hazards.length; i++) {
                const h = this.hazards[i];
                if (!h.active) continue;
                if (h.x + h.radius < minX || h.x - h.radius > maxX || h.y + h.radius < minY || h.y - h.radius > maxY) continue;

                const r = h.radius;
                const spikes = 22;

                ctx.save();
                ctx.translate(h.x, h.y);
                ctx.rotate(h.rotation);

                // Spiky green sawblade silhouette
                ctx.beginPath();
                for (let s = 0; s < spikes * 2; s++) {
                    const angle = (Math.PI * s) / spikes;
                    const rad = s % 2 === 0 ? r * 1.08 : r * 0.86;
                    const px = Math.cos(angle) * rad;
                    const py = Math.sin(angle) * rad;
                    if (s === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                }
                ctx.closePath();
                ctx.fillStyle = 'rgba(34, 197, 94, 0.85)';
                ctx.fill();
                ctx.lineWidth = 3.5;
                ctx.strokeStyle = '#86efac';
                ctx.stroke();

                // Inner dark green core
                ctx.beginPath();
                ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
                ctx.fillStyle = '#14532d';
                ctx.fill();

                // Counter-rotate icon inside so label stays upright
                ctx.rotate(-h.rotation);

                // Cute cartoon broccoli crown inside!
                ctx.fillStyle = '#4ade80';
                ctx.beginPath();
                ctx.arc(-11, -5, 11, 0, Math.PI * 2);
                ctx.arc(11, -5, 11, 0, Math.PI * 2);
                ctx.arc(0, -13, 13, 0, Math.PI * 2);
                ctx.fill();

                // Broccoli stem
                ctx.fillStyle = '#bef264';
                ctx.fillRect(-5, 0, 10, 15);

                // Tiny "FIT" tag
                ctx.font = '900 11px "Outfit", "Segoe UI", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#ffffff';
                ctx.fillText('FIT', 0, 22);

                ctx.restore();
            }
        }

        drawParticles(ctx) {
            for (let i = 0; i < this.particles.length; i++) {
                const p = this.particles[i];
                const alpha = Math.max(0, p.life / p.maxLife);
                ctx.globalAlpha = alpha;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.radius * alpha, 0, Math.PI * 2);
                ctx.fillStyle = p.color;
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        renderMinimap(entities) {
            const mCtx = this.minimapCtx;
            const size = this.minimapCanvas.width;

            mCtx.clearRect(0, 0, size, size);
            mCtx.fillStyle = 'rgba(15, 23, 42, 0.9)';
            mCtx.fillRect(0, 0, size, size);

            mCtx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
            mCtx.lineWidth = 1;
            mCtx.beginPath();
            mCtx.moveTo(size / 2, 0);
            mCtx.lineTo(size / 2, size);
            mCtx.moveTo(0, size / 2);
            mCtx.lineTo(size, size / 2);
            mCtx.stroke();

            const scaleX = size / WORLD_WIDTH;
            const scaleY = size / WORLD_HEIGHT;

            // Healthy Saws on minimap (subtle green dots)
            mCtx.fillStyle = 'rgba(74, 222, 128, 0.5)';
            for (let i = 0; i < this.hazards.length; i++) {
                const h = this.hazards[i];
                if (!h.active) continue;
                mCtx.beginPath();
                mCtx.arc(h.x * scaleX, h.y * scaleY, 2, 0, Math.PI * 2);
                mCtx.fill();
            }

            // Vapes on minimap (bright cyan dots)
            mCtx.fillStyle = '#22d3ee';
            for (let i = 0; i < this.vapes.length; i++) {
                const v = this.vapes[i];
                if (!v.active) continue;
                mCtx.fillRect(v.x * scaleX - 1.5, v.y * scaleY - 1.5, 3, 3);
            }

            const playerPrimary = this.player;
            const refMass = playerPrimary ? playerPrimary.mass : 9999;

            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];
                const mx = e.x * scaleX;
                const my = e.y * scaleY;
                const mr = Math.max(2.2, Math.min(6.5, e.radius * scaleX * 1.6));

                mCtx.beginPath();
                mCtx.arc(mx, my, mr, 0, Math.PI * 2);
                if (e.isPlayer) {
                    mCtx.fillStyle = '#38bdf8';
                    mCtx.fill();
                    mCtx.strokeStyle = '#ffffff';
                    mCtx.lineWidth = 1.4;
                    mCtx.stroke();
                } else {
                    mCtx.fillStyle = e.mass > refMass * 1.15
                        ? '#fb7185'
                        : 'rgba(203, 213, 225, 0.65)';
                    mCtx.fill();
                }
            }
        }
    }

    global.addEventListener('DOMContentLoaded', () => {
        global.gameApp = new GameApp();
    });
})(window);
