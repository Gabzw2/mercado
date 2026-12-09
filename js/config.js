// Configuração do app. É o ÚNICO arquivo que você precisa editar (veja o README).
//
// As chaves do Firebase abaixo NÃO são senhas: o Firebase foi feito para elas ficarem no
// navegador. Quem protege os dados são as regras de firestore.rules e o PIN da família.

export const CONFIG = {
  // "auto": escolhe sozinho. Dentro do Claude usa o banco da própria página; fora dele usa
  //         o Firebase (se configurado abaixo) e, no seu computador (localhost), o modo local.
  // "firebase" ou "local" forçam um deles. O modo local só funciona em localhost.
  mode: "auto",

  // E-mail da conta da família criada no Firebase (Authentication > Users).
  familyEmail: "familia@mercadodomes.app",

  // PIN de 4 números. O Firebase exige senha com 6 ou mais caracteres, então a senha da
  // conta no Firebase é este prefixo + o PIN. Ex.: PIN 1234 -> senha "mercado-1234".
  pinLength: 4,
  pinPrefix: "mercado-",

  // Cole aqui o objeto firebaseConfig do seu projeto
  // (Firebase > Configurações do projeto > Seus apps > App da Web).
  firebase: {
    // Chave pública do app web (não é segredo: quem protege os dados são as regras do Firestore).
    apiKey: "AIzaSyB7MMAxAZiO2PTMck-HVRJ4mqyCA4TrP1c",
    authDomain: "mercado-do-mes-e2750.firebaseapp.com",
    projectId: "mercado-do-mes-e2750",
    appId: "1:455957125453:web:9d9f3a21b5bfe595b3bf04",
  },
};

export function isFirebaseConfigured() {
  return Object.values(CONFIG.firebase).every((v) => typeof v === "string" && v && v !== "COLE_AQUI");
}

export function isLocalhost() {
  return ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

/** Dentro do Claude a página recebe window.claude (banco compartilhado da própria página). */
export function isInsideClaude() {
  return typeof window.claude?.use === "function";
}
