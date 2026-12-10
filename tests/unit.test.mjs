// Testes das funções puras e do repositório. Rodar com:  node --test tests/unit.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanText, formatBRL, isValidMonth, monthLabel, nameKey, priceToInput, readPrice, toPrice } from "../js/format.js";
import { buildClosing, buildItem, buildList, LIMITS, ValidationError } from "../js/records.js";
import { CATEGORIES } from "../js/categories.js";
import { createRepository } from "../js/repository.js";
import { createPriceSaver } from "../js/price-saver.js";
import {
  filterItems, hasItemNamed, listSpent, monthSpent, paidOf,
  categoryTotals, distinctStores, itemHistory, listsWithTotals, monthlyTotals, orderForShopping, priceComparison, storeTotals, summarize,
} from "../js/stats.js";

test("readPrice aceita formatos brasileiros", () => {
  for (const [text, value] of [["12,50", 12.5], ["12.50", 12.5], ["12,5", 12.5], ["7", 7], ["R$ 1.234,56", 1234.56], ["1.234", 1234], ["1.000.000", null], ["", 0], ["  3,99 ", 3.99]]) {
    const result = readPrice(text);
    if (value === null) assert.equal(result.ok, false, text);
    else assert.deepEqual(result, { ok: true, value }, text);
  }
});

test("readPrice recusa com mensagem o que não é preço", () => {
  for (const text of ["abc", "-50", "1e5", "12,50,30", "1,234.56", "1.2.3", "<script>1</script>", "12,", "9999999,99", "9".repeat(400)]) {
    const result = readPrice(text);
    assert.equal(result.ok, false, text);
    assert.ok(result.message.length > 5, text);
  }
  assert.match(readPrice("100000").message, /máximo/);
});

test("toPrice nunca falha", () => {
  assert.equal(toPrice(12.345), 12.35);
  assert.equal(toPrice(-3), 0);
  assert.equal(toPrice(Number.NaN), 0);
  assert.equal(toPrice(Infinity), 0);
  assert.equal(toPrice("abc"), 0);
  assert.equal(toPrice(1e9), 99999.99);
});

test("priceToInput e formatBRL", () => {
  assert.equal(priceToInput(12.5), "12,50");
  assert.equal(priceToInput(0), "");
  assert.equal(priceToInput(0.004), "");
  assert.match(formatBRL(1234.5), /1\.234,50/);
});

test("meses", () => {
  assert.equal(isValidMonth("2026-12"), true);
  assert.equal(isValidMonth("2026-13"), false);
  assert.equal(monthLabel("2027-01"), "Janeiro 2027");
  assert.equal(monthLabel("lixo"), "");
});

test("nameKey ignora maiúsculas, espaços e acentos", () => {
  assert.equal(nameKey("  Açúcar   Cristal "), "acucar cristal");
  assert.equal(nameKey("ARROZ"), nameKey("arroz"));
});

test("cleanText corta sem quebrar emoji", () => {
  const cut = cleanText("a" + "😀".repeat(60), 10);
  assert.equal(Array.from(cut).length, 10);
  assert.ok(!/[\uD800-\uDBFF]$/.test(cut));
});

test("buildList e buildItem validam e limpam", () => {
  assert.throws(() => buildList({ name: "   ", month: "2026-12" }), ValidationError);
  assert.throws(() => buildList({ name: "X", month: "mês errado" }), /Escolha o mês/);
  const list = { id: "L1", ...buildList({ name: " Mercado ", store: "  Assaí " }) };
  assert.equal(list.name, "Mercado");
  assert.match(list.month, /^\d{4}-\d{2}$/);
  assert.throws(() => buildItem({ list, name: "" }), ValidationError);
  assert.throws(() => buildItem({ list, name: "Arroz", price: "-5" }), /Valor inválido/);
  const item = buildItem({ list, name: "x".repeat(200), category: "inventada", price: "12,50" });
  assert.equal(item.name.length, LIMITS.itemName);
  assert.equal(item.category, "outros");
  assert.equal(item.price, 12.5);
  assert.equal(new ValidationError("x").name, "ValidationError");
});

