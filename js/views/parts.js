// Pedaços de interface usados em várias telas.

import { formatAmount } from "../format.js";
import { esc } from "../ui.js";

/** Preço no estilo etiqueta de supermercado: R$ pequeno, reais grandes, centavos em cima. */
export function priceTag(value, className = "") {
  const [reais, centavos] = formatAmount(value).split(",");
  return `<span class="tagprice ${className}"><span class="tp-cur">R$</span><span class="tp-int">${reais}</span><span class="tp-cents">,${centavos}</span></span>`;
}

/** Barra de progresso com texto para leitores de tela. */
export function meter(fraction, label) {
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return `<div class="meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(label)}"><span style="width:${pct}%"></span></div>`;
}
