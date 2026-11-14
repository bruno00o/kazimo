export interface Strings {
  locale: string;
  incomingCall: string;
  degradedTitle: string;
  badgeHint: string;
  badgeOthers: string;
  pairingPrompt: string;
  dialAnswer: string;
  dialDecline: string;
  dialHangUp: string;
  dialCall: string;
  dialCallShort: string;
  dialBack: string;
  dialStop: string;
  dialShowMessage: string;
  dialNextMessage: string;
}

const en: Strings = {
  locale: "en-GB",
  incomingCall: "is calling…",
  degradedTitle: "I can't connect right now.",
  badgeHint: "Ask Kazimo to read them",
  badgeOthers: "and others",
  pairingPrompt: "Scan this code with the Kazimo app",
  dialAnswer: "Answer",
  dialDecline: "Decline",
  dialHangUp: "Hang up",
  dialCall: "Call {name}",
  dialCallShort: "Call",
  dialBack: "Back",
  dialStop: "Stop",
  dialShowMessage: "Show message",
  dialNextMessage: "Next message",
};

const fr: Strings = {
  locale: "fr-FR",
  incomingCall: "t'appelle…",
  degradedTitle: "Je n'arrive pas à me connecter.",
  badgeHint: "Demande à Kazimo de les lire",
  badgeOthers: "et d'autres",
  pairingPrompt: "Scannez ce code avec l'application Kazimo",
  dialAnswer: "Décrocher",
  dialDecline: "Refuser",
  dialHangUp: "Raccrocher",
  dialCall: "Appeler {name}",
  dialCallShort: "Appeler",
  dialBack: "Retour",
  dialStop: "Arrêter",
  dialShowMessage: "Voir le message",
  dialNextMessage: "Message suivant",
};

const ptPT: Strings = {
  locale: "pt-PT",
  incomingCall: "está a ligar…",
  degradedTitle: "Não consigo ligar-me.",
  badgeHint: "Pede ao Kazimo para os ler",
  badgeOthers: "e outros",
  pairingPrompt: "Digitaliza este código com a aplicação Kazimo",
  dialAnswer: "Atender",
  dialDecline: "Recusar",
  dialHangUp: "Desligar",
  dialCall: "Ligar {name}",
  dialCallShort: "Ligar",
  dialBack: "Voltar",
  dialStop: "Parar",
  dialShowMessage: "Ver mensagem",
  dialNextMessage: "Mensagem seguinte",
};

const es: Strings = {
  locale: "es-ES",
  incomingCall: "te está llamando…",
  degradedTitle: "No consigo conectarme.",
  badgeHint: "Pídele a Kazimo que los lea",
  badgeOthers: "y otros",
  pairingPrompt: "Escanea este código con la aplicación Kazimo",
  dialAnswer: "Contestar",
  dialDecline: "Rechazar",
  dialHangUp: "Colgar",
  dialCall: "Llamar a {name}",
  dialCallShort: "Llamar",
  dialBack: "Volver",
  dialStop: "Detener",
  dialShowMessage: "Ver mensaje",
  dialNextMessage: "Siguiente mensaje",
};

const byLang: Record<string, Strings> = { en, fr, es, pt: ptPT, "pt-PT": ptPT };

export function stringsFor(lang: string): Strings {
  return byLang[lang] ?? byLang[lang.split("-")[0] ?? ""] ?? en;
}
