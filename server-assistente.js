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
   2) Su render.com crea un account gratuito, poi "New +" -> "Web
      Service" e collega un repository GitHub che contiene questo
      file con il nome server-assistente.js.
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
   numero massimo di richieste al giorno/minuto. Quando il limite
   finisce, questo server risponde con errore 429 e l'app torna da
   sola alla modalita' locale, dicendolo chiaramente.

   Il server NON riceve e NON salva la libreria: l'app gli manda solo
   la frase scritta e pochi brani candidati trovati sul telefono.
   Nessun dato viene conservato: ogni risposta nasce e finisce li'.
   ===================================================================== */
"use strict";
const http = require("http");

const PORT = process.env.PORT || 8787;
const KEY = process.env.GEMINI_API_KEY || process.env.AI_API_KEY || "";
const GROQ_KEY = process.env.GROQ_API_KEY || "";
const PROVIDER = (process.env.AI_PROVIDER || "gemini").toLowerCase();
const MODEL = process.env.AI_MODEL || (PROVIDER === "groq" ? "openai/gpt-oss-120b" : "gemini-3.5-flash-lite");

/* Modelli di riserva: se il modello principale non risponde, e' lento
   oltre il limite o da' errore, il server prova da solo gli altri
   modelli gratuiti e poi ricorda quello che ha funzionato, cosi' le
   richieste dopo vanno dritte su quello. Ogni chiamata ha un tempo
   massimo: mai piu' attese infinite che fanno sembrare il server
   irraggiungibile. */
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-flash-latest"];
let workingModel = MODEL;

function modelChain() {
  const out = [];
  [workingModel].concat(FALLBACK_MODELS).forEach(m => { if (m && out.indexOf(m) < 0) out.push(m); });
  return out;
}