const items = [
  { id: "1", list_id: "A", month: "2026-11", store: "Assaí", name: "Arroz", category: "mercearia", price: 20, is_bought: true, created_at: 1 },
  { id: "2", list_id: "A", month: "2026-11", store: "Assaí", name: "Leite", category: "laticinios", price: 5, is_bought: false, created_at: 2 },
  { id: "3", list_id: "B", month: "2026-12", store: "Extra", name: "arroz", category: "mercearia", price: 25, is_bought: true, created_at: 3 },
  { id: "4", list_id: "B", month: "2026-12", store: "extra ", name: "Café", category: "bebidas", price: 0, is_bought: true, created_at: 4 },
  { id: "5", list_id: "C", month: "2026-12", store: "EXTRA", name: "Leite", category: "laticinios", price: 0.1, is_bought: true, created_at: 5 },
];

test("summarize soma sem erro de centavos e mede progresso por itens", () => {
  assert.deepEqual(summarize(items.filter((i) => i.list_id === "A")), { count: 2, bought: 1, planned: 25, spent: 20, remaining: 5, progress: 0.5 });
  const cents = [0.1, 0.1, 0.1].map((price) => ({ price, is_bought: true }));
  assert.equal(summarize(cents).spent, 0.3);
  assert.equal(summarize([]).progress, 0);
});

test("ordem de compra e listas mais recentes primeiro", () => {
  assert.deepEqual(orderForShopping(items.filter((i) => i.list_id === "A")).map((i) => i.id), ["2", "1"]);
  const lists = [{ id: "A", month: "2026-11", created_at: 1 }, { id: "B", month: "2026-12", created_at: 2 }];
  assert.deepEqual(listsWithTotals(lists, items).map((l) => l.id), ["B", "A"]);
});

test("totais por mês e categoria contam só o comprado", () => {
  assert.deepEqual(monthlyTotals(items), [
    { month: "2026-11", total: 20, count: 1 },
    { month: "2026-12", total: 25.1, count: 3 },
  ]);
  assert.deepEqual(categoryTotals(items, "2026-12")[0], { category: "mercearia", total: 25 });
});

test("mercado com maiúsculas ou espaço diferente é o mesmo mercado", () => {
  const totals = storeTotals(items);
  assert.deepEqual(totals.map((s) => s.store), ["Extra", "Assaí"]);
  assert.equal(totals[0].count, 3);
  assert.deepEqual(distinctStores([{ store: "Extra" }, { store: "extra " }, { store: "Assaí" }]), ["Assaí", "Extra"]);
});

test("priceComparison junta o mesmo item em mercados diferentes", () => {
  const result = priceComparison(items); // Leite do Assaí não foi comprado: só o arroz entra
  assert.equal(result.length, 1);
  const arroz = result.find((r) => r.name === "arroz");
  assert.equal(arroz.savings, 5);
  assert.equal(arroz.prices[0].store, "Assaí");
  assert.equal(priceComparison([items[2], { ...items[2], id: "9", store: "extra", price: 20, created_at: 9 }]).length, 0);
});

test("itemHistory guarda o último preço conhecido", () => {
  const history = itemHistory(items);
  assert.equal(history.get("arroz").price, 25);
  assert.equal(history.get("cafe").price, 0);
});

test("firestore.rules bate com categorias, campos e limites do JS", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  for (const c of CATEGORIES) assert.ok(rules.includes(`'${c.value}'`), `categoria ${c.value} nas regras`);
  const list = buildList({ name: "x", month: "2026-12", store: "" });
  for (const key of Object.keys(list)) assert.ok(rules.includes(`'${key}'`), `campo de lista ${key}`);
  const item = buildItem({ list: { id: "L", ...list }, name: "x" });
  for (const key of Object.keys(item)) assert.ok(rules.includes(`'${key}'`), `campo de item ${key}`);
  assert.ok(rules.includes(`textUpTo(d.name, ${LIMITS.listName})`));
  assert.ok(rules.includes(`textUpTo(d.name, ${LIMITS.itemName})`));
  assert.ok(rules.includes(`textUpTo(d.store, ${LIMITS.store})`));
  assert.ok(rules.includes("d.price <= 99999.99"));
  for (const key of Object.keys(buildClosing({ paid: "", note: "" }))) assert.ok(rules.includes(`'${key}'`), `campo de fechamento ${key}`);
  assert.ok(rules.includes(`textUpTo(d.note, ${LIMITS.note})`));
  assert.ok(rules.includes("d.paid <= 99999.99"));
});

// ---------- Repositório com um backend falso ----------

