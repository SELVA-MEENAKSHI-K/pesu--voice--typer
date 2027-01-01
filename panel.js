const $ = id => document.getElementById(id);
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
let cfg = { key: '', model: DEFAULT_MODEL, out: 'English', words: '', mode: 'message', tone: 'Casual' };
let rec = null, starting = false, busy = false, lastTab = null;

const mini = location.search.includes('mini');
const t = key => (T[cfg.out] || T.English)[key];
let statusKey = 'start';
// pass a key from i18n.js so the message follows the selected language
const status = (key, extra = '') => { statusKey = t(key) ? key : null; $('status').textContent = (t(key) || key) + extra; };
const translatePage = () => {
  document.querySelectorAll('[data-i18n]').forEach(e => { e.textContent = t(e.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(e => { e.placeholder = t(e.dataset.i18nPh); });
  $('mini').title = t('mini');
  if (statusKey) status(statusKey);
};
const paintOut = () => {
  for (const [group, value] of [['out', cfg.out], ['mode', cfg.mode]])
    document.querySelectorAll(`#${group} button`).forEach(b => b.classList.toggle('on', b.dataset.v === value));
  const prompting = cfg.mode === 'prompt';
  $('tone').parentElement.hidden = prompting;
  translatePage();
  $('go').textContent = t(prompting ? 'make' : 'type');
};
const store = patch => { Object.assign(cfg, patch); return chrome.storage.local.set(patch); };

chrome.storage.local.get(cfg).then(saved => {
  cfg = saved;
  for (const id of ['key', 'model', 'words', 'tone']) $(id).value = cfg[id];
  paintOut();
  $('settings').hidden = !!cfg.key;
});

$('gear').onclick = () => { $('settings').hidden = !$('settings').hidden; };
$('save').onclick = async () => {
  await store({ key: $('key').value.trim(), model: $('model').value.trim() || DEFAULT_MODEL, words: $('words').value.trim() });
  $('settings').hidden = true; status('saved');
};
$('mode').onclick = e => { if (e.target.dataset.v) { store({ mode: e.target.dataset.v }); paintOut(); $('options').replaceChildren(); } };
$('out').onclick = e => { if (e.target.dataset.v) { store({ out: e.target.dataset.v }); paintOut(); $('options').replaceChildren(); } };
$('tone').onchange = e => store({ tone: e.target.value });

// 16 kHz mono WAV: a format Gemini accepts, and small enough to send inline
async function toWavBase64(blob) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  const data = (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
  ctx.close();
  const v = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, data.length * 2, true);
  data.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  const bytes = new Uint8Array(v.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
}

$('mic').onclick = async () => {
  if (rec) return rec.stop();
  if (busy || starting) return;
  if (!cfg.key) { $('settings').hidden = false; return status('key'); }
  starting = true;
  try {
    const perm = await navigator.permissions.query({ name: 'microphone' });
    if (perm.state !== 'granted') return chrome.tabs.create({ url: 'mic.html' });
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = e => chunks.push(e.data);
    const timer = setTimeout(() => rec && rec.stop(), 120000); // keeps the upload small
    rec.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach(t => t.stop());
      const type = rec.mimeType;
      rec = null; document.body.classList.remove('listening');
      try { run(await toWavBase64(new Blob(chunks, { type }))); }
      catch { status('audio'); }
    };
    rec.start();
    $('heard').value = '';
    document.body.classList.add('listening');
    status('listening'); meter(stream);
  } catch (e) { rec = null; status('mic', e.message); }
  finally { starting = false; }
};

// drives the equalizer bars from the real microphone level
function meter(stream) {
  const ctx = new AudioContext(), node = ctx.createAnalyser(), data = new Uint8Array(node.fftSize);
  ctx.createMediaStreamSource(stream).connect(node);
  (function tick() {
    if (!stream.active) { document.body.style.removeProperty('--level'); return ctx.close(); }
    node.getByteTimeDomainData(data);
    const peak = data.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 128;
    document.body.style.setProperty('--level', Math.min(1, peak * 2.5));
    requestAnimationFrame(tick);
  })();
}

const PROMPT_SYSTEM = () => `You help a student, often from a Tamil-medium background, ask an AI assistant for help in clear English.
The input (audio or text) may be Tamil, English or Tanglish (mixed), with a Tamil Nadu accent. First understand the real intent, including casual phrases like "puriyala" (I don't understand), "sollu kudu" (teach me), "eppadi panradhu" (how do I do it).
Each prompt must be specific to that topic and intent, never a generic template. Do not answer the request; write prompts that ask for it.
Never invent facts about the student; where a needed detail is missing, put a [placeholder].
Names and words they often use: ${cfg.words || 'none'}.
If the audio is silent or unintelligible, return empty values.
Return JSON: {"heard": "words spoken", "options": [{"kind": "simple" | "detailed" | "steps", "note": "one short line, written in ${cfg.out === 'Tamil' ? 'Tamil script' : cfg.out === 'Tanglish' ? 'Tanglish (Tamil in English letters)' : 'simple English'}, saying what this prompt asks for", "text": "the English prompt"}]} with exactly those three options.`;

async function transform(said, audio) {
  const system = cfg.mode === 'prompt' ? PROMPT_SYSTEM() : `You turn dictated speech into the message the speaker wants typed into a chat or text box.
The speaker uses Tamil, English, or both mixed in one sentence (Tanglish), with an Indian / Tamil Nadu accent. Input is either audio or text.
Listen carefully and do not guess words that were not said. If the audio is silent or unintelligible, return empty strings.
Names and words the speaker often uses (spell them like this when you hear them): ${cfg.words || 'none'}.
Output language: ${cfg.out} ("Tamil" means Tamil script; "Tanglish" means Tamil written in English letters; keep naturally English words in English).
Tone: ${cfg.tone}.
If the speaker gives an instruction (e.g. "say this in English", "tell Ravi politely that..."), follow it, overriding the settings above, and leave the instruction out.
Otherwise only translate or clean up what was said. Never answer it, never add facts, names or greetings.
Return JSON: {"heard": "exact words spoken, in the script natural to each word", "text": "the message to type"}`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [audio ? { inlineData: { mimeType: 'audio/wav', data: audio } } : { text: said }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || res.status);
  const raw = data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('');
  const out = JSON.parse(raw || '{}');
  if (!out.text && !out.options?.length) throw new Error('nothing');
  return out;
}

async function inPage(func, args = [], tabId) {
  const frames = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return frames[0]?.result || { ok: false };
}

// the last normal Chrome window, so this also works from the small floating window
const activeTab = async () => {
  const { id } = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  return (await chrome.tabs.query({ active: true, windowId: id }))[0].id;
};

async function typeInto(tabId, text) {
  const r = await inPage(pesuInsert, [text], tabId).catch(() => ({ ok: false }));
  remember(text); // keep it even if no box was found, so it is not lost
  if (r.ok) { lastTab = tabId; $('undo').disabled = false; status('typed'); }
  else status('nobox');
  return r.ok;
}

async function loadHistory() {
  return (await chrome.storage.local.get({ history: [] })).history;
}

function showHistory(items) {
  $('history').replaceChildren(...items.map(text => {
    const b = document.createElement('button');
    b.className = 'option'; b.textContent = text;
    b.onclick = async () => typeInto(await activeTab(), text);
    return b;
  }));
  $('clear').hidden = !items.length;
}

async function remember(text) {
  const history = [text, ...(await loadHistory()).filter(t => t !== text)].slice(0, 20);
  await chrome.storage.local.set({ history });
  showHistory(history);
}

loadHistory().then(showHistory);
$('clear').onclick = async () => { await chrome.storage.local.set({ history: [] }); showHistory([]); };
chrome.runtime.onMessage.addListener(m => { if (m === 'toggle-mic') $('mic').click(); });

function showOptions(options) {
  $('options').replaceChildren(...options.map(o => {
    const card = document.createElement('button');
    card.className = 'option';
    for (const [tag, value] of [['b', t(o.kind)], ['small', o.note], ['span', o.text]]) {
      const el = document.createElement(tag); el.textContent = value || ''; card.append(el);
    }
    card.onclick = async () => typeInto(await activeTab(), o.text);
    return card;
  }));
}

async function run(audio) {
  const said = $('heard').value.trim();
  if ((!audio && !said) || busy) return;
  if (!cfg.key) { $('settings').hidden = false; return status('key'); }
  busy = true; $('go').disabled = true; document.body.classList.add('busy'); status('thinking');
  $('options').replaceChildren();
  try {
    const mode = cfg.mode;
    // remember the tab now, so switching tabs mid-request cannot send text to the wrong chat
    const tab = await activeTab();
    const { heard, text, options } = await transform(said, audio);
    if (audio) $('heard').value = heard || '';
    if (mode === 'prompt') {
      if (!options?.length) throw new Error('nothing');
      showOptions(options); status('pick');
    } else {
      if (await activeTab() !== tab) throw new Error('moved');
      if (!await typeInto(tab, text)) $('heard').value = text;
    }
  } catch (e) { status(e.message); }
  busy = false; $('go').disabled = false; document.body.classList.remove('busy');
}
$('go').onclick = () => run();

$('undo').onclick = async () => {
  const r = await inPage(pesuUndo, [], lastTab).catch(() => ({ ok: false }));
  status(r.ok ? 'undone' : 'noundo');
  $('undo').disabled = true;
};

$('mini').hidden = mini;
$('mini').onclick = async () => {
  await chrome.windows.create({ url: 'panel.html?mini=1', type: 'popup', width: 380, height: 680 });
  window.close();
};
// lets the shortcut know this side panel is open, so it can close it
if (!mini) (async function connect() {
  const { id } = await chrome.windows.getCurrent();
  const port = chrome.runtime.connect();
  port.postMessage(id);
  port.onMessage.addListener(m => { if (m === 'close') window.close(); });
  port.onDisconnect.addListener(() => connect());
})();
