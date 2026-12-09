// Rotas pelo "#" do endereço: #inicio, #lista-<id>, #comparar, #mercados.
// (Formato simples #nome porque a página publicada no Claude só repassa esse tipo de âncora.)

export function currentRoute() {
  let hash = "";
  try {
    hash = decodeURIComponent(location.hash.slice(1));
  } catch {
    hash = ""; // endereço com % quebrado: volta para o início
  }
  if (hash.startsWith("lista-") && hash.length > 6) return { name: "list", id: hash.slice(6) };
  if (hash === "comparar") return { name: "compare" };
  if (hash === "mercados") return { name: "stores" };
  return { name: "home" };
}

export function listHash(id) {
  return `#lista-${encodeURIComponent(id)}`;
}

/** Vai para a rota; se já estiver nela, chama onSame (normalmente redesenhar). */
export function go(hash, onSame) {
  if (location.hash === hash) onSame();
  else location.hash = hash;
}
