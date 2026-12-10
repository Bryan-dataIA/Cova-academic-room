import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual, createHmac, createHash } from "node:crypto";

export const ROLES = ["independant", "agent", "chef-agence", "partenaire"];
export const store = () => getStore({ name: "learners", consistency: "strong" });

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const keyOf = (email) => encodeURIComponent(String(email).trim().toLowerCase());

/** Refuse les appels venant d'un autre site (le navigateur envoie l'en-tête Origin). */
export function sameOrigin(req) {
  const o = req.headers.get("origin");
  if (!o) return true;
  try {
    return new URL(o).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

/** Ne garde que la forme attendue de la progression. */
const LESSON_KEY = /^(?:[1-5]|g[1-5]):(?:s\d{1,2}|st|tp|l\d{1,2})$/;
const QUIZ_KEY = /^(?:[1-5]|g[1-5]|exam)$/;
export function cleanProgress(p) {
  const out = { done: {}, quiz: {}, pos: null, started: 0, updated: 0 };
  if (!p || typeof p !== "object") return out;
  for (const k of Object.keys(p.done || {})) {
    if (LESSON_KEY.test(k)) out.done[k] = 1;
  }
  for (const m of Object.keys(p.quiz || {})) {
    const q = p.quiz[m];
    if (QUIZ_KEY.test(m) && q && Number.isFinite(q.s) && Number.isFinite(q.t) && q.t > 0 && q.t <= 20) {
      out.quiz[m] = { s: Math.max(0, Math.min(q.s, q.t)), t: q.t, at: Number(q.at) || 0, tries: Math.min(99, Number(q.tries) || 1) };
      if (m === "exam") out.quiz[m].ok = q.ok === true;
    }
  }
  if (p.pos && /^(?:[1-5]|g[1-5])$/.test(String(p.pos.m)) && /^(?:s\d{1,2}|st|tp|l\d{1,2})$/.test(String(p.pos.k))) {
    out.pos = { m: /^\d$/.test(String(p.pos.m)) ? Number(p.pos.m) : String(p.pos.m), k: String(p.pos.k) };
  }
  out.started = Number(p.started) || 0;
  out.updated = Number(p.updated) || 0;
  return out;
}

export function mergeProgress(a, b) {
  const out = { done: { ...a.done, ...b.done }, quiz: { ...a.quiz }, pos: a.pos, started: a.started || b.started, updated: Math.max(a.updated, b.updated) };
  for (const m of Object.keys(b.quiz)) {
    if (!out.quiz[m] || b.quiz[m].at > out.quiz[m].at) out.quiz[m] = b.quiz[m];
  }
  if (b.updated >= a.updated && b.pos) out.pos = b.pos;
  return out;
}

export const str = (v, max) => String(v ?? "").trim().slice(0, max);

/* ---------- Mots de passe et sessions ---------- */
export const PW_MIN = 8, PW_MAX = 72;
export function hashPw(pw) {
  const salt = randomBytes(16);
  return { s: salt.toString("hex"), h: scryptSync(pw, salt, 64).toString("hex") };
}
export function checkPw(pw, pwRec) {
  const salt = Buffer.from(pwRec.s, "hex");
  const h = scryptSync(String(pw), salt, 64);
  const ref = Buffer.from(pwRec.h, "hex");
  return h.length === ref.length && timingSafeEqual(h, ref);
}
export const DUMMY_PW = hashPw("dummy-password-for-timing");

const secret = () => process.env.SESSION_SECRET || process.env.ADMIN_KEY || "";
export const hasSecret = () => secret().length >= 8;
const sign = (body) => createHmac("sha256", secret()).update(body).digest("base64url");

/** Jeton de session : e-mail + version du mot de passe + expiration (30 jours). */
export function signToken(email, pwv) {
  const body = Buffer.from(JSON.stringify({ e: email, v: pwv, x: Date.now() + 90 * 86400000 })).toString("base64url");
  return body + "." + sign(body);
}
export function readToken(req) {
  const a = req.headers.get("authorization") || "";
  const t = a.startsWith("Bearer ") ? a.slice(7) : "";
  const [body, sig] = t.split(".");
  if (!body || !sig || !hasSecret()) return null;
  const exp = sign(body);
  if (sig.length !== exp.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return null;
  try {
    const o = JSON.parse(Buffer.from(body, "base64url").toString());
    return o.x > Date.now() ? o : null;
  } catch {
    return null;
  }
}
export const isAdminEmail = (e) =>
  String(process.env.ADMIN_EMAILS || "").toLowerCase().split(/[\s,;]+/).filter(Boolean).includes(String(e || "").toLowerCase());
/** Compte supprimé : on garde une trace minimale (identité, statut, dates) et on efface le reste. */
export const tombstone = (r, by) => ({
  email: r.email, prenom: r.prenom, nom: r.nom, role: r.role, createdAt: r.createdAt,
  lastLogin: r.lastLogin || null, lastSeen: r.lastSeen || null,
  pct: r.pct || 0, mods: r.mods || 0, gen: r.gen || 0, exam: !!r.exam,
  deleted: true, deletedAt: new Date().toISOString(), deletedBy: by,
});
export const publicProfile = (r) => ({ email: r.email, prenom: r.prenom, nom: r.nom, tel: r.tel, role: r.role, createdAt: r.createdAt });

/* ---------- Jetons à usage unique et e-mails ---------- */
export const newToken = () => randomBytes(32).toString("hex");
const sha = (t) => createHash("sha256").update(String(t)).digest("hex");
export const tokenRec = (t, ttlMs) => ({ h: sha(t), x: Date.now() + ttlMs });
export function tokenOk(rec, t) {
  if (!rec || !t || typeof t !== "string" || rec.x < Date.now()) return false;
  const a = Buffer.from(sha(t)), b = Buffer.from(rec.h);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const mailEnabled = () => process.env.MAIL_OUTBOX_TEST === "1" || ((!!process.env.BREVO_API_KEY || !!process.env.RESEND_API_KEY) && !!process.env.MAIL_FROM);
export const siteUrl = (req) => (process.env.SITE_URL || process.env.URL || new URL(req.url).origin).replace(/\/$/, "");

/** Envoi via Resend (https://resend.com). Renvoie true si le service accepte le message. */
export async function sendMail({ to, subject, text, html }) {
  if (process.env.MAIL_OUTBOX_TEST === "1") {
    (globalThis.__outbox || (globalThis.__outbox = [])).push({ to, subject, text });
    return true;
  }
  const from = process.env.MAIL_FROM;
  if (process.env.BREVO_API_KEY && from) {
    // Brevo : l'expéditeur est une adresse validée dans le compte (pas besoin de domaine).
    const m = String(from).match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
    const sender = m ? { name: (m[1] || "Académie COVA").trim(), email: m[2].trim() } : { name: "Académie COVA", email: String(from).trim() };
    try {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender, to: [{ email: to }], subject, textContent: text, htmlContent: html || undefined }),
      });
      if (!r.ok) console.error("[mail] Brevo a refusé l'envoi :", r.status, (await r.text()).slice(0, 400));
      return r.ok;
    } catch (e) {
      console.error("[mail] échec réseau Brevo :", String(e));
      return false;
    }
  }
  const key = process.env.RESEND_API_KEY;
  if (!key || !from) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    if (!r.ok) console.error("[mail] Resend a refusé l'envoi :", r.status, (await r.text()).slice(0, 400));
    return r.ok;
  } catch (e) {
    console.error("[mail] échec réseau :", String(e));
    return false;
  }
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
export function mailLayout(prenom, intro, label, link, outro) {
  const text = `Bonjour ${prenom},\n\n${intro}\n\n${label} : ${link}\n\n${outro}\n\nL'équipe COVA Academic Room`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0B2B2E"><h2 style="color:#0A9A9A;margin:0 0 16px">COVA · Academic Room</h2><p>Bonjour ${esc(prenom)},</p><p>${esc(intro)}</p><p style="margin:24px 0"><a href="${link}" style="background:#EA682B;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px;display:inline-block">${esc(label)}</a></p><p style="font-size:13px;color:#4A6A6B">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>${link}</p><p style="font-size:13px;color:#4A6A6B">${esc(outro)}</p></div>`;
  return { text, html };
}
