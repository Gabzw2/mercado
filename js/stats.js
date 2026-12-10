// Cálculos de totais e comparações a partir das listas e itens em memória.
// Funções puras: recebem dados, devolvem resultados (testadas em tests/unit.test.mjs).

import { nameKey, splitQuantity } from "./format.js";

const byCreated = (a, b) => (a.created_at || 0) - (b.created_at || 0);
const cents = (value) => Math.round((Number(value) || 0) * 100);
/** Valor do item em centavos: preço da unidade × quantidade (itens antigos sem qty contam 1). */
const lineCents = (item) => cents(item.price) * (Number(item.qty) >= 1 ? Math.round(Number(item.qty)) : 1);
const fromCents = (value) => value / 100;

/** Totais de uma coleção de itens. "spent" conta só o que já foi marcado como comprado. */
export function summarize(items) {
  let count = 0;
  let bought = 0;
  let planned = 0;
  let spent = 0;
  for (const item of items) {
    count += 1;
    planned += lineCents(item);
    if (item.is_bought) {
      bought += 1;
      spent += lineCents(item);
    }
  }
  return {
    count,
    bought,
    planned: fromCents(planned),
    spent: fromCents(spent),
    remaining: fromCents(Math.max(0, planned - spent)),
    progress: count ? bought / count : 0, // fração de itens marcados (mesma regra em todas as telas)
  };
}

export function itemsOfList(items, listId) {
  return items.filter((item) => item.list_id === listId);
}

/** Itens na ordem de compra: primeiro o que falta, depois o que já foi comprado. */
export function orderForShopping(items) {
  const pending = items.filter((i) => !i.is_bought).sort(byCreated);
  const bought = items.filter((i) => i.is_bought).sort(byCreated);
  return [...pending, ...bought];
}

/**
 * Filtro da tela da lista: "all" | "pending" | "bought" e busca por nome ou categoria,
 * sem diferenciar maiúsculas e acentos. categoryLabel(item) devolve o nome da categoria.
 */
export function filterItems(items, { filter = "all", searchKey = "", categoryLabel = () => "" } = {}) {
  return orderForShopping(items).filter((item) => {
    if (filter === "pending" && item.is_bought) return false;
    if (filter === "bought" && !item.is_bought) return false;
    if (!searchKey) return true;
    if (nameKey(item.name).includes(searchKey)) return true;
    // Categoria só conta pelo começo do nome e com 3 letras ou mais ("pad" acha Padaria; "ar" não).
    return searchKey.length >= 3 && nameKey(categoryLabel(item)).startsWith(searchKey);
  });
}

/** Já existe um item com esse nome? "2 pão de forma" conta como "Pão de forma" (a quantidade não é nome). */
export function hasItemNamed(items, name) {
  const key = nameKey(splitQuantity(name).name);
  return items.some((i) => nameKey(i.name) === key);
}

/** Listas com seus totais, da mais recente para a mais antiga. */
export function listsWithTotals(lists, items) {
  const grouped = new Map();
  for (const item of items) {
    if (!grouped.has(item.list_id)) grouped.set(item.list_id, []);
    grouped.get(item.list_id).push(item);
  }
  return [...lists]
    .sort((a, b) => b.month.localeCompare(a.month) || (b.created_at || 0) - (a.created_at || 0))
    .map((list) => ({ ...list, totals: summarize(grouped.get(list.id) ?? []) }));
}

/** Valor pago no caixa, se a lista foi fechada com ele; senão null. */
export function paidOf(list) {
  return list && typeof list.paid === "number" && Number.isFinite(list.paid) && list.paid >= 0 ? list.paid : null;
}

/** Gasto de verdade da lista: o valor pago no caixa (com descontos) ou a soma dos itens comprados. */
export function listSpent(list, totals) {
  return paidOf(list) ?? totals.spent;
}

/** Gasto de um mês somando as listas: as fechadas contam o valor pago no caixa. */
export function monthSpent(listsWithTotals, month) {
  return fromCents(
    listsWithTotals.filter((l) => l.month === month).reduce((sum, l) => sum + cents(listSpent(l, l.totals)), 0),
  );
}

