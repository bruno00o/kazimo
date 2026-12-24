export interface Strings {
  locale: string;
  incomingCall: string;
  degradedTitle: string;
  pairingPrompt: string;
  unshowable: string;
  dialAnswer: string;
  dialDecline: string;
  dialHangUp: string;
  dialCall: string;
  dialCallShort: string;
  dialBack: string;
  dialStop: string;
  dialShowMessage: string;
  dialNext: string;
}

const en: Strings = {
  locale: "en-GB",
  incomingCall: "is calling",
  degradedTitle: "I can't connect right now.",
  pairingPrompt: "Scan this code with the Kazimo app",
  unshowable: "sent something I can't show.",
  dialAnswer: "Answer",
  dialDecline: "Decline",
  dialHangUp: "Hang up",
  dialCall: "Call {name}",
  dialCallShort: "Call",
  dialBack: "Back",
  dialStop: "Stop",
  dialShowMessage: "Show message",
  dialNext: "Next",
};

const fr: Strings = {
  locale: "fr-FR",
  incomingCall: "t'appelle",
  degradedTitle: "Je n'arrive pas à me connecter.",
  pairingPrompt: "Scanne ce code avec l'application Kazimo",
  unshowable: "a envoyé quelque chose que je ne sais pas montrer.",
  dialAnswer: "Décrocher",
  dialDecline: "Refuser",
  dialHangUp: "Raccrocher",
  dialCall: "Appeler {name}",
  dialCallShort: "Appeler",
  dialBack: "Retour",
  dialStop: "Arrêter",
  dialShowMessage: "Voir le message",
  dialNext: "Suivant",
};

const ptPT: Strings = {
  locale: "pt-PT",
  incomingCall: "está a ligar",
  degradedTitle: "Não consigo ligar-me.",
  pairingPrompt: "Digitaliza este código com a aplicação Kazimo",
  unshowable: "enviou algo que não consigo mostrar.",
  dialAnswer: "Atender",
  dialDecline: "Recusar",
  dialHangUp: "Desligar",
  dialCall: "Ligar {name}",
  dialCallShort: "Ligar",
  dialBack: "Voltar",
  dialStop: "Parar",
  dialShowMessage: "Ver mensagem",
  dialNext: "Seguinte",
};

const es: Strings = {
  locale: "es-ES",
  incomingCall: "te está llamando",
  degradedTitle: "No consigo conectarme.",
  pairingPrompt: "Escanea este código con la aplicación Kazimo",
  unshowable: "ha enviado algo que no puedo mostrar.",
  dialAnswer: "Contestar",
  dialDecline: "Rechazar",
  dialHangUp: "Colgar",
  dialCall: "Llamar a {name}",
  dialCallShort: "Llamar",
  dialBack: "Volver",
  dialStop: "Detener",
  dialShowMessage: "Ver mensaje",
  dialNext: "Siguiente",
};

const byLang: Record<string, Strings> = { en, fr, es, pt: ptPT, "pt-PT": ptPT };

export function stringsFor(lang: string): Strings {
  return byLang[lang] ?? byLang[lang.split("-")[0] ?? ""] ?? en;
}
