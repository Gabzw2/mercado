// Tela inicial: a etiqueta com o gasto do mês e as listas como cupons.

import { icons } from "../icons.js";
import { currentMonth, formatBRL, monthLabel, monthName, plural } from "../format.js";
import { listSpent, listsWithTotals, monthSpent, paidOf, summarize } from "../stats.js";
import { listHash } from "../router.js";
import { esc } from "../ui.js";
import { meter, priceTag } from "./parts.js";

export function renderHome({ lists, items }, { canImport }) {
  const month = currentMonth();
  const cards = listsWithTotals(lists, items);
  const t = summarize(items.filter((i) => i.month === month));
  const spent = monthSpent(cards, month); // listas fechadas contam o valor pago no caixa
  const withDiscount = cards.some((l) => l.month === month && paidOf(l) !== null);

  return `
    <section class="band hero">
      <div class="hero-top">
        <p class="brand">Mercado do Mês</p>
        <button type="button" class="ghost-btn" data-action="sign-out">${icons.logout(15)} Sair</button>
      </div>
      <div class="hero-grid">
        <div class="tag-card" aria-label="Gasto em ${esc(monthLabel(month))}: ${formatBRL(spent)}">
          <span class="tag-hole" aria-hidden="true"></span>
          <p class="tag-label">Gasto em ${esc(monthName(month).toLowerCase())}</p>
          ${priceTag(spent, "tp-xl")}
          <p class="tag-foot">${t.count ? `${t.bought} de ${plural(t.count, "item", "itens")} no carrinho` : "Nenhum item neste mês ainda"}${withDiscount ? " · valor pago no caixa" : ""}</p>
        </div>
        <div class="hero-side">
          <div class="stat"><span>Falta comprar</span><strong class="num">${formatBRL(t.remaining)}</strong></div>
          <div class="stat"><span>Previsto no mês</span><strong class="num">${formatBRL(t.planned)}</strong></div>
          ${meter(t.progress, "Itens do mês já comprados")}
        </div>
      </div>
    </section>

    <section class="band body">
      <div class="row">
        <h1 class="h2">Listas</h1>
        <button type="button" class="btn" data-action="open-new-list">${icons.plus(18)} Nova lista</button>
      </div>
      ${cards.length ? `<div class="tickets">${cards.map(ticket).join("")}</div>` : empty(canImport)}
    </section>`;
}

function ticket(list) {
  const t = list.totals;
  const done = t.count > 0 && t.bought === t.count;
  return `
    <a class="ticket${done ? " is-done" : ""}" href="${listHash(list.id)}">
      <div class="ticket-head">
        <span>${esc(monthLabel(list.month))}</span>
        <span class="ticket-store">${icons.store(13)} ${esc(list.store || "Sem mercado")}</span>
      </div>
      <div class="ticket-titlerow">
        <h2 class="ticket-title">${esc(list.name)}</h2>
        ${done ? `<span class="stamp" aria-label="Lista completa">Completa</span>` : ""}
      </div>
      <div class="ticket-rule" aria-hidden="true"></div>
      <div class="ticket-foot">
        <span class="muted">${t.bought}/${t.count} itens${t.remaining > 0 ? ` · faltam ${formatBRL(t.remaining)}` : ""}${paidOf(list) !== null ? " · pago no caixa" : ""}</span>
        ${priceTag(listSpent(list, t), "tp-sm")}
      </div>
      ${meter(t.progress, `Progresso de ${list.name}`)}
    </a>`;
}

function empty(canImport) {
  return `
    <div class="empty">
      <p class="h3">Nenhuma lista ainda</p>
      <p class="muted">Crie a lista do mês e vá marcando o que entra no carrinho.</p>
      <div class="empty-actions">
        <button type="button" class="btn" data-action="open-new-list">${icons.plus(18)} Criar a primeira lista</button>
        ${canImport ? `<label class="btn btn-soft file-btn">Importar backup (.json)<input type="file" accept=".json,application/json" data-action-change="import-file"></label>` : ""}
      </div>
    </div>`;
}
