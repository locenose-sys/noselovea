const episodes = window.__EPS;
const $ = s => document.querySelector(s);
const grid = $("#episodeGrid");

/* ---------- state ---------- */
const RATES = [0.85, 1, 1.15, 1.25, 1.5, 1.75, 2];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
};
let currentId = null, filter = "all", topic = "all";
let group = store.get("hp_group", "A"); if (group !== "B" && group !== "C") group = "A";
const inGroup = e => group === "C" ? e.id >= 128 : group === "B" ? (e.id >= 78 && e.id < 128) : e.id < 78;
const GROUPS = {
  A: { mark: "H<span>·</span>P", name: "History–Polity", eyebrow: "18 NCERT BOOKS · CLASS 6–12", h1: "History is better<br><em>when stories connect.</em>", p: "Your documentary-style learning episodes, with read-aloud playback and a place to keep your own audiobook files.", n: "18", l: "NCERT BOOKS", book: "H·P", theme: "#17231f" },
  B: { mark: "E<span>·</span>S", name: "Environment–Sci-Tech", eyebrow: "63 SOURCES · ENVIRONMENT & SCI-TECH", h1: "Nature is better<br><em>when sciences connect.</em>", p: "Environment and Science & Tech episodes that join the Geography side with the Science side, with read-aloud playback.", n: "63", l: "SOURCES", book: "E·S", theme: "#10303a" },
  C: { mark: "G<span>·</span>E", name: "Geography–Economy", eyebrow: "16 NCERT BOOKS · GEOGRAPHY & ECONOMY", h1: "Land is better<br><em>when economies connect.</em>", p: "Geography and Economy episodes on the 50 topics that sit between the two subjects, with read-aloud playback.", n: "16", l: "NCERT BOOKS", book: "G·E", theme: "#0f3a33" }
};
function applyGroupUI() {
  const g = GROUPS[group];
  document.documentElement.setAttribute("data-group", group);
  document.querySelectorAll("[data-group]").forEach(b => { if (b.classList.contains("grp-btn")) b.classList.toggle("active", b.dataset.group === group); });
  document.querySelectorAll(".chip[data-grp]").forEach(c => c.hidden = c.dataset.grp !== group);
  topic = "all"; document.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c.dataset.topic === "all"));
  $("#brandMark").innerHTML = g.mark; $("#brandName").textContent = g.name; $("#heroEyebrow").textContent = g.eyebrow;
  $("#heroH1").innerHTML = g.h1; $("#heroP").textContent = g.p; $("#stat2n").textContent = g.n; $("#stat2l").textContent = g.l; $("#heroBook").textContent = g.book;
  $("#heroCount").textContent = episodes.filter(inGroup).length; $("#allCount").textContent = episodes.filter(inGroup).length;
  const m = document.querySelector('meta[name="theme-color"]'); if (m && !document.documentElement.getAttribute("data-theme")) m.setAttribute("content", g.theme);
}
let currentRate = Number(store.get("hp_rate", 1)); if (!RATES.includes(currentRate)) currentRate = 1;
let favourites = new Set(JSON.parse(store.get("hp_favourites", "[]")));
let lastPlayed = Number(store.get("hp_last", 0));
let audioDb = null, audioIds = new Set();
let mode = null, playing = false;            // mode: "file" | "voice"
let chunks = [], chunkIdx = 0, voiceToken = 0, currentUtterance = null;
const media = new Audio(); media.preload = "metadata";
let mediaUrl = null, lastSave = 0;

