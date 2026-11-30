/**
 * bot.js
 * Competitive Finite State Machine (FSM) Bot AI with:
 * - FORAGE: cluster-seeking cigarette & vape navigation + organic wandering
 * - CHASE: predictive interception of smaller entities (ignoring same-owner cells)
 * - FLEE: multi-threat evasion + tangential wall sliding + anti-corner trap steering
 * - Hazard avoidance for large cells approaching Healthy Saws ("Brócoli Fit")
 */
(function (global) {
    'use strict';

    const BOT_NAMES = [
        'ElTacos99', 'Aaron_Prime', 'GorditoFeliz', 'TurboPollo', 'NoobMaster69',
        'DonChicharron', 'PapasConQueso', 'Lag_Oficial', 'Sr_Barriga', 'ChilaquilPro',
        'MasaCritica', 'KiloYMedio', 'BolaDeArroz', 'TortaDeTamal', 'Ping999',
        'ReyDelAsado', 'MegaFlan', 'SoyHumanoJaja', 'ElBicho_777', 'QuesadillaSinQueso',
        'GuacamoleXD', 'PanConCafe', 'DonasGlaseadas', 'TacoAlPastor', 'CamaronPelado',
        'ChurroCaliente', 'ElGordoTony', 'MiniPanza', 'CazadorDeSnacks', 'ZeroDieta',
        'VapeKing_MX', 'CigarroLoco', 'FumadorPro', 'SinBrocoliPls', 'ElPuroJefe',
        'DonHumazo', 'PanzaFeliz', 'Chems_Oficial', 'ElChavoDel8', 'SopaMaruchan'
    ];

    const BOT_COLORS = [
        '#f43f5e', '#ec4899', '#a855f7', '#8b5cf6', '#6366f1',
        '#14b8a6', '#10b981', '#84cc16', '#eab308', '#f97316',
        '#ef4444', '#06b6d4'
    ];

    const FSM_STATES = {
        FORAGE: 'FORAGE',
        CHASE: 'CHASE',
        FLEE: 'FLEE'
    };

    class Bot extends global.Entity {
        constructor({ id, ownerId, name, x, y, mass = 25, color }) {
            super({
                id,
                ownerId: ownerId || id,
                name: name || Bot.pickRandomName(new Set()),
                x,
                y,
                mass,
                color: color || BOT_COLORS[Math.floor(Math.random() * BOT_COLORS.length)],
                isPlayer: false
            });

            this.state = FSM_STATES.FORAGE;

            this.aggression = 0.85 + Math.random() * 0.45;
            this.caution = 0.9 + Math.random() * 0.4;
            this.wanderAngle = Math.random() * Math.PI * 2;
            this.steeringX = Math.cos(this.wanderAngle);
            this.steeringY = Math.sin(this.wanderAngle);

            this.decisionTimer = Math.random() * 0.12;
            this.targetFood = null;
            this.lastCheckX = x;
            this.lastCheckY = y;
            this.stuckCheckTimer = 0.6;
            this.escapeOverrideTimer = 0;
            this.escapeTargetX = x;
            this.escapeTargetY = y;
        }

        static pickRandomName(activeNamesSet) {
            const available = BOT_NAMES.filter((n) => !activeNamesSet.has(n));
            if (available.length > 0) {
                return available[Math.floor(Math.random() * available.length)];
            }
            const base = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
            return `${base}_${Math.floor(10 + Math.random() * 89)}`;
        }

        update(dt, worldWidth, worldHeight, entities, foods, hazards = [], vapes = []) {
            if (!this.alive) return;

            this.decisionTimer -= dt;
            this.stuckCheckTimer -= dt;
            if (this.escapeOverrideTimer > 0) {
                this.escapeOverrideTimer -= dt;
            }

            if (this.stuckCheckTimer <= 0) {
                this.stuckCheckTimer = 0.6;
                const moved = global.Collisions.getDistance(
                    this.x, this.y, this.lastCheckX, this.lastCheckY
                );
                const nearEdge =
                    this.x < 240 || this.x > worldWidth - 240 ||
                    this.y < 240 || this.y > worldHeight - 240;

                if (nearEdge && moved < this.getSpeed() * 0.12) {
                    this.triggerCornerEscape(worldWidth, worldHeight);
                }
                this.lastCheckX = this.x;
                this.lastCheckY = this.y;
            }

            let desiredX = this.steeringX;
            let desiredY = this.steeringY;

            if (this.escapeOverrideTimer > 0) {
                desiredX = this.escapeTargetX - this.x;
                desiredY = this.escapeTargetY - this.y;
            } else if (this.decisionTimer <= 0) {
                this.decisionTimer = 0.08 + Math.random() * 0.06;
                const vec = this.evaluateFSM(dt, worldWidth, worldHeight, entities, foods, hazards, vapes, false);
                desiredX = vec.x;
                desiredY = vec.y;
            } else {
                const vec = this.evaluateFSM(dt, worldWidth, worldHeight, entities, foods, hazards, vapes, true);
                desiredX = vec.x;
                desiredY = vec.y;
            }

            const len = Math.hypot(desiredX, desiredY);
            if (len > 0.0001) {
                const nx = desiredX / len;
                const ny = desiredY / len;
                const turnRate = this.state === FSM_STATES.FLEE ? 11 : 7.5;
                const blend = Math.min(1, dt * turnRate);
                this.steeringX += (nx - this.steeringX) * blend;
                this.steeringY += (ny - this.steeringY) * blend;

                const sLen = Math.hypot(this.steeringX, this.steeringY) || 1;
                this.steeringX /= sLen;
                this.steeringY /= sLen;
            }

            const speed = this.getSpeed();
            this.vx = this.steeringX * speed;
            this.vy = this.steeringY * speed;

            this.x += (this.vx + this.boostVx) * dt;
            this.y += (this.vy + this.boostVy) * dt;

            global.Collisions.clampToWorld(this, worldWidth, worldHeight);
            this.applyDecay(dt);
            this.updateTimersAndVisuals(dt);
        }

        triggerCornerEscape(worldWidth, worldHeight) {
            this.escapeOverrideTimer = 0.9;
            this.escapeTargetX = worldWidth * (0.25 + Math.random() * 0.5);
            this.escapeTargetY = worldHeight * (0.25 + Math.random() * 0.5);
        }

        evaluateFSM(dt, worldWidth, worldHeight, entities, foods, hazards, vapes, lightTick = false) {
            const visionRadius = Math.max(360, this.radius * 8.2);
            const fleeRadius = visionRadius * this.caution;
            const chaseRadius = visionRadius * this.aggression;

            let fleeX = 0;
            let fleeY = 0;
            let threatCount = 0;

            let bestPrey = null;
            let bestPreyScore = -Infinity;

            // 1. Scan nearby entities for Threats and Prey
            for (let i = 0; i < entities.length; i++) {
                const other = entities[i];
                if (!other.alive || other === this) continue;
                if (other.ownerId === this.ownerId) continue;

                const dx = other.x - this.x;
                const dy = other.y - this.y;
                const dist = Math.hypot(dx, dy);
                const edgeDist = Math.max(1, dist - this.radius - other.radius);

                if (other.mass > this.mass * 1.15 && dist < fleeRadius + other.radius) {
                    threatCount++;
                    const urgency = Math.pow((fleeRadius + other.radius - dist) / fleeRadius + 0.2, 2);
                    const inv = dist > 0.001 ? 1 / dist : 1;
                    fleeX -= dx * inv * urgency;
                    fleeY -= dy * inv * urgency;
                } else if (this.mass > other.mass * 1.15 && dist < chaseRadius + other.radius) {
                    const score = (other.mass * 1.4) / (edgeDist + 75);
                    if (score > bestPreyScore) {
                        bestPreyScore = score;
                        bestPrey = other;
                    }
                }
            }

            const wallVec = this.computeWallAvoidance(worldWidth, worldHeight);
            const hazardVec = this.computeHazardAvoidance(hazards);

            // 2. FLEE highest priority
            if (threatCount > 0) {
                this.state = FSM_STATES.FLEE;
                const fLen = Math.hypot(fleeX, fleeY) || 1;
                let fx = fleeX / fLen;
                let fy = fleeY / fLen;

                const slide = this.applyWallSlide(fx, fy, worldWidth, worldHeight);
                fx = slide.x + wallVec.x * 1.35 + hazardVec.x;
                fy = slide.y + wallVec.y * 1.35 + hazardVec.y;

                if (wallVec.inCorner) {
                    const toCenterX = worldWidth * 0.5 - this.x;
                    const toCenterY = worldHeight * 0.5 - this.y;
                    const cLen = Math.hypot(toCenterX, toCenterY) || 1;
                    fx += (toCenterX / cLen) * 0.85;
                    fy += (toCenterY / cLen) * 0.85;
                }

                return { x: fx, y: fy };
            }

            // 3. CHASE smaller entity with predictive lead
            if (bestPrey) {
                this.state = FSM_STATES.CHASE;
                const dist = global.Collisions.getDistance(this.x, this.y, bestPrey.x, bestPrey.y);
                const leadTime = Math.min(0.45, dist / (this.getSpeed() * 1.6));
                const interceptX = bestPrey.x + bestPrey.vx * leadTime;
                const interceptY = bestPrey.y + bestPrey.vy * leadTime;

                const dx = interceptX - this.x;
                const dy = interceptY - this.y;
                const dLen = Math.hypot(dx, dy) || 1;

                return {
                    x: dx / dLen + wallVec.x * 0.9 + hazardVec.x,
                    y: dy / dLen + wallVec.y * 0.9 + hazardVec.y
                };
            }

            // 4. FORAGE: seek nearby Vape power-up or best Cigarette cluster
            this.state = FSM_STATES.FORAGE;

            if (this.vapeTimer <= 0 && vapes.length > 0) {
                let bestVape = null;
                let bestVapeDist = visionRadius * 1.25;
                for (let i = 0; i < vapes.length; i++) {
                    const v = vapes[i];
                    if (!v.active) continue;
                    const d = global.Collisions.getDistance(this.x, this.y, v.x, v.y);
                    if (d < bestVapeDist) {
                        bestVapeDist = d;
                        bestVape = v;
                    }
                }
                if (bestVape) {
                    const dx = bestVape.x - this.x;
                    const dy = bestVape.y - this.y;
                    const dLen = Math.hypot(dx, dy) || 1;
                    return {
                        x: dx / dLen + wallVec.x + hazardVec.x,
                        y: dy / dLen + wallVec.y + hazardVec.y
                    };
                }
            }

            if (!lightTick || !this.targetFood || !this.targetFood.active) {
                this.targetFood = this.findBestFoodCluster(foods, visionRadius * 1.3);
            }

            this.wanderAngle += (Math.random() - 0.5) * 2.4 * dt;
            const wanderX = Math.cos(this.wanderAngle) * 0.24;
            const wanderY = Math.sin(this.wanderAngle) * 0.24;

            if (this.targetFood) {
                const dx = this.targetFood.x - this.x;
                const dy = this.targetFood.y - this.y;
                const dLen = Math.hypot(dx, dy) || 1;
                return {
                    x: dx / dLen + wanderX + wallVec.x + hazardVec.x,
                    y: dy / dLen + wanderY + wallVec.y + hazardVec.y
                };
            }

            const toCenterX = worldWidth * 0.5 - this.x;
            const toCenterY = worldHeight * 0.5 - this.y;
            const cLen = Math.hypot(toCenterX, toCenterY) || 1;
            return {
                x: Math.cos(this.wanderAngle) + (toCenterX / cLen) * 0.35 + wallVec.x + hazardVec.x,
                y: Math.sin(this.wanderAngle) + (toCenterY / cLen) * 0.35 + wallVec.y + hazardVec.y
            };
        }

        /**
         * Avoids Healthy Saws when large enough to be sliced by them.
         */
        computeHazardAvoidance(hazards) {
            if (!hazards || hazards.length === 0) return { x: 0, y: 0 };
            let hx = 0;
            let hy = 0;
            for (let i = 0; i < hazards.length; i++) {
                const hz = hazards[i];
                if (!hz.active || this.mass < hz.minMassToTrigger) continue;

                const dx = this.x - hz.x;
                const dy = this.y - hz.y;
                const dist = Math.hypot(dx, dy);
                const safeDist = this.radius + hz.radius + 95;
                if (dist < safeDist && dist > 0.001) {
                    const strength = Math.pow((safeDist - dist) / safeDist, 1.5) * 2.1;
                    hx += (dx / dist) * strength;
                    hy += (dy / dist) * strength;
                }
            }
            return { x: hx, y: hy };
        }

        computeWallAvoidance(worldWidth, worldHeight) {
            const margin = Math.max(250, this.radius * 3.2);
            let wx = 0;
            let wy = 0;
            let nearHorizontal = false;
            let nearVertical = false;

            const leftDist = this.x - this.radius;
            const rightDist = worldWidth - this.radius - this.x;
            const topDist = this.y - this.radius;
            const bottomDist = worldHeight - this.radius - this.y;

            if (leftDist < margin) {
                const t = 1 - Math.max(0, leftDist) / margin;
                wx += t * t * 2.2;
                nearHorizontal = true;
            } else if (rightDist < margin) {
                const t = 1 - Math.max(0, rightDist) / margin;
                wx -= t * t * 2.2;
                nearHorizontal = true;
            }

            if (topDist < margin) {
                const t = 1 - Math.max(0, topDist) / margin;
                wy += t * t * 2.2;
                nearVertical = true;
            } else if (bottomDist < margin) {
                const t = 1 - Math.max(0, bottomDist) / margin;
                wy -= t * t * 2.2;
                nearVertical = true;
            }

            return {
                x: wx,
                y: wy,
                inCorner: nearHorizontal && nearVertical
            };
        }

        applyWallSlide(vx, vy, worldWidth, worldHeight) {
            const margin = 190 + this.radius;
            let rx = vx;
            let ry = vy;

            if (this.x < margin && rx < 0) {
                rx = 0.25;
                if (Math.abs(ry) < 0.35) {
                    ry = this.y < worldHeight * 0.5 ? 1 : -1;
                }
            } else if (this.x > worldWidth - margin && rx > 0) {
                rx = -0.25;
                if (Math.abs(ry) < 0.35) {
                    ry = this.y < worldHeight * 0.5 ? 1 : -1;
                }
            }

            if (this.y < margin && ry < 0) {
                ry = 0.25;
                if (Math.abs(rx) < 0.35) {
                    rx = this.x < worldWidth * 0.5 ? 1 : -1;
                }
            } else if (this.y > worldHeight - margin && ry > 0) {
                ry = -0.25;
                if (Math.abs(rx) < 0.35) {
                    rx = this.x < worldWidth * 0.5 ? 1 : -1;
                }
            }

            const len = Math.hypot(rx, ry) || 1;
            return { x: rx / len, y: ry / len };
        }

        findBestFoodCluster(foods, searchRadius) {
            let bestFood = null;
            let bestScore = -Infinity;
            const searchSq = searchRadius * searchRadius;

            const step = foods.length > 160 ? Math.floor(foods.length / 110) : 1;
            const offset = Math.floor(Math.random() * step);

            for (let i = offset; i < foods.length; i += step) {
                const food = foods[i];
                if (!food.active) continue;

                const dx = food.x - this.x;
                const dy = food.y - this.y;
                const dSq = dx * dx + dy * dy;

                if (dSq > searchSq * 2.2) continue;

                const dist = Math.sqrt(dSq);
                const valueWeight = food.value > 2 ? food.value * 2.5 : food.value;
                const score = valueWeight / (dist + 35);

                if (score > bestScore) {
                    bestScore = score;
                    bestFood = food;
                }
            }

            return bestFood;
        }
    }

    global.BOT_NAMES = BOT_NAMES;
    global.FSM_STATES = FSM_STATES;
    global.Bot = Bot;
})(window);
