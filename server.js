import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { LimiteSQLite } from './limites.js';
import { fazerBackup } from './backup.js';
import { fileURLToPath } from 'node:url';

const kdf = promisify(scrypt);
const PROD = process.env.NODE_ENV === 'production';
const COOKIE = PROD ? '__Host-sid' : 'sid';
const DIA = 864e5;
const MAX_TAREFAS = Number(process.env.MAX_TAREFAS || 500);
const MAX_USUARIOS = Number(process.env.MAX_USUARIOS || 100);
// Registro de segurança: nunca passe senha, e-mail, cookie ou token
const registrar = (evento, req, userId) => console.log(JSON.stringify({ quando: new Date().toISOString(), evento, ip: req.ip, userId: userId && Number(userId) }));

const db = new DatabaseSync(process.env.DB_PATH || 'dados.db');
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 titulo TEXT NOT NULL, prio INTEGER NOT NULL, lista TEXT NOT NULL, prazo TEXT NOT NULL, feita INTEGER NOT NULL DEFAULT 0);`);

// contas antigas mantêm o custo anterior (n=131072, p=1)
const colunas = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!colunas.includes('n')) db.exec('ALTER TABLE users ADD COLUMN n INTEGER NOT NULL DEFAULT 131072; ALTER TABLE users ADD COLUMN p INTEGER NOT NULL DEFAULT 1');

const sha = v => createHash('sha256').update(v).digest('hex');
const NOVO = { n: 2 ** 15, p: 3 };
let ativos = 0;
async function derivar(senha, salt, { n, p } = NOVO) {
  if (ativos >= 2) throw Object.assign(new Error('ocupado'), { status: 503 });
  ativos++;
  try { return await kdf(senha, salt, 64, { N: n, r: 8, p, maxmem: 2 ** 28 }); }
  finally { ativos--; }
}
const token = req => (req.headers.cookie || '').split('; ').find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const opcoes = { httpOnly: true, secure: PROD, sameSite: 'strict', path: '/' };

function criarSessao(res, userId) {
  const t = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(t), userId, Date.now() + DIA);
  // no máximo 5 sessões por conta
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token NOT IN (SELECT token FROM sessions WHERE user_id=? ORDER BY expires DESC, rowid DESC LIMIT 5)').run(userId, userId);
  res.cookie(COOKIE, t, { ...opcoes, maxAge: DIA });
}

export const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
app.use(helmet());
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120 }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // CSRF: além do SameSite=Strict, escritas exigem JSON e origem igual
  if (req.method !== 'GET') {
    const origem = req.headers.origin;
    let host = null;
    try { host = origem && new URL(origem).host; } catch {}
    if (!req.is('application/json') || (origem && host !== req.headers.host)) { registrar('csrf_recusado', req); return res.status(403).json({ erro: 'Requisição recusada' }); }
  }
  next();
});
app.use(express.json({ limit: '10kb' }));

const limiteLogin = rateLimit({
  windowMs: 15 * 60_000, limit: 10, store: new LimiteSQLite(db, 'auth:'),
  handler: (req, res) => { registrar('limite_excedido', req); res.status(429).json({ erro: 'Muitas tentativas. Aguarde 15 minutos.' }); }
});
const credenciais = ({ email, senha } = {}) =>
  typeof email === 'string' && typeof senha === 'string' && email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && senha.length >= 12 && senha.length <= 128
    ? { email: email.toLowerCase(), senha } : null;

app.post('/api/cadastro', limiteLogin, async (req, res) => {
  const c = credenciais(req.body);
  if (!c) return res.status(400).json({ erro: 'Informe um e-mail válido e uma senha de 12 a 128 caracteres' });
  if (db.prepare('SELECT count(*) AS n FROM users').get().n >= MAX_USUARIOS) return res.status(403).json({ erro: 'Cadastro indisponível' });
  const salt = randomBytes(16);
  const hash = await derivar(c.senha, salt);
  const r = db.prepare('INSERT OR IGNORE INTO users(email,salt,hash,n,p) VALUES(?,?,?,?,?)').run(c.email, salt, hash, NOVO.n, NOVO.p);
  if (!r.changes) return res.status(400).json({ erro: 'Não foi possível cadastrar' });
  criarSessao(res, r.lastInsertRowid);
  registrar('cadastro', req, r.lastInsertRowid);
  res.status(201).json({ ok: true });
});

app.post('/api/login', limiteLogin, async (req, res) => {
  const c = credenciais(req.body);
  const u = c && db.prepare('SELECT * FROM users WHERE email=?').get(c.email);
  // calcula o hash mesmo sem usuário, para não revelar pelo tempo quem existe
  const hash = await derivar(c?.senha ?? '', u?.salt ?? Buffer.alloc(16), u || NOVO);
  if (!u || !timingSafeEqual(hash, u.hash)) {
    registrar('login_falha', req, u?.id);
    return res.status(401).json({ erro: 'E-mail ou senha incorretos' });
  }
  registrar('login_ok', req, u.id);
  criarSessao(res, u.id);
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
  const t = token(req);
  const s = t && db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(sha(t), Date.now());
  if (!s) return res.status(401).json({ erro: 'Faça login' });
  req.userId = s.user_id;
  next();
});

app.post('/api/sair', (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token=?').run(sha(token(req)));
  registrar('logout', req, req.userId);
  res.clearCookie(COOKIE, opcoes).json({ ok: true });
});

function tarefa(b = {}) {
  const { titulo, prio, lista = '', prazo = '', feita = false } = b;
  if (typeof titulo !== 'string' || !titulo.trim() || titulo.length > 200 || ![1, 2, 3].includes(prio) ||
      typeof lista !== 'string' || lista.length > 40 || typeof prazo !== 'string' ||
      !/^(\d{4}-\d{2}-\d{2})?$/.test(prazo) || typeof feita !== 'boolean') return null;
  return [titulo.trim(), prio, lista.trim(), prazo, Number(feita)];
}

app.get('/api/tarefas', (req, res) => res.json(
  db.prepare('SELECT id,titulo,prio,lista,prazo,feita FROM tasks WHERE user_id=? ORDER BY feita, prio, prazo=\'\', prazo').all(req.userId)));

app.post('/api/tarefas', (req, res) => {
  const t = tarefa(req.body);
  if (!t) return res.status(400).json({ erro: 'Tarefa inválida' });
  if (db.prepare('SELECT count(*) AS n FROM tasks WHERE user_id=?').get(req.userId).n >= MAX_TAREFAS) {
    registrar('limite_tarefas', req, req.userId);
    return res.status(409).json({ erro: `Limite de ${MAX_TAREFAS} tarefas atingido. Exclua alguma para continuar.` });
  }
  db.prepare('INSERT INTO tasks(titulo,prio,lista,prazo,feita,user_id) VALUES(?,?,?,?,?,?)').run(...t, req.userId);
  res.status(201).json({ ok: true });
});

// user_id em toda consulta: ninguém acessa tarefa de outra pessoa
app.put('/api/tarefas/:id', (req, res) => {
  const t = tarefa(req.body);
  if (!t) return res.status(400).json({ erro: 'Tarefa inválida' });
  const r = db.prepare('UPDATE tasks SET titulo=?,prio=?,lista=?,prazo=?,feita=? WHERE id=? AND user_id=?').run(...t, Number(req.params.id) || 0, req.userId);
  res.status(r.changes ? 200 : 404).json({ ok: !!r.changes });
});

app.delete('/api/tarefas/:id', (req, res) => {
  const r = db.prepare('DELETE FROM tasks WHERE id=? AND user_id=?').run(Number(req.params.id) || 0, req.userId);
  res.status(r.changes ? 200 : 404).json({ ok: !!r.changes });
});

app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ erro: 'Não foi possível concluir' });
});

if (process.argv[1]?.endsWith('server.js')) {
  const porta = process.env.PORT || 3000;
  const copiar = () => { try { fazerBackup(db, process.env.BACKUP_DIR || 'backups'); } catch (e) { console.error('Falha no backup:', e.message); } };
  copiar();
  setInterval(copiar, DIA).unref();
  app.listen(porta, () => console.log(`http://localhost:${porta}`));
}
