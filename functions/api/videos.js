import { accessHash, validCiphertext, reply, unauthorized, sameOrigin } from "./sync.js";

const chunkSize = 4 * 1024 * 1024;
const maxFile = 1024 * 1024 * 1024;
const quota = 5 * maxFile;
const maxItems = 200;
const validId = /^[0-9a-f]{32}$/;
const missing = () => reply({ error: "not_found" }, 404);
const conflict = () => reply({ error: "conflict" }, 409);
const invalid = () => reply({ error: "invalid_request" }, 400);
const tooLarge = () => reply({ error: "too_large" }, 413);
const prefix = storage => `videos/${storage}/`;
const key = (storage, part, object) => `${prefix(storage)}${part}/${object}`;

// Only sequential inserts and whole-file deletes are allowed. The primary key
// makes the highest confirmed part a cheap, transactionally consistent cursor.
const progress = `(SELECT COALESCE(MAX(p.part) + 1, 0) FROM sync_video_parts p
                   WHERE p.access_hash = v.access_hash AND p.id = v.id)`;
const list = `SELECT v.id, v.size, v.meta, v.created_at AS createdAt, v.deleting,
                     ${progress} AS received FROM sync_videos v WHERE v.access_hash = ?1`;
const item = ({ id, size, meta, createdAt, received }) =>
  ({ id, size, meta, chunkSize, received, createdAt });

async function read(request, type, limit) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== type) {
    return reply({ error: "unsupported_type" }, 415);
  }
  if (Number(request.headers.get("Content-Length")) > limit) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return invalid();
  const buf = new Uint8Array(limit);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > limit) {
        await reader.cancel().catch(() => {});
        return tooLarge();
      }
      buf.set(value, offset);
      offset += value.byteLength;
    }
    return buf.subarray(0, offset);
  } finally {
    reader.releaseLock();
  }
}

async function create(db, hash, request) {
  const bytes = await read(request, "application/json", 8192);
  if (bytes instanceof Response) return bytes;
  let body;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return invalid();
  }
  const { id, size, meta } = body ?? {};
  if (typeof id !== "string" || !validId.test(id) || !Number.isSafeInteger(size) || size < 1) {
    return invalid();
  }
  if (size > maxFile || meta?.length > 4096) return tooLarge();
  if (!validCiphertext(meta)) return invalid();
  // Capacity includes unfinished uploads. Check it inside the write, never in JS.
  const [, current] = await db.batch([
    db.prepare(`INSERT INTO sync_videos (access_hash,id,size,meta,created_at,storage_id)
      SELECT access_hash, ?2, ?3, ?4, ?5, ?6 FROM sync_spaces WHERE access_hash = ?1
        AND (SELECT COUNT(*) FROM sync_videos WHERE access_hash = ?1) < ?7
        AND (SELECT COALESCE(SUM(size),0) FROM sync_videos WHERE access_hash = ?1) + ?3 <= ?8
      ON CONFLICT(access_hash,id) DO NOTHING`)
      .bind(hash, id, size, meta, new Date().toISOString(), crypto.randomUUID(), maxItems, quota),
    db.prepare(list + " AND v.id = ?2").bind(hash, id),
  ]);
  const row = current.results[0];
  if (!row) return reply({ error: "quota_exceeded" }, 507);
  if (row.deleting || row.size !== size || row.meta !== meta) return conflict();
  return reply(item(row));
}

