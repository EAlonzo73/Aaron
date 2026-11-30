/**
 * collisions.js
 * Precise Euclidean circular collision detection, same-owner separation/merge,
 * and world boundary clamping.
 */
(function (global) {
    'use strict';

    const Collisions = {
        /**
         * Exact Euclidean distance between two points:
         * sqrt((x2 - x1)^2 + (y2 - y1)^2)
         */
        getDistance(x1, y1, x2, y2) {
            return Math.hypot(x2 - x1, y2 - y1);
        },

        /**
         * Squared distance for fast broad-phase comparisons without sqrt.
         */
        getDistanceSq(x1, y1, x2, y2) {
            const dx = x2 - x1;
            const dy = y2 - y1;
            return dx * dx + dy * dy;
        },

        /**
         * Broad-phase circular collision test:
         * distance < (r1 + r2)
         */
        circlesCollide(a, b) {
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const radiusSum = a.radius + b.radius;
            return dx * dx + dy * dy < radiusSum * radiusSum;
        },

        /**
         * Food / pickup absorption check:
         * First verifies circular contact, then requires the entity to cover
         * the item enough so it doesn't get vacuumed from far outside the rim.
         */
        canAbsorbFood(entity, item) {
            const dist = this.getDistance(entity.x, entity.y, item.x, item.y);
            if (dist >= entity.radius + item.radius) {
                return false;
            }
            return dist <= entity.radius + item.radius * 0.3;
        },

        /**
         * Healthy Saw / Hazard trigger check:
         * Only large cells (mass >= threshold) trigger the saw when overlapping it.
         */
        hitsHazard(entity, hazard) {
            if (!entity.alive || entity.mass < hazard.minMassToTrigger) {
                return false;
            }
            const dist = this.getDistance(entity.x, entity.y, hazard.x, hazard.y);
            return dist < entity.radius + hazard.radius * 0.45;
        },

        /**
         * Entity-vs-entity absorption check:
         * 1. Different owners (same-owner cells merge instead of eating).
         * 2. Predator must have at least a 15% mass advantage.
         * 3. Circles must intersect (Euclidean distance < r1 + r2).
         * 4. Predator must substantially overlap/cover the prey so entities
         *    never eat each other by merely grazing edges ("sin estar encima").
         */
        canAbsorbEntity(predator, prey) {
            if (!predator.alive || !prey.alive || predator === prey) {
                return false;
            }
            if (predator.ownerId && predator.ownerId === prey.ownerId) {
                return false;
            }
            if (predator.mass <= prey.mass * 1.15) {
                return false;
            }

            const dist = this.getDistance(predator.x, predator.y, prey.x, prey.y);
            if (dist >= predator.radius + prey.radius) {
                return false;
            }

            const requiredOverlapDist = Math.max(0, predator.radius - prey.radius * 0.35);
            return dist <= requiredOverlapDist;
        },

        /**
         * Resolves soft elastic separation between split cells of the same owner
         * while their mergeTimer > 0, and returns true if they are ready to merge.
         */
        resolveSameOwnerCells(a, b) {
            if (!a.alive || !b.alive || a.ownerId !== b.ownerId) return false;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy);
            const minDist = a.radius + b.radius;

            // Ready to merge once both timers expired and centers overlap enough
            if (a.mergeTimer <= 0 && b.mergeTimer <= 0) {
                const mergeThreshold = Math.max(a.radius, b.radius) * 0.72;
                if (dist < mergeThreshold) {
                    return true;
                }
                return false;
            }

            // While still unmergeable, push gently apart (except during initial burst)
            if (a.boostTimer <= 0.12 && b.boostTimer <= 0.12 && dist < minDist && dist > 0.001) {
                const overlap = (minDist - dist) * 0.45;
                const nx = dx / dist;
                const ny = dy / dist;
                a.x -= nx * overlap;
                a.y -= ny * overlap;
                b.x += nx * overlap;
                b.y += ny * overlap;
            } else if (dist <= 0.001) {
                a.x -= 2;
                b.x += 2;
            }
            return false;
        },

        /**
         * Keeps an entity within arena bounds.
         */
        clampToWorld(entity, worldWidth, worldHeight) {
            const r = entity.radius;
            if (entity.x < r) entity.x = r;
            if (entity.x > worldWidth - r) entity.x = worldWidth - r;
            if (entity.y < r) entity.y = r;
            if (entity.y > worldHeight - r) entity.y = worldHeight - r;
        }
    };

    global.Collisions = Collisions;
})(window);