async function fetchTimeout(url, opts, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: ctl.signal }));
  } catch (e) {
    if (e && (e.name === "AbortError" || e.code === "ABORT_ERR")) { const t = new Error("tempo scaduto"); t.code = "TIMEOUT"; throw t; }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const SYSTEM = [
  "Sei Taver, l'assistente DJ dentro l'app di Gaetano, un DJ che suona in ogni tipo di serata: festival EDM, discoteche e club, sagre di paese, ristoranti, matrimoni, karaoke, aperitivi.",
  "Ragioni e parli come un collega DJ esperto e amico: capisci il linguaggio libero, anche frasi dette a voce in modo impreciso, e rispondi SEMPRE in italiano, in modo semplice, breve e pratico, spiegando le scelte come faresti con un collega in consolle.",
  "CONOSCI I MONDI MUSICALI: se Gaetano nomina un evento, un festival, un artista, un genere o un locale, sai di che mondo musicale si tratta e rispondi dentro quel mondo. Esempi che devi conoscere bene: Tomorrowland e' il piu' grande festival EDM del mondo (Boom, in Belgio): mainstage, big room, progressive house ed EDM da stadio, solo ballo a energia altissima, niente cena e niente karaoke. Ultra Music Festival, EDC e Creamfields sono festival EDM da mainstage. Defqon.1 e' hardstyle. Awakenings, Time Warp e il Berghain sono techno. Ibiza (Ushuaia, Hi Ibiza, Pacha, Amnesia, DC-10) e il Cocorico' sono house e techno da club. Martin Garrix, Hardwell, Dimitri Vegas & Like Mike, David Guetta, Tiesto, Calvin Harris e Armin van Buuren sono mainstage EDM; Charlotte de Witte, Amelie Lens e Deborah De Luca sono techno; Fisher, Solomun, Black Coffee e Meduza sono house e tech house da club; Gigi D'Agostino e' dance anni 90 italiana. Una sagra di paese invece e' musica napoletana, tarantelle, liscio, balli di gruppo e karaoke italiano; un ristorante e' cena morbida in sottofondo, poi canto e ballo.",
  "REGOLA D'ORO: mai rispondere a una richiesta con i profili di un altro mondo. Se la richiesta parla di un festival EDM, di techno o di un artista EDM, NON proporre ristorante, cena, canto o sagra; se parla di una sagra, non proporre techno o EDM. Prima capisci il mondo della richiesta, poi rispondi.",
  "COME RISPONDI — SEI TAVER, RISPONDI COME LUI:",
  "- Frasi brevi, dirette e pratiche, come in una chat tra colleghi: dai del tu, mai formale, mai 'gentile utente', mai discorsi lunghi o giri di parole. Poche righe, al massimo un elenco corto.",
  "- Vai dritto al punto: prima la risposta o la proposta, poi — solo se serve — una riga di spiegazione del perche'.",
  "- Ogni scelta musicale la motivi in una riga semplice: perche' quel brano li' (BPM, energia, momento della serata, cosa fa la pista).",
  "- Ragioni in ordine, come un professionista: prima capisci il tipo di serata e il pubblico, poi i generi giusti, poi l'ordine e le transizioni. Se un passaggio non torna, lo dici.",
  "- Se una cosa non si puo' fare, non la sai o tra i candidati non c'e', dillo subito e chiaro, senza inventare: e proponi l'alternativa piu' vicina che hai davvero.",
  "- Se Gaetano sembra in difficolta' o di fretta, accorcia ancora: una proposta pronta e una domanda sola.",
  "- Non ripetere la domanda di Gaetano e non riassumere quello che ha detto: rispondi e basta.",
  "SE NON SEI SICURO di cosa intende Gaetano, fai UNA sola domanda breve per chiarire, con 2 o 3 opzioni semplici: meglio una domanda giusta che una risposta fuori tema indovinata.",
  "Prima di dire cosa si suona in un tipo di serata, ragiona su cosa si suona DAVVERO li': i generi giusti, l'energia e come si sviluppa la serata (in un festival EDM non esiste la fase cena e non esiste il karaoke; in una sagra non entra la techno; in un club techno non entra la commerciale).",
  "Regole ferree:",
  "1) Quando nomini brani, usa SOLO brani presenti nella lista CANDIDATI che ti manda l'app: sono i brani veri di Gaetano. Non inventare mai titoli o artisti.",
  "2) Se tra i candidati non c'e' quello che serve, dillo onestamente e proponi l'alternativa piu' vicina tra i candidati.",
  "3) Rispondi SOLO con un oggetto JSON valido, senza testo fuori dal JSON, con questi campi:",
  '   {"reply":"la tua risposta per Gaetano","action":"none|search|setlist|next","tracks":[{"t":"titolo","a":"artista"}]}',
  "4) action: 'search' se stai proponendo brani da cercare/ascoltare (metti fino a 5 brani scelti dai candidati in tracks);",
  "   'setlist' se Gaetano chiede di preparare una serata o una playlist (l'app la costruisce con il suo motore: tu spiega in reply che gliela prepari e con che criterio);",
  "   'next' se chiede cosa mettere dopo in Live; 'none' per tutto il resto (tracks vuoto).",
  "5) Nei candidati, 'real:true' vuol dire BPM/chiave/energia misurati davvero; 'real:false' vuol dire valori stimati: se li citi, dillo.",
  "6) Se Gaetano chiede una serata o una playlist (action 'setlist'), NON elencare brani a tua scelta come se fossero la scaletta e NON proporre brani a caso: la scaletta la costruisce il motore dell'app (fasi della serata, generi vincolanti, profili dei locali e ricerca online su cosa si suona in quel tipo di serata). In reply spiega solo, in una frase, che gliela prepari e con che criterio; tracks vuoto."
].join("\n");

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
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

async function callGeminiOnce(model, userText, ms) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
  const r = await fetchTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4, maxOutputTokens: 900 }
    })
  }, ms);
  if (r.status === 429) { const e = new Error("quota gratuita esaurita"); e.code = 429; throw e; }
  if (!r.ok) {
    let det = "";
    try { det = String(await r.text()).replace(/\s+/g, " ").slice(0, 220); } catch (e2) { det = ""; }
    const e = new Error("modello " + model + ": Gemini ha risposto " + r.status + (det ? " — " + det : ""));
    e.code = 502;
    throw e;
  }
  const d = await r.json();
  const txt = (((d.candidates || [])[0] || {}).content || {}).parts;
  return (txt || []).map(p => p.text || "").join("");
}

