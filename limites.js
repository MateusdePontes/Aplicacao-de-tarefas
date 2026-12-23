import { createHash } from 'node:crypto';

// Contador de tentativas no SQLite: sobrevive a reinícios do servidor
export class LimiteSQLite {
  constructor(db, prefixo) {
    this.db = db; this.prefixo = prefixo; this.janela = 15 * 60_000;
    db.exec('CREATE TABLE IF NOT EXISTS limites(chave TEXT PRIMARY KEY, n INTEGER NOT NULL, expira INTEGER NOT NULL)');
  }
  init({ windowMs }) { this.janela = windowMs; }
  chave(k) { return createHash('sha256').update(this.prefixo + k).digest('hex'); }
  increment(k) {
    const agora = Date.now();
    this.db.prepare('DELETE FROM limites WHERE expira<=?').run(agora);
    const r = this.db.prepare('INSERT INTO limites VALUES(?,1,?) ON CONFLICT(chave) DO UPDATE SET n=n+1 RETURNING n,expira').get(this.chave(k), agora + this.janela);
    return { totalHits: r.n, resetTime: new Date(r.expira) };
  }
  decrement(k) { this.db.prepare('UPDATE limites SET n=max(n-1,0) WHERE chave=?').run(this.chave(k)); }
  resetKey(k) { this.db.prepare('DELETE FROM limites WHERE chave=?').run(this.chave(k)); }
}