const pad = n => String(n).padStart(2, "0");
const fmt = s => { if (!isFinite(s)) return "00:00"; s = Math.floor(s); return pad(Math.floor(s / 60)) + ":" + pad(s % 60); };
const getPos = id => Number(store.get("hp_pos_" + id, 0));
const setPos = (id, v) => store.set("hp_pos_" + id, v);
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/* ---------- IndexedDB (uploaded audio) ---------- */
function openDB() { return new Promise((resolve, reject) => { const req = indexedDB.open("HistoryPolityAtlasAudio", 1); req.onupgradeneeded = () => req.result.createObjectStore("audio"); req.onsuccess = () => { audioDb = req.result; resolve(); }; req.onerror = () => reject(req.error); }); }
function dbGet(key) { return new Promise((resolve, reject) => { if (!audioDb) return resolve(undefined); const r = audioDb.transaction("audio").objectStore("audio").get(String(key)); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
function dbPut(key, val) { return new Promise((resolve, reject) => { const t = audioDb.transaction("audio", "readwrite"); t.objectStore("audio").put(val, String(key)); t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); }); }
function dbDelete(key) { return new Promise((resolve, reject) => { const t = audioDb.transaction("audio", "readwrite"); t.objectStore("audio").delete(String(key)); t.oncomplete = resolve; t.onerror = () => reject(t.error); }); }
function dbKeys() { return new Promise(resolve => { if (!audioDb) return resolve([]); const r = audioDb.transaction("audio").objectStore("audio").getAllKeys(); r.onsuccess = () => resolve(r.result.map(Number)); r.onerror = () => resolve([]); }); }

async function updateStorageStatus() {
  const el = $("#storageStatus");
  if (!audioDb) { el.textContent = "Audio storage unavailable"; return; }
  let txt = "Local audio storage ready";
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      if (quota) txt += ` · ${(usage / 1048576).toFixed(0)} MB used`;
    }
    if (navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()) txt += " · protected";
  } catch (e) {}
  el.textContent = txt;
}

/* ---------- rendering ---------- */
function render() {
  const q = $("#searchInput").value.toLowerCase();
  const list = episodes.filter(e => inGroup(e) && (filter === "all" || (filter === "saved" && favourites.has(e.id)) || (filter === "unplayed" && lastPlayed !== e.id)) && (topic === "all" || e.topic.includes(topic)) && (e._q || (e._q = `${e.title} ${e.desc} ${e.story}`.toLowerCase())).includes(q));
  grid.innerHTML = list.map(e => `<article class="episode-card${e.id === currentId && playing ? " now-playing" : ""}" data-id="${e.id}" tabindex="0" role="button" aria-label="Open episode ${e.id}: ${esc(e.title)}"><div class="card-top"><div class="episode-cover">${pad(e.id)}</div><button class="card-fav ${favourites.has(e.id) ? "saved" : ""}" data-fav="${e.id}" title="Favourite" aria-label="Toggle favourite">${favourites.has(e.id) ? "♥" : "♡"}</button></div><div class="card-topic">${e.tag}${audioIds.has(e.id) ? ' <span class="audio-badge">♫ AUDIO</span>' : ""}</div><h3>${esc(e.title)}</h3><p>${esc(e.desc)}</p><div class="card-bottom"><span>${e.id === currentId && playing ? "NOW PLAYING" : "EPISODE " + pad(e.id)}</span><strong>OPEN STORY ↗</strong></div></article>`).join("");
  $("#emptyState").hidden = !!list.length;
  $("#allCount").textContent = episodes.filter(inGroup).length;
  $("#listTitle").textContent = filter === "saved" ? "Favourites" : filter === "unplayed" ? "Not played" : "All episodes";
  grid.querySelectorAll(".episode-card").forEach(c => {
    const open = () => openEpisode(Number(c.dataset.id));
    c.addEventListener("click", open);
    c.addEventListener("keydown", ev => { if (ev.target === c && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); open(); } });
  });
  grid.querySelectorAll("[data-fav]").forEach(b => b.addEventListener("click", ev => { ev.stopPropagation(); toggleFav(Number(b.dataset.fav)); render(); }));
  renderContinue();
}
function renderContinue() {
  const e = episodes.find(x => x.id === lastPlayed && inGroup(x)) || episodes.find(inGroup);
  $("#continueCard").innerHTML = `<div class="continue-cover">${pad(e.id)}</div><div class="continue-info"><strong>${esc(e.title)}</strong><p>${esc(e.desc)}</p><small>LAST SELECTED EPISODE</small></div><button class="round-play" id="continuePlay" aria-label="Play">▶</button>`;
  $("#continuePlay").onclick = () => { openEpisode(e.id); startEpisode(e.id); };
}
function toggleFav(id) { favourites.has(id) ? favourites.delete(id) : favourites.add(id); store.set("hp_favourites", JSON.stringify([...favourites])); }

