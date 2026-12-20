/** Supabase Storage (service role) for the private `exports` bucket. */
import { serviceKey, supabaseUrl } from "./supabase_env.ts";

export type Storage = {
  /** Upload a JSON document; overwrites nothing (fresh name each time). */
  put(bucket: string, path: string, body: string): Promise<void>;
  /** Signed download URL valid `expiresIn` seconds (absolute URL). */
  sign(bucket: string, path: string, expiresIn: number): Promise<string>;
  /** Delete objects (missing names are ignored by Storage). */
  remove(bucket: string, paths: string[]): Promise<void>;
};

async function check(res: Response, what: string): Promise<Response> {
  if (!res.ok) throw new Error(`storage ${what}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

export function storage(fetchFn = fetch): Storage {
  const base = () => `${supabaseUrl()}/storage/v1`;
  const h = () => ({ apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}` });
  return {
    async put(bucket, path, body) {
      await check(
        await fetchFn(`${base()}/object/${bucket}/${path}`, {
          method: "POST",
          headers: { ...h(), "Content-Type": "application/json", "x-upsert": "false" },
          body,
        }),
        "upload",
      );
    },
    async sign(bucket, path, expiresIn) {
      const res = await check(
        await fetchFn(`${base()}/object/sign/${bucket}/${path}`, {
          method: "POST",
          headers: { ...h(), "Content-Type": "application/json" },
          body: JSON.stringify({ expiresIn }),
        }),
        "sign",
      );
      const j = await res.json();
      const rel = j?.signedURL ?? j?.signedUrl;
      if (typeof rel !== "string") throw new Error("storage sign: no URL");
      return rel.startsWith("http") ? rel : `${base()}${rel.startsWith("/") ? "" : "/"}${rel}`;
    },
    async remove(bucket, paths) {
      if (paths.length === 0) return;
      for (let i = 0; i < paths.length; i += 1000) {
        await check(
          await fetchFn(`${base()}/object/${bucket}`, {
            method: "DELETE",
            headers: { ...h(), "Content-Type": "application/json" },
            body: JSON.stringify({ prefixes: paths.slice(i, i + 1000) }),
          }),
          "delete",
        );
      }
    },
  };
}
