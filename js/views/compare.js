// Tela "Comparar": gasto mês a mês e por categoria.

import { getCategory } from "../categories.js";
import { currentMonth, formatBRL, monthLabel, monthShort } from "../format.js";
import { categoryTotals, monthlyTotals } from "../stats.js";
import { esc } from "../ui.js";
import { priceTag } from "./parts.js";

export function renderCompare({ items, lists }, { selectedMonth }) {
  const months = monthlyTotals(items, lists); // listas fechadas contam o valor pago no caixa
  if (!months.length) {
    return `
      <section class="band hero hero-slim"><p class="brand">Comparar</p><h1 class="h1">Mês a mês</h1></section>
      <section class="band body">
        <div class="empty">
          <p class="h3">Ainda sem histórico</p>
          <p class="muted">Coloque itens no carrinho nas suas listas e o comparativo dos meses aparece aqui.</p>
          <a class="btn" href="#inicio">Ir para as listas</a>
        </div>
      </section>`;
  }

  const latest = months[months.length - 1];
  const previous = months[months.length - 2];
  const delta = previous && previous.total > 0 ? ((latest.total - previous.total) / previous.total) * 100 : null;
  const average = months.reduce((sum, m) => sum + m.total, 0) / months.length;
  const highest = months.reduce((max, m) => (m.total > max.total ? m : max), months[0]);
  const chart = months.slice(-6);
  const chartMax = Math.max(...chart.map((m) => m.total), 1);
  const selected = months.some((m) => m.month === selectedMonth) ? selectedMonth : latest.month;
  const categories = categoryTotals(items, selected);
  const categorySum = categories.reduce((sum, c) => sum + c.total, 0);
  const deltaText =
    delta === null ? "primeiro mês registrado" : `${delta > 0 ? "+" : ""}${Math.round(delta)}% em relação a ${monthLabel(previous.month).toLowerCase()}`;

  return `
    <section class="band hero hero-slim">
      <p class="brand">Comparar</p>
      <h1 class="h1">${esc(monthLabel(latest.month))}: ${formatBRL(latest.total)}</h1>
      <p class="hero-meta"><span class="pill ${delta > 0 ? "pill-up" : "pill-down"}">${esc(deltaText)}</span></p>
    </section>

    <section class="band body">
      <div class="panel">
        <div class="row"><h2 class="h3">Últimos meses</h2><span class="muted small">${latest.count === 1 ? "1 item" : `${latest.count} itens`} no último mês</span></div>
        <div class="chart" role="img" aria-label="Gasto dos últimos ${chart.length} meses">
          ${chart.map((m) => `
            <div class="col">
              <span class="col-val num">${formatBRL(m.total)}</span>
              <div class="col-bar${m.month === currentMonth() ? " now" : ""}" style="height:${Math.max(3, (m.total / chartMax) * 100)}%"></div>
              <span class="col-label">${monthShort(m.month)}</span>
            </div>`).join("")}
        </div>
      </div>

      <div class="duo">
        <div class="panel"><p class="muted small">Média mensal</p>${priceTag(average, "tp-md")}</div>
        <div class="panel"><p class="muted small">Mês mais caro · ${esc(monthLabel(highest.month))}</p>${priceTag(highest.total, "tp-md")}</div>
      </div>

      <div class="panel">
        <h2 class="h3">Onde foi o dinheiro</h2>
        <div class="chips scroll" role="radiogroup" aria-label="Escolher mês">
          ${months.slice(-8).reverse().map((m) => `<button type="button" role="radio" aria-checked="${m.month === selected}" data-action="select-month" data-value="${esc(m.month)}">${monthShort(m.month)}/${esc(m.month.slice(2, 4))}</button>`).join("")}
        </div>
        ${categories.length ? `<ul class="bars">${categories.map((c) => {
          const cat = getCategory(c.category);
          const pct = categorySum > 0 ? (c.total / categorySum) * 100 : 0;
          return `<li><div class="row"><span><i class="dot" style="background:${cat.color}"></i>${cat.label}</span><span class="num muted small">${formatBRL(c.total)} · ${Math.round(pct)}%</span></div>
            <div class="bar"><span style="width:${pct}%;background:${cat.color}"></span></div></li>`;
        }).join("")}</ul>` : `<p class="muted">Nenhum item comprado neste mês.</p>`}
      </div>

      <div class="panel">
        <h2 class="h3">Histórico</h2>
        <ul class="history">
          ${[...months].reverse().map((m) => `<li><span>${esc(monthLabel(m.month))} <span class="muted small">· ${m.count === 1 ? "1 item" : `${m.count} itens`}</span></span><strong class="num">${formatBRL(m.total)}</strong></li>`).join("")}
        </ul>
      </div>
    </section>`;
}