/* ---------- modal ---------- */
function openEpisode(id) {
  const e = episodes.find(x => x.id === id); if (!e) return;
  modalId = id;
  $("#modalCover").textContent = pad(id); $("#modalTitle").textContent = e.title; $("#modalDescription").textContent = e.desc;
  $("#modalEyebrow").textContent = `EPISODE ${pad(id)} · ${e.tag}`; $("#storyText").textContent = e.story;
  $("#wordCount").textContent = `${e.story.trim().split(/\s+/).length} WORDS`;
  $("#favBtn").textContent = favourites.has(id) ? "♥ Saved favourite" : "♡ Save favourite";
  $("#episodeModal").hidden = false; document.body.classList.add("modal-open");
  showTab("story"); refreshAudioInfo(id);
  $("#modalPlay").onclick = () => startEpisode(id);
  $("#favBtn").onclick = () => { toggleFav(id); $("#favBtn").textContent = favourites.has(id) ? "♥ Saved favourite" : "♡ Save favourite"; render(); };
  $("#closeModal").focus();
}
let modalId = null;
function closeModal() { $("#episodeModal").hidden = true; document.body.classList.remove("modal-open"); }
function showTab(name) { document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name)); $("#storyPanel").hidden = name !== "story"; $("#audioPanel").hidden = name !== "audio"; }
async function refreshAudioInfo(id) {
  const blob = await dbGet(id).catch(() => null);
  const info = $("#audioInfo"), remove = $("#removeAudio");
  if (blob) { info.textContent = `Saved audiobook: ${blob.name || "audio file"} · ${(blob.size / 1048576).toFixed(1)} MB — press “Listen to episode” to play it in the player.`; remove.hidden = false; audioIds.add(id); }
  else { info.textContent = "No uploaded audiobook for this episode yet. Listening will use the browser's read-aloud voice."; remove.hidden = true; audioIds.delete(id); }
}

/* ---------- player ---------- */
function setPlayer(e) {
  $("#playerTitle").textContent = e.title;
  $("#playerSub").textContent = `EPISODE ${pad(e.id)} · ${mode === "file" ? (usingBuiltin ? "Audiobook" : "Your audiobook file") : "Read aloud"}`;
  $("#playerCover").textContent = pad(e.id);
  if ("mediaSession" in navigator && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: e.title, artist: "History–Polity Atlas", album: "NCERT Audio Library", artwork: [{ src: "icon-512.png", sizes: "512x512", type: "image/png" }] });
}
function setPlaying(v) {
  playing = v;
  $("#playBtn").textContent = v ? "Ⅱ" : "▶";
  $("#playBtn").setAttribute("aria-label", v ? "Pause" : "Play");
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = v ? "playing" : "paused";
  document.querySelectorAll(".episode-card").forEach(c => c.classList.toggle("now-playing", v && Number(c.dataset.id) === currentId));
}
function updateProgressUI() {
  const bar = $("#progress");
  if (mode === "file") {
    const d = media.duration || 0; bar.max = d || 100; bar.step = "any"; bar.value = media.currentTime;
    $("#elapsed").textContent = fmt(media.currentTime); $("#duration").textContent = fmt(d);
  } else if (mode === "voice") {
    bar.max = Math.max(chunks.length, 1); bar.step = 1; bar.value = chunkIdx;
    $("#elapsed").textContent = `${Math.min(chunkIdx + 1, chunks.length)}/${chunks.length}`; $("#duration").textContent = "READ ALOUD";
  } else { bar.value = 0; $("#elapsed").textContent = "00:00"; $("#duration").textContent = "—"; }
}

