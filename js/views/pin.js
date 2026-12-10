// Tela do PIN, desenhada como uma maquininha de cartão.

import { icons } from "../icons.js";
import { esc } from "../ui.js";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** step: "unlock" (digitar), "create" (criar) ou "confirm" (repetir o PIN novo). */
export function renderPin({ length, typed, checking, error, step }) {
  const title = { unlock: "Digite o PIN", create: "Crie o PIN da família", confirm: "Repita o PIN" }[step];
  const help =
    step === "unlock" ? "O mesmo PIN para todo mundo da casa. Esqueceu? Pergunte a quem configurou o app." : step === "create" ? `Escolha ${length} números. Ele vai ser pedido em cada celular.` : "Só para conferir.";
  const dots = Array.from({ length }, (_, i) => `<span class="pin-dot${i < typed ? " on" : ""}"></span>`).join("");
  const disabled = checking ? "disabled" : "";
  return `
    <section class="band pin-band">
      <p class="brand">Mercado do Mês</p>
      <div class="pos" role="group" aria-label="${esc(title)}">
        <div class="pos-screen">
          <p class="pos-title">${esc(title)}</p>
          <div class="pin-dots" aria-label="${typed} de ${length} números digitados">${dots}</div>
          <p class="pos-msg${error ? " err" : ""}" role="status" aria-live="polite">${checking ? "Conferindo…" : esc(error || help)}</p>
        </div>
        <div class="keypad">
          ${KEYS.map((k) => `<button type="button" data-action="pin-key" data-value="${k}" ${disabled}>${k}</button>`).join("")}
          <button type="button" class="key-x" data-action="pin-clear" aria-label="Limpar" ${disabled}>C</button>
          <button type="button" data-action="pin-key" data-value="0" ${disabled}>0</button>
          <button type="button" class="key-back" data-action="pin-erase" aria-label="Apagar" ${disabled}>${icons.erase(20)}</button>
        </div>
      </div>
    </section>`;
}

export function renderMessage(title, text, action = "") {
  return `
    <section class="band pin-band">
      <p class="brand">Mercado do Mês</p>
      <div class="empty empty-dark">
        <p class="h3">${esc(title)}</p>
        <p>${esc(text)}</p>
        ${action}
      </div>
    </section>`;
}
