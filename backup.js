import { mkdirSync, readdirSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

// VACUUM INTO gera uma cópia consistente com o servidor em uso
export function fazerBackup(db, pasta, manter = 7) {
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arquivo = join(pasta, `dados-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.prepare('VACUUM INTO ?').run(arquivo);
  chmodSync(arquivo, 0o600);
  const antigos = readdirSync(pasta).filter(f => /^dados-.*\.db$/.test(f)).sort().slice(0, -manter);
  for (const f of antigos) rmSync(join(pasta, f));
  return arquivo;
}
