// Herkunft der Anmeldung (UTM-Werte, Meta-Kennungen) und Lead-Event an Meta (Server-Weg).
// Tor, Alter und Antworten aus dem Test kommen hier absichtlich NICHT vor: Sie dürfen nicht an Meta gehen.
const { createHash } = require("crypto");

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content"];
const KENNUNGEN = ["fbclid", "fbp", "fbc"]; // nur mit Zustimmung im Cookie-Banner
const SEITE = "https://koerperschluessel.claudialoew.de/"; // bewusst nur die Startadresse

const sauber = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");
const hash = (v) => createHash("sha256").update(v).digest("hex");

// Prüft die Angaben aus dem Browser. Ohne Zustimmung bleiben nur die UTM-Werte übrig.
function lies(h) {
  const roh = h && typeof h === "object" ? h : {};
  const zustimmung = roh.zustimmung === true;
  const werte = {};
  for (const k of UTM) if (sauber(roh[k], 255)) werte[k] = sauber(roh[k], 255);
  if (zustimmung) for (const k of KENNUNGEN) if (sauber(roh[k], 1000)) werte[k] = sauber(roh[k], 1000);
  const eventId = /^lead_[a-z0-9_]{5,60}$/.test(roh.event_id || "") ? roh.event_id : null;
  return { zustimmung, eventId, werte };
}

// GetResponse-Textfelder fassen 255 Zeichen. Gekürzte Kennungen wären wertlos, deshalb lieber weglassen.
function felder(herkunft, ids) {
  return Object.entries(herkunft.werte)
    .filter(([name, wert]) => ids[name] && wert.length <= 255)
    .map(([name, wert]) => ({ customFieldId: ids[name], value: [wert] }));
}

// Meldet den Lead an Meta, mit derselben event_id wie der Browser. Fehler stören die Anmeldung nie.
async function leadAnMeta(herkunft, { email, name }, kopf) {
  const token = process.env.META_CAPI_TOKEN, pixel = process.env.META_PIXEL_ID;
  if (!herkunft.zustimmung || !herkunft.eventId) return console.log("Server-Lead: nicht gesendet, keine Zustimmung.");
  if (!token || !pixel) return console.warn("META_CAPI_TOKEN oder META_PIXEL_ID fehlt, Server-Lead nicht gesendet.");
  const h = kopf || {};
  const vorname = name.trim().split(/\s+/)[0].toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const person = {
    em: [hash(email.trim().toLowerCase())],
    ...(vorname ? { fn: [hash(vorname)] } : {}),
    ...(herkunft.werte.fbp ? { fbp: herkunft.werte.fbp } : {}),
    ...(herkunft.werte.fbc ? { fbc: herkunft.werte.fbc } : {}),
    ...(h["x-nf-client-connection-ip"] ? { client_ip_address: h["x-nf-client-connection-ip"] } : {}),
    client_user_agent: h["user-agent"] || "unbekannt",
  };
  const event = {
    event_name: "Lead",
    event_time: Math.floor(Date.now() / 1000),
    event_id: herkunft.eventId,
    action_source: "website",
    event_source_url: SEITE,
    user_data: person,
    custom_data: { content_name: "KS" },
  };
  const test = process.env.META_TEST_EVENT_CODE; // nur für Testläufe setzen, danach wieder löschen
  try {
    const r = await fetch(`https://graph.facebook.com/v25.0/${encodeURIComponent(pixel.trim())}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [event], access_token: token, ...(test ? { test_event_code: test } : {}) }),
      signal: AbortSignal.timeout(2500),
    });
    // Nur Status und event_id ins Protokoll, keine Personendaten.
    if (r.ok) console.log("Server-Lead: von Meta angenommen,", herkunft.eventId);
    else console.error("Meta-Antwort:", r.status, (await r.text()).slice(0, 300));
  } catch (e) {
    console.error("Meta nicht erreichbar:", e.name);
  }
}

module.exports = { UTM, KENNUNGEN, lies, felder, leadAnMeta };