function fakeBackend({ fail = false } = {}) {
  let n = 0;
  const db = { listas: {}, itens: {} };
  let push = () => {};
  const backend = {
    writes: [],
    newId: () => `id${++n}`,
    onWriteError() {},
    async write(ops) {
      if (fail) throw new Error("falhou");
      backend.writes.push(ops);
      for (const op of ops) {
        if (op.type === "set") db[op.collection][op.id] = op.data;
        if (op.type === "update") db[op.collection][op.id] = { ...db[op.collection][op.id], ...op.data };
        if (op.type === "delete") delete db[op.collection][op.id];
      }
      push();
    },
    listen(onData) {
      push = () => onData({
        lists: Object.entries(db.listas).map(([id, d]) => ({ id, ...d })),
        items: Object.entries(db.itens).map(([id, d]) => ({ id, ...d })),
      });
      push();
      return () => {};
    },
    auth: {},
  };
  return backend;
}

test("repositório: criar, copiar, mercado, apagar e desfazer", async () => {
  const repo = createRepository(fakeBackend());
  repo.start();
  const a = await repo.createList({ name: "Dezembro", month: "2026-12", store: "Assaí" });
  await repo.addItem(a, { name: "Arroz", price: "25,90", category: "mercearia" });
  await repo.addItem(a, { name: "Leite", price: "", category: "laticinios" });
  await assert.rejects(repo.addItem(a, { name: "Pão", price: "abc" }), /Valor inválido/);
  await assert.rejects(repo.createList({ name: "X", month: "2027-01" }, "nao-existe"), /não existe/);

  const b = await repo.createList({ name: "Janeiro", month: "2027-01", store: "Extra" }, a);
  const copied = repo.state.items.filter((i) => i.list_id === b);
  assert.equal(copied.length, 2);
  assert.ok(copied.every((i) => !i.is_bought && i.store === "Extra" && i.month === "2027-01"));
  assert.equal(copied.find((i) => i.name === "Arroz").price, 25.9);

  await repo.updateListStore(a, "  Atacadão ");
  assert.ok(repo.state.items.filter((i) => i.list_id === a).every((i) => i.store === "Atacadão"));

  const leite = repo.state.items.find((i) => i.list_id === a && i.name === "Leite");
  await repo.setPrice(leite.id, "4,49");
  assert.equal(repo.state.items.find((i) => i.id === leite.id).price, 4.49);
  await assert.rejects(repo.setPrice(leite.id, "-4"), /Valor inválido/);

  await repo.deleteItems([leite.id]);
  assert.equal(repo.state.items.some((i) => i.id === leite.id), false);
  assert.equal(await repo.restoreItems([leite]), 1);
  assert.equal(repo.state.items.find((i) => i.id === leite.id).store, "Atacadão");

  await repo.deleteList(a);
  assert.equal(repo.state.lists.length, 1);
  assert.equal(repo.state.items.filter((i) => i.list_id === a).length, 0);
});

test("repositório: importação pula registros quebrados sem derrubar tudo", async () => {
  const repo = createRepository(fakeBackend());
  repo.start();
  await assert.rejects(repo.importBackup(null), ValidationError);
  await assert.rejects(repo.importBackup({ listas: [null], itens: [] }), /Nenhuma lista válida/);
  const result = await repo.importBackup({
    listas: [null, { old_id: "L1", name: "Dez", month: "2026-12" }, { name: "Sem id", month: "2026-12" }, { old_id: "L2", name: "", month: "2026-12" }],
    itens: [null, { list_old_id: "L1", name: "Arroz", category: "mercearia" }, { name: "Sem lista" }, { list_old_id: "L1", name: "" }, { list_old_id: "L1", name: "Feijão", price: -3 }],
  });
  assert.deepEqual(result, { lists: 1, items: 1, skipped: 7 }); // Feijão com preço -3 é pulado, não vira 0
});

test("repositório: erro do backend chega a quem chamou", async () => {
  const repo = createRepository(fakeBackend({ fail: true }));
  repo.start();
  await assert.rejects(repo.createList({ name: "X", month: "2026-12" }), /falhou/);
});

// ---------- Salvamento de preço ----------

test("price-saver nunca descarta a última edição", async () => {
  const saved = [];
  let release;
  const saver = createPriceSaver({
    delay: 5,
    save: (id, text) => {
      saved.push(text);
      return new Promise((r) => (release = r));
    },
    onInvalid: () => {},
    onError: () => {},
  });
  saver.commit("a", "10,00"); // começa a gravar e fica esperando o "servidor"
  saver.commit("a", "11,00"); // chega enquanto a primeira ainda não terminou
  assert.deepEqual(saved, ["10,00"]);
  release();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(saved, ["10,00", "11,00"]);
});

