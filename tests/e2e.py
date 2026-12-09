"""Teste de ponta a ponta no navegador.

Rodar a partir da pasta do projeto:
    pip install playwright && playwright install chromium   (só na primeira vez)
    python3 tests/e2e.py

Parte 1: modo local (localhost, sem PIN), usando o app como uma pessoa usaria, inclusive errado.
Parte 2: modo "dentro do Claude" com um banco de mentira na memória, para testar o PIN.
O Firebase de verdade não é testado aqui.
"""

import functools
import http.server
import pathlib
import re
import sys
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8765
URL = f"http://127.0.0.1:{PORT}/"
SHOTS = ROOT / "tests" / "screenshots"
BACKUP = ROOT / "tests" / "fixtures" / "backup-exemplo.json"

# Banco falso com a mesma cara do db da página do Claude (collection/doc/onSnapshot).
FAKE_CLAUDE = """
(() => {
  const store = {};
  const subs = new Set();
  const snapDoc = (path, id) => ({ id, exists: path in store, data: () => store[path], metadata: { fromCache: false } });
  const notify = () => subs.forEach((s) => s());
  // Simula o banco real: demora a confirmar e pode recusar (window.__delay, window.__fail).
  const later = (fn) => new Promise((ok, no) => setTimeout(() => {
    if (window.__fail) return no({ code: 'invalid_argument' });
    fn(); notify(); ok();
  }, window.__delay || 0));
  const docRef = (path) => ({
    id: path.split('/').pop(), path,
    get: async () => snapDoc(path, path.split('/').pop()),
    set: (d) => later(() => { store[path] = JSON.parse(JSON.stringify(d)); }),
    update: (d) => later(() => { if (!(path in store)) throw { code: 'invalid_argument' }; store[path] = { ...store[path], ...d }; }),
    delete: () => later(() => { delete store[path]; }),
  });
  const colRef = (name) => ({
    doc: (id) => docRef(name + '/' + id),
    onSnapshot(next) {
      const run = () => next({ docs: Object.keys(store).filter((k) => k.startsWith(name + '/')).map((k) => snapDoc(k, k.split('/')[1])), metadata: { fromCache: false } });
      subs.add(run); setTimeout(run, 0); return () => subs.delete(run);
    },
  });
  const db = { doc: docRef, collection: colRef };
  window.__fakeStore = store;
  window.claude = { use: async (name) => (name === 'db' ? db : null) };
})();
"""


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    server = serve()
    errors = []
    checks = 0

    def check(name):
        nonlocal checks
        checks += 1
        print(f"  ok  {name}")

    def new_page(browser, **kw):
        page = browser.new_page(viewport={"width": 390, "height": 844}, locale="pt-BR", **kw)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" and "fonts.g" not in m.location.get("url", "") else None)
        page.route(re.compile(r"https://fonts\.(googleapis|gstatic)\.com/.*"), lambda r: r.abort())
        # O config real aponta para o Firebase; nos testes ele volta a "não configurado",
        # assim o localhost usa o modo local (sem rede) e o teste do Claude continua igual.
        page.route("**/js/config.js", lambda r: r.fulfill(
            content_type="text/javascript",
            body=re.sub(r'apiKey: "[^"]*"', 'apiKey: "COLE_AQUI"', (ROOT / "js" / "config.js").read_text(encoding="utf-8")),
        ))
        return page

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ---------------- Parte 1: modo local ----------------
        print("Parte 1: modo local")
        page = new_page(browser)
        page.goto(URL)
        expect(page.get_by_role("heading", name="Listas")).to_be_visible()
        check("abre direto no localhost (modo local, sem PIN)")

        page.locator('input[type=file]').set_input_files(str(BACKUP))
        expect(page.get_by_text("28 itens importados")).to_be_visible()
        check("importa o backup do Base44 escolhendo o arquivo")

        page.get_by_role("link", name=re.compile("Mercado de dezembro")).click()
        expect(page.locator(".line")).to_have_count(28)
        check("abre a lista com 28 itens")

        page.get_by_role("button", name="Adicionar item").click()
        expect(page.get_by_text("Escreva o nome do item.")).to_be_visible()
        expect(page.locator(".line")).to_have_count(28)
        check("nome vazio: avisa e não cria")

        for bad in ["abc", "-50", "1e5", "12,50,30", "1,234.56"]:
            page.get_by_label("Nome do item").fill("Banana")
            page.locator("#add-price").fill(bad)
            page.get_by_role("button", name="Adicionar item").click()
            expect(page.get_by_text("Valor inválido").first).to_be_visible()
        expect(page.locator(".line")).to_have_count(28)
        check("valores inválidos (abc, -50, 1e5, 12,50,30, 1,234.56) são recusados com aviso")

        page.locator("#add-price").fill("100000")
        page.get_by_role("button", name="Adicionar item").click()
        expect(page.get_by_text("O valor máximo")).to_be_visible()
        check("valor acima do máximo avisa em vez de cortar calado")

        page.get_by_role("radio", name=re.compile("Hortifruti")).click()
        page.locator("#add-price").fill("7,49")
        page.get_by_role("button", name="Adicionar item").dblclick()
        expect(page.locator(".line", has_text="Banana")).to_have_count(1)
        expect(page.locator(".line", has_text="Banana")).to_contain_text("Hortifruti")
        check("clique duplo cria 1 item só, com a categoria escolhida")

        page.get_by_label("Nome do item").fill("  BANANA ")
        page.get_by_label("Nome do item").press("Enter")
        expect(page.get_by_text("já está nesta lista")).to_be_visible()
        page.get_by_label("Nome do item").fill("")
        check("item repetido (maiúsculas/espaços) é avisado")

        banana = page.locator(".line", has_text="Banana")
        banana.get_by_role("button", name=re.compile("Colocar no carrinho")).click()
        expect(page.locator(".line.is-bought", has_text="Banana")).to_have_count(1)
        expect(page.locator(".receipt-total")).to_contain_text("7,49")
        check("colocar no carrinho soma no total do cupom")

        arroz = page.locator(".line", has_text="Arroz")
        arroz.locator("[data-price]").fill("-7")
        arroz.locator("[data-price]").press("Enter")
        expect(page.get_by_text("Valor inválido").first).to_be_visible()
        expect(page.locator(".line", has_text="Arroz").locator("[data-price]")).to_have_value("")
        check("preço inválido na linha avisa e volta ao valor salvo (não mostra -7)")

        arroz = page.locator(".line", has_text="Arroz")
        arroz.locator("[data-price]").fill("25,90")
        arroz.locator("[data-price]").press("Enter")
        page.locator(".line", has_text="Arroz").get_by_role("button", name=re.compile("Colocar no carrinho")).click()
        expect(page.locator(".receipt-total")).to_contain_text("59,29")
        check("arroz tem 2 pacotes: total 7,49 + 2 × 25,90 = 59,29")

        expect(page.locator(".line", has_text="Pão de forma").locator(".qty-badge")).to_have_text("2×")
        expect(page.locator(".line", has_text="Sabonete").locator("[data-qty]")).to_have_text("6")
        check("quantidade escrita no nome virou quantidade (Pão de forma 2, Sabonete 6)")

        banana = page.locator(".line", has_text="Banana")
        for _ in range(3):
            banana.get_by_role("button", name=re.compile("Aumentar")).click()
        expect(banana.locator("[data-qty]")).to_have_text("4")
        expect(page.locator(".receipt-total")).to_contain_text("81,76")
        banana.get_by_role("button", name=re.compile("Diminuir")).click()
        banana.get_by_role("button", name=re.compile("Diminuir")).click()
        banana.get_by_role("button", name=re.compile("Diminuir")).click()
        expect(banana.locator("[data-qty]")).to_have_text("1")
        expect(banana.get_by_role("button", name=re.compile("Diminuir"))).to_be_disabled()
        page.wait_for_timeout(600)
        page.reload()
        expect(page.locator(".line", has_text="Banana").locator("[data-qty]")).to_have_text("1")
        expect(page.locator(".receipt-total")).to_contain_text("59,29")
        check("botões + e −: toques rápidos somam, total acompanha, − para no 1 e fica salvo")

        page.get_by_label("Nome do item").fill("3 pacotes de bolacha recheada")
        page.get_by_role("button", name="Adicionar item").click()
        expect(page.locator(".line", has_text="Bolacha recheada").locator("[data-qty]")).to_have_text("3")
        check("escrever “3 pacotes de bolacha recheada” cria o item com quantidade 3")

        leite = page.locator(".line", has_text="Leite")
        leite.locator("[data-price]").fill("5,99")
        page.reload()
        expect(page.locator(".line", has_text="Leite").locator("[data-price]")).to_have_value("5,99")
        check("preço digitado e página recarregada logo depois: não se perde")

        busca = page.get_by_label("Procurar item na lista")
        busca.fill("pao")
        expect(page.locator(".line")).to_have_count(1)
        expect(page.locator(".line")).to_contain_text("Pão de forma")
        busca.fill("HIGIENE")
        expect(page.locator(".line.line, .line").first).to_be_visible()
        assert page.locator(".line").count() >= 5
        busca.fill("abacaxi")
        expect(page.get_by_text("Nenhum item com “abacaxi”")).to_be_visible()
        page.get_by_label("Nome do item").fill("Ovo de codorna")
        page.get_by_role("button", name="Adicionar “abacaxi”").click()
        expect(page.locator(".line", has_text="Abacaxi")).to_have_count(1)
        expect(busca).to_have_value("")
        expect(page.get_by_label("Nome do item")).to_have_value("Ovo de codorna")
        page.get_by_label("Nome do item").fill("")
        page.locator(".line", has_text="Abacaxi").get_by_role("button", name=re.compile("Remover")).click()
        page.wait_for_timeout(7300)  # janela do "Desfazer" acaba
        busca.fill("arr")
        page.get_by_role("button", name="Limpar busca").click()
        expect(page.locator(".line")).to_have_count(30)
        check("busca: sem acento acha “Pão”, acha por categoria, item inexistente vira atalho para adicionar")

        page.get_by_role("tab", name="No carrinho").click()
        expect(page.locator(".line")).to_have_count(2)
        page.get_by_role("tab", name="A comprar").click()
        expect(page.locator(".line")).to_have_count(28)
        page.get_by_role("tab", name="Todos").click()
        check("filtros")

        for name in ["Cuscuz", "Maionese"]:
            page.locator(".line", has_text=name).get_by_role("button", name=re.compile("Remover")).click()
        expect(page.get_by_text("2 itens removidos")).to_be_visible()
        page.get_by_role("button", name="Desfazer").click()
        expect(page.locator(".line", has_text="Cuscuz")).to_have_count(1)
        expect(page.locator(".line", has_text="Maionese")).to_have_count(1)
        check("apagar 2 itens seguidos e desfazer traz os 2 de volta")

        page.get_by_role("button", name=re.compile("Definir mercado")).click()
        page.locator("#st-name").fill("Assaí")
        page.go_back()
        expect(page.locator("#store-dialog")).not_to_be_visible()
        check("voltar do navegador fecha a janela do mercado")
        page.go_forward()
        page.get_by_role("button", name=re.compile("Definir mercado")).click()
        page.locator("#st-name").fill("Assaí")
        page.locator("#store-dialog button[type=submit]").click()
        expect(page.get_by_role("button", name=re.compile("Assaí"))).to_be_visible()
        check("definir mercado da lista")

        # Fechamento da compra: valor pago no caixa (com descontos) e observação
        page.get_by_role("button", name=re.compile("Fechar a compra")).click()
        page.locator("#cl-paid").fill("abc")
        page.locator("#closing-dialog button[type=submit]").click()
        expect(page.locator("#cl-error")).to_be_visible()
        expect(page.locator("#closing-dialog")).to_be_visible()
        page.locator("#cl-paid").fill("10,00")
        page.locator("#cl-note").fill("Desconto do cartão no arroz")
        page.locator("#closing-dialog button[type=submit]").click()
        expect(page.locator("#closing-dialog")).not_to_be_visible()
        expect(page.locator(".closing-paid")).to_contain_text("10,00")
        expect(page.locator(".closing-note")).to_have_text("Desconto do cartão no arroz")
        expect(page.locator(".closing-diff")).to_contain_text("Economia")
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(300)
        page.screenshot(path=str(SHOTS / "fechamento.png"))
        page.reload()
        expect(page.locator(".closing-note")).to_have_text("Desconto do cartão no arroz")
        page.goto(URL + "#inicio")
        expect(page.locator(".tag-card")).to_contain_text("valor pago no caixa")
        expect(page.locator(".tag-card")).to_contain_text("10")
        page.go_back()
        page.get_by_role("button", name="Editar fechamento da compra").click()
        expect(page.locator("#cl-paid")).to_have_value("10,00")
        expect(page.locator("#cl-error")).to_be_hidden()
        page.locator("#cl-paid").fill("")
        page.locator("#cl-note").fill("")
        page.locator("#closing-dialog button[type=submit]").click()
        expect(page.get_by_role("button", name=re.compile("Fechar a compra"))).to_be_visible()
        check("fechamento: valor inválido avisa na janela, valor pago e observação ficam salvos e valem no gasto do mês")
        page.screenshot(path=str(SHOTS / "lista.png"))

        # Nova lista copiando a anterior, mercado com outra grafia
        page.locator('a.ghost-btn[href="#inicio"]').click()
        page.get_by_role("button", name="Nova lista").click()
        page.locator("#nl-name").fill("")
        page.locator("#new-list-dialog button[type=submit]").click()
        expect(page.get_by_text("Dê um nome para a lista.")).to_be_visible()
        page.locator("#nl-name").fill("Mercado de novembro")
        page.locator("#nl-store").fill("assaí ")
        page.locator("#nl-month").fill("2026-11")
        page.locator("#new-list-dialog button[type=submit]").click()
        expect(page.locator(".line")).to_have_count(30)
        expect(page.locator(".line.is-bought")).to_have_count(0)
        check("nova lista exige nome e copia os itens desmarcados")

        # Sugestão de preço não se mistura com o que se digita
        page.locator(".line", has_text="Arroz").get_by_role("button", name=re.compile("Remover")).click()
        page.get_by_label("Nome do item").fill("2 pacotes de arroz")
        expect(page.locator(".hint")).to_contain_text("25,90")
        page.locator("#add-price").click()
        page.keyboard.type("8")
        expect(page.locator("#add-price")).to_have_value("8")
        page.get_by_role("button", name="Adicionar item").click()
        expect(page.locator(".line", has_text="Arroz").locator("[data-price]")).to_have_value("8,00")
        check("sugestão de último preço não se mistura: digitou 8, salvou 8,00")

        page.get_by_label("Nome do item").fill("Tomate")
        page.get_by_role("button", name="Adicionar item").click()
        expect(page.locator(".line", has_text="Tomate")).to_have_count(1)
        page.get_by_label("Nome do item").fill("Cuscuz")
        expect(page.locator(".hint")).to_have_count(0)
        page.get_by_label("Nome do item").fill("")
        page.locator(".line", has_text="Arroz").get_by_role("button", name=re.compile("Colocar no carrinho")).click()
        check("item sem preço anterior não mostra sugestão")

        page.get_by_role("radio", name=re.compile("Limpeza")).click()
        page.get_by_label("Nome do item").fill("Leite")
        expect(page.get_by_role("radio", name=re.compile("Limpeza"))).to_have_attribute("aria-checked", "true")
        check("categoria escolhida pela pessoa não é trocada pela sugestão")
        page.get_by_label("Nome do item").fill("Sabão em pó")
        page.locator('a[href="#comparar"]').click()
        page.go_back()
        expect(page.get_by_label("Nome do item")).to_have_value("")
        check("rascunho do item não passa para outra tela/lista")

        page.get_by_role("link", name="Comparar").click()
        expect(page.locator(".history li")).to_have_count(2)
        page.screenshot(path=str(SHOTS / "comparar.png"), full_page=True)
        check("comparar mostra 2 meses")

        page.get_by_role("link", name="Mercados").click()
        expect(page.locator(".bars li")).to_have_count(1)
        check("“Assaí” e “assaí ” contam como o mesmo mercado")
        page.screenshot(path=str(SHOTS / "mercados.png"), full_page=True)

        page.goto(URL + "#lista-%")
        expect(page.get_by_role("heading", name="Listas")).to_be_visible()
        page.goto(URL + "#lista-nao-existe")
        expect(page.get_by_text("Lista não encontrada")).to_be_visible()
        check("endereço quebrado ou lista inexistente não quebram o app")

        page.goto(URL + "#inicio")
        page.get_by_role("link", name=re.compile("Mercado de novembro")).click()
        page.get_by_role("button", name=re.compile("Excluir")).click()
        page.locator("#confirm-dialog button[value=cancel]").click()
        expect(page.locator(".line")).to_have_count(31)  # 30 copiados - arroz + arroz novo + tomate
        page.get_by_role("button", name=re.compile("Excluir")).click()
        page.locator("#confirm-dialog button[value=ok]").click()
        expect(page.locator(".ticket")).to_have_count(1)
        check("excluir lista pede confirmação")

        page.screenshot(path=str(SHOTS / "inicio.png"), full_page=True)
        assert page.evaluate("document.documentElement.scrollWidth") <= 390, "página mais larga que a tela"
        check("nada estoura a largura de 390 px")

        dark = new_page(browser, color_scheme="dark")
        dark.goto(URL)
        dark.locator('input[type=file]').set_input_files(str(BACKUP))
        expect(dark.locator(".ticket")).to_have_count(1)
        dark.screenshot(path=str(SHOTS / "inicio-escuro.png"))
        dark.locator(".ticket").first.click()
        dark.screenshot(path=str(SHOTS / "lista-escura.png"))
        dark.close()
        wide = new_page(browser)
        wide.set_viewport_size({"width": 1100, "height": 900})
        wide.goto(URL)
        wide.locator('input[type=file]').set_input_files(str(BACKUP))
        expect(wide.locator(".ticket")).to_have_count(1)
        wide.screenshot(path=str(SHOTS / "inicio-largo.png"))
        wide.close()

        # ---------------- Parte 2: dentro do Claude (banco falso) ----------------
        print("Parte 2: dentro do Claude, com PIN")
        claude = new_page(browser)
        claude.add_init_script(FAKE_CLAUDE)
        claude.goto(URL)
        expect(claude.get_by_text("Crie o PIN da família")).to_be_visible()
        for k in "1234":
            claude.get_by_role("button", name=k, exact=True).click()
        expect(claude.get_by_text("Repita o PIN")).to_be_visible()
        claude.keyboard.type("1299")
        expect(claude.get_by_text("Os PINs não batem")).to_be_visible()
        check("PIN de 4 dígitos: repetir diferente avisa e recomeça")
        claude.screenshot(path=str(SHOTS / "pin.png"))
        claude.keyboard.type("1234")
        claude.keyboard.type("1234")
        expect(claude.get_by_role("heading", name="Listas")).to_be_visible()
        stored = claude.evaluate("JSON.stringify(window.__fakeStore['config/pin'])")
        assert "1234" not in stored, "PIN guardado em texto puro"
        check("cria o PIN e entra; o banco guarda só o hash, nunca o PIN")

        claude.get_by_role("button", name=re.compile("Sair")).click()
        claude.locator("#confirm-dialog button[value=ok]").click()
        expect(claude.get_by_text("Digite o PIN")).to_be_visible()
        claude.keyboard.type("0000")
        expect(claude.get_by_text("PIN incorreto")).to_be_visible()
        claude.keyboard.type("1234")
        expect(claude.get_by_role("heading", name="Listas")).to_be_visible()
        check("sair, PIN errado avisa, PIN certo entra")

        claude.get_by_role("button", name=re.compile("Nova lista|Criar a primeira")).first.click()
        claude.locator("#nl-store").fill("Atacadão")
        claude.locator("#new-list-dialog button[type=submit]").click()
        claude.get_by_label("Nome do item").fill("Café")
        claude.locator("#add-price").fill("18,90")
        claude.get_by_role("button", name="Adicionar item").click()
        expect(claude.locator(".line", has_text="Café")).to_have_count(1)
        claude.wait_for_timeout(200)
        saved = claude.evaluate("Object.keys(window.__fakeStore).filter(k => k.startsWith('itens/')).length")
        assert saved == 1, saved
        check("no modo Claude a lista e o item são gravados no banco da página")

        # Banco lento (800 ms) como o real: toques no + não se perdem nem voltam atrás
        claude.evaluate("window.__delay = 800")
        cafe = claude.locator(".line", has_text="Café")
        cafe.get_by_role("button", name=re.compile("Aumentar")).click()
        cafe.get_by_role("button", name=re.compile("Aumentar")).click()
        expect(cafe.locator("[data-qty]")).to_have_text("3")
        claude.wait_for_timeout(600)
        expect(cafe.locator("[data-qty]")).to_have_text("3")
        cafe.get_by_role("button", name=re.compile("Aumentar")).click()
        expect(cafe.locator("[data-qty]")).to_have_text("4")
        claude.wait_for_timeout(1600)
        expect(cafe.locator("[data-qty]")).to_have_text("4")
        saved_qty = claude.evaluate("Object.entries(window.__fakeStore).find(([k, v]) => k.startsWith('itens/') && v.name === 'Café')[1].qty")
        assert saved_qty == 4, saved_qty
        check("banco lento: + + (espera) + mostra e grava 4, sem voltar atrás")

        # Banco recusa: o check volta e o item já salvo não é devolvido ao campo
        claude.evaluate("window.__fail = true")
        cafe.get_by_role("button", name=re.compile("Colocar no carrinho")).click()
        expect(claude.get_by_text("Sem permissão")).to_be_visible()
        expect(claude.locator(".line.is-bought", has_text="Café")).to_have_count(0)
        expect(claude.get_by_label("Nome do item")).to_have_value("")
        check("gravação recusada: o check volta ao que está salvo e o aviso é verdadeiro")
        claude.evaluate("window.__fail = false; window.__delay = 0")
        browser.close()

    server.shutdown()
    if errors:
        print("\nErros no console:")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    print(f"\n{checks} verificações passaram, sem erros no console.")


if __name__ == "__main__":
    main()
