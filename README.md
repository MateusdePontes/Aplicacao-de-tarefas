# Minhas tarefas

Gerenciador de tarefas com contas de usuário, prioridades, listas e prazos. Cada pessoa vê apenas as próprias tarefas.

![Tela do app com tarefas de exemplo](docs/tela.png)

## Funcionalidades
- Cadastro e login com e-mail e senha
- Criar, editar, concluir e excluir tarefas
- Prioridade alta, média ou baixa, lista e prazo
- Busca, filtros por situação e lista, e destaque das atrasadas

## Tecnologias
| Parte | Tecnologia |
|---|---|
| Servidor | Node.js 24+, Express |
| Banco de dados | SQLite (`node:sqlite`) |
| Interface | HTML, CSS e JavaScript, sem framework |
| Segurança | scrypt, Helmet, express-rate-limit |
| Qualidade | `node:test`, GitHub Actions, Dependabot |

## Problemas resolvidos
### De quem usa
| Problema | Solução |
|---|---|
| Tarefas misturadas e sem ordem | Prioridades, listas e ordenação por prazo |
| Prazos vencidos passam despercebidos | Destaque das atrasadas |
| Corrigir um erro exigia recriar a tarefa | Edição da tarefa |

### De segurança
| Risco | Proteção |
|---|---|
| Vazamento de senhas | Hash com scrypt e salt |
| Acesso a tarefas de outra pessoa | Toda consulta é filtrada pelo usuário |
| Injeção de SQL e XSS | SQL parametrizado e `textContent` |
| CSRF | Cookie SameSite=Strict e verificação de origem |
| Força bruta | Limite de tentativas salvo no banco |
| Abuso de recursos | Limites de contas, tarefas, sessões e cálculos de senha |
| Perda de dados por falha no banco | Backups periódicos |

### Encontrados durante o desenvolvimento
| Problema | Correção |
|---|---|
| Login com dados inválidos causava erro interno | Tratamento do usuário inexistente |
| `Cannot GET /` ao abrir o app | Caminho da pasta `public` com `fileURLToPath` |
| Cálculo de senha usava muita memória | De 128 MiB para 32 MiB, com mais repetições |

## Como rodar
Requer Node.js 24 ou mais novo.

```bash
npm ci
npm test
npm start
```

Abra http://localhost:3000. A senha precisa ter de 12 a 128 caracteres.

## Produção
- Use uma hospedagem com Node, HTTPS e disco persistente. O GitHub Pages não roda o servidor.
- Configure as variáveis de `.env.example` na hospedagem ou use `node --env-file=.env server.js`.
- Com `NODE_ENV=production`, o cookie exige HTTPS. Ajuste `TRUST_PROXY` ao número de proxies.

## Limites, backups e registros
- Padrão: 500 tarefas por conta, 100 contas e 5 sessões por conta.
- Backup ao iniciar e a cada 24 h, mantendo as 7 cópias mais recentes. Copie-as para outro local.
- Para restaurar: pare o servidor e copie um backup sobre o arquivo de `DB_PATH`.
- Eventos de segurança saem no console, sem senhas nem e-mails. Incluem o IP.

## O que ainda falta
Confirmação de e-mail, recuperação de senha, verificação em duas etapas, exclusão de conta e testes automatizados da interface.
