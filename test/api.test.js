import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
const { app } = await import('../server.js');

test('autenticação, isolamento entre usuários e CSRF', async t => {
  const s = app.listen(0);
  t.after(() => s.close());
  const base = `http://127.0.0.1:${s.address().port}/api/`;
  const req = (url, method, body, cookie = '', extra = {}) => fetch(base + url, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Cookie: cookie, ...extra } });
  const conta = async email => (await req('cadastro', 'POST', { email, senha: 'senha-bem-longa-123' })).headers.get('set-cookie').split(';')[0];

  assert.equal((await req('tarefas', 'GET')).status, 401);
  const a = await conta('a@ex.com'), b = await conta('b@ex.com');
  const nova = { titulo: 'x', prio: 1 };
  assert.equal((await req('tarefas', 'POST', nova, a)).status, 201);
  assert.equal((await req('tarefas/1', 'PUT', nova, b)).status, 404);
  assert.equal((await req('tarefas/1', 'DELETE', {}, b)).status, 404);
  assert.equal((await req('tarefas', 'POST', nova, a, { Origin: 'https://mal.example' })).status, 403);
  assert.equal((await req('login', 'POST', { email: 'a@ex.com', senha: 'senha-errada-123' })).status, 401);
  await req('sair', 'POST', {}, a);
  assert.equal((await req('tarefas', 'GET', undefined, a)).status, 401);
});
