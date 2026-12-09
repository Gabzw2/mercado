# Mercado do Mês (HTML/CSS/JS puro, sem build)

- Estrutura e modos: README.md. Configuração só em `js/config.js`.
- Testes: `node --test tests/unit.test.mjs` e `python3 tests/e2e.py` (Playwright).
- `js/records.js` e `firestore.rules` têm as mesmas regras: mudou uma, mude a outra.

## Economia de tokens e delegação
- Tarefa pequena (1–2 arquivos, poucos passos): faça direto, sem subagente. Delegar custa: o subagente começa do zero.
- Delegue o que geraria muita leitura ou saída, e sempre indique o agente:
  - `explorador` (Haiku): buscas amplas, mapear código, resumir arquivos ou logs grandes.
  - `testador` (Haiku): rodar testes e validações; devolve só as falhas.
  - `editor` (Sonnet): a mesma mudança mecânica em vários arquivos, já decidida.
  - `revisor` (Sonnet): revisar o diff antes de commit ou publicação.
  - `seguranca` (Sonnet): antes de publicar, ou ao mexer com login, dados pessoais, atualizador ou banco.
  - `banco` (Sonnet): antes de qualquer migration, SQL, RLS ou mudança de tabela.
- Arquitetura, bugs difíceis e decisões ficam com a sessão principal.
- Tarefas independentes: dispare os subagentes em paralelo, na mesma mensagem.
- O subagente não vê esta conversa: passe objetivo, caminhos e formato da resposta.
- Confie no relatório; abra o arquivo só quando for editá-lo.
- Arquivo grande: nunca leia inteiro. Grep primeiro, depois Read com offset/limit.
