/**
 * player.js
 * Dynamic stage avatar loader, shared Entity physics/rendering (with split boost,
 * merge timers, and Vape 3.5s speed buff), and Player controller.
 */
(function (global) {
    'use strict';

    const STAGE_CONFIG = [
        {
            minMass: 0,
            label: 'Etapa 1: Flacucho',
            shortLabel: 'Flacucho',
            src: 'assets/img/stage1.png',
            ringColor: '#38bdf8',
            glowColor: 'rgba(56, 189, 248, 0.35)'
        },
        {
            minMass: 65,
            label: 'Etapa 2: Rellenito',
            shortLabel: 'Rellenito',
            src: 'assets/img/stage2.png',
            ringColor: '#34d399',
            glowColor: 'rgba(52, 211, 153, 0.35)'
        },
        {
            minMass: 150,
            label: 'Etapa 3: Modo Tanque',
            shortLabel: 'Modo Tanque',
            src: 'assets/img/stage3.png',
            ringColor: '#fb923c',
            glowColor: 'rgba(251, 146, 60, 0.4)'
        },
        {
            minMass: 320,
            label: 'Etapa 4: Modo Zen',
            shortLabel: 'Modo Zen',
            src: 'assets/img/stage4.png',
            ringColor: '#f43f5e',
            glowColor: 'rgba(244, 63, 94, 0.4)'
        },
        {
            minMass: 600,
            label: 'Etapa 5: Jefe Final',
            shortLabel: 'Jefe Final',
            src: 'assets/img/stage5.png',
            ringColor: '#e879f9',
            glowColor: 'rgba(232, 121, 249, 0.45)'
        }
    ];

    const STAGE_IMAGES = [];
    const VAPE_SPEED_MULTIPLIER = 1.75;
    const VAPE_DURATION_SEC = 3.5;
    const MIN_SPLIT_MASS = 36;

    function loadStageImages() {
        if (STAGE_IMAGES.length === STAGE_CONFIG.length) {
            return Promise.resolve(STAGE_IMAGES);
        }

        const promises = STAGE_CONFIG.map((cfg, index) => {
            return new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    STAGE_IMAGES[index] = img;
                    resolve(img);
                };
                img.onerror = () => {
                    STAGE_IMAGES[index] = null;
                    resolve(null);
                };
                img.src = cfg.src;
            });
        });

        return Promise.all(promises);
    }

    function getStageIndexForMass(mass) {
        let stageIdx = 0;
        for (let i = STAGE_CONFIG.length - 1; i >= 0; i--) {
            if (mass >= STAGE_CONFIG[i].minMass) {
                stageIdx = i;
                break;
            }
        }
        return stageIdx;
    }

    class Entity {
        constructor({ id, ownerId, name, x, y, mass = 25, color = '#38bdf8', isPlayer = false }) {
            this.id = id;
            this.ownerId = ownerId || id;
            this.name = name || 'Jugador';
            this.x = x;
            this.y = y;
            this.vx = 0;
            this.vy = 0;
            this.mass = mass;
            this.color = color;
            this.isPlayer = isPlayer;
            this.alive = true;
            this.kills = 0;

            this.radius = Entity.massToRadius(this.mass);
            this.displayRadius = this.radius;
            this.stageIndex = getStageIndexForMass(this.mass);
            this.eatPulse = 0;

            // Split & Vape Turbo state
            this.mergeTimer = 0;
            this.boostVx = 0;
            this.boostVy = 0;
            this.boostTimer = 0;
            this.vapeTimer = 0;
        }

        static massToRadius(mass) {
            return Math.max(14, 4.6 * Math.sqrt(Math.max(10, mass)));
        }

        static massToSpeed(mass) {
            const baseSpeed = 305;
            const scaled = baseSpeed / Math.pow(Math.max(25, mass) / 25, 0.27);
            return Math.max(88, Math.min(325, scaled));
        }

        getSpeed() {
            const base = Entity.massToSpeed(this.mass);
            return this.vapeTimer > 0 ? base * VAPE_SPEED_MULTIPLIER : base;
        }

        getStageInfo() {
            return STAGE_CONFIG[this.stageIndex];
        }

        setMass(newMass) {
            this.mass = Math.max(12, Math.min(9000, newMass));
            this.radius = Entity.massToRadius(this.mass);
            this.stageIndex = getStageIndexForMass(this.mass);
        }

        addMass(amount) {
            const prevStage = this.stageIndex;
            this.setMass(this.mass + amount);
            this.eatPulse = Math.min(1, this.eatPulse + 0.45);
            return this.stageIndex > prevStage ? this.stageIndex : -1;
        }

        activateVapeBoost(duration = VAPE_DURATION_SEC) {
            this.vapeTimer = Math.max(this.vapeTimer, duration);
        }

        applyLaunchBoost(dirX, dirY, force = 760, duration = 0.42) {
            const len = Math.hypot(dirX, dirY) || 1;
            this.boostVx = (dirX / len) * force;
            this.boostVy = (dirY / len) * force;
            this.boostTimer = duration;
        }

        applyDecay(dt) {
            if (this.mass > 480) {
                const decayRate = 0.0045 * (this.mass - 480);
                this.setMass(Math.max(480, this.mass - decayRate * dt));
            }
        }

        updateTimersAndVisuals(dt) {
            const lerpFactor = Math.min(1, dt * 10);
            this.displayRadius += (this.radius - this.displayRadius) * lerpFactor;
            if (this.eatPulse > 0) {
                this.eatPulse = Math.max(0, this.eatPulse - dt * 3.5);
            }
            if (this.mergeTimer > 0) {
                this.mergeTimer = Math.max(0, this.mergeTimer - dt);
            }
            if (this.vapeTimer > 0) {
                this.vapeTimer = Math.max(0, this.vapeTimer - dt);
            }
            if (this.boostTimer > 0) {
                this.boostTimer = Math.max(0, this.boostTimer - dt);
                const damp = Math.pow(0.08, dt);
                this.boostVx *= damp;
                this.boostVy *= damp;
            } else {
                this.boostVx = 0;
                this.boostVy = 0;
            }
        }

        draw(ctx, cameraScale) {
            if (!this.alive) return;

            const pulseScale = 1 + Math.sin(this.eatPulse * Math.PI) * 0.05;
            const r = this.displayRadius * pulseScale;
            const stageInfo = STAGE_CONFIG[this.stageIndex];
            const img = STAGE_IMAGES[this.stageIndex];

            ctx.save();
            ctx.translate(this.x, this.y);

            // Neon cyan-violet speed aura while Vape Turbo is active
            if (this.vapeTimer > 0) {
                const auraPulse = 1 + Math.sin(performance.now() * 0.018) * 0.08;
                ctx.beginPath();
                ctx.arc(0, 0, (r + 9) * auraPulse, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
                ctx.fill();
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(168, 85, 247, 0.85)';
                ctx.stroke();
            } else if (this.isPlayer || this.stageIndex >= 2) {
                ctx.beginPath();
                ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
                ctx.fillStyle = this.isPlayer ? 'rgba(56, 189, 248, 0.22)' : stageInfo.glowColor;
                ctx.fill();
            }

            // Main circular clip for avatar image
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.closePath();

            ctx.save();
            ctx.clip();

            ctx.fillStyle = this.color;
            ctx.fillRect(-r, -r, r * 2, r * 2);

            if (img && img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, -r, -r, r * 2, r * 2);

                if (!this.isPlayer) {
                    ctx.fillStyle = this.color;
                    ctx.globalAlpha = 0.16;
                    ctx.fillRect(-r, -r, r * 2, r * 2);
                    ctx.globalAlpha = 1;
                }
            } else {
                this.drawFallbackAvatar(ctx, r);
            }
            ctx.restore();

            // Border ring
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.lineWidth = Math.max(2.5, r * 0.085);
            ctx.strokeStyle = this.vapeTimer > 0
                ? '#22d3ee'
                : (this.isPlayer ? '#ffffff' : stageInfo.ringColor);
            ctx.stroke();

            if (this.isPlayer) {
                ctx.beginPath();
                ctx.arc(0, 0, r + ctx.lineWidth * 0.55, 0, Math.PI * 2);
                ctx.lineWidth = Math.max(1.5, r * 0.04);
                ctx.strokeStyle = stageInfo.ringColor;
                ctx.stroke();
            }

            // Name & Mass label
            const screenRadius = r * cameraScale;
            if (screenRadius > 14) {
                const fontSize = Math.max(12, Math.min(34, r * 0.34));
                ctx.font = `800 ${fontSize}px "Outfit", "Segoe UI", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                const labelY = r + fontSize * 0.75;
                ctx.lineWidth = Math.max(3, fontSize * 0.22);
                ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
                ctx.strokeText(this.name, 0, labelY);
                ctx.fillStyle = this.isPlayer ? '#fef08a' : '#f8fafc';
                ctx.fillText(this.name, 0, labelY);

                if (screenRadius > 24) {
                    const massSize = Math.max(10, fontSize * 0.72);
                    ctx.font = `700 ${massSize}px "Outfit", "Segoe UI", sans-serif`;
                    const massText = `${Math.floor(this.mass)}`;
                    ctx.lineWidth = Math.max(2.5, massSize * 0.22);
                    ctx.strokeText(massText, 0, labelY + fontSize * 0.9);
                    ctx.fillStyle = '#cbd5e1';
                    ctx.fillText(massText, 0, labelY + fontSize * 0.9);
                }
            }

            ctx.restore();
        }

        drawFallbackAvatar(ctx, r) {
            ctx.fillStyle = 'rgba(255,255,255,0.18)';
            ctx.beginPath();
            ctx.arc(-r * 0.22, -r * 0.22, r * 0.55, 0, Math.PI * 2);
            ctx.fill();

            const eyeY = -r * 0.12;
            const eyeX = r * 0.28;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(-eyeX, eyeY, r * 0.18, 0, Math.PI * 2);
            ctx.arc(eyeX, eyeY, r * 0.18, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#0f172a';
            ctx.beginPath();
            ctx.arc(-eyeX, eyeY, r * 0.09, 0, Math.PI * 2);
            ctx.arc(eyeX, eyeY, r * 0.09, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(2, r * 0.07);
            ctx.beginPath();
            ctx.arc(0, r * 0.12, r * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.stroke();
        }
    }

    class Player extends Entity {
        constructor({ id = 'player', ownerId = 'player', name, x, y, mass = 28 }) {
            super({
                id,
                ownerId,
                name: name || 'Jugador',
                x,
                y,
                mass,
                color: '#0ea5e9',
                isPlayer: true
            });
            this.targetDirX = 1;
            this.targetDirY = 0;
            this.inputStrength = 0;
        }

        /**
         * Updates desired movement direction from pointer offset, touch joystick, or keyboard.
         */
        setInputVector(dx, dy, maxRadius = 110) {
            const dist = Math.hypot(dx, dy);
            if (dist < 6) {
                this.inputStrength = 0;
                return;
            }
            this.targetDirX = dx / dist;
            this.targetDirY = dy / dist;
            this.inputStrength = Math.min(1, dist / maxRadius);
        }

        update(dt, worldWidth, worldHeight) {
            if (!this.alive) return;

            const maxSpeed = this.getSpeed();
            const desiredVx = this.targetDirX * maxSpeed * this.inputStrength;
            const desiredVy = this.targetDirY * maxSpeed * this.inputStrength;

            const accel = Math.min(1, dt * 11);
            this.vx += (desiredVx - this.vx) * accel;
            this.vy += (desiredVy - this.vy) * accel;

            this.x += (this.vx + this.boostVx) * dt;
            this.y += (this.vy + this.boostVy) * dt;

            global.Collisions.clampToWorld(this, worldWidth, worldHeight);
            this.applyDecay(dt);
            this.updateTimersAndVisuals(dt);
        }
    }

    global.STAGE_CONFIG = STAGE_CONFIG;
    global.STAGE_IMAGES = STAGE_IMAGES;
    global.VAPE_DURATION_SEC = VAPE_DURATION_SEC;
    global.MIN_SPLIT_MASS = MIN_SPLIT_MASS;
    global.loadStageImages = loadStageImages;
    global.Entity = Entity;
    global.Player = Player;
})(window);