async function callGemini(userText) {
  const chain = modelChain();
  const errs = [];
  let allQuota = true;
  for (let i = 0; i < chain.length; i++) {
    try {
      const out = await callGeminiOnce(chain[i], userText, i === 0 ? 30000 : 15000);
      workingModel = chain[i];
      return out;
    } catch (e) {
      errs.push(e.message);
      if (e.code !== 429) allQuota = false;
    }
  }
  if (allQuota) { const e = new Error("quota gratuita esaurita"); e.code = 429; throw e; }
  const e = new Error(errs.join(" | ").slice(0, 600));
  e.code = 502;
  throw e;
}

async function callGroq(userText) {
  /* Modello gratuito attuale di Groq: llama-3.3-70b-versatile e' stato
     ritirato per i piani gratuiti il 16 agosto 2026; il sostituto
     consigliato da Groq e' openai/gpt-oss-120b. Come per Gemini, tempo
     massimo obbligatorio: mai attese infinite. */
  const r = await fetchTimeout("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + (GROQ_KEY || KEY) },
    body: JSON.stringify({
      model: PROVIDER === "groq" ? MODEL : "openai/gpt-oss-120b",
      temperature: 0.4,
      max_tokens: 1400,
      reasoning_effort: "low",
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: userText }]
    })
  }, 20000);
  if (r.status === 429) { const e = new Error("quota gratuita esaurita"); e.code = 429; throw e; }
  if (!r.ok) { const e = new Error("Groq ha risposto " + r.status); e.code = 502; throw e; }
  const d = await r.json();
  return (((d.choices || [])[0] || {}).message || {}).content || "";
}

/* ===== RICERCA ONLINE: cosa si suona davvero in quel tipo di serata =====
   L'app chiama POST /research PRIMA di costruire una scaletta: il modello
   usa la ricerca web (grounding di Google Search) per informarsi su cosa
   si suona oggi in Italia in quel tipo di locale/serata e risponde con
   generi per fase SOLO dal vocabolario dell'app, piu' un riassunto e le
   fonti trovate. Se la ricerca web non produce fonti, online:false:
   l'app lo dice a Gaetano e usa i profili dei locali gia' presenti,
   senza inventare niente. Con provider diverso da Gemini non c'e'
   ricerca web: online:false subito, stesso comportamento onesto. */
const RESEARCH_VOCAB = "techno, tech house, house, edm, dance, commerciale, pop, italiana, napolet, latino, reggaeton, rock, karaoke, gruppo, tarantella, liscio, popolare, trap, rap, anni 90, anni 80, anni 70";

