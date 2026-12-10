# Mercado do Mês

Lista de compras da família no estilo encarte de supermercado. Você marca o que entrou no carrinho, anota o preço da unidade e a quantidade, e compara o gasto mês a mês e o preço do mesmo item entre mercados. É feito em HTML, CSS e JavaScript puro, sem build e sem npm.

- **Duas formas de usar, com o mesmo código:**
  - **Página no Claude**: já publicada e pronta. O banco vem junto com a página.
  - **Site próprio com Firebase**: grátis, do Google, e independente do Claude. Publicado em https://gabzw2.github.io/mercado/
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

## Link da família

**https://gabzw2.github.io/mercado/**

Esse é o link para mandar para a família. Ele é publicado pelo GitHub Pages a partir deste repositório (ramo `main`, pasta raiz). Cada mudança enviada ao `main` aparece no site em 1 ou 2 minutos.

## Instalar no celular (tela inicial)

- **Android (Chrome):** abra o link, toque no menu **⋮** e em **Adicionar à tela inicial** (ou **Instalar app**).
- **iPhone (Safari):** abra o link no Safari, toque em **Compartilhar** (quadrado com seta) e em **Adicionar à Tela de Início**.

Abra o app uma vez com internet antes de ir ao mercado. Depois disso ele abre e marca itens mesmo sem sinal, e envia tudo quando a internet volta.

## Configurar o Firebase (uma vez só)

O projeto do Firebase deste app é o `mercado-do-mes-e2750` (já está em `js/config.js`). Confira no console (https://console.firebase.google.com) se cada passo abaixo está feito:

1. **Authentication → Método de login:** **E-mail/senha** ativado.
2. **Authentication → Users:** existe o usuário com o e-mail de `familyEmail` (em `js/config.js`) e a senha `mercado-` seguida do PIN. Para o PIN 1234, a senha é `mercado-1234`.
3. **Authentication → Configurações → Ações do usuário:** **desmarque "Ativar criação (inscrição)"** e **desmarque "Ativar exclusão"**. Assim ninguém cria outra conta nem apaga a da família.
4. **Authentication → Configurações → Domínios autorizados:** adicione `gabzw2.github.io`.
5. **Firestore Database:** criado em **modo de produção**.
6. **Firestore → Regras:** cole o arquivo `firestore.rules`, troque `COLE_O_UID_DA_FAMILIA` pelo **UID do usuário** do passo 2 e clique em **Publicar**. Faça essa troca só no console: não grave o UID no arquivo do repositório.
7. **Teste:** abra o link da família, digite o PIN, crie uma lista e veja se ela aparece em outro celular.

**Sobre o e-mail da conta:** use um e-mail que a família controla de verdade (por exemplo, um Gmail criado só para o app). Se o domínio do e-mail não for de vocês, quem registrar esse domínio pode pedir "esqueci a senha" e tomar a conta. Para trocar: em **Authentication → Users**, edite o e-mail do usuário e coloque o mesmo endereço em `familyEmail` no `js/config.js`.

## Trocar o PIN

1. No console, em **Authentication → Users**, abra o menu **⋮** do usuário da família e escolha **Redefinir senha** (ou **Editar**), colocando `mercado-` seguido do PIN novo.
2. Avise a família. Trocar a senha desconecta todos os celulares (em até 1 hora), e cada um vai pedir o PIN novo.

**Celular perdido ou PIN vazado:** troque o PIN como acima. A troca da senha tira todos os aparelhos, inclusive o perdido.

## Segurança: o que o PIN protege e o que não protege

- O PIN de 4 números tem só **10 mil combinações**. O Firebase bloqueia por um tempo quem erra muitas vezes, mas alguém insistente, testando de vários lugares, pode acertar. O e-mail da conta e o formato da senha (`mercado-` + PIN) estão no código, que é público.
- Ele serve para **manter estranhos longe de uma lista de compras**. Não guarde no app nada que seja sigiloso (senhas, documentos, dados de cartão).
- Quem acertar o PIN pode ver, mudar e apagar as listas. Com "Ativar exclusão" desmarcado (passo 3), não consegue apagar a conta.
- **Para reforçar** (opcional): usar 6 números em vez de 4 (mude `pinLength: 6` em `js/config.js` e a senha no console). Não ative o **App Check** no console sem antes mudar o código: o app ainda não manda a verificação e pararia de funcionar.
- O app fica no endereço `gabzw2.github.io`, que é dividido com outros sites que você publicar no GitHub Pages. Não publique ali páginas de outras pessoas ou com código que você não conhece.

## Usando como página no Claude (opcional)

O mesmo código também funciona como página publicada no Claude, com o banco da própria página.

1. Na primeira vez, **o dono da página** cria o PIN de 4 números. Só o dono pode criar ou trocar o PIN.
2. Para a família usar a mesma lista, vá em **Compartilhar** e convide cada pessoa como **Colaborador** (Contributor). Quem só tiver o link, sem convite, não vê os dados.
3. O PIN é uma **trava de tela**: ele impede que alguém que pegue o celular destravado mexa na lista. Quem pode ver os dados é decidido pelo compartilhamento.

## Importar o backup do Base44

Com nenhuma lista criada, a tela inicial mostra o botão **Importar backup (.json)**. Escolha `migracao/backup-base44.json`, que já separa as quantidades dos nomes. Na página do Claude essas compras já foram importadas.

## Testar no computador

Rode `python3 -m http.server 8000` na pasta e abra http://localhost:8000. Em `localhost` o app usa o banco local, sem PIN.

```
node --test tests/unit.test.mjs     # cálculos, preços, quantidade, repositório, regras x JS
python3 tests/e2e.py                # usa o app no navegador (precisa do Playwright)
```

Os testes não cobrem o Firebase real nem o banco real da página do Claude.

## Atualizar o site

Ao mudar qualquer arquivo do app, aumente `VERSION` em `sw.js`. O celular busca a versão nova sempre que abre o app com internet; sem sinal (ou com sinal muito fraco) ele usa a última versão guardada.
