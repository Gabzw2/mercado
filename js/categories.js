// Categorias dos itens. Se mudar aqui, mude também a lista em firestore.rules.

export const CATEGORIES = [
  { value: "hortifruti", label: "Hortifruti", color: "#4F9A6A" },
  { value: "carnes", label: "Carnes", color: "#C0625A" },
  { value: "mercearia", label: "Mercearia", color: "#C89B3C" },
  { value: "laticinios", label: "Laticínios", color: "#5B8FB9" },
  { value: "padaria", label: "Padaria", color: "#B98A5E" },
  { value: "bebidas", label: "Bebidas", color: "#8B7BB8" },
  { value: "limpeza", label: "Limpeza", color: "#4FA3A8" },
  { value: "higiene", label: "Higiene", color: "#C4789E" },
  { value: "outros", label: "Outros", color: "#8A8681" },
];

export const DEFAULT_CATEGORY = "outros";

export function getCategory(value) {
  return CATEGORIES.find((c) => c.value === value) ?? CATEGORIES[CATEGORIES.length - 1];
}

export function isValidCategory(value) {
  return CATEGORIES.some((c) => c.value === value);
}
