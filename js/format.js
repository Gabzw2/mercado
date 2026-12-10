// Formatação de valores, meses e textos. Funções puras (testadas em tests/unit.test.mjs).

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export const MAX_PRICE = 99999.99;
export const MAX_QTY = 99;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
// Aceita: 12 | 12,5 | 12,50 | 12.50 | 1.234 | 1.234,56 | R$ 1.234,56
const PRICE_PATTERN = /^(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:[.,]\d{1,2})?$/;

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const plain = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatBRL(value) {
  return brl.format(Number(value) || 0);
}

/** Só o número, sem "R$": 1234.5 -> "1.234,50". */
export function formatAmount(value) {
  return plain.format(Number(value) || 0);
}

/** Valor para mostrar dentro de um campo de preço: 12.5 -> "12,50"; 0 -> "". */
export function priceToInput(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return n > 0 ? plain.format(n) : ""; // 1234.5 -> "1.234,50" (o mesmo formato que readPrice aceita)
}

/**
 * Confere o que a pessoa digitou no campo de preço.
 * Devolve { ok: true, value } ou { ok: false, message } com o motivo, sem adivinhar.
 * Campo vazio é válido e vale 0 (item ainda sem preço).
 */
export function readPrice(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return { ok: true, value: 0 };
  if (!PRICE_PATTERN.test(raw)) return { ok: false, message: "Valor inválido. Use só números, ex.: 12,50" };
  let digits = raw.replace(/^R\$\s*/, "");
  // "0.500" não é quinhentos reais: milhar nunca começa com zero.
  if (/^0\.\d{3}/.test(digits)) return { ok: false, message: "Valor inválido. Use vírgula para os centavos, ex.: 0,50" };
  if (/\.\d{3}(\.|,|$)/.test(digits) && !/\.\d{1,2}$/.test(digits)) digits = digits.replace(/\./g, ""); // ponto de milhar
  const value = Number(digits.replace(",", "."));
  if (!Number.isFinite(value)) return { ok: false, message: "Valor inválido. Use só números, ex.: 12,50" };
  if (value > MAX_PRICE) return { ok: false, message: "O valor máximo é R$ 99.999,99." };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

/** Versão que nunca falha: valor inválido vira 0. Usada para dados vindos do banco ou de importação. */
export function toPrice(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.min(Math.round(value * 100) / 100, MAX_PRICE) : 0;
  }
  const result = readPrice(value);
  return result.ok ? result.value : 0;
}

/** Quantidade inteira de 1 a 99; qualquer outra coisa vira 1. */
export function toQty(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_QTY) : 1;
}

const UNITS = "unidades?|unid\\.?|un\\.?|pacotes?|pct\\.?|caixas?|cx\\.?|latas?|garrafas?|potes?|vidros?|rolos?|sacos?";
// Número no começo só vira quantidade se vier separado por espaço (ou "2x") e seguido de unidade
// ou de palavra minúscula: "2 pão", "3 pacotes de bolacha", "2x Coca". Marcas e medidas ficam como
// estão: "3 Corações", "7 Up", "2L Coca", "1 kg de arroz".
const WEIGHTS = "kg|g|gr|l|lt|litros?|ml|mg|metros?|m|cm";
const QTY_BEFORE_UNIT = new RegExp(`^(\\d{1,2})\\s+(?:${UNITS})\\s+(?:de\\s+)?(.+)$`, "i");
const QTY_BEFORE_WORD = new RegExp(`^(\\d{1,2})\\s+(?!(?:${WEIGHTS})(?:\\s|$))(\\p{Ll}.*)$`, "u");
const QTY_BEFORE_X = /^(\d{1,2})\s*x\s+(.+)$/i; // "2x Coca", "2 x Coca"; nunca "2 xampus"
const QTY_AFTER = new RegExp(`^(.+?)[\\s,—–-]+(?<!\\d)(\\d{1,2})\\s*(?:${UNITS})$`, "i");
const QTY_TIMES = /^(.+?)\s+x\s*(\d{1,2})$/i;

/**
 * Separa a quantidade escrita no nome: "2 pão de forma", "Pão de forma — 2 unidades",
 * "Arroz x2" -> { name: "Pão de forma" | "Arroz", qty: 2 }. Sem número, qty = 1.
 */
export function splitQuantity(text) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  let match = raw.match(QTY_AFTER) || raw.match(QTY_TIMES);
  if (match && Number(match[2]) >= 1) return { name: match[1].replace(/[\s,—–-]+$/, ""), qty: toQty(match[2]) };
  match = raw.match(QTY_BEFORE_X) || raw.match(QTY_BEFORE_UNIT) || raw.match(QTY_BEFORE_WORD);
  const rest = match && match[2];
  if (match && rest && Number(match[1]) >= 1) return { name: rest.charAt(0).toLocaleUpperCase("pt-BR") + rest.slice(1), qty: toQty(match[1]) };
  return { name: raw, qty: 1 };
}

export function isValidMonth(month) {
  return MONTH_PATTERN.test(String(month ?? ""));
}

export function currentMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(month) {
  if (!isValidMonth(month)) return "";
  const [year, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${year}`;
}

export function monthName(month) {
  return isValidMonth(month) ? MONTHS[Number(month.split("-")[1]) - 1] : "";
}

export function monthShort(month) {
  return isValidMonth(month) ? MONTHS_SHORT[Number(month.split("-")[1]) - 1] : "";
}

/** Chave para comparar nomes: "  Açúcar " e "acucar" viram a mesma. */
export function nameKey(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ");
}

/** Limpa texto digitado: tira espaços extras e corta no tamanho máximo sem quebrar emoji. */
export function cleanText(value, max) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, max).join("");
}

export function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}
