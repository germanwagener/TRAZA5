import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { createProxyMiddleware, responseInterceptor } from 'http-proxy-middleware';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import xlsx from 'xlsx';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR || './data');
const uploadDir = path.join(dataDir, 'uploads');
const conversationsDir = path.join(dataDir, 'conversations');
const roomsDir = path.join(dataDir, 'rooms');
await fs.mkdir(uploadDir, { recursive: true });
await fs.mkdir(conversationsDir, { recursive: true });
await fs.mkdir(roomsDir, { recursive: true });
const app = express();
const upload = multer({ dest: uploadDir, limits: { fileSize: 50 * 1024 * 1024 } });
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const trazaOrigin = process.env.TRAZA_URL || 'https://traza5-database.up.railway.app';
const rewriteTrazaHtml = html => html
  .replace(/(href|src|action)="\/(?!\/)/g, '$1="/integrations/traza/')
  .replace(/(href|src|action)=\'(\/)(?!\/)/g, '$1=\'/integrations/traza/')
  .replace(/url\(\s*\/(?!\/)/g, 'url(/integrations/traza/')
  .replace(/(["'`])\/api\//g, '$1/integrations/traza/api/');
app.use('/integrations/traza', createProxyMiddleware({
  target: trazaOrigin,
  changeOrigin: true,
  secure: true,
  followRedirects: true,
  ws: true,
  cookiePathRewrite: { '*': '/integrations/traza' },
  selfHandleResponse: true,
  on: { proxyRes: responseInterceptor(async (buffer, proxyRes) => {
    const location = proxyRes.headers.location;
    if (location?.startsWith('/')) proxyRes.headers.location = `/integrations/traza${location}`;
    const type = String(proxyRes.headers['content-type'] || '');
    return type.includes('text/html') ? rewriteTrazaHtml(buffer.toString('utf8')) : buffer;
  }) }
}));
app.use(express.static(root));

const memoryFile = path.join(dataDir, 'memory.json');
const memoryFileFor = scope => scope && /^[a-zA-Z0-9_-]{8,80}$/.test(scope) ? path.join(conversationsDir, `${scope}.memory.json`) : memoryFile;
const readMemory = async (scope = '') => { try { return JSON.parse(await fs.readFile(memoryFileFor(scope), 'utf8')); } catch { return []; } };
const writeMemory = async (memory, scope = '') => fs.writeFile(memoryFileFor(scope), JSON.stringify(memory, null, 2));
const requestMemoryScope = req => String(req.query.profile || '').trim();

app.get('/api/health', (_req, res) => { const aiMode = process.env.OLLAMA_BASE_URL ? 'ollama' : process.env.OPENAI_API_KEY ? 'openai' : 'local'; res.json({ ok: true, service: 'danielle', aiConnected: aiMode !== 'local', aiMode, localMode: aiMode === 'local' }); });
app.get('/api/memory', async (req, res) => res.json({ items: await readMemory(requestMemoryScope(req)) }));
app.post('/api/memory', async (req, res) => { const { text, scope = 'personal' } = req.body || {}; if (!text?.trim()) return res.status(400).json({ error: 'text_required' }); const profile = requestMemoryScope(req); const memory = await readMemory(profile); const item = { id: crypto.randomUUID(), text: text.trim(), scope, createdAt: new Date().toISOString() }; memory.push(item); await writeMemory(memory, profile); res.status(201).json(item); });
app.delete('/api/memory/:id', async (req, res) => { const profile = requestMemoryScope(req); const memory = await readMemory(profile); const next = memory.filter(item => item.id !== req.params.id); await writeMemory(next, profile); res.json({ deleted: memory.length - next.length }); });
const spreadsheetPreview = file => {
  const extension = path.extname(file.originalname).toLowerCase();
  if (!['.xlsx', '.xls'].includes(extension)) return null;
  try {
    const workbook = xlsx.readFile(file.path, { cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
    const headers = (rows[0] || []).slice(0, 12).map(String);
    const sample = rows.slice(1, 6).map(row => row.slice(0, 12).map(String));
    return { sheet: sheetName, headers, sample, rowCount: Math.max(rows.length - 1, 0), columnCount: headers.length };
  } catch { return { error: 'No se pudo leer la hoja de cálculo.' }; }
};
app.post('/api/files', upload.array('files', 10), async (req, res) => {
  const files = await Promise.all((req.files || []).map(async file => ({ id: file.filename, name: file.originalname, size: file.size, status: 'received', classification: classifyFile(file.originalname), next: 'traza-review', preview: spreadsheetPreview(file) })));
  res.status(201).json({ files });
});
const validProfile = value => /^[a-zA-Z0-9_-]{8,80}$/.test(value || '');
const conversationFile = profile => path.join(conversationsDir, `${profile}.json`);
const validRoom = value => /^[a-zA-Z0-9_-]{4,80}$/.test(value || '');
const roomFile = room => path.join(roomsDir, `${room}.json`);
const readRoom = async room => { try { const stored = JSON.parse(await fs.readFile(roomFile(room), 'utf8')); return Array.isArray(stored) ? stored : []; } catch { return []; } };
app.get('/api/internal/rooms/:room/messages', async (req, res) => {
  if (!validRoom(req.params.room)) return res.status(400).json({ error: 'invalid_room' });
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const messages = await readRoom(req.params.room);
  res.json({ room: req.params.room, messages: messages.slice(-limit) });
});
app.post('/api/internal/rooms/:room/messages', async (req, res) => {
  if (!validRoom(req.params.room)) return res.status(400).json({ error: 'invalid_room' });
  const author = String(req.body?.author || '').trim().slice(0, 80);
  const text = String(req.body?.text || '').trim().slice(0, 4000);
  if (!author || !text) return res.status(400).json({ error: 'author_and_text_required' });
  const messages = await readRoom(req.params.room);
  const message = { id: crypto.randomUUID(), author, text, createdAt: new Date().toISOString() };
  messages.push(message);
  await fs.writeFile(roomFile(req.params.room), JSON.stringify(messages, null, 2));
  res.status(201).json(message);
});
app.get('/api/sync/:profile', async (req, res) => {
  if (!validProfile(req.params.profile)) return res.status(400).json({ error: 'invalid_profile' });
  try {
    const stored = JSON.parse(await fs.readFile(conversationFile(req.params.profile), 'utf8'));
    return res.json(Array.isArray(stored) ? { messages: stored, memory: [] } : { messages: stored.messages || [], memory: stored.memory || [] });
  } catch { return res.json({ messages: [], memory: [] }); }
});
app.put('/api/sync/:profile', async (req, res) => {
  if (!validProfile(req.params.profile)) return res.status(400).json({ error: 'invalid_profile' });
  const messages = Array.isArray(req.body?.messages) ? req.body.messages.filter(item => item && typeof item.text === 'string' && (item.who === 'user' || item.who === 'ai')) : [];
  const memory = Array.isArray(req.body?.memory) ? req.body.memory.filter(item => item && typeof item.text === 'string') : [];
  await fs.writeFile(conversationFile(req.params.profile), JSON.stringify({ messages, memory }));
  res.json({ ok: true, count: messages.length, memoryCount: memory.length });
});
const decodeHtml = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const resolveBingUrl = raw => { try { const url = new URL(decodeHtml(raw), 'https://www.bing.com'); const encoded = url.searchParams.get('u'); if (encoded?.startsWith('a1')) return Buffer.from(encoded.slice(2), 'base64').toString('utf8'); return url.href; } catch { return ''; } };
app.get('/api/search', async (req, res) => {
  const query = String(req.query.q || '').trim().slice(0, 180);
  if (!query) return res.json({ query: '', results: [] });
  try {
    const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, { headers: { 'User-Agent': 'Danielle/0.1 (free search)' } });
    const html = await response.text();
    const results = [];
    const matcher = /<h2><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>/gi;
    let match;
    while ((match = matcher.exec(html)) && results.length < 8) {
      const url = resolveBingUrl(match[1]);
      const title = decodeHtml(match[2]);
      const tail = html.slice(match.index, html.indexOf('</li>', match.index) > -1 ? html.indexOf('</li>', match.index) : match.index + 5000);
      const snippet = decodeHtml((tail.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [,''])[1]);
      if (/^https?:\/\//i.test(url) && title) results.push({ title, url, snippet });
    }
    res.json({ query, results, source: 'Bing' });
  } catch { res.status(502).json({ error: 'search_unavailable', query, results: [] }); }
});
app.get('/api/workspace/status', (_req, res) => res.json({ services: { danielle: { available: true, mode: 'local' }, traza: { available: true, embedded: true }, whatsapp: { available: true, embedded: false, loginRequired: true }, chatgpt: { available: true, embedded: false, loginRequired: true }, mail: { available: true, embedded: false, loginRequired: true }, drive: { available: true, embedded: false, loginRequired: true } }, note: 'Traza funciona mediante el puente interno. WhatsApp, ChatGPT, Mail y Drive abren sus ventanas oficiales y requieren el inicio de sesión del usuario.' }));
app.post('/api/chat', async (req, res) => {
  const { message, conversation = [] } = req.body || {};
  if (!message?.trim()) return res.status(400).json({ error: 'message_required' });
  const quickText = message.trim().toLowerCase();
  if (/^(hola|buenas|buen d[ií]a|qu[eé] tal|ayuda)\b/.test(quickText) || /-?\d+(?:[.,]\d+)?\s*[+\-*\/]\s*-?\d+(?:[.,]\d+)?/.test(quickText)) {
    return res.json({ reply: localAssistant(message, conversation), mode: 'local-fast' });
  }
  if (process.env.OLLAMA_BASE_URL) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.OLLAMA_API_KEY) headers.Authorization = `Bearer ${process.env.OLLAMA_API_KEY}`;
      const response = await fetch(`${process.env.OLLAMA_BASE_URL.replace(/\/$/, '')}/api/chat`, { method: 'POST', headers, signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS || 120000)), body: JSON.stringify({ model: process.env.OLLAMA_MODEL || 'smollm2:135m-instruct-q3_K_S', stream: false, keep_alive: '30m', options: { num_predict: 32, num_ctx: 512, num_thread: 8, temperature: 0.4, stop: ['<|im_end|>'] }, messages: [{ role: 'system', content: 'Sos Danielle. Respondé breve en español. No inventes acciones.' }, ...conversation.slice(-4), { role: 'user', content: message }] }) });
      const data = await response.json(); if (!response.ok) return res.status(response.status).json({ error: data.error || 'ollama_error' });
      return res.json({ reply: data.message?.content || 'No recibí una respuesta de Ollama.', mode: 'ollama', model: process.env.OLLAMA_MODEL || 'smollm2:135m-instruct-q3_K_S' });
    } catch (error) { return res.json({ reply: localAssistant(message, conversation), mode: 'local-fallback', reason: error.name === 'TimeoutError' ? 'ollama_timeout' : 'ollama_unavailable' }); }
  }
  if (!process.env.OPENAI_API_KEY) return res.json({ reply: localAssistant(message, conversation), mode: 'local' });
  try {
    const response = await fetch('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-4.1-mini', instructions: 'Sos Danielle, una asistente argentina, clara, cálida y operacional. No inventes acciones realizadas. Pedí confirmación antes de enviar mensajes o modificar datos.', input: [...conversation.slice(-20), { role: 'user', content: message }] }) });
    const data = await response.json(); if (!response.ok) return res.status(response.status).json({ error: data.error?.message || 'openai_error' });
    res.json({ reply: data.output_text || 'No recibí una respuesta de texto.', responseId: data.id, mode: 'openai' });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

app.use((_req, res) => res.sendFile(path.join(root, 'index.html')));
const port = Number(process.env.PORT || 8787);
app.listen(port, '0.0.0.0', () => console.log(`Danielle running at http://0.0.0.0:${port}`));

function classifyFile(name) { const n = name.toLowerCase(); if (/venta|pedido|cliente|factura/.test(n)) return 'ventas'; if (/produ|fabric|elabora|cocina/.test(n)) return 'produccion'; if (/stock|invent|insumo/.test(n)) return 'stock'; return 'revisar'; }
function localAssistant(message, conversation = []) {
  const text = String(message).trim().toLowerCase();
  if (/^(hola|buenas|buen día|buen dia|qué tal|que tal)/.test(text)) return 'Hola. Soy Danielle y estoy lista para ayudarte con búsquedas, archivos, Traza, cartelería y tus carpetas de trabajo.';
  if (/ayuda|qué podés hacer|que podes hacer|qué puedes hacer/.test(text)) return 'Puedo buscar en internet, abrir Juni, Mail, Drive y WhatsApp, recibir archivos, clasificarlos para Traza, preparar cartelería y guardar recuerdos. Decime la acción directamente.';
  if (/hora/.test(text)) return `Ahora son las ${new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' }).format(new Date())}.`;
  if (/fecha|qué día|que dia/.test(text)) return `Hoy es ${new Intl.DateTimeFormat('es-AR', { dateStyle: 'full' }).format(new Date())}.`;
  const operation = text.match(/(-?\d+(?:[.,]\d+)?)\s*([+\-*\/])\s*(-?\d+(?:[.,]\d+)?)/);
  if (operation) {
    const left = Number(operation[1].replace(',', '.')), right = Number(operation[3].replace(',', '.'));
    const result = operation[2] === '+' ? left + right : operation[2] === '-' ? left - right : operation[2] === '*' ? left * right : right === 0 ? null : left / right;
    if (result === null) return 'No se puede dividir por cero.';
    return `El resultado es ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 }).format(result)}.`;
  }
  if (/resum|resumen/.test(text) && conversation.length) return `Tengo ${conversation.length} mensajes recientes en este hilo. Puedo continuar desde acá; para un resumen más detallado conectá un motor generativo cuando quieras.`;
  return 'Estoy funcionando en modo gratuito local. Puedo ejecutar acciones concretas y guardar memoria; para respuestas generativas abiertas necesitaría conectar un motor de IA externo.';
}