test("price-saver avisa valor inválido e não grava", () => {
  const messages = [];
  const saver = createPriceSaver({ save: () => assert.fail("não devia gravar"), onInvalid: (m) => messages.push(m), onError: () => {} });
  saver.typing("a", "12,"); // ainda digitando: não grava nem avisa
  saver.commit("a", "-7");
  assert.equal(messages.length, 1);
});

// ---------- Quantidade ----------

test("splitQuantity entende a quantidade escrita no nome", async () => {
  const { splitQuantity } = await import("../js/format.js");
  const cases = [
    ["Pão de forma — 2 unidades", "Pão de forma", 2],
    ["Arroz — 2 pacotes", "Arroz", 2],
    ["Sal — 1 pacote", "Sal", 1],
    ["2 pão de forma", "Pão de forma", 2],
    ["3 pacotes de bolacha", "Bolacha", 3],
    ["Coca x2", "Coca", 2],
    ["12 ovos", "Ovos", 12],
    ["Leite 1L", "Leite 1L", 1],
    ["100 balas", "100 balas", 1],
    ["0 ovos", "0 ovos", 1],
    ["3 Corações café", "3 Corações café", 1],
    ["7 Up", "7 Up", 1],
    ["2L Coca-Cola", "2L Coca-Cola", 1],
    ["1 kg de arroz", "1 kg de arroz", 1],
    ["5 kg arroz", "5 kg arroz", 1],
    ["2x Coca", "Coca", 2],
    ["2 xampus", "Xampus", 2],
    ["10 xícaras descartáveis", "Xícaras descartáveis", 10],
  ];
  for (const [text, name, qty] of cases) assert.deepEqual(splitQuantity(text), { name, qty }, text);
});

test("total usa preço da unidade × quantidade (itens antigos sem qty contam 1)", () => {
  const rows = [
    { price: 5.49, qty: 2, is_bought: true, month: "2026-12", category: "padaria", store: "X", name: "Pão" },
    { price: 3, is_bought: true, month: "2026-12", category: "padaria", store: "X", name: "Sal" },
  ];
  assert.equal(summarize(rows).spent, 13.98);
  assert.equal(monthlyTotals(rows)[0].total, 13.98);
  assert.equal(categoryTotals(rows, "2026-12")[0].total, 13.98);
  assert.equal(storeTotals(rows)[0].total, 13.98);
});

test("repositório: quantidade, importação separa a quantidade do nome", async () => {
  const repo = createRepository(fakeBackend());
  repo.start();
  const a = await repo.createList({ name: "Dez", month: "2026-12" });
  await repo.addItem(a, { name: "Pão", qty: 2, price: "5,00" });
  const pao = repo.state.items[0];
  assert.equal(pao.qty, 2);
  await repo.setQty(pao.id, 150);
  assert.equal(repo.state.items[0].qty, 99);
  await repo.setQty(pao.id, 0);
  assert.equal(repo.state.items[0].qty, 1);
  const result = await repo.importBackup({
    listas: [{ old_id: "L", name: "Velha", month: "2026-11" }],
    itens: [{ list_old_id: "L", name: "Sabonete — 6 unidades", category: "higiene" }],
  });
  assert.equal(result.items, 1);
  const sab = repo.state.items.find((i) => i.name === "Sabonete");
  assert.equal(sab.qty, 6);
});

test("importação recusa preço inválido e id de lista repetido, sem gravar 0 calado", async () => {
  const repo = createRepository(fakeBackend());
  repo.start();
  const result = await repo.importBackup({
    listas: [{ old_id: "L", name: "A", month: "2026-12" }, { old_id: "L", name: "B", month: "2026-12" }],
    itens: [
      { list_old_id: "L", name: "Ok texto", price: "12,50" },
      { list_old_id: "L", name: "Ok número", price: 3.2 },
      { list_old_id: "L", name: "Ruim", price: "abc" },
      { list_old_id: "L", name: "Negativo", price: -50 },
      { list_old_id: "L", name: "Gigante", price: "1e5" },
    ],
  });
  assert.deepEqual(result, { lists: 1, items: 2, skipped: 4 });
  assert.equal(repo.state.lists.length, 1);
  assert.equal(repo.state.items.find((i) => i.name === "Ok texto").price, 12.5);
});

