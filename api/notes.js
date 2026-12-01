// Billing reminder notes. One row per note, so a phone and a computer never overwrite each other's notes.
import { db, ready, getUser, requireJson, bodyOf } from "./_lib.js";

const ID_RE = /^[a-z0-9-]{6,40}$/i;
const str = (v, n) => String(v == null ? "" : v).slice(0, n);

function clean(n) {
  if (!n || !ID_RE.test(n.id) || !(Number(n.t) > 0) || !(Number(n.u) > 0)) return null;
  const entries = (Array.isArray(n.entries) ? n.entries : []).slice(0, 20).map((e) => ({
    code: str(e && e.code, 60), hours: str(e && e.hours, 8), desc: str(e && e.desc, 600), reminder: str(e && e.reminder, 300),
  }));
  return { id: n.id, t: Number(n.t), u: Number(n.u), text: str(n.text, 4000), done: !!n.done, entries };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const user = await getUser(req);
    if (!user) return res.status(401).json({ error: "Not signed in" });
    await ready();

    if (req.method === "GET") {
      const r = await db().execute({ sql: "SELECT v FROM notes WHERE user_id = ?", args: [user.id] });
      return res.status(200).json({ notes: r.rows.map((x) => JSON.parse(x.v)) });
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).end();
    }
    if (!requireJson(req, res)) return;
    const b = bodyOf(req);
    const save = (Array.isArray(b.save) ? b.save : []).slice(0, 100).map(clean).filter(Boolean);
    const del = (Array.isArray(b.del) ? b.del : []).slice(0, 100).filter((id) => ID_RE.test(id));
    const stmts = [
      ...save.map((n) => ({
        sql: "INSERT INTO notes (user_id, id, v, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at WHERE excluded.updated_at >= notes.updated_at",
        args: [user.id, n.id, JSON.stringify(n), n.u],
      })),
      ...del.map((id) => ({ sql: "DELETE FROM notes WHERE user_id = ? AND id = ?", args: [user.id, id] })),
    ];
    if (stmts.length) await db().batch(stmts, "write");
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "database error" });
  }
}
