import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { LimiteSQLite } from '../limites.js';
import { fazerBackup } from '../backup.js';
process.env.DB_PATH = ':memory:';
process.env.MAX_TAREFAS = '2';
const { app } = await import('../server.js');

test('validação, limites, sessão expirada e registro', async t => {
  const linhas = [];
  t.mock.method(console, 'log', l => linhas.push(l));
  const s = app.listen(0);
  t.after(() => s.close());
  const req = (url, method, body, cookie = '') => fetch(`http://127.0.0.1:${s.address().port}/api/${url}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Cookie: cookie } });
  const senha = 'segredo-muito-longo-123';

  assert.equal((await req('cadastro', 'POST', { email: 'ruim', senha })).status, 400);
  const r = await req('cadastro', 'POST', { email: 'c@ex.com', senha });
  const c = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('tarefas', 'POST', { titulo: ' ', prio: 1 }, c)).status, 400);
  assert.equal((await req('tarefas', 'POST', { titulo: 'x', prio: 9 }, c)).status, 400);
  for (const esperado of [201, 201, 409])
    assert.equal((await req('tarefas', 'POST', { titulo: 'x', prio: 1 }, c)).status, esperado);

  const agora = Date.now();
  t.mock.method(Date, 'now', () => agora + 2 * 864e5);
  assert.equal((await req('tarefas', 'GET', undefined, c)).status, 401);
  Date.now.mock.restore();

  assert.equal((await req('login', 'POST', {})).status, 401);
  let status;
  for (let i = 0; i < 11; i++) status = (await req('login', 'POST', {})).status;
  assert.equal(status, 429);
  assert.ok(linhas.some(l => l.includes('limite_excedido')));
  assert.ok(!linhas.join().includes(senha) && !linhas.join().includes('c@ex.com'));
});

test('contador persiste e backup mantém as cópias recentes', async () => {
  const db = new DatabaseSync(':memory:');
  new LimiteSQLite(db, 'a').increment('ip');
  assert.equal(new LimiteSQLite(db, 'a').increment('ip').totalHits, 2);
  const pasta = mkdtempSync(tmpdir() + '/bk-');
  for (let i = 0; i < 3; i++) { fazerBackup(db, pasta, 2); await new Promise(r => setTimeout(r, 5)); }
  assert.equal(readdirSync(pasta).length, 2);
});
