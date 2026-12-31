const $ = id => document.getElementById(id);
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
let cfg = { key: '', model: DEFAULT_MODEL, out: 'English', words: '', tone: 'Casual' };
let rec = null, starting = false, busy = false, lastTab = null;

const status = t => { $('status').textContent = t; };
const paintOut = () => document.querySelectorAll('#out button').forEach(b => b.classList.toggle('on', b.dataset.v === cfg.out));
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
  $('settings').hidden = true; status('Saved');
};
$('out').onclick = e => { if (e.target.dataset.v) { store({ out: e.target.dataset.v }); paintOut(); } };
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
  if (!cfg.key) { $('settings').hidden = false; return status('முதல்ல API key போடுங்க'); }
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
      catch { status('Audio எடுக்க முடியலை, மறுபடி try பண்ணுங்க'); }
    };
    rec.start();
    $('heard').value = '';
    document.body.classList.add('listening');
    status('கேட்டுட்டு இருக்கேன்… முடிஞ்சதும் mic-ஐ மறுபடி அழுத்துங்க');
  } catch (e) { rec = null; status('Mic problem: ' + e.message); }
  finally { starting = false; }
};

async function transform(said, audio) {
  const system = `You turn dictated speech into the message the speaker wants typed into a chat or text box.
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
  if (!out.text) throw new Error('சரியா கேக்கலை, மறுபடி பேசுங்க');
  return out;
}

async function inPage(func, args = [], tabId) {
  const frames = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return frames[0]?.result || { ok: false };
}

async function run(audio) {
  const said = $('heard').value.trim();
  if ((!audio && !said) || busy) return;
  if (!cfg.key) { $('settings').hidden = false; return status('முதல்ல API key போடுங்க'); }
  busy = true; $('go').disabled = true; document.body.classList.add('busy'); status('புரிஞ்சுக்கறேன்…');
  try {
    // remember the tab now, so switching tabs mid-request cannot send text to the wrong chat
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { heard, text } = await transform(said, audio);
    if (audio) $('heard').value = heard || '';
    const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (current.id !== tab.id) throw new Error('Tab மாறிடுச்சு, மறுபடி "Type பண்ணு" அழுத்துங்க');
    const r = await inPage(pesuInsert, [text], tab.id).catch(() => ({ ok: false }));
    if (r.ok) { lastTab = tab.id; $('undo').disabled = false; status('Type ஆயிடுச்சு ✓'); }
    else { $('heard').value = text; status('Box கிடைக்கலை. Chat box-ல click பண்ணுங்க, இல்ல கீழ உள்ள text-ஐ copy பண்ணுங்க'); }
  } catch (e) { status(e.message); }
  busy = false; $('go').disabled = false; document.body.classList.remove('busy');
}
$('go').onclick = () => run();

$('undo').onclick = async () => {
  const r = await inPage(pesuUndo, [], lastTab).catch(() => ({ ok: false }));
  status(r.ok ? 'Undo ஆயிடுச்சு' : 'Undo பண்ண முடியலை, கையால delete பண்ணுங்க');
  $('undo').disabled = true;
};
