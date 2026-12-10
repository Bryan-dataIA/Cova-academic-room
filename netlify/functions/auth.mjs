import { store, json, keyOf, sameOrigin, cleanProgress, str, ROLES, EMAIL_RE, PW_MIN, PW_MAX, hashPw, checkPw, DUMMY_PW, hasSecret, signToken, publicProfile, isAdminEmail, newToken, tokenRec, tokenOk, mailEnabled, siteUrl, sendMail, mailLayout } from "./_lib.mjs";

const MAX_FAILS = 5, LOCK_MIN = 15, VERIFY_TTL = 48 * 3600e3, RESET_TTL = 3600e3, MAIL_GAP = 60e3;

const session = (rec) => ({ token: signToken(rec.email, rec.pwv || 1), profile: publicProfile(rec), progress: rec.progress, admin: isAdminEmail(rec.email) });
const pwBad = (pw) => typeof pw !== "string" || pw.length < PW_MIN || pw.length > PW_MAX;

async function mailVerify(req, rec) {
  const t = newToken();
  rec.vt = tokenRec(t, VERIFY_TTL);
  rec.mailAt = Date.now();
  const link = `${siteUrl(req)}/#verifier?e=${encodeURIComponent(rec.email)}&t=${t}`;
  const m = mailLayout(rec.prenom, "Confirmez votre adresse e-mail pour activer votre compte Academic Room.", "Confirmer mon adresse", link, "Ce lien est valable 48 heures. Si vous n'êtes pas à l'origine de cette inscription, ignorez ce message.");
  return sendMail({ to: rec.email, subject: "Confirmez votre adresse e-mail", ...m });
}
async function mailReset(req, rec) {
  const t = newToken();
  rec.rt = tokenRec(t, RESET_TTL);
  rec.mailAt = Date.now();
  const link = `${siteUrl(req)}/#reinit?e=${encodeURIComponent(rec.email)}&t=${t}`;
  const m = mailLayout(rec.prenom, "Vous avez demandé à réinitialiser votre mot de passe Academic Room.", "Choisir un nouveau mot de passe", link, "Ce lien est valable 1 heure et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe actuel reste valable.");
  return sendMail({ to: rec.email, subject: "Réinitialisation de votre mot de passe", ...m });
}

