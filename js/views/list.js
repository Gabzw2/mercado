// Tela de uma lista, desenhada como um cupom fiscal: itens com pontilhado até o preço,
// total no rodapé e a barra de adicionar presa embaixo.

import { CATEGORIES, getCategory } from "../categories.js";

export const SEARCH_MAX = 80;
import { icons } from "../icons.js";
import { formatBRL, MAX_QTY, monthLabel, nameKey, priceToInput, splitQuantity, toQty } from "../format.js";
import { LIMITS } from "../records.js";
import { filterItems, hasItemNamed, itemsOfList, paidOf, summarize } from "../stats.js";
import { esc } from "../ui.js";
import { meter, priceTag } from "./parts.js";

const FILTERS = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "A comprar" },
  { value: "bought", label: "No carrinho" },
];

export function suggestionText(price) {
  return `Último preço: ${formatBRL(price)}. Deixe em branco para usar.`;
}

export function renderList(list, allItems, { filter, searchText = "", draftCategory, suggestions, suggestedPrice }) {
  if (!list) {
    return `
      <section class="band body">
        <div class="empty">
          <p class="h3">Lista não encontrada</p>
          <p class="muted">Ela pode ter sido excluída.</p>
          <a class="btn" href="#inicio">Voltar para as listas</a>
        </div>
      </section>`;
  }

  const items = itemsOfList(allItems, list.id);
  const t = summarize(items);
  const searchKey = nameKey(splitQuantity(searchText).name); // "2 pão" procura "pão"
  const categoryLabel = (item) => getCategory(item.category).label;
  const byFilter = filterItems(items, { filter });
  const visible = filterItems(items, { filter, searchKey, categoryLabel });

  return `
    <section class="band hero hero-slim">
      <div class="hero-top">
        <a class="ghost-btn" href="#inicio">${icons.back(16)} Listas</a>
        <button type="button" class="ghost-btn" data-action="delete-list">${icons.trash(15)} Excluir</button>
      </div>
      <h1 class="h1">${esc(list.name)}</h1>
      <div class="hero-meta">
        <span>${esc(monthLabel(list.month))}</span>
        <button type="button" class="chip-btn" data-action="open-store">${icons.store(14)} <span class="clip">${esc(list.store || "Definir mercado")}</span> ${icons.pencil(12)}</button>
      </div>
    </section>

    <section class="band body">
      <div class="receipt">
        <div class="receipt-head">
          <div>
            <p class="r-title">Cupom de compra</p>
            <p class="muted small">${t.bought} de ${t.count} no carrinho · previsto ${formatBRL(t.planned)}</p>
          </div>
          ${priceTag(t.spent, "tp-md")}
        </div>
        ${meter(t.progress, "Itens já comprados")}

        <div class="segmented" role="tablist" aria-label="Filtrar itens">
          ${FILTERS.map((f) => `<button type="button" role="tab" aria-selected="${f.value === filter}" data-action="filter" data-value="${f.value}">${f.label}</button>`).join("")}
        </div>

        ${searchBar(searchText, searchKey ? `${visible.length} de ${byFilter.length}` : "")}

        <ul class="lines" aria-label="Itens da lista">
          ${visible.length ? visible.map((item) => line(item, toQty(item.qty))).join("") : emptyLines({ searchText, searchKey, filter, items })}
        </ul>

        <div class="receipt-total">
          <span>Total no carrinho</span>
          <strong class="num">${formatBRL(t.spent)}</strong>
        </div>
        <div class="receipt-sub muted small">
          <span>Falta comprar</span><span class="num">${formatBRL(t.remaining)}</span>
        </div>
        ${closing(list, t)}
      </div>
    </section>

    <form class="add-bar" data-form="add-item" autocomplete="off" novalidate>
      <div class="chips" role="radiogroup" aria-label="Categoria do item">
        ${CATEGORIES.map((c) => `<button type="button" role="radio" aria-checked="${c.value === draftCategory}" data-action="category" data-value="${c.value}"><i style="background:${c.color}"></i>${c.label}</button>`).join("")}
      </div>
      <div class="add-row">
        <input id="add-name" name="name" list="item-suggestions" placeholder="Item (ex.: 2 pão de forma)" maxlength="${LIMITS.itemName}" aria-label="Nome do item" enterkeyhint="done" autocapitalize="sentences">
        <label class="money" for="add-price">
          <span>R$</span>
          <input id="add-price" name="price" inputmode="decimal" placeholder="${suggestedPrice ? esc(priceToInput(suggestedPrice)) : "0,00"}" maxlength="12" aria-label="Preço da unidade${suggestedPrice ? `, sugestão ${esc(priceToInput(suggestedPrice))}` : ""}">
        </label>
        <button type="submit" class="add-btn" aria-label="Adicionar item">${icons.plus(22)}</button>
      </div>
      ${suggestedPrice ? `<p class="hint">${esc(suggestionText(suggestedPrice))}</p>` : ""}
      <datalist id="item-suggestions">${suggestions.map((s) => `<option value="${esc(s.name)}"></option>`).join("")}</datalist>
    </form>`;
}