test("busca: filtro + texto sem acento, categoria e item já existente", () => {
  const rows = [
    { id: "a", name: "Pão de forma", category: "padaria", is_bought: false, created_at: 1 },
    { id: "b", name: "Açúcar cristal", category: "mercearia", is_bought: true, created_at: 2 },
    { id: "c", name: "Leite integral", category: "laticinios", is_bought: false, created_at: 3 },
  ];
  const label = (i) => ({ padaria: "Padaria", mercearia: "Mercearia", laticinios: "Laticínios" })[i.category];
  const names = (opts) => filterItems(rows, { categoryLabel: label, ...opts }).map((i) => i.id);
  assert.deepEqual(names({ searchKey: nameKey("PAO") }), ["a"]);
  assert.deepEqual(names({ searchKey: nameKey("acucar") }), ["b"]);
  assert.deepEqual(names({ searchKey: nameKey("laticinios") }), ["c"]);
  assert.deepEqual(names({ filter: "pending", searchKey: nameKey("acucar") }), []);
  assert.deepEqual(names({ filter: "bought" }), ["b"]);
  assert.equal(hasItemNamed(rows, "  LEITE   integral "), true);
  assert.equal(hasItemNamed(rows, "2 pão de forma"), true);
  assert.equal(hasItemNamed(rows, "abacaxi"), false);
});

test("fechamento: valor pago no caixa e observação", async () => {
  assert.deepEqual(buildClosing({ paid: "598,40", note: "  desconto   do cartão " }), { paid: 598.4, note: "desconto do cartão" });
  assert.deepEqual(buildClosing({ paid: "", note: "" }), { paid: null, note: "" });
  assert.deepEqual(buildClosing({ paid: "  ", note: undefined }), { paid: null, note: "" });
  assert.equal(buildClosing({ paid: "0", note: "" }).paid, 0);
  assert.equal(buildClosing({ paid: 12.345, note: "" }).paid, 12.35);
  assert.throws(() => buildClosing({ paid: "abc", note: "" }), ValidationError);
  assert.throws(() => buildClosing({ paid: "-5", note: "" }), ValidationError);
  assert.equal(buildClosing({ paid: "", note: "x".repeat(500) }).note.length, LIMITS.note);
  assert.equal(buildClosing({ paid: "", note: " Leite  -2,00 \r\n\n Arroz -5,00 " }).note, "Leite -2,00\nArroz -5,00");

  const repo = createRepository(fakeBackend());
  repo.start();
  const id = await repo.createList({ name: "Dez", month: "2026-12", store: "Max" });
  await repo.addItem(id, { name: "Arroz", qty: 2, price: "20,00" });
  await repo.setBought(repo.state.items[0].id, true);
  await repo.updateListClosing(id, { paid: "35,00", note: "promo" });
  const list = repo.getList(id);
  assert.equal(list.paid, 35);
  assert.equal(list.note, "promo");
  assert.equal(list.store, "Max"); // o resto da lista fica igual
  await assert.rejects(repo.updateListClosing(id, { paid: "xyz", note: "" }), ValidationError);
  assert.equal(repo.getList(id).paid, 35);
  await repo.updateListClosing(id, { paid: "", note: "" }); // limpar volta para a soma dos itens
  assert.equal(paidOf(repo.getList(id)), null);
});

test("gasto do mês usa o valor pago no caixa das listas fechadas", () => {
  const lists = [
    { id: "A", month: "2026-12", paid: 90 },
    { id: "B", month: "2026-12", paid: null },
    { id: "C", month: "2026-11" },
  ];
  const rows = [
    { list_id: "A", month: "2026-12", price: 50, qty: 2, is_bought: true },
    { list_id: "B", month: "2026-12", price: 10, qty: 1, is_bought: true },
    { list_id: "B", month: "2026-12", price: 99, qty: 1, is_bought: false },
    { list_id: "C", month: "2026-11", price: 7.5, qty: 2, is_bought: true },
  ];
  const cards = listsWithTotals(lists, rows);
  assert.equal(listSpent(cards.find((l) => l.id === "A"), cards.find((l) => l.id === "A").totals), 90);
  assert.equal(monthSpent(cards, "2026-12"), 100);
  assert.deepEqual(monthlyTotals(rows, lists).map((m) => [m.month, m.total]), [["2026-11", 15], ["2026-12", 100]]);
  assert.deepEqual(monthlyTotals(rows).map((m) => m.total), [15, 110]); // sem listas, igual a antes
  assert.equal(paidOf({ paid: "90" }), null);
  assert.equal(paidOf({ paid: Number.NaN }), null);
});