async function transfer(db, bucket, hash, request, id, part) {
  const lookup = db.prepare(`SELECT v.storage_id, v.size, ${progress} AS received,
      c.digest, c.object_id FROM sync_videos v LEFT JOIN sync_video_parts c
      ON c.access_hash = v.access_hash AND c.id = v.id AND c.part = ?3
      WHERE v.access_hash = ?1 AND v.id = ?2 AND v.deleting = 0`).bind(hash, id, part);
  const file = await lookup.first();
  if (!file) return missing();
  const length = Math.min(chunkSize, file.size - part * chunkSize) + 28; // IV + GCM tag
  if (part >= Math.ceil(file.size / chunkSize)) return missing();
  if (request.method === "GET") {
    if (file.received !== Math.ceil(file.size / chunkSize)) return conflict();
    if (!file.object_id) return missing();
    const object = await bucket.get(key(file.storage_id, part, file.object_id));
    if (!object || object.size !== length) return reply({ error: "unavailable" }, 503);
    const headers = new Headers(reply(null).headers);
    headers.set("Content-Type", "application/octet-stream");
    return new Response(object.body, { headers });
  }
  if (part > file.received) return conflict();
  const bytes = await read(request, "application/octet-stream", length);
  if (bytes instanceof Response) return bytes;
  if (bytes.length !== length) return invalid();
  const checksum = await crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(checksum), b => b.toString(16).padStart(2, "0")).join("");
  const acknowledge = row => row.digest === digest ? reply({ received: row.received }) : conflict();
  if (part < file.received) return acknowledge(file);

  // Each attempt gets a distinct private object. A race loser never overwrites
  // or removes a winner. A recreated id has a different storage namespace.
  const objectId = crypto.randomUUID();
  const path = key(file.storage_id, part, objectId);
  await bucket.put(path, bytes, { sha256: checksum });
  const [, after] = await db.batch([
    db.prepare(`INSERT INTO sync_video_parts (access_hash,id,part,object_id,digest)
      SELECT v.access_hash, v.id, ?3, ?4, ?5 FROM sync_videos v
      WHERE v.access_hash = ?1 AND v.id = ?2 AND v.storage_id = ?6
        AND v.deleting = 0 AND ${progress} = ?3`)
      .bind(hash, id, part, objectId, digest, file.storage_id),
    lookup,
  ]);
  const winner = after.results[0];
  if (winner?.object_id !== objectId) await bucket.delete(path);
  if (!winner || winner.storage_id !== file.storage_id) return missing();
  return acknowledge(winner);
}

async function remove(db, bucket, hash, id) {
  // Block new confirmations before clearing the prefix, including any abandoned
  // attempts. On a storage failure the marker stays in place so DELETE can retry.
  const file = await db.prepare(`UPDATE sync_videos SET deleting = 1
    WHERE access_hash = ?1 AND id = ?2 RETURNING storage_id`).bind(hash, id).first();
  if (!file) return missing();
  for (;;) {
    const page = await bucket.list({ prefix: prefix(file.storage_id), limit: 1000 });
    if (page.objects.length) await bucket.delete(page.objects.map(o => o.key));
    if (!page.truncated) break;
  }
  await db.prepare(`DELETE FROM sync_videos
    WHERE access_hash = ?1 AND id = ?2 AND storage_id = ?3 AND deleting = 1`)
    .bind(hash, id, file.storage_id).run();
  return reply({ deleted: true });
}

async function handle({ request, env }) {
  if (!sameOrigin(request)) return reply({ error: "forbidden" }, 403);
  const db = env.SYNC_DB, bucket = env.VIDEO_BUCKET;
  const hash = await accessHash(request);
  if (!hash || !await db.prepare("SELECT 1 FROM sync_spaces WHERE access_hash = ?1").bind(hash).first()) {
    return unauthorized();
  }
  if (!bucket) return reply({ error: "unavailable" }, 503);
  const { method } = request;
  const query = new URL(request.url).searchParams;
  const count = Array.from(query.keys()).length;
  if (method === "GET" && !count) {
    const rows = await db.prepare(list + " ORDER BY v.created_at DESC, v.id").bind(hash).all();
    return reply({ items: rows.results.map(item), quota, maxFile });
  }
  if (method === "POST") return count ? invalid() : create(db, hash, request);
  const id = query.get("id"), part = query.get("part");
  if (method === "DELETE") {
    return count === 1 && validId.test(id) ? remove(db, bucket, hash, id) : invalid();
  }
  if (method !== "PUT" && method !== "GET") {
    return reply({ error: "method_not_allowed" }, 405, { Allow: "GET, POST, PUT, DELETE" });
  }
  if (count !== 2 || !validId.test(id) || !/^(0|[1-9][0-9]{0,2})$/.test(part)) return invalid();
  return transfer(db, bucket, hash, request, id, Number(part));
}

export function onRequest(context) {
  const work = handle(context).catch(() => reply({ error: "unavailable" }, 503));
  // Give an in-flight mutation time to finish cleanup even on client disconnect.
  if (context.request.method !== "GET") context.waitUntil(work.then(() => {}));
  return work;
}