export default async (req) => {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!hasSecret()) return json({ error: "server_not_configured" }, 503);
  const raw = await req.text();
  if (raw.length > 4000) return json({ error: "too_large" }, 413);
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const st = store();
  // Un compte supprimé (pierre tombale) est traité comme inexistant.
  const getRec = async (k) => { const r = await st.get(k, { type: "json" }); return r && r.deleted ? null : r; };
  const password = typeof b.password === "string" ? b.password : "";
  const email = str(b.email ?? b.profile?.email, 120).toLowerCase();
  const key = EMAIL_RE.test(email) ? keyOf(email) : null;

  if (b.action === "register") {
    const p = b.profile || {};
    const role = str(p.role, 20), prenom = str(p.prenom, 80), nom = str(p.nom, 80), tel = str(p.tel, 30);
    if (!key || !ROLES.includes(role) || !prenom || !nom || tel.replace(/\D/g, "").length < 8) return json({ error: "bad_profile" }, 400);
    if (pwBad(password)) return json({ error: "bad_password" }, 400);
    if (await getRec(key)) return json({ error: "email_taken" }, 409);
    const now = new Date().toISOString();
    const needMail = mailEnabled();
    const rec = {
      schema: 3, email, role, prenom, nom, tel, pw: hashPw(password), pwv: 1, fails: 0, lockUntil: 0,
      verified: !needMail, progress: cleanProgress(null), pct: 0, mods: 0, createdAt: now, lastActive: now, lastLogin: needMail ? null : now, lastSeen: needMail ? null : now,
    };
    if (needMail) {
      const sent = await mailVerify(req, rec);
      if (!sent) {
        // L'envoi a échoué (service mal configuré) : mieux vaut ouvrir le compte que bloquer l'apprenant.
        rec.verified = true;
        delete rec.vt;
        delete rec.mailAt;
        rec.lastActive = rec.lastLogin = rec.lastSeen = now;
        await st.setJSON(key, rec);
        return json(session(rec));
      }
      await st.setJSON(key, rec);
      return json({ pending: true, email, mailSent: sent });
    }
    await st.setJSON(key, rec);
    return json(session(rec));
  }

  if (b.action === "login") {
    if (!key || !password || password.length > PW_MAX) return json({ error: "invalid" }, 401);
    const rec = await getRec(key);
    if (!rec || !rec.pw) {
      checkPw(password, DUMMY_PW); // même temps de réponse qu'un vrai compte
      return json({ error: "invalid" }, 401);
    }
    if (rec.lockUntil > Date.now()) return json({ error: "locked", retryMinutes: Math.ceil((rec.lockUntil - Date.now()) / 60000) }, 429);
    if (!checkPw(password, rec.pw)) {
      rec.fails = (rec.fails || 0) + 1;
      if (rec.fails >= MAX_FAILS) {
        rec.fails = 0;
        rec.lockUntil = Date.now() + LOCK_MIN * 60000;
      }
      await st.setJSON(key, rec);
      return json({ error: "invalid" }, 401);
    }
    if (rec.verified === false) {
      // Sans service d'e-mail, personne ne peut cliquer sur un lien : on ne bloque pas un identifiant correct.
      if (mailEnabled()) return json({ error: "not_verified" }, 403);
      rec.verified = true;
      delete rec.vt;
      delete rec.mailAt;
    }
    rec.fails = 0;
    rec.lockUntil = 0;
    rec.lastActive = rec.lastLogin = rec.lastSeen = new Date().toISOString();
    await st.setJSON(key, rec);
    return json(session(rec));
  }

  // Clic sur le lien de confirmation : active le compte et ouvre la session.
  if (b.action === "verify") {
    if (!key) return json({ error: "invalid_link" }, 400);
    const rec = await getRec(key);
    if (!rec || rec.verified !== false || !tokenOk(rec.vt, b.token)) return json({ error: "invalid_link" }, 400);
    rec.verified = true;
    delete rec.vt;
    delete rec.mailAt;
    rec.lastActive = rec.lastLogin = rec.lastSeen = new Date().toISOString();
    await st.setJSON(key, rec);
    return json(session(rec));
  }

  // Renvoi du lien de confirmation (réponse identique que le compte existe ou non).
  if (b.action === "resend") {
    if (!key || !mailEnabled()) return json({ ok: true });
    const rec = await getRec(key);
    if (rec && rec.verified === false && Date.now() - (rec.mailAt || 0) > MAIL_GAP) {
      await mailVerify(req, rec);
      await st.setJSON(key, rec);
    }
    return json({ ok: true });
  }

  // Mot de passe oublié : envoie un lien valable 1 h (réponse identique que le compte existe ou non).
  if (b.action === "forgot") {
    if (!mailEnabled()) return json({ error: "mail_not_configured" }, 503);
    if (!key) return json({ ok: true });
    const rec = await getRec(key);
    if (rec && Date.now() - (rec.mailAt || 0) > MAIL_GAP) {
      await mailReset(req, rec);
      await st.setJSON(key, rec);
    }
    return json({ ok: true });
  }

  // Nouveau mot de passe via le lien reçu : ferme les anciennes sessions et ouvre une session neuve.
  if (b.action === "reset") {
    if (!key) return json({ error: "invalid_link" }, 400);
    if (pwBad(password)) return json({ error: "bad_password" }, 400);
    const rec = await getRec(key);
    if (!rec || !tokenOk(rec.rt, b.token)) return json({ error: "invalid_link" }, 400);
    rec.pw = hashPw(password);
    rec.pwv = (rec.pwv || 1) + 1;
    rec.verified = true; // l'accès à la boîte mail prouve l'adresse
    rec.fails = 0;
    rec.lockUntil = 0;
    delete rec.rt;
    delete rec.vt;
    rec.lastActive = rec.lastLogin = rec.lastSeen = new Date().toISOString();
    await st.setJSON(key, rec);
    return json(session(rec));
  }
  // Sans envoi d'e-mails : le propriétaire du compte prouve son identité avec l'e-mail et le téléphone de l'inscription.
  // Désactivé dès que l'envoi d'e-mails est configuré (le lien par e-mail est alors la seule voie).
  if (b.action === "resetphone") {
    if (mailEnabled()) return json({ error: "phone_reset_disabled" }, 403);
    if (!key) return json({ error: "invalid" }, 401);
    if (pwBad(password)) return json({ error: "bad_password" }, 400);
    const d8 = (v) => String(v || "").replace(/\D/g, "").slice(-8);
    const rec = await getRec(key);
    if (!rec || !rec.pw) return json({ error: "invalid" }, 401);
    if (rec.lockUntil > Date.now()) return json({ error: "locked", retryMinutes: Math.ceil((rec.lockUntil - Date.now()) / 60000) }, 429);
    if (d8(b.phone).length < 8 || d8(b.phone) !== d8(rec.tel)) {
      rec.fails = (rec.fails || 0) + 1;
      if (rec.fails >= MAX_FAILS) {
        rec.fails = 0;
        rec.lockUntil = Date.now() + LOCK_MIN * 60000;
      }
      await st.setJSON(key, rec);
      return json({ error: "invalid" }, 401);
    }
    rec.pw = hashPw(password);
    rec.pwv = (rec.pwv || 1) + 1; // ferme les anciennes sessions
    rec.fails = 0;
    rec.lockUntil = 0;
    rec.lastActive = rec.lastLogin = rec.lastSeen = new Date().toISOString();
    await st.setJSON(key, rec);
    return json(session(rec));
  }
  return json({ error: "bad_action" }, 400);
};

export const config = { path: "/api/auth" };