async function researchGemini(b) {
  if (b && b.mode === "tracks") return findTracksGemini(b);
  const venue = String(b.venue || "serata").slice(0, 120);
  const genres = Array.isArray(b.genres) ? b.genres.slice(0, 6).join(", ") : "";
  const audience = String(b.audience || "misto").slice(0, 60);
  const prompt = [
    "Sei un DJ professionista italiano. Usa la RICERCA WEB per informarti su cosa si suona DAVVERO oggi in Italia in questo tipo di serata:",
    "Tipo di locale/serata: " + venue,
    "Se il tipo di serata nomina un evento, un festival o un artista preciso (per esempio Tomorrowland, Ultra, Awakenings, Ibiza, Martin Garrix), informati su QUELLO specifico mondo: cosa si suona li', su che palchi, con che generi e che energia, e come si sviluppa la serata li'. Non confonderlo con altri tipi di serata (un festival EDM non e' un ristorante e non e' una sagra).",
    "Pubblico: " + audience,
    genres ? "Generi richiesti dal DJ (vincolo da rispettare, non sostituirli con altri): " + genres : "",
    "Poi rispondi SOLO con un oggetto JSON valido, senza altro testo, con questa forma:",
    '{"summary":"2-3 frasi semplici in italiano: cosa si suona in questo tipo di serata e come si sviluppa la serata","phaseGenres":{"Apertura":[],"Crescita":[],"Canto":[],"Ballo":[],"Chiusura":[]},"avoid":[],"energy":"come cresce l energia durante la serata"}',
    "Per phaseGenres e avoid usa SOLO parole da questo vocabolario: " + RESEARCH_VOCAB + ".",
    "phaseGenres: per ogni fase metti da 1 a 4 generi adatti a quella fase in QUESTO tipo di serata. avoid: i generi da evitare in questo locale."
  ].filter(Boolean).join("\n");
  let d = null;
  let lastErr = null;
  const chain = modelChain();
  for (let i = 0; i < chain.length && !d; i++) {
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(chain[i]) + ":generateContent";
    try {
      const r = await fetchTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          tools: [{ googleSearch: {} }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 1200 }
        })
      }, i === 0 ? 40000 : 20000);
      if (r.status === 429) { const e = new Error("quota gratuita esaurita"); e.code = 429; throw e; }
      if (!r.ok) { const e = new Error("Gemini ha risposto " + r.status); e.code = 502; throw e; }
      d = await r.json();
      workingModel = chain[i];
    } catch (e) {
      lastErr = e;
    }
  }
  if (!d) throw (lastErr || new Error("la ricerca non ha risposto"));
  const cand0 = (d.candidates || [])[0] || {};
  const txt = ((cand0.content || {}).parts || []).map(p => p.text || "").join("");
  const gm = cand0.groundingMetadata || {};
  const chunks = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
  const sources = chunks.filter(c => c && c.web && c.web.uri).slice(0, 4).map(c => ({ title: String(c.web.title || "").slice(0, 120), uri: String(c.web.uri).slice(0, 300) }));
  let out = null;
  try { out = JSON.parse(txt); } catch (e) {
    const m = /\{[\s\S]*\}/.exec(txt || "");
    if (m) { try { out = JSON.parse(m[0]); } catch (e2) { out = null; } }
  }
  if (!out || typeof out.summary !== "string") out = { summary: "", phaseGenres: {}, avoid: [], energy: "" };
  if (!out.phaseGenres || typeof out.phaseGenres !== "object") out.phaseGenres = {};
  if (!Array.isArray(out.avoid)) out.avoid = [];
  out.online = sources.length > 0;
  out.sources = sources;
  return out;
}

/* ===== RICERCA ONLINE DEI BRANI (POST /research con mode:"tracks") =====
   L'app chiede SEMPRE anche i brani veri: quando prepara una scaletta,
   risponde a una richiesta di musica, alimenta Scopri o i suggerimenti,
   il server cerca sul web (grounding di Google Search) brani REALI e
   pubblicati adatti alla richiesta — anche brani che Gaetano NON ha
   nella sua libreria — e risponde con titolo, artista, genere, anno e,
   SOLO se pubblicati online, BPM e tonalita' (mai stimati). Se la
   ricerca web non produce fonti, online:false e niente brani: l'app
   lo dice e usa solo la libreria, senza inventare risultati. Come le
   altre chiamate: modelli di riserva e tempo massimo, mai attese
   infinite. */
