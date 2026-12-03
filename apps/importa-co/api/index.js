import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearManejador } from "../servidor/index.js";

export default crearManejador({
  env: process.env,
  fetch: globalThis.fetch,
  dirCache: join(tmpdir(), "importa-co-cache"),
});