function chunkText(text) {
  const parts = text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [text];
  const out = []; let buf = "";
  for (const p of parts) {
    if (!p.trim() || !/[A-Za-z0-9\u0900-\u097F\u0980-\u09FF]/.test(p)) continue;
    if ((buf + p).length > 220 && buf) { out.push(buf.trim()); buf = ""; }
    buf += p;
    if (buf.length > 220) { out.push(buf.trim()); buf = ""; }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function hardStop() {
  voiceToken++; aiStop();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  media.pause();
}

let usingBuiltin = false;
const BUILTIN_AUDIO = false;   // set true only if you ship audio/epNN.mp3 next to the app
const builtinSrc = id => (window.EMBEDDED_AUDIO && window.EMBEDDED_AUDIO[id]) || `audio/ep${pad(id)}.mp3`;
function startVoice(e, id, opts) {
  if (!aiOn && !("speechSynthesis" in window)) { alert("Read-aloud is not supported by this browser. Upload an audiobook file in the Audiobook tab instead."); return; }
  mode = "voice"; usingBuiltin = false; chunks = chunkText(e.story);
  const saved = opts.fromStart ? 0 : getPos(id);
  chunkIdx = saved > 0 && saved < chunks.length ? saved : 0;
  setPlayer(e); speakFrom(chunkIdx);
}
async function startEpisode(id, opts = {}) {
  const e = episodes.find(x => x.id === id); if (!e) return;
  hardStop();
  currentId = id; lastPlayed = id; store.set("hp_last", id);
  const blob = await dbGet(id).catch(() => null);   // your own uploaded file wins; otherwise the built-in audiobook
  if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
  if (!blob && !BUILTIN_AUDIO) { startVoice(e, id, opts); render(); updateProgressUI(); return; }
  mode = "file"; usingBuiltin = !blob;
  if (blob) { mediaUrl = URL.createObjectURL(blob); media.src = mediaUrl; } else media.src = builtinSrc(id);
  media.playbackRate = currentRate;
  const saved = opts.fromStart ? 0 : getPos(id);
  media.onloadedmetadata = () => { if (saved > 1 && saved < media.duration - 5) media.currentTime = saved; updateProgressUI(); };
  setPlayer(e);
  try { await media.play(); } catch (err) { if (mode === "file" && !usingBuiltin) setPlaying(false); }
  render(); updateProgressUI();
}


/* ---------- AI voice (Kokoro, runs in the browser) ---------- */
let aiOn = store.get("hp_ai", "0") === "1", aiTts = null, aiLoading = null, aiFailed = false, aiCtx = null, aiSrc = null;
const AI_VOICE = "bm_george";   // British male; set to af_heart, am_michael etc. for others
const aiCache = new Map();
function aiLabel(t) { const b = $("#aiBtn"); if (b) b.textContent = t || (aiOn && !aiFailed ? "AI voice: on" : "AI voice: off"); }
async function aiLoad() {
  if (aiTts) return aiTts;
  if (aiLoading) return aiLoading;
  aiLoading = (async () => {
    aiLabel("AI voice: loading…");
    const { KokoroTTS } = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.0/dist/kokoro.web.js");
    const dev = navigator.gpu ? "webgpu" : "wasm";
    try { aiTts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: dev === "webgpu" ? "fp32" : "q8", device: dev }); }
    catch (e) { if (dev === "webgpu") aiTts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "wasm" }); else throw e; }
    aiLabel(); return aiTts;
  })();
  try { return await aiLoading; } catch (e) { aiLoading = null; aiFailed = true; aiLabel("AI voice: unavailable"); console.warn("AI voice failed", e); return null; }
}
let aiChain = Promise.resolve();
const aiInflight = new Map();
function aiSynth(text) {
  if (aiCache.has(text)) return Promise.resolve(aiCache.get(text));
  if (aiInflight.has(text)) return aiInflight.get(text);
  // one sentence at a time: the model session cannot run two at once
  const p = aiChain = aiChain.catch(() => {}).then(async () => {
    if (aiCache.has(text)) return aiCache.get(text);
    const out = await aiTts.generate(text, { voice: AI_VOICE });
    const rec = { data: out.audio, sr: out.sampling_rate };
    aiCache.set(text, rec); if (aiCache.size > 8) aiCache.delete(aiCache.keys().next().value);
    return rec;
  });
  aiInflight.set(text, p); p.finally(() => aiInflight.delete(text)).catch(() => {});
  return p;
}
function aiStop() { if (aiSrc) { try { aiSrc.onended = null; aiSrc.stop(); } catch (e) {} aiSrc = null; } }
async function aiSpeak(i, token) {
  try {
    const tts = await aiLoad();
    if (token !== voiceToken) return;
    if (!tts) { aiOn = false; speakBrowser(i, token); return; }
    $("#playerSub").textContent = `EPISODE ${pad(currentId)} · AI voice`;
    const rec = await aiSynth(chunks[i]);
    if (token !== voiceToken) return;
    if (i + 1 < chunks.length) aiSynth(chunks[i + 1]).catch(() => {});   // prepare the next sentence while this one plays
    aiCtx = aiCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (aiCtx.state === "suspended") await aiCtx.resume();
    const buf = aiCtx.createBuffer(1, rec.data.length, rec.sr); buf.copyToChannel(rec.data, 0);
    aiStop(); const s = aiCtx.createBufferSource(); s.buffer = buf; s.playbackRate.value = currentRate; s.connect(aiCtx.destination);
    s.onended = () => { if (token === voiceToken) speakFrom(i + 1); };
    aiSrc = s; s.start(); setPlaying(true); updateProgressUI();
  } catch (e) { console.warn("AI voice error", e); if (token === voiceToken) { aiOn = false; aiFailed = true; aiLabel("AI voice: unavailable"); speakBrowser(i, token); } }
}

