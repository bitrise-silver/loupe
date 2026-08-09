import type { Rect } from '../types';

// The release-safe half of "which part did they tap?".
// Each LoupeTarget registers a measurable node; on a tap we measure everyone and pick the
// smallest rect that contains the point. This works in production (no React internals),
// unlike getInspectorDataForViewAtPoint which is dev-only. See docs/mobile-architecture.md.

export interface RegistryEntry {
  id: string;
  name?: string;
  testID?: string;
  source?: string | null; // file:line from the Babel plugin (data-loupe-source) or testID
  measure: () => Promise<Rect | null>;
}

export interface HitResult {
  id: string;
  name?: string;
  testID?: string;
  source?: string | null;
  rect: Rect;
}

const area = (r: Rect) => r.width * r.height;

/** Forgiveness (dp) for taps that land just outside a target's measured bounds. */
const TOUCH_SLOP = 16;

export class Registry {
  private entries = new Map<string, RegistryEntry>();

  register(entry: RegistryEntry): () => void {
    this.entries.set(entry.id, entry);
    return () => {
      this.entries.delete(entry.id);
    };
  }

  size(): number {
    return this.entries.size;
  }

  /** Hit-test a window-space point; returns the smallest (most specific) containing target. */
  async hitTest(x: number, y: number): Promise<HitResult | null> {
    const measured = await Promise.all(
      [...this.entries.values()].map(async (e) => {
        const rect = await e.measure();
        return rect ? { e, rect } : null;
      }),
    );

    const pick = (slop: number) => {
      let best: { e: RegistryEntry; rect: Rect } | null = null;
      for (const m of measured) {
        if (!m) continue;
        const { rect } = m;
        const inside =
          x >= rect.x - slop &&
          x <= rect.x + rect.width + slop &&
          y >= rect.y - slop &&
          y <= rect.y + rect.height + slop;
        if (!inside) continue;
        if (!best || area(rect) < area(best.rect)) best = m;
      }
      return best;
    };

    // Exact containment first; on a near-miss (a tap in the gap just outside a target) retry with
    // touch slop, so aiming at a component and landing a few dp off still anchors to it instead of
    // silently degrading to an unanchored pin.
    const best = pick(0) ?? pick(TOUCH_SLOP);

    if (!best) return null;
    return {
      id: best.e.id,
      name: best.e.name,
      testID: best.e.testID,
      source: best.e.source,
      rect: best.rect,
    };
  }
}

export const createRegistry = () => new Registry();
