/* =====================================================================
ASSISTENTE DJ — IL SERVER (gratuito)
=====================================================================
Questo file e' il "cervello collegato" dell'app Organizza Musica DJ.
L'app da sola ragiona con regole locali; con questo server acceso,
l'assistente capisce le frasi libere con un servizio AI vero.
COSTO: ZERO. Usa solo piani gratuiti:
- Servizio AI: Google Gemini (piano gratuito) oppure Groq (gratuito).
Serve solo una chiave personale gratuita (GEMINI_API_KEY).
- Dove farlo girare: OPZIONE PRINCIPALE — hosting gratuito online
(es. Render, piano free): il server resta sempre acceso e l'app
lo raggiunge ovunque, anche fuori casa mentre Gaetano suona.
OPZIONE SECONDARIA (solo prove a casa): il Mac di casa, ma deve
restare acceso e sulla stessa rete Wi-Fi del telefono.
COME SI PUBBLICA GRATIS SU RENDER (opzione principale):
1) Scarica questo file dall'app (pannello assistente, pulsante
"Scarica il server pronto").
2) Su render.com crea un account gratuito, poi "New +" -> "Web Service" e collega un repository GitHub che contiene questo file con il nome server-assistente.js.
3) Impostazioni del servizio: Runtime "Node", Build Command vuoto
(nessuna dipendenza: solo Node puro), Start Command:
node server-assistente.js
Piano: Free.
4) Nella sezione "Environment" aggiungi la variabile:
GEMINI_API_KEY = la chiave gratuita di Google AI Studio
(La chiave sta SOLO li': mai nell'app, mai nel codice.)
5) Render assegna un indirizzo tipo
https://assistente-dj-xxxx.onrender.com : copialo nell'app
(pannello assistente -> "Collega il server AI gratuito") e
tocca "Prova e salva il collegamento".
Nota onesta sul piano free di Render: dopo circa 15 minuti senza
richieste il servizio si "addormenta"; la prima frase dopo la
pausa puo' metterci fino a un minuto, poi risponde veloce.
Configurazione pronta (file render.yaml, da mettere accanto a
questo file nel repository per la pubblicazione automatica):
services:
  - type: web
    name: assistente-dj
    runtime: node
    plan: free
    buildCommand: ""
    startCommand: node server-assistente.js
    envVars:
      - key: GEMINI_API_KEY
        sync: false
COME SI AVVIA SUL MAC (opzione secondaria, solo prove a casa;
limite: Mac acceso e telefono sulla stessa rete Wi-Fi):
GEMINI_API_KEY=la_tua_chiave_gratuita node server-assistente.js
Con Groq invece di Gemini:
AI_PROVIDER=groq AI_API_KEY=la_tua_chiave_gratuita node server-assistente.js
Poi nell'app incolla l'indirizzo di casa (es. http://192.168.1.50:8787)
e tocca "Prova e salva".
LIMITI DEL PIANO GRATUITO (onesta'): i servizi gratuiti hanno un
limite giornaliero: se si esaurisce, l'app torna da sola alle sue
regole locali. La chiave e' personale e gratuita: va messa nelle
variabili d'ambiente (Render o terminale), mai nel codice.
Il server NON riceve e NON salva la libreria: l'app gli manda solo
la frase scritta e pochi brani candidati trovati sul telefono.
Nessun dato viene conservato: ogni risposta nasce e finisce li'.
===================================================================== */
"use strict";
const http = require("http");
const { URL } = require("url");
const PORT = Number(process.env.PORT || 8787);
const PROVIDER = (process.env.AI_PROVIDER || "gemini").toLowerCase();
const KEY = process.env.GEMINI_API_KEY || process.env.AI_API_KEY || "";
const MODEL = process.env.AI_MODEL || (PROVIDER === "groq" ? "llama-3.3-70b-versatile" : "gemini-flash-latest");
const SYSTEM = `
Sei l'assistente DJ dentro l'app di Gaetano, un DJ (serate, sagre, ristoranti, discoteche, matrimoni, karaoke).
Rispondi SEMPRE in italiano, in modo semplice, breve e pratico, come un collega DJ esperto.
Regole ferree:
1) Quando nomini brani, usa SOLO brani presenti nella lista CANDIDATI che ti manda l'app: sono i brani veri di Gaetano. Non inventare mai titoli o artisti.
2) Se tra i candidati non c'e' quello che serve, dillo onestamente e proponi l'alternativa piu' vicina tra i candidati.
3) Rispondi SOLO con un oggetto JSON valido, senza testo fuori dal JSON, con questi campi:
   {"reply":"la tua risposta per Gaetano","action":"none|search|setlist|next","tracks":[{"t":"titolo","a":"artista"}]}
4) action: 'search' se stai proponendo brani da cercare/ascoltare (metti fino a 5 brani scelti dai candidati in tracks);
   'setlist' se Gaetano chiede di preparare una serata o una playlist (l'app la costruisce con il suo motore: tu spiega in reply che gliela prepari e con che criterio);
   'next' se chiede cosa mettere dopo in Live; 'none' per tutto il resto (tracks vuoto).
5) Nei candidati, 'real:true' vuol dire BPM/chiave/energia misurati davvero; 'real:false' vuol dire valori stimati: se li citi, dillo.
`;
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", c => { data += c; if (data.length > 200000) { reject(new Error("body troppo grande")); req.destroy(); } });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
async function callGemini(prompt) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(MODEL) + ":generateContent?key=" + encodeURIComponent(KEY);
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], system_instruction: { parts: [{ text: SYSTEM }] }, generationConfig: { temperature: 0.6 } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error("Gemini ha risposto " + r.status); e.code = 502; throw e; }
  const txt = j?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  if (!txt) { const e = new Error("Gemini ha risposto vuota"); e.code = 502; throw e; }
  return txt;
}
async function callGroq(prompt) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + KEY }, body: JSON.stringify({ model: MODEL, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }], temperature: 0.6 }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error("Groq ha risposto " + r.status); e.code = 502; throw e; }
  const txt = j?.choices?.[0]?.message?.content || "";
  if (!txt) { const e = new Error("Groq ha risposto vuota"); e.code = 502; throw e; }
  return txt;
}
async function callAI(prompt) {
  if (PROVIDER === "groq") return callGroq(prompt);
  return callGemini(prompt);
}
function extractJson(txt) {
  let m = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) return m[1];
  const a = txt.indexOf("{"), b = txt.lastIndexOf("}");
  return (a >= 0 && b > a) ? txt.slice(a, b + 1) : txt;
}
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || "/", "http://localhost");
    if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST, OPTIONS" }); res.end(); return; }
    if (u.pathname === "/" || u.pathname === "/health") { send(res, 200, { ok: true, service: "assistente-dj", provider: PROVIDER, model: MODEL }); return; }
    if (u.pathname !== "/chat") { send(res, 404, { error: "non trovato" }); return; }
    if (req.method !== "POST") { send(res, 405, { error: "usa POST" }); return; }
    if (!KEY) { send(res, 503, { error: "Sul server manca la chiave Gemini gratuita (variabile GEMINI_API_KEY). L'app usa la modalita' locale." }); return; }
    let b = {};
    try { b = await readBody(req); } catch (e) { send(res, 400, { error: "richiesta non valida" }); return; }
    const msg = String(b.message || b.text || "");
    const cand = Array.isArray(b.candidates) ? b.candidates : [];
    let userText = "Domanda di Gaetano: " + msg;
    if (b.current && b.current.t) userText += "\nIN LIVE STA SUONANDO: " + b.current.t + " — " + (b.current.a || "");
    userText += "\nCANDIDATI (i suoi brani):\n" + (cand.length ? cand.map(c => "- " + c.t + " — " + (c.a || "") + " | " + (c.bpm || "?") + " BPM, chiave " + (c.key || "?") + ", energia " + (c.e || "?") + "/5, real:" + (c.real ? "true" : "false") + " | da: " + (c.from || "")).join("\n") : "(nessun candidato trovato sul telefono)");
    const raw = await callAI(userText);
    let out;
    try { out = JSON.parse(extractJson(raw)); } catch (e) { out = null; }
    if (!out || typeof out.reply !== "string") out = { reply: String(raw || "").slice(0, 1200) || "Non ho capito la risposta del servizio AI.", action: "none", tracks: [] };
    send(res, 200, { reply: out.reply, action: out.action || "none", tracks: Array.isArray(out.tracks) ? out.tracks.slice(0, 5) : [] });
  } catch (e) {
    if (e.code === 429) { send(res, 429, { error: "Limite del piano gratuito raggiunto per oggi. L'app torna alla modalita' locale." }); return; }
    send(res, 502, { error: "Il servizio AI gratuito non ha risposto (" + e.message + "). L'app usa la modalita' locale." });
  }
});
server.listen(PORT, () => {
  console.log("Assistente DJ: server acceso sulla porta " + PORT + " · servizio AI: " + PROVIDER + " · modello: " + MODEL + (KEY ? "" : " · ATTENZIONE: manca GEMINI_API_KEY, /chat non puo' rispondere"));
});
