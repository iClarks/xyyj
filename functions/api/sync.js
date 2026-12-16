// D1 keeps one ciphertext per provisioned space. The browser holds the encryption key.
const CHUNK = 1024 * 1024;
const MAX_DATA = 10 * CHUNK;
const MAX_BODY = MAX_DATA + 1024; // JSON envelope
const headers = {
  "Cache-Control": "private, no-store",
  "Content-Type": "application/json; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
};

export function reply(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
}

export function unauthorized() {
  return reply({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
}

export async function accessHash(request) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization") || "");
  if (!match) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1]));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

// Enforce the limit even when the client streams a body without Content-Length.
async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        await reader.cancel().catch(() => {});
        return reply({ error: "too_large" }, 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function validCiphertext(data) {
  // Standard padded base64. Avoid allocating a decoded copy of a large ciphertext.
  if (typeof data !== "string" || data.length < 40 || data.length % 4 !== 0) return false;
  if (/[^A-Za-z0-9+/=]/.test(data)) return false;
  const pad = data.indexOf("=");
  return pad === -1 ||
    (pad === data.length - 1 && /[AEIMQUYcgkosw048]/.test(data[pad - 1])) ||
    (pad === data.length - 2 && data.endsWith("==") && /[AQgw]/.test(data[pad - 1]));
}

async function getSnapshot(db, hash, search) {
  const params = search.getAll("since");
  const since = params[0] ?? "0";
  if (params.length > 1 || !/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
    return reply({ error: "invalid_version" }, 400);
  }
  // A single SQL statement sees one consistent snapshot, including its metadata.
  // Skip the entire payload for an unchanged version, including the initial version 0.
  const { results } = await db.prepare(`
    SELECT s.version, s.updated_at, c.part, c.part_count, c.payload
    FROM sync_spaces AS s
    LEFT JOIN sync_chunks AS c
      ON c.access_hash = s.access_hash AND c.version = s.version
         AND s.version > 0 AND s.version <> ?2
    WHERE s.access_hash = ?1
    ORDER BY c.part
  `).bind(hash, Number(since)).all();
  if (!results.length) return unauthorized();
  const { version, updated_at: updatedAt } = results[0];
  if (version === 0 || version === Number(since)) return reply({ version, updatedAt });
  if (results.some((r, i) => r.part !== i || r.part_count !== results.length)) {
    return reply({ error: "incomplete_snapshot" }, 503);
  }
  return reply({ version, updatedAt, data: results.map(r => r.payload).join("") });
}

async function putSnapshot(db, hash, request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reply({ error: "expected_json" }, 415);
  }
  if (Number(request.headers.get("Content-Length")) > MAX_BODY) {
    return reply({ error: "too_large" }, 413);
  }
  // Reject unprovisioned clients before reading a potentially large request.
  const lookup = db.prepare("SELECT version FROM sync_spaces WHERE access_hash = ?1").bind(hash);
  const space = await lookup.first();
  if (!space) return unauthorized();
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const { version, data } = body ?? {};
  if (typeof data === "string" && data.length > MAX_DATA) return reply({ error: "too_large" }, 413);
  if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER ||
      !validCiphertext(data)) return reply({ error: "invalid_snapshot" }, 400);
  if (version !== space.version) return reply({ version: space.version }, 409);

  // D1 batch is transactional. Every write checks the OLD version until the final
  // UPDATE. A concurrent winner makes all writes in a stale batch no-ops.
  const updatedAt = new Date().toISOString();
  const queries = [db.prepare(`
    DELETE FROM sync_chunks WHERE access_hash = ?1
      AND EXISTS (SELECT 1 FROM sync_spaces WHERE access_hash = ?1 AND version = ?2)
  `).bind(hash, version)];
  const insert = db.prepare(`
    INSERT INTO sync_chunks (access_hash, version, part, part_count, payload)
    SELECT access_hash, version + 1, ?3, ?4, ?5
    FROM sync_spaces WHERE access_hash = ?1 AND version = ?2
  `);
  const count = Math.ceil(data.length / CHUNK);
  for (let i = 0; i < count; i++) {
    queries.push(insert.bind(hash, version, i, count, data.slice(i * CHUNK, (i + 1) * CHUNK)));
  }
  queries.push(db.prepare(`
    UPDATE sync_spaces SET version = version + 1, updated_at = ?3
    WHERE access_hash = ?1 AND version = ?2 RETURNING version
  `).bind(hash, version, updatedAt));
  const batch = await db.batch(queries);
  const committed = batch[batch.length - 1].results[0];
  if (committed) return reply({ version: committed.version, updatedAt });
  const current = await lookup.first();
  return current ? reply({ version: current.version }, 409) : unauthorized();
}

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  const site = request.headers.get("Sec-Fetch-Site");
  return (origin === null || origin === new URL(request.url).origin) && (!site || site === "same-origin");
}

export async function onRequest({ request, env }) {
  try {
    const url = new URL(request.url);
    if (!sameOrigin(request)) {
      return reply({ error: "forbidden" }, 403);
    }
    if (request.method !== "GET" && request.method !== "PUT") {
      return reply({ error: "method_not_allowed" }, 405, { Allow: "GET, PUT" });
    }
    const hash = await accessHash(request);
    if (!hash) return unauthorized();
    return request.method === "GET"
      ? await getSnapshot(env.SYNC_DB, hash, url.searchParams)
      : await putSnapshot(env.SYNC_DB, hash, request);
  } catch {
    // Do not expose SQL, credentials or user data in responses or logs.
    return reply({ error: "unavailable" }, 503);
  }
}
