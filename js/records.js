// Monta e valida os registros antes de salvar. As mesmas regras estão em firestore.rules
// (o teste tests/unit.test.mjs confere se as duas listas batem).

import { DEFAULT_CATEGORY, isValidCategory } from "./categories.js";
import { cleanText, currentMonth, isValidMonth, readPrice, toPrice, toQty } from "./format.js";

export const LIMITS = { listName: 60, itemName: 80, store: 40, note: 200 };

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

export function buildList({ name, month, store, created_at }) {
  const clean = {
    name: cleanText(name, LIMITS.listName),
    month: month === undefined ? currentMonth() : month,
    store: cleanText(store, LIMITS.store),
    created_at: Number.isFinite(created_at) ? created_at : Date.now(),
  };
  if (!clean.name) throw new ValidationError("Dê um nome para a lista.");
  if (!isValidMonth(clean.month)) throw new ValidationError("Escolha o mês da lista.");
  return clean;
}

/** Observação: mantém as quebras de linha (até 6 linhas), limpa espaços repetidos e corta no limite. */
function cleanNote(value) {
  const lines = String(value ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 6);
  return Array.from(lines.join("\n")).slice(0, LIMITS.note).join("").trim();
}

/**
 * Fechamento da compra: o valor que saiu no caixa (com descontos) e uma observação.
 * paid = null quer dizer "não informado" (aí vale a soma dos itens).
 */
export function buildClosing({ paid, note }) {
  let value = null;
  if (typeof paid === "string" ? paid.trim() : paid !== null && paid !== undefined) {
    if (typeof paid === "string") {
      const read = readPrice(paid);
      if (!read.ok) throw new ValidationError(read.message);
      value = read.value;
    } else {
      value = toPrice(paid);
    }
  }
  return { paid: value, note: cleanNote(note) };
}

/** price pode vir como número (do banco) ou texto digitado (validado com mensagem). */
/** price é o preço da UNIDADE; o total do item é price × qty. */
export function buildItem({ list, name, category, price, qty = 1, is_bought = false, created_at }) {
  let value = 0;
  if (typeof price === "string") {
    const read = readPrice(price);
    if (!read.ok) throw new ValidationError(read.message);
    value = read.value;
  } else {
    value = toPrice(price);
  }
  const clean = {
    list_id: list.id,
    month: list.month,
    store: list.store || "",
    name: cleanText(name, LIMITS.itemName),
    category: isValidCategory(category) ? category : DEFAULT_CATEGORY,
    price: value,
    qty: toQty(qty),
    is_bought: is_bought === true || is_bought === "true",
    created_at: Number.isFinite(created_at) ? created_at : Date.now(),
  };
  if (!clean.name) throw new ValidationError("Escreva o nome do item.");
  return clean;
}