function speakFrom(i) {
  const token = ++voiceToken;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  aiStop();
  if (i >= chunks.length) { episodeEnded(); return; }
  chunkIdx = i; setPos(currentId, i);
  if (aiOn && !aiFailed) { setPlaying(true); updateProgressUI(); aiSpeak(i, token); return; }
  speakBrowser(i, token);
}
function speakBrowser(i, token) {
  if (!("speechSynthesis" in window)) return;
  setTimeout(() => {
    if (token !== voiceToken) return;
    const u = new SpeechSynthesisUtterance(chunks[i]);
    u.rate = currentRate;
    u.onend = () => { if (token === voiceToken) speakFrom(i + 1); };
    u.onerror = ev => { if (token !== voiceToken) return; if (ev.error === "canceled" || ev.error === "interrupted") return; setPlaying(false); $("#playerSub").textContent = "No read-aloud voice works on this device (" + ev.error + "). Install a text-to-speech voice or upload an audio file."; };
    currentUtterance = u;           // keep a reference so it is not garbage-collected mid-speech
    speechSynthesis.speak(u);
    setPlaying(true); updateProgressUI();
  }, 60);
}

function episodeEnded() {
  setPos(currentId, 0); setPlaying(false); updateProgressUI(); render();
  const idx = episodes.findIndex(e => e.id === currentId);
  if (idx >= 0 && idx < episodes.length - 1) startEpisode(episodes[idx + 1].id, { fromStart: true });
}

function pausePlayback() {
  if (mode === "file") media.pause();
  else if (mode === "voice") { voiceToken++; aiStop(); if ("speechSynthesis" in window) speechSynthesis.cancel(); setPlaying(false); }  // works on Android too, where pause() is unreliable
}
function resumePlayback() {
  if (mode === "file") media.play().catch(() => setPlaying(false));
  else if (mode === "voice") speakFrom(chunkIdx);
}
function togglePlay() {
  if (!currentId) { startEpisode(lastPlayed || episodes[0].id); return; }
  playing ? pausePlayback() : resumePlayback();
}
function stopPlayback() {
  hardStop(); setPlaying(false);
  if (mode === "file") media.currentTime = 0; else chunkIdx = 0;
  if (currentId) setPos(currentId, 0);
  updateProgressUI();
}
function stepEpisode(delta) {
  const cur = episodes.findIndex(e => e.id === currentId);
  const n = (cur + delta + episodes.length) % episodes.length;
  startEpisode(episodes[n].id, { fromStart: true });
}
function skip(seconds) { if (mode === "file") media.currentTime = Math.max(0, Math.min(media.duration || 0, media.currentTime + seconds)); else if (mode === "voice") speakFrom(Math.max(0, chunkIdx + (seconds > 0 ? 1 : -1))); }

media.addEventListener("play", () => setPlaying(true));
media.addEventListener("pause", () => { if (mode === "file") setPlaying(false); });
media.addEventListener("ended", () => { if (mode === "file") episodeEnded(); });
media.addEventListener("timeupdate", () => {
  if (mode !== "file") return;
  updateProgressUI();
  const now = Date.now(); if (now - lastSave > 2000 && currentId) { lastSave = now; setPos(currentId, media.currentTime); }
});
media.addEventListener("error", () => {
  if (mode !== "file") return;
  if (usingBuiltin) { const e = episodes.find(x => x.id === currentId); if (e) { startVoice(e, currentId, { fromStart: true }); $("#playerSub").textContent = "Audiobook file missing — using read-aloud voice"; } return; }
  setPlaying(false); $("#playerSub").textContent = "Could not play this file — try re-uploading";
});


$("#progress").addEventListener("input", () => {
  const v = Number($("#progress").value);
  if (mode === "file") media.currentTime = v;
  else if (mode === "voice") $("#elapsed").textContent = `${Math.min(v + 1, chunks.length)}/${chunks.length}`;
});
$("#progress").addEventListener("change", () => { if (mode === "voice") { const v = Number($("#progress").value); playing ? speakFrom(v) : (chunkIdx = v, setPos(currentId, v), updateProgressUI()); } });

