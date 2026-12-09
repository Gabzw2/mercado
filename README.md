# Mercado do Mês

Lista de compras da família no estilo encarte de supermercado. Você marca o que entrou no carrinho, anota o preço da unidade e a quantidade, e compara o gasto mês a mês e o preço do mesmo item entre mercados. É feito em HTML, CSS e JavaScript puro, sem build e sem npm.

- **Duas formas de usar, com o mesmo código:**
  - **Página no Claude**: já publicada e pronta. O banco vem junto com a página.
  - **Site próprio com Firebase**: grátis, do Google, e independente do Claude.
- **Quantidade com − e +.** O total do item é o preço da unidade vezes a quantidade. Se você escrever "2 pão de forma" ou "Arroz — 2 pacotes", o app já separa a quantidade do nome.
- **Nova lista copiando a anterior**, com os itens desmarcados e os últimos preços guardados.
- **Sugestão de preço**: ao digitar um item que você já comprou, o último preço aparece sugerido. Se deixar o campo em branco, o app usa esse preço.
- **Desfazer** ao apagar itens, **aviso de item repetido** (com a opção de somar a quantidade) e **validação de preço**: "-5", "1e5" e outros valores estranhos são recusados com uma mensagem.
- **Comparar e Mercados**: gasto por mês e por categoria, e o mesmo item em mercados diferentes. "Extra" e "extra" contam como o mesmo mercado.

## Estrutura

```
index.html              página única
css/style.css           visual (claro e escuro)
js/config.js            ÚNICO arquivo que você edita (modo, Firebase, PIN)
js/app.js               telas, toques e PIN
js/router.js            endereços #inicio, #lista-<id>, #comparar, #mercados
js/repository.js        regras de criar, editar e apagar listas e itens
js/records.js           validação dos dados (as mesmas regras de firestore.rules)
js/price-saver.js       grava preços sem perder edição
js/pin-lock.js          trava de PIN usada na página do Claude
js/backend-claude.js    banco da página publicada no Claude
js/backend-firebase.js  banco no Firebase (site próprio)
js/backend-local.js     banco só no navegador (testes em localhost)
js/stats.js, format.js  totais, comparações, dinheiro, meses, quantidade no nome
js/views/*.js           cada tela
firestore.rules         regras de segurança do Firebase
tests/                  testes automáticos
migracao/               backup do Base44 (só no ZIP, fora do git e do site)
```

`mode: "auto"` em `js/config.js` escolhe o banco sozinho: o banco da página dentro do Claude, o Firebase num site próprio e o banco local em `localhost`.

## Usando a página do Claude

1. Na primeira vez, **o dono da página** cria o PIN de 4 números. Só o dono pode criar ou trocar o PIN.
2. Para a família usar a mesma lista, vá em **Compartilhar** e convide cada pessoa como **Colaborador** (Contributor). Quem só tiver o link, sem convite, não vê os dados.
3. O PIN é uma **trava de tela**: ele impede que alguém que pegue o celular destravado mexa na lista. Quem pode ver os dados é decidido pelo compartilhamento.

## Site próprio com Firebase (opcional, cerca de 10 minutos)

1. Acesse https://console.firebase.google.com e crie o projeto `mercado-do-mes`. O Analytics pode ficar desligado.
2. Em **Authentication**, clique em Começar, ative **E-mail/senha** e salve.
3. Em **Authentication → Users → Adicionar usuário**:
   - E-mail: `familia@mercadodomes.app` (o mesmo de `familyEmail` em `js/config.js`)
   - Senha: `mercado-` seguido do PIN de 4 números. Para o PIN 1234, a senha é `mercado-1234`.
4. Copie o **UID do usuário**.
5. Em **Authentication → Configurações → Ações do usuário**, desmarque **Ativar criação (inscrição)**.
6. Em **Firestore Database**, crie o banco no local `southamerica-east1`, em **modo de produção**.
7. Em **Firestore → Regras**, cole `firestore.rules`, troque `COLE_O_UID_DA_FAMILIA` pelo UID do passo 4 e clique em **Publicar**. Faça essa troca só no console: não grave o UID no arquivo do repositório.
8. Em **Configurações do projeto → Seus apps → Web**, copie `apiKey`, `authDomain`, `projectId` e `appId` para `js/config.js`.
9. Publique a pasta no **Cloudflare Pages** ou no **Netlify** ligados ao GitHub. Não é preciso comando de build: a pasta de publicação é a raiz.

**Segurança no Firebase:** com um PIN de 4 números existem 10 mil combinações, e a principal barreira é o limite de tentativas do próprio Firebase. Foi uma escolha consciente. Para reforçar, ative o **App Check** no console. Depois de entrar, o celular fica logado até alguém tocar em **Sair**, que também apaga a cópia dos dados guardada no aparelho.

## Importar o backup do Base44

Com nenhuma lista criada, a tela inicial mostra o botão **Importar backup (.json)**. Escolha `migracao/backup-base44.json`, que já separa as quantidades dos nomes. Na página do Claude essas compras já foram importadas.

## Testar no computador

Rode `python3 -m http.server 8000` na pasta e abra http://localhost:8000. Em `localhost` o app usa o banco local, sem PIN.

```
node --test tests/unit.test.mjs     # cálculos, preços, quantidade, repositório, regras x JS
python3 tests/e2e.py                # usa o app no navegador (precisa do Playwright)
```

Os testes não cobrem o Firebase real nem o banco real da página do Claude.

## Atualizar o site próprio

Ao mudar qualquer arquivo, aumente `VERSION` em `sw.js` para os celulares baixarem a versão nova.
