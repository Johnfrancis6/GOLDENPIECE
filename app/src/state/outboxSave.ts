/**
 * B18 "saving online" (B8.2, shared by P3 / P4 / P5 in B8.3): queue one outbox
 * item, replay at once and wait ≤ 1 s for this item's answer. null = no answer
 * in time (offline or slow): the item stays queued ("En attente").
 */
import type { SyncEngine } from '../lib/sync';

export const WAIT_MS = 1000;
export type SaveAnswer = { kind: 'applied' | 'rejected' | 'conflict'; reason?: string; current?: unknown } | null;

export async function enqueueAndWait(engine: SyncEngine, rpc: string, args: Record<string, unknown>, waitMs = WAIT_MS): Promise<{ cid: string; answer: SaveAnswer }> {
  const cid = await engine.enqueue(rpc, args);
  const answer = await new Promise<SaveAnswer>((resolve) => {
    const off = engine.onReplay((e) => {
      if (e.client_id !== cid) return;
      off();
      resolve(e.kind === 'rejected' ? { kind: 'rejected', reason: e.reason_key }
        : e.kind === 'conflict' ? { kind: 'conflict', current: e.current } : { kind: e.kind });
    });
    setTimeout(() => { off(); resolve(null); }, waitMs);
    void engine.replay().catch(() => {});
  });
  return { cid, answer };
}