test("correções da bancada: preço com zero, comprado em texto, busca por categoria e quantidade do backup", async () => {
  // "0.500" não vira R$ 500,00
  assert.equal(readPrice("0.500").ok, false);
  assert.deepEqual(readPrice("0,50"), { ok: true, value: 0.5 });
  assert.deepEqual(readPrice("1.500"), { ok: true, value: 1500 });
  // "false" em texto não marca como comprado
  const list = { id: "L", month: "2026-12", store: "" };
  assert.equal(buildItem({ name: "X", list, is_bought: "false" }).is_bought, false);
  assert.equal(buildItem({ name: "X", list, is_bought: true }).is_bought, true);
  // busca: "ar" não acha pela categoria; "pad" acha Padaria pelo começo do nome
  const rows = [
    { id: "a", name: "Arroz", category: "mercearia", is_bought: false, created_at: 1 },
    { id: "b", name: "Pão francês", category: "padaria", is_bought: false, created_at: 2 },
    { id: "c", name: "Frango", category: "carnes", is_bought: false, created_at: 3 },
  ];
  const label = (i) => ({ padaria: "Padaria", mercearia: "Mercearia", carnes: "Carnes" })[i.category];
  const ids = (text) => filterItems(rows, { categoryLabel: label, searchKey: nameKey(text) }).map((i) => i.id);
  assert.deepEqual(ids("ar"), ["a"]);
  assert.deepEqual(ids("pad"), ["b"]);
  // backup: quantidade inválida usa a do nome; válida é mantida
  const repo = createRepository(fakeBackend());
  repo.start();
  await repo.importBackup({
    listas: [{ old_id: "L", name: "Velha", month: "2026-11" }],
    itens: [
      { list_old_id: "L", name: "Sabonete — 6 unidades", qty: "abc" },
      { list_old_id: "L", name: "Arroz", qty: 3 },
      { list_old_id: "L", name: "Feijão", qty: 0 },
    ],
  });
  const qty = (name) => repo.state.items.find((i) => i.name === name).qty;
  assert.equal(qty("Sabonete"), 6);
  assert.equal(qty("Arroz"), 3);
  assert.equal(qty("Feijão"), 1);
});

test("itens de lista apagada em outro celular não entram nas contas; import só depois do servidor", () => {
  let send;
  const repo = createRepository({ ...fakeBackend(), listen: (onData) => ((send = onData), () => {}) });
  repo.start();
  send({ lists: [{ id: "L", name: "A", month: "2026-12", store: "", created_at: 1 }], items: [
    { id: "i1", list_id: "L", name: "Ok", month: "2026-12", store: "", category: "outros", price: 1, is_bought: true, created_at: 1 },
    { id: "i2", list_id: "SUMIU", name: "Órfão", month: "2026-12", store: "", category: "outros", price: 9, is_bought: true, created_at: 2 },
  ], synced: false });
  assert.deepEqual(repo.state.items.map((i) => i.id), ["i1"]);
  assert.equal(repo.state.synced, false);
  send({ lists: [], items: [], synced: true });
  assert.equal(repo.state.synced, true);
});

test("service worker lista só arquivos que existem e todos os módulos do app", () => {
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const listed = [...sw.matchAll(/^\s+"((?:js|css|icons)\/[^"]+|index\.html|manifest\.webmanifest)",$/gm)].map((m) => m[1]);
  for (const file of listed) assert.doesNotThrow(() => readFileSync(new URL(`../${file}`, import.meta.url)), file);
  const mods = ["app", "backend-claude", "backend-firebase", "backend-local", "categories", "collections", "config", "format", "icons", "pin-lock", "price-saver", "records", "repository", "router", "stats", "ui"];
  for (const m of mods) assert.ok(listed.includes(`js/${m}.js`), m);
  assert.match(sw, /firebasejs\/13\.4\.0\//);
  assert.match(readFileSync(new URL("../js/backend-firebase.js", import.meta.url), "utf8"), /firebasejs\/13\.4\.0\/firebase-firestore\.js/);
});
