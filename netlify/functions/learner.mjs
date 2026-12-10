import { checkPw, store, json, keyOf, sameOrigin, cleanProgress, mergeProgress, readToken, publicProfile, isAdminEmail, tombstone, signToken } from "./_lib.mjs";

/** Lecture et sauvegarde de SA progression, avec la session de l'apprenant. */
export default async (req) => {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const tok = readToken(req);
  if (!tok) return json({ error: "unauthorized" }, 401);
  const st = store();
  const key = keyOf(tok.e);
  const rec = await st.get(key, { type: "json" });
  if (rec && rec.deleted) return json({ error: "account_deleted" }, 401);
  if (!rec || (rec.pwv || 1) !== tok.v) return json({ error: "unauthorized" }, 401);

  if (req.method === "GET") {
    // Le « battement » du navigateur (GET toutes les 2 min) sert aussi à savoir qui est en ligne.
    if (!rec.lastSeen || Date.now() - Date.parse(rec.lastSeen) > 60000) {
      rec.lastSeen = new Date().toISOString();
      await st.setJSON(key, rec);
    }
    return json({ profile: publicProfile(rec), progress: rec.progress, admin: isAdminEmail(rec.email), token: signToken(rec.email, rec.pwv || 1) });
  }

  if (req.method === "POST") {
    const raw = await req.text();
    if (raw.length > 30000) return json({ error: "too_large" }, 413);
    let b;
    try {
      b = JSON.parse(raw);
    } catch {
      return json({ error: "bad_json" }, 400);
    }
    if (b.action === "delete") {
      // Suppression de son propre compte : mot de passe exigé.
      if (!checkPw(typeof b.password === "string" ? b.password : "", rec.pw)) return json({ error: "invalid" }, 403);
      await st.setJSON(key, tombstone(rec, "user"));
      return json({ ok: true });
    }
    rec.progress = mergeProgress(cleanProgress(rec.progress), cleanProgress(b.progress));
    rec.pct = Math.max(0, Math.min(100, Math.round(Number(b.pct) || 0)));
    const qk = Object.keys(rec.progress.quiz);
    rec.mods = qk.filter((k) => /^[1-5]$/.test(k)).length;
    rec.gen = qk.filter((k) => /^g[1-5]$/.test(k)).length;
    rec.exam = !!(rec.progress.quiz.exam && rec.progress.quiz.exam.ok);
    rec.lastActive = rec.lastSeen = new Date().toISOString();
    await st.setJSON(key, rec);
    return json({ ok: true });
  }
  return json({ error: "method_not_allowed" }, 405);
};

export const config = { path: "/api/learner" };
