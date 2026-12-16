// Чат лог для HASSLE 2 (как chatlog.txt у RADMIR / SA-MP).
// Читает сообщения чата из интерфейса игры через локальный порт инспектора Gameface (127.0.0.1:9444)
// и дописывает их в файл в формате "[ЧЧ:ММ:СС] текст". Файлы игры не меняются.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = 9444;
const LOG_DIR = path.join(os.homedir(), 'Documents', 'RADMIR CRMP User Files', 'SAMP');
const LOG_FILE = path.join(LOG_DIR, 'chatlog.txt');
const POLL_MS = 500;

// Выполняется внутри интерфейса игры: отдаёт ещё не записанные сообщения и помечает их.
const COLLECT = `(() => {
  const box = document.querySelector('#radmir-chat .radmir-chat__messages-items');
  if (!box) return null;
  const out = [];
  for (const item of box.children) {
    if (item.__hcl) continue;
    item.__hcl = 1;
    const ts = item.querySelector('.chat-timestamp');
    const body = item.querySelector('.chat-message-content');
    const text = (body ? body.textContent : item.textContent).replace(/\\s+/g, ' ').trim();
    if (text) out.push([ts ? ts.textContent.trim() : '', text]);
  }
  return JSON.stringify(out);
})()`;

fs.mkdirSync(LOG_DIR, { recursive: true });
if (!fs.existsSync(LOG_FILE)) fs.writeFileSync(LOG_FILE, '﻿'); // BOM, чтобы Блокнот читал кириллицу

const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const now = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const append = s => fs.appendFileSync(LOG_FILE, s, 'utf8');

async function findPage() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(2000) });
    const pages = await res.json();
    const p = pages.find(x => String(x.url).startsWith('coui://Main')) || pages[0];
    // Gameface отдаёт адрес с лишним "/json", рабочий — без него.
    return p && `ws://127.0.0.1:${PORT}/devtools/page/${p.id}`;
  } catch { return null; }
}

function session(url) {
  return new Promise(resolve => {
    const ws = new WebSocket(url);
    let id = 0, timer = null, busy = false, done = false;
    const pending = new Map();
    const finish = () => {
      if (done) return; done = true;
      clearInterval(timer);
      for (const r of pending.values()) r(null);
      try { ws.close(); } catch {}
      resolve();
    };
    const evaluate = expression => new Promise(r => {
      const myId = ++id;
      pending.set(myId, r);
      ws.send(JSON.stringify({ id: myId, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
      setTimeout(() => { if (pending.delete(myId)) r(null); }, 5000);
    });
    ws.onopen = () => {
      console.log(`[${now()}] Подключился к игре, пишу чат в ${LOG_FILE}`);
      append(`\r\n----- HASSLE 2, ${new Date().toLocaleDateString('ru-RU')} ${now()} -----\r\n`);
      timer = setInterval(async () => {
        if (busy) return; busy = true;
        try {
          const v = await evaluate(COLLECT);
          if (typeof v === 'string') {
            const msgs = JSON.parse(v);
            if (msgs.length) append(msgs.map(([t, s]) => `[${t || now()}] ${s}`).join('\r\n') + '\r\n');
          }
        } catch (e) { console.log('Ошибка:', e.message); }
        busy = false;
      }, POLL_MS);
    };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      const r = pending.get(m.id);
      if (r) { pending.delete(m.id); r(m.result?.result?.value); }
    };
    ws.onerror = finish;
    ws.onclose = finish;
  });
}

console.log('Чат лог HASSLE 2 запущен. Жду игру... (закрыть: Ctrl+C или закрыть окно)');
for (;;) {
  const url = await findPage();
  if (url) {
    await session(url);
    console.log(`[${now()}] Связь с игрой потеряна, жду...`);
  }
  await sleep(3000);
}
