const $ = s => document.querySelector(s);
let tarefas = [], editando = null;

async function api(url, method = 'GET', body) {
  const r = await fetch('/api/' + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== 'login') mostrar(false);
  if (!r.ok) throw new Error(dados.erro || 'Muitas tentativas ou falha no servidor. Tente mais tarde.');
  return dados;
}
const mostrar = logado => {
  $('#auth').hidden = logado; $('#area').hidden = !logado;
  if (!logado) { tarefas = []; limpar(); $('#busca').value = $('#filtroLista').value = ''; $('#situacao').value = 'pendentes'; $('#itens').replaceChildren(); }
};
const tentar = async fn => { $('#msg').textContent = ''; try { await fn(); } catch (e) { $('#msg').textContent = e.message; } };
const carregar = () => tentar(async () => { tarefas = await api('tarefas'); mostrar(true); desenhar(); });

// textContent (nunca innerHTML) evita XSS
function desenhar() {
  const q = $('#busca').value.toLowerCase(), situacao = $('#situacao').value;
  const listas = [...new Set(tarefas.map(t => t.lista).filter(Boolean))].sort();
  const atual = $('#filtroLista').value;
  $('#filtroLista').replaceChildren(new Option('Todas as listas', ''), ...listas.map(l => new Option(l, l)));
  const lista = $('#filtroLista').value = listas.includes(atual) ? atual : '';
  $('#listas').replaceChildren(...listas.map(l => new Option(l)));
  const d = new Date(), hoje = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const visiveis = tarefas.filter(t => (situacao === 'todas' || !!t.feita === (situacao === 'concluidas')) &&
    (!lista || t.lista === lista) && (t.titulo + ' ' + t.lista).toLowerCase().includes(q));
  $('#vazio').textContent = visiveis.length ? '' : !tarefas.length ? 'Nenhuma tarefa ainda. Escreva a primeira no campo acima.'
    : situacao === 'pendentes' && !q && !lista ? 'Tudo em dia: não há tarefas pendentes.' : 'Nada encontrado. Mude a busca ou os filtros.';
  $('#itens').replaceChildren(...visiveis.map(t => {
    const atrasada = !t.feita && t.prazo && t.prazo < hoje;
    const ed = document.createElement('button');
    ed.textContent = 'Editar';
    ed.onclick = () => {
      editando = t.id;
      for (const campo of ['titulo', 'prio', 'lista', 'prazo']) $('#nova').elements[campo].value = t[campo];
      $('#salvar').textContent = 'Salvar alterações'; $('#cancelar').hidden = false;
      $('#nova').elements.titulo.focus();
    };
    const li = document.createElement('li'), box = document.createElement('input'), texto = document.createElement('span'), x = document.createElement('button');
    li.className = 'p' + t.prio + (t.feita ? ' feita' : '') + (atrasada ? ' atrasada' : '');
    box.type = 'checkbox'; box.checked = !!t.feita; box.setAttribute('aria-label', 'Concluir ' + t.titulo);
    texto.textContent = [t.titulo, ['Alta', 'Média', 'Baixa'][t.prio - 1], t.lista, t.prazo && (atrasada ? 'Atrasada: ' : 'Prazo: ') + t.prazo.split('-').reverse().join('/')].filter(Boolean).join(' | ');
    x.textContent = 'Excluir';
    box.onchange = () => tentar(async () => { const { id, ...d } = t; try { await api('tarefas/' + id, 'PUT', { ...d, feita: box.checked }); t.feita = Number(box.checked); } finally { desenhar(); }
      await carregar(); });
    x.onclick = () => confirm('Excluir esta tarefa?') && tentar(async () => { await api('tarefas/' + t.id, 'DELETE', {}); if (editando === t.id) limpar(); await carregar(); });
    li.append(box, texto, ed, x);
    return li;
  }));
}
$('#auth').onsubmit = e => {
  e.preventDefault();
  const dados = Object.fromEntries(new FormData(e.target));
  tentar(async () => { await api(e.submitter.value, 'POST', dados); e.target.reset(); await carregar(); });
};
$('#nova').onsubmit = e => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  const id = editando, antiga = tarefas.find(t => t.id === id);
  tentar(async () => {
    await api(id ? 'tarefas/' + id : 'tarefas', id ? 'PUT' : 'POST', { ...d, prio: Number(d.prio), feita: !!antiga?.feita });
    limpar(); await carregar();
  });
};
function limpar() {
  editando = null; $('#nova').reset();
  $('#salvar').textContent = 'Adicionar tarefa'; $('#cancelar').hidden = true;
}
$('#cancelar').onclick = limpar;
$('#situacao').onchange = $('#filtroLista').onchange = desenhar;
$('#busca').oninput = desenhar;
$('#sair').onclick = () => tentar(async () => { await api('sair', 'POST', {}); mostrar(false); });
carregar().then(() => { if ($('#area').hidden) { mostrar(false); $('#msg').textContent = ''; } });