/** Fim do cupom: valor pago no caixa (com descontos) e a observação da compra. */
function closing(list, t) {
  const paid = paidOf(list);
  const note = list.note || "";
  if (paid === null && !note) {
    return `
        <button type="button" class="closing-add" data-action="open-closing">${icons.pencil(14)} Fechar a compra: valor pago e observação</button>`;
  }
  const diff = paid === null ? 0 : Math.round((t.spent - paid) * 100) / 100;
  return `
        <div class="closing">
          <div class="closing-head">
            <p class="r-title">Fechamento da compra</p>
            <button type="button" class="chip-btn" data-action="open-closing" aria-label="Editar fechamento da compra">${icons.pencil(12)} Editar</button>
          </div>
          ${paid === null ? "" : `
          <div class="receipt-total closing-paid"><span>Pago no caixa</span><strong class="num">${formatBRL(paid)}</strong></div>
          ${diff > 0 ? `<div class="receipt-sub small closing-diff"><span>Economia nos descontos</span><span class="num">− ${formatBRL(diff)}</span></div>` : ""}
          ${diff < 0 ? `<div class="receipt-sub muted small"><span>Acima da soma dos itens</span><span class="num">+ ${formatBRL(-diff)}</span></div>` : ""}`}
          ${paid === null ? "" : `<p class="muted small closing-hint">Este valor vale no gasto do mês no lugar da soma dos itens.</p>`}
          ${note ? `<p class="closing-note">${esc(note)}</p>` : ""}
        </div>`;
}

function searchBar(searchText, count) {
  return `
        <div class="search" role="search">
          ${icons.search(18)}
          <input id="search" type="search" value="${esc(searchText)}" maxlength="${SEARCH_MAX}" placeholder="Procurar item na lista…" aria-label="Procurar item na lista" autocomplete="off" enterkeyhint="search">
          ${count ? `<span class="search-count num">${count}</span><button type="button" class="search-clear" data-action="clear-search" aria-label="Limpar busca">×</button>` : ""}
        </div>`;
}

function emptyLines({ searchText, searchKey, filter, items }) {
  if (!searchKey) return `<li class="lines-empty">${items.length ? "Nada por aqui com esse filtro." : "Adicione o primeiro item aqui embaixo."}</li>`;
  const typed = esc(searchText.trim());
  const isCategory = CATEGORIES.some((c) => nameKey(c.label) === searchKey);
  const hasLetter = /\p{L}/u.test(splitQuantity(searchText).name); // "2" ou "10" sozinhos não viram item
  const canAdd = hasLetter && !hasItemNamed(items, searchText) && !isCategory;
  return `<li class="lines-empty">Nenhum item com “${typed}”${filter !== "all" ? " neste filtro" : ""}.${
    canAdd ? `<br><button type="button" class="btn btn-soft add-from-search" data-action="add-from-search">Adicionar “${typed}”</button>` : ""
  }</li>`;
}

function line(item, qty) {
  const category = getCategory(item.category);
  const price = Number(item.price) || 0;
  const subtotal = qty > 1 && price > 0 ? `<span class="line-sub num">${qty} × ${formatBRL(price)} = <b>${formatBRL(price * qty)}</b></span>` : "";
  return `
    <li class="line${item.is_bought ? " is-bought" : ""}" data-id="${esc(item.id)}">
      <button type="button" class="check" data-action="toggle" aria-pressed="${item.is_bought}"
        aria-label="${item.is_bought ? "Tirar do carrinho" : "Colocar no carrinho"}: ${esc(item.name)}">${icons.check(14)}</button>
      <div class="line-text">
        <p class="line-name">${qty > 1 ? `<span class="qty-badge">${qty}×</span> ` : ""}${esc(item.name)}</p>
        <p class="line-cat"><i style="background:${category.color}"></i>${category.label}${subtotal ? " · " : ""}${subtotal}</p>
      </div>
      <span class="leader" aria-hidden="true"></span>
      <div class="line-right">
        <label class="money money-sm">
          <span>R$</span>
          <input data-price inputmode="decimal" placeholder="0,00" maxlength="12" value="${priceToInput(price)}" aria-label="Preço da unidade de ${esc(item.name)}">
        </label>
        <div class="stepper" role="group" aria-label="Quantidade de ${esc(item.name)}">
          <button type="button" data-action="qty-minus" aria-label="Diminuir quantidade de ${esc(item.name)}" ${qty <= 1 ? "disabled" : ""}>−</button>
          <output data-qty aria-live="polite">${qty}</output>
          <button type="button" data-action="qty-plus" aria-label="Aumentar quantidade de ${esc(item.name)}" ${qty >= MAX_QTY ? "disabled" : ""}>+</button>
        </div>
      </div>
      <button type="button" class="icon-btn" data-action="delete-item" aria-label="Remover ${esc(item.name)}">${icons.trash(15)}</button>
    </li>`;
}
