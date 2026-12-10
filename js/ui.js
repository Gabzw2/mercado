// Ajudantes de interface: escapar texto, avisos (toast), confirmação e mensagens de erro.

import { isInsideClaude } from "./config.js";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Sempre use esc() ao colocar texto vindo do banco ou digitado dentro do HTML. */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

let toastTimer = null;

/** Aviso curto embaixo da tela. action = { label, run } cria um botão (ex.: Desfazer). */
export function toast(message, { action, error = false } = {}) {
  const box = document.getElementById("toast");
  clearTimeout(toastTimer);
  box.className = `toast show${error ? " toast-error" : ""}`;
  box.textContent = "";
  const text = document.createElement("span");
  text.textContent = message;
  box.append(text);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      hideToast();
      action.run();
    }, { once: true });
    box.append(button);
  }
  toastTimer = setTimeout(hideToast, action ? 7000 : 4000);
}

/** Some com o aviso que tem botão (ex.: Desfazer) ao trocar de tela; avisos simples ficam. */
export function hideActionToast() {
  if (document.querySelector("#toast.show button")) hideToast();
}

export function hideToast() {
  document.getElementById("toast").className = "toast";
}

/** Caixa de confirmação feita na própria página. Devolve Promise<boolean>. */
export function confirmAction({ title, message, confirmLabel = "Confirmar", danger = false }) {
  const dialog = document.getElementById("confirm-dialog");
  dialog.querySelector("[data-title]").textContent = title;
  dialog.querySelector("[data-message]").textContent = message;
  const ok = dialog.querySelector("[data-ok]");
  ok.textContent = confirmLabel;
  ok.classList.toggle("btn-danger", danger);
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}

/** Mensagem amigável. Erros internos inesperados viram uma mensagem genérica. */
export function friendlyError(error) {
  const code = String(error?.code ?? "");
  if (error?.name === "ValidationError") return error.message;
  if (code.includes("too-many-requests")) {
    return "O PIN foi errado muitas vezes, neste ou em outro celular. Espere alguns minutos e tente de novo.";
  }
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("invalid-login") || code.includes("user-not-found")) {
    return "PIN incorreto. Tente de novo.";
  }
  if (code.includes("network-request-failed") || code === "unavailable") return "Sem conexão. Tente de novo.";
  if (code.includes("permission-denied") || code === "invalid_argument" || code === "not_granted") {
    if (!isInsideClaude()) return "O banco recusou essa mudança. Confira o que digitou e tente de novo. Se continuar, feche e abra o app.";
    return "Sem permissão para mudar a lista. Peça para o dono da página te convidar como Colaborador.";
  }
  if (code === "quota_exceeded" || code.includes("resource-exhausted")) return "O banco de dados está cheio. Apague listas antigas.";
  if (code === "revoked") return "O acesso a esta lista foi retirado.";
  if (code === "db/unavailable") return error.message;
  return "Algo deu errado. Tente de novo.";
}
