// Tela "Mercados": gasto por mercado e o mesmo item com preços diferentes.

import { icons } from "../icons.js";
import { formatBRL } from "../format.js";
import { priceComparison, storeTotals } from "../stats.js";
import { esc } from "../ui.js";
import { priceTag } from "./parts.js";

export function renderStores({ items }) {
  const stores = storeTotals(items);
  const products = priceComparison(items);
  const maxTotal = Math.max(...stores.map((s) => s.total), 0);
  const best = products[0];

  return `
    <section class="band hero hero-slim">
      <p class="brand">Mercados</p>
      <h1 class="h1">${best ? `${esc(best.name)}: ${formatBRL(best.savings)} mais barato no ${esc(best.prices[0].store)}` : "Preços por mercado"}</h1>
      <p class="hero-meta">${products.length ? `${products.length} ${products.length === 1 ? "item comparado" : "itens comparados"} entre mercados` : "O mesmo item, comprado em mercados diferentes, lado a lado."}</p>
    </section>

    <section class="band body">
      ${!stores.length && !products.length ? `
        <div class="empty">
          <p class="h3">Nada para comparar ainda</p>
          <p class="muted">Defina o mercado de cada lista, anote os preços e coloque os itens no carrinho. Com dois mercados, a comparação aparece aqui.</p>
          <a class="btn" href="#inicio">Ir para as listas</a>
        </div>` : ""}

      ${products.length ? `<div class="shelf">${products.map(shelfTag).join("")}</div>` : stores.length ? `
        <p class="empty small">Nenhum item foi comprado em mais de um mercado ainda. Compre o mesmo item em listas de mercados diferentes, com o valor anotado, para ver a diferença.</p>` : ""}

      ${stores.length ? `
      <div class="panel">
        <h2 class="h3 inline">${icons.store(18)} Gasto por mercado</h2>
        <ul class="bars">
          ${stores.map((s) => `
            <li><div class="row"><span class="clip">${esc(s.store)}</span><span class="num muted small">${formatBRL(s.total)} · ${s.count} itens</span></div>
            <div class="bar"><span style="width:${maxTotal ? (s.total / maxTotal) * 100 : 0}%"></span></div></li>`).join("")}
        </ul>
      </div>` : ""}
    </section>`;
}

function shelfTag(product) {
  const [cheapest, ...others] = product.prices;
  return `
    <article class="shelf-tag">
      <p class="shelf-name">${esc(product.name)}</p>
      <p class="shelf-store">${icons.store(13)} ${esc(cheapest.store)}</p>
      ${priceTag(cheapest.price, "tp-md")}
      <ul class="shelf-others">
        ${others.map((p) => `<li><span class="clip">${esc(p.store)}</span><s class="num">${formatBRL(p.price)}</s></li>`).join("")}
      </ul>
      ${product.savings > 0 ? `<span class="save">economia de ${formatBRL(product.savings)}</span>` : ""}
    </article>`;
}