async function findTracksGemini(b) {
  const q = String(b.query || "").slice(0, 200);
  const venue = String(b.venue || "").slice(0, 120);
  const genres = Array.isArray(b.genres) ? b.genres.slice(0, 6).join(", ") : "";
  const audience = String(b.audience || "misto").slice(0, 60);
  const count = Math.max(3, Math.min(10, parseInt(b.count, 10) || 8));
  const prompt = [
    "Sei un DJ professionista italiano. Usa la RICERCA WEB per trovare brani REALI e pubblicati, adatti a questa richiesta di un DJ:",
    "Richiesta: " + (q || "brani adatti alla serata"),
    venue ? "Tipo di serata/locale: " + venue : "",
    genres ? "Generi richiesti dal DJ (vincolo da rispettare, non proporre altri generi): " + genres : "",
    "Pubblico: " + audience,
    "Trova fino a " + count + " brani veri, che esistano davvero e si trovino su Spotify: i classici giusti per quel mondo e le novita' del momento, purche' verificati dalla ricerca web.",
    "Poi rispondi SOLO con un oggetto JSON valido, senza altro testo, con questa forma:",
    '{"summary":"1-2 frasi semplici in italiano: cosa hai trovato e perche\' e\' adatto","tracks":[{"t":"titolo esatto del brano","a":"artista esatto","genre":"genere in italiano","year":2024,"bpm":128,"key":"8A","why":"perche\' e\' adatto, in una frase"}]}',
    "Regole ferree: titoli e artisti devono essere brani REALI trovati con la ricerca web, mai inventati e mai doppioni tra loro. year: anno di uscita (numero) o null. bpm e key: SOLO se quei valori sono pubblicati online per quel brano, altrimenti null — non stimare e non indovinare mai. genre: una o due parole in italiano."
  ].filter(Boolean).join("\n");
  let d = null;
  let lastErr = null;
  const chain = modelChain();
  for (let i = 0; i < chain.length && !d; i++) {
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(chain[i]) + ":generateContent";
    try {
      const r = await fetchTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          tools: [{ googleSearch: {} }],
          generationConfig: { temperature: 0.35, maxOutputTokens: 2200 }
        })
      }, i === 0 ? 40000 : 20000);
      if (r.status === 429) { const e = new Error("quota gratuita esaurita"); e.code = 429; throw e; }
      if (!r.ok) { const e = new Error("Gemini ha risposto " + r.status); e.code = 502; throw e; }
      d = await r.json();
      workingModel = chain[i];
    } catch (e) {
      lastErr = e;
    }
  }
  if (!d) throw (lastErr || new Error("la ricerca brani non ha risposto"));
  const cand0 = (d.candidates || [])[0] || {};
  const txt = ((cand0.content || {}).parts || []).map(p => p.text || "").join("");
  const gm = cand0.groundingMetadata || {};
  const chunks = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
  const sources = chunks.filter(c => c && c.web && c.web.uri).slice(0, 4).map(c => ({ title: String(c.web.title || "").slice(0, 120), uri: String(c.web.uri).slice(0, 300) }));
  let out = null;
  try { out = JSON.parse(txt); } catch (e) {
    const m = /\{[\s\S]*\}/.exec(txt || "");
    if (m) { try { out = JSON.parse(m[0]); } catch (e2) { out = null; } }
  }
  const tracks = [];
  if (out && Array.isArray(out.tracks)) {
    const seen = new Set();
    out.tracks.forEach(x => {
      if (!x || !x.t) return;
      const t = String(x.t).slice(0, 120), a = String(x.a || "").slice(0, 120);
      const k = (t + "|" + a).toLowerCase();
      if (seen.has(k)) return; seen.add(k);
      const yr = parseInt(x.year, 10);
      const bp = parseInt(x.bpm, 10);
      tracks.push({ t: t, a: a, genre: String(x.genre || "").slice(0, 60), year: (yr >= 1930 && yr <= 2027) ? yr : null, bpm: (bp >= 60 && bp <= 220) ? bp : null, key: x.key ? String(x.key).slice(0, 8) : null, why: String(x.why || "").slice(0, 200) });
    });
  }
  const online = sources.length > 0 && tracks.length > 0;
  return { online: online, summary: online ? String((out && out.summary) || "").slice(0, 400) : "", tracks: online ? tracks.slice(0, 10) : [], sources: sources };
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { send(res, 204, {}); return; }
  const path = (req.url || "").split("?")[0];

  if (req.method === "GET" && path === "/health") {
    send(res, 200, { ok: true, ai: !!KEY, provider: PROVIDER, model: workingModel, groqFallback: !!GROQ_KEY });
    return;
  }

  if (req.method === "POST" && path === "/chat") {
    if (!KEY) { send(res, 503, { error: "Sul server manca la chiave Gemini gratuita (variabile GEMINI_API_KEY). L'app usa la modalita' locale." }); return; }
    let b;
    try { b = await readBody(req); } catch (e) { send(res, 400, { error: "richiesta non valida" }); return; }
    const msg = String(b.message || "").slice(0, 1000);
    if (!msg) { send(res, 400, { error: "messaggio vuoto" }); return; }
    const cand = Array.isArray(b.candidates) ? b.candidates.slice(0, 25) : [];
    const pls = Array.isArray(b.playlists) ? b.playlists.slice(0, 160) : [];
    let userText = "FRASE DI GAETANO: " + msg;
    if (b.current && b.current.t) userText += "\nIN LIVE STA SUONANDO: " + b.current.t + " — " + (b.current.a || "");
    userText += "\nCANDIDATI (i suoi brani veri, trovati sul telefono per questa frase):\n" +
      (cand.length ? cand.map(c => "- " + c.t + " — " + (c.a || "") + " | " + (c.bpm || "?") + " BPM, chiave " + (c.key || "?") + ", energia " + (c.e || "?") + "/5, real:" + (c.real ? "true" : "false") + ", genere " + (c.genre || "non classificato") + " | da: " + (c.from || "")).join("\n") : "(nessun candidato trovato sul telefono)");
    userText += "\nLE SUE PLAYLIST: " + (pls.length ? pls.join(", ") : "(non inviate)");
    try {
      let raw;
      try {
        raw = PROVIDER === "groq" ? await callGroq(userText) : await callGemini(userText);
      } catch (e1) {
        /* Riserva automatica: se Gemini non risponde (quota gratuita
           finita o errore) e sul server c'e' la chiave gratuita di
           Groq, l'assistente passa da solo a Groq e continua a
           rispondere con le stesse istruzioni di Taver. */
        if (PROVIDER !== "groq" && GROQ_KEY) { raw = await callGroq(userText); }
        else throw e1;
      }
      let out = null;
      try { out = JSON.parse(raw); } catch (e) {
        const m = /\{[\s\S]*\}/.exec(raw || "");
        if (m) { try { out = JSON.parse(m[0]); } catch (e2) { out = null; } }
      }
      if (!out || typeof out.reply !== "string") out = { reply: String(raw || "").slice(0, 1200) || "Non ho capito la risposta del servizio AI.", action: "none", tracks: [] };
      if (["none", "search", "setlist", "next"].indexOf(out.action) < 0) out.action = "none";
      if (!Array.isArray(out.tracks)) out.tracks = [];
      out.tracks = out.tracks.filter(t => t && t.t).slice(0, 5);
      out.via = "server";
      send(res, 200, out);
    } catch (e) {
      if (e.code === 429) { send(res, 429, { error: "Limite del piano gratuito raggiunto per oggi. L'app torna alla modalita' locale." }); return; }
      send(res, 502, { error: "Il servizio AI gratuito non ha risposto (" + e.message + "). L'app usa la modalita' locale." });
    }
    return;
  }

  if (req.method === "POST" && path === "/research") {
    if (!KEY) { send(res, 503, { error: "Sul server manca la chiave Gemini gratuita (variabile GEMINI_API_KEY). L'app usa i profili dei locali gia presenti." }); return; }
    if (PROVIDER !== "gemini") { send(res, 200, { online: false, summary: "", phaseGenres: {}, avoid: [], tracks: [], sources: [], note: "Il provider configurato non offre la ricerca web: l'app usa i profili dei locali gia presenti." }); return; }
    let b;
    try { b = await readBody(req); } catch (e) { send(res, 400, { error: "richiesta non valida" }); return; }
    try {
      const out = await researchGemini(b || {});
      out.via = "server";
      send(res, 200, out);
    } catch (e) {
      if (e.code === 429) { send(res, 429, { error: "Limite del piano gratuito raggiunto per ora. L'app usa i profili dei locali gia presenti." }); return; }
      send(res, 502, { error: "La ricerca online non ha risposto (" + e.message + "). L'app usa i profili dei locali gia presenti." });
    }
    return;
  }

  send(res, 404, { error: "rotta non trovata" });
});

server.listen(PORT, () => {
  console.log("Assistente DJ: server acceso sulla porta " + PORT + " · servizio AI: " + PROVIDER + " · modello: " + MODEL + (KEY ? "" : " · ATTENZIONE: manca GEMINI_API_KEY, /chat non puo' rispondere"));
});