$("#playBtn").onclick = togglePlay; $("#stopBtn").onclick = stopPlayback;
$("#prevBtn").onclick = () => stepEpisode(-1); $("#nextBtn").onclick = () => stepEpisode(1);

aiLabel();
$("#aiBtn").onclick = () => {
  aiOn = !aiOn; if (aiOn) aiFailed = false; store.set("hp_ai", aiOn ? "1" : "0"); aiLabel();
  if (aiOn) aiLoad();
  if (mode === "voice" && playing) { const i = chunkIdx; hardStop(); speakFrom(i); }
};
$("#speedBtn").textContent = currentRate + "×";
$("#speedBtn").onclick = () => {
  currentRate = RATES[(RATES.indexOf(currentRate) + 1) % RATES.length];
  store.set("hp_rate", currentRate); $("#speedBtn").textContent = currentRate + "×";
  media.playbackRate = currentRate;
  if (mode === "voice" && playing) speakFrom(chunkIdx);
};
$("#queueBtn").onclick = () => openEpisode(currentId || lastPlayed || 1);
$("#playerExpand").onclick = () => openEpisode(currentId || lastPlayed || 1);

if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  const set = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) {} };
  set("play", resumePlayback); set("pause", pausePlayback);
  set("previoustrack", () => stepEpisode(-1)); set("nexttrack", () => stepEpisode(1));
  set("seekbackward", () => skip(-15)); set("seekforward", () => skip(15));
}

/* ---------- controls ---------- */
$("#closeModal").onclick = closeModal;
$("#episodeModal").addEventListener("click", e => { if (e.target === $("#episodeModal")) closeModal(); });
document.querySelectorAll(".tab").forEach(t => t.onclick = () => showTab(t.dataset.tab));
$("#searchInput").oninput = render;
document.querySelectorAll(".nav-item").forEach(b => b.onclick = () => { filter = b.dataset.filter; document.querySelectorAll(".nav-item").forEach(x => x.classList.toggle("active", x === b)); render(); });
document.querySelectorAll(".chip").forEach(b => b.onclick = () => { topic = b.dataset.topic; document.querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x === b)); render(); });
$("#copyStory").onclick = async () => {
  const e = episodes.find(x => x.id === modalId); if (!e) return;
  try { await navigator.clipboard.writeText(e.story); $("#copyStory").textContent = "Copied ✓"; } catch (err) { $("#copyStory").textContent = "Copy failed"; }
  setTimeout(() => $("#copyStory").textContent = "Copy transcript", 1500);
};
$("#audioUpload").onchange = async ev => {
  const file = ev.target.files[0]; if (!file || !modalId) return;
  if (!(file.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac|opus|flac)$/i.test(file.name))) { alert("Please choose an audio file."); ev.target.value = ""; return; }
  try {
    await dbPut(modalId, file);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(updateStorageStatus);
    await refreshAudioInfo(modalId); updateStorageStatus(); render();
  } catch (err) { alert("Could not save this file — the device may be out of storage."); }
  ev.target.value = "";
};
$("#removeAudio").onclick = async () => {
  if (modalId && confirm("Remove the saved audiobook for this episode?")) {
    if (currentId === modalId && mode === "file") { hardStop(); setPlaying(false); mode = null; media.removeAttribute("src"); }
    await dbDelete(modalId); await refreshAudioInfo(modalId); updateStorageStatus(); render(); updateProgressUI();
  }
};
$("#exportBtn").onclick = () => {
  const data = { app: "History–Polity Atlas", version: 1, episodes, favourites: [...favourites] };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "history-polity-atlas-library.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("#importInput").onchange = async ev => {
  const f = ev.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text()); if (!Array.isArray(data.episodes)) throw Error("Invalid file");
    data.episodes.forEach(x => { const i = episodes.findIndex(e => e.id === x.id); if (i >= 0) episodes[i] = { ...episodes[i], ...x }; else episodes.push(x); });
    if (Array.isArray(data.favourites)) { favourites = new Set(data.favourites); store.set("hp_favourites", JSON.stringify([...favourites])); }
    render(); alert("Library imported.");
  } catch (e) { alert("Could not import this library file."); }
  ev.target.value = "";
};
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeModal();
  const tag = document.activeElement.tagName;
  if (e.code === "Space" && !["INPUT", "TEXTAREA", "BUTTON"].includes(tag) && document.activeElement.getAttribute("role") !== "button") { e.preventDefault(); togglePlay(); }
});
window.addEventListener("pagehide", () => { if (currentId && mode === "file") setPos(currentId, media.currentTime); });

