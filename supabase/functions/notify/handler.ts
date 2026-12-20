/**
 * `notify` (API.md §3, design N, BACKEND_NEEDS #6). Called by pg_net from `ops.notify`
 * (alert inserted / status changed / reminder / held notification released / cancel) with
 * `{push_id}`. The payload (FCM data message) is built in SQL; this function sends it.
 *
 * B8.6: sent through the Expo push service (FCM v1 behind it, the key lives in Expo's
 * credentials, never here). Data-only messages: the app renders the text from its i18n keys
 * (design N §1) in a background task, so nothing readable crosses Expo / Google.
 * Outcome in `ops.push_log`: `sent` (≥ 1 ticket ok), `failed` (all refused / Expo down),
 * `no_token`, `skipped_demo` (demo mode: no push, design N §6). Tokens Expo reports as
 * `DeviceNotRegistered` are forgotten (`api.notify_drop_tokens`).
 */
import type { Deps } from "../_shared/deps.ts";
import { requireCron } from "../_shared/auth.ts";
import { ApiError, json, serve } from "../_shared/http.ts";

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export type PushMessage = {
  to: string;
  data: Record<string, unknown>;
  priority: "high" | "normal";
  channelId: string;
  ttl?: number;
};

type Queued = {
  push_id: number;
  status: string;
  demo: boolean;
  payload: { channel: string; silent?: boolean; type?: string } & Record<string, unknown>;
  tokens: string[];
};

export type Ticket = { status: "ok"; id: string } | {
  status: "error";
  message?: string;
  details?: { error?: string };
};
export type SendResult = { tickets: Ticket[]; error?: string };
export type Send = (m: PushMessage[]) => Promise<SendResult>;

/** Expo push messages for one notification (data-only: the app renders the text from i18n keys). */
export function buildMessages(q: Queued): PushMessage[] {
  const high = q.payload.channel === "security" && !q.payload.silent || q.payload.type === "cancel";
  return q.tokens.map((to) => ({
    to,
    data: q.payload,
    priority: high ? "high" : "normal",
    channelId: q.payload.channel,
    // a security question is stale after its 15-min reminder window doubles; budgets / markets after a day
    ttl: q.payload.channel === "security" ? 1800 : 86400,
  }));
}

/** Outcome of one send: status for push_log, first ticket id, dead tokens. */
export function outcome(messages: PushMessage[], r: SendResult) {
  const ok = r.tickets.filter((t): t is { status: "ok"; id: string } => t.status === "ok");
  const dead = r.tickets.flatMap((t, i) =>
    t.status === "error" && t.details?.error === "DeviceNotRegistered" && messages[i] ? [messages[i].to] : []
  );
  const errors = r.tickets.flatMap((t) =>
    t.status === "error" ? [t.details?.error ?? t.message ?? "error"] : []
  );
  return {
    status: ok.length > 0 ? "sent" : "failed",
    ticket: ok[0]?.id ?? null,
    dead,
    errors: r.error ? [r.error, ...errors] : errors,
  };
}

export function makeHandler(d: Deps, send: Send = expoSend()) {
  return serve(async (req, body) => {
    await requireCron(req, d.rpc);
    const id = body.push_id;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
      throw new ApiError("INVALID", "notify.push_id");
    }
    const q = await d.rpc<Queued | null>("notify_get", { p_push_id: id });
    if (!q) throw new ApiError("NOT_FOUND", "notify.not_found");
    if (q.status !== "queued") return json({ push_id: id, status: q.status, skipped: true });
    const messages = q.demo ? [] : buildMessages(q);
    let status = q.demo ? "skipped_demo" : "no_token", ticket: string | null = null;
    const detail: Record<string, unknown> = { messages: messages.length, demo: q.demo };
    if (messages.length > 0) {
      const o = outcome(messages, await send(messages));
      status = o.status;
      ticket = o.ticket;
      if (o.errors.length) detail.errors = o.errors.slice(0, 5);
      if (o.dead.length) {
        detail.dropped = o.dead.length;
        await d.rpc("notify_drop_tokens", { p_tokens: o.dead }).catch(() => null);
      }
    }
    await d.rpc("notify_done", { p_push_id: id, p_status: status, p_ticket: ticket, p_detail: detail });
    return json({ push_id: id, status, messages: messages.length });
  });
}

/** Expo push service (≤ 100 messages per call; a user has a few devices). `EXPO_ACCESS_TOKEN`
 *  is optional (only when "enhanced push security" is on in the Expo project). */
export function expoSend(
  f: typeof fetch = fetch,
  token: string | undefined = Deno.env.get("EXPO_ACCESS_TOKEN"),
): Send {
  return async (m) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      const r = await f(EXPO_PUSH_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(m.slice(0, 100)),
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) return { tickets: [], error: `expo_${r.status}` };
      const b = await r.json() as { data?: Ticket[] | Ticket };
      const data = Array.isArray(b.data) ? b.data : b.data ? [b.data] : [];
      return { tickets: data };
    } catch (e) {
      return {
        tickets: [],
        error: e instanceof Error && e.name === "TimeoutError" ? "expo_timeout" : "expo_network",
      };
    }
  };
}
