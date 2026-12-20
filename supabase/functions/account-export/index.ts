import { realDeps } from "../_shared/deps.ts";
import { storage } from "../_shared/storage.ts";
import { makeHandler } from "./handler.ts";

Deno.serve(makeHandler({ ...realDeps, storage: storage() }));