/* ---------- bulk audio import: files named "07 - Periyar.mp3" attach to episode 7 ---------- */
$("#bulkAudio").onchange = async ev => {
  const files = [...ev.target.files]; ev.target.value = "";
  if (!files.length) return;
  let ok = 0; const skipped = [];
  for (const f of files) {
    const m = /^\s*(\d{1,3})/.exec(f.name); const id = m ? Number(m[1]) : 0;
    if (!episodes.some(e => e.id === id) || !(f.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac|opus|flac)$/i.test(f.name))) { skipped.push(f.name); continue; }
    $("#storageStatus").textContent = `Saving audio ${ok + 1} of ${files.length}…`;
    try { await dbPut(id, f); audioIds.add(id); ok++; } catch (err) { skipped.push(f.name + " (storage full?)"); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  await updateStorageStatus(); render();
  alert(`Attached ${ok} audio file${ok === 1 ? "" : "s"}.` + (skipped.length ? `\nSkipped ${skipped.length}: ${skipped.slice(0, 6).join(", ")}${skipped.length > 6 ? "…" : ""}\nFile names must start with the episode number, like "07 - Periyar.mp3".` : ""));
};

/* ---------- startup ---------- */
openDB().then(async () => { (await dbKeys()).forEach(k => audioIds.add(k)); await updateStorageStatus(); render(); }).catch(() => { $("#storageStatus").textContent = "Audio storage unavailable"; render(); });
applyGroupUI();
document.querySelectorAll(".grp-btn").forEach(b => b.onclick = () => { group = b.dataset.group; store.set("hp_group", group); filter = "all"; document.querySelectorAll(".nav-item").forEach(x => x.classList.toggle("active", x.dataset.filter === "all")); applyGroupUI(); $("#searchInput").value = ""; render(); window.scrollTo({ top: 0 }); });
updateProgressUI();

/* ---------- offline status (reports the real state) ---------- */
const connectionStatus = $("#connectionStatus");
let swState = "unsupported"; // unsupported | installing | ready | updated
function updateConnectionStatus() {
  const online = navigator.onLine;
  let text, cls = "";
  if (!online) { text = swState === "ready" || swState === "updated" ? "● Offline mode · app cached" : "● Offline · not cached"; cls = "offline"; }
  else if (swState === "ready") text = "● Online · offline-ready";
  else if (swState === "updated") text = "● Updated · reload to apply";
  else if (swState === "installing") text = "● Caching for offline…";
  else { text = "● Online · open via HTTPS to enable offline"; cls = "warn"; }
  connectionStatus.textContent = text;
  connectionStatus.classList.toggle("offline", cls === "offline");
  connectionStatus.classList.toggle("warn", cls === "warn");
}
window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);
updateConnectionStatus();

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  const hadController = !!navigator.serviceWorker.controller;
  swState = "installing"; updateConnectionStatus();
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js")
      .then(() => navigator.serviceWorker.ready)
      .then(() => { swState = "ready"; updateConnectionStatus(); })
      .catch(() => { swState = "unsupported"; updateConnectionStatus(); });
  });
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) { swState = "updated"; updateConnectionStatus(); } });
}

/* ---------- themes + text size ---------- */
(function () {
  const order = ["light", "dark", "eye"], names = { light: "◐ Light", dark: "☾ Dark", eye: "☼ Eye care" };
  const root = document.documentElement;
  const cur = () => root.getAttribute("data-theme") || "light";
  function apply(t) {
    if (t === "light") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
    $("#themeBtn").textContent = names[t];
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", t === "light" ? "#17231f" : t === "dark" ? "#0f1412" : "#15110b");
  }
  apply(cur());
  $("#themeBtn").onclick = () => { const n = order[(order.indexOf(cur()) + 1) % 3]; store.set("hp_theme", n === "light" ? "light" : n); apply(n); };
  let fs = Number(store.get("hp_fs", 14)) || 14;
  const setFs = v => { fs = Math.max(12, Math.min(26, v)); root.style.setProperty("--fs", fs + "px"); store.set("hp_fs", fs); };
  $("#fsDown").onclick = () => setFs(fs - 1); $("#fsUp").onclick = () => setFs(fs + 1);
})();