/**
 * Gasto (itens comprados) por mês, do mais antigo para o mais recente.
 * Com as listas, as que têm valor pago no caixa contam esse valor no lugar dos itens.
 */
export function monthlyTotals(items, lists = []) {
  const paidLists = new Map(lists.filter((l) => paidOf(l) !== null && l.month).map((l) => [l.id, l]));
  const map = new Map();
  const rowOf = (month) => {
    const row = map.get(month) ?? { month, total: 0, count: 0 };
    map.set(month, row);
    return row;
  };
  for (const list of paidLists.values()) rowOf(list.month).total += cents(paidOf(list));
  for (const item of items) {
    if (!item.is_bought || !item.month) continue;
    const row = rowOf(item.month);
    if (!paidLists.has(item.list_id)) row.total += lineCents(item);
    row.count += 1;
  }
  return [...map.values()]
    .map((row) => ({ ...row, total: fromCents(row.total) }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** Gasto por categoria num mês, do maior para o menor. */
export function categoryTotals(items, month) {
  const map = new Map();
  for (const item of items) {
    if (!item.is_bought || item.month !== month) continue;
    map.set(item.category, (map.get(item.category) ?? 0) + lineCents(item));
  }
  return [...map.entries()]
    .map(([category, total]) => ({ category, total: fromCents(total) }))
    .sort((a, b) => b.total - a.total);
}

/** "Extra", "extra " e "EXTRA" são o mesmo mercado; aparece a primeira grafia encontrada. */
function storeName(item) {
  return (item.store || "").trim();
}

/** Gasto por mercado (itens comprados), do maior para o menor. */
export function storeTotals(items) {
  const map = new Map();
  for (const item of items) {
    const store = storeName(item);
    if (!item.is_bought || !store) continue;
    const key = nameKey(store);
    const row = map.get(key) ?? { store, total: 0, count: 0 };
    row.total += lineCents(item);
    row.count += 1;
    map.set(key, row);
  }
  return [...map.values()]
    .map((row) => ({ ...row, total: fromCents(row.total) }))
    .sort((a, b) => b.total - a.total);
}

/**
 * Mesmo item comprado em mercados diferentes (compara o preço da UNIDADE). Usa o preço mais recente de cada mercado
 * e ignora preço zero (item marcado sem valor anotado).
 */
export function priceComparison(items) {
  const products = new Map();
  const recentFirst = items
    .filter((i) => i.is_bought && storeName(i) && Number(i.price) > 0)
    .sort((a, b) => byCreated(b, a));
  for (const item of recentFirst) {
    const key = nameKey(item.name);
    const storeKey = nameKey(item.store);
    const product = products.get(key) ?? { name: item.name.trim(), prices: new Map() };
    if (!product.prices.has(storeKey)) product.prices.set(storeKey, { store: storeName(item), price: Number(item.price) });
    products.set(key, product);
  }
  return [...products.values()]
    .filter((p) => p.prices.size > 1)
    .map((p) => {
      const prices = [...p.prices.values()].sort((a, b) => a.price - b.price);
      return { name: p.name, prices, savings: fromCents(cents(prices[prices.length - 1].price) - cents(prices[0].price)) };
    })
    .sort((a, b) => b.savings - a.savings);
}

/** Histórico para sugerir itens: nome mais recente, categoria e último preço anotado. */
export function itemHistory(items) {
  const map = new Map();
  for (const item of [...items].sort(byCreated)) {
    const key = nameKey(item.name);
    if (!key) continue;
    const prev = map.get(key);
    map.set(key, {
      name: item.name.trim(),
      category: item.category,
      qty: Number(item.qty) >= 1 ? Math.round(Number(item.qty)) : 1,
      price: Number(item.price) > 0 ? Number(item.price) : prev?.price ?? 0,
    });
  }
  return map;
}

export function distinctStores(lists) {
  const seen = new Map();
  for (const list of lists) {
    const store = (list.store || "").trim();
    if (store && !seen.has(nameKey(store))) seen.set(nameKey(store), store);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
