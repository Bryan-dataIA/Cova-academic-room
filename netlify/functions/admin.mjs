import { createHash, timingSafeEqual, randomBytes } from "node:crypto";
import { store, json, sameOrigin, keyOf, hashPw, EMAIL_RE, str, readToken, isAdminEmail, tombstone } from "./_lib.mjs";

const digest = (s) => createHash("sha256").update(String(s)).digest();
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const tempPassword = () => Array.from(randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join("");

export default async (req) => {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const expected = process.env.ADMIN_KEY;
  if (!expected && !process.env.ADMIN_EMAILS) return json({ error: "admin_key_not_configured" }, 503);
  const st = store();
  const given = req.headers.get("x-admin-key") || "";
  let ok = false, adminMail = null;
  if (given) ok = !!expected && timingSafeEqual(digest(given), digest(expected));
  else {
    const tok = readToken(req);
    if (tok && isAdminEmail(tok.e)) {
      const me = await st.get(keyOf(tok.e), { type: "json" });
      ok = !!(me && !me.deleted && (me.pwv || 1) === tok.v && me.verified !== false);
      if (ok) adminMail = String(tok.e).toLowerCase();
    }
  }
  if (!ok) return json({ error: "unauthorized" }, 401);

  if (req.method === "GET") {
    const { blobs } = await st.list();
    const rows = await Promise.all(blobs.map((b) => st.get(b.key, { type: "json" })));
    const learners = rows.filter(Boolean).map((r) => {
      const need = r.role === "independant" ? 1 : 5;
      const ex = r.progress && r.progress.quiz && r.progress.quiz.exam;
      return {
        email: r.email, prenom: r.prenom, nom: r.nom, tel: r.deleted ? "" : r.tel, role: r.role,
        pct: r.pct, mods: r.mods, gen: r.gen || 0, exam: !!r.exam,
        examPct: ex && ex.t ? Math.round((100 * ex.s) / ex.t) : null,
        cert: !!r.exam && (r.mods || 0) >= need,
        lastActive: r.lastActive, lastLogin: r.lastLogin || r.lastActive || null, lastSeen: r.lastSeen || null,
        deleted: !!r.deleted, deletedAt: r.deletedAt || null, deletedBy: r.deletedBy || null,
        profile: { createdAt: r.createdAt },
      };
    });
    return json({ learners, now: Date.now() });
  }

  // Réinitialisation du mot de passe d'un apprenant : renvoie un mot de passe provisoire.
  if (req.method === "POST") {
    let b;
    try {
      b = JSON.parse(await req.text());
    } catch {
      return json({ error: "bad_json" }, 400);
    }
    const email = str(b.email, 120).toLowerCase();
    if (!["reset", "delete"].includes(b.action) || !EMAIL_RE.test(email)) return json({ error: "bad_request" }, 400);
    const rec = await st.get(keyOf(email), { type: "json" });
    if (!rec || rec.deleted) return json({ error: "not_found" }, 404);
    if (b.action === "delete") {
      if (adminMail && adminMail === email) return json({ error: "cannot_delete_self" }, 400);
      await st.setJSON(keyOf(email), tombstone(rec, "admin"));
      return json({ ok: true });
    }
    const temp = tempPassword();
    rec.pw = hashPw(temp);
    rec.pwv = (rec.pwv || 1) + 1; // invalide les sessions ouvertes
    rec.fails = 0;
    rec.lockUntil = 0;
    rec.verified = true; // l'administrateur se porte garant de l'apprenant
    delete rec.rt;
    delete rec.vt;
    await st.setJSON(keyOf(email), rec);
    return json({ ok: true, tempPassword: temp });
  }
  return json({ error: "method_not_allowed" }, 405);
};

export const config = { path: "/api/admin" };
