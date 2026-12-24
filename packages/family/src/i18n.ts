import { getLocales } from "expo-localization";

export interface Strings {
  locale: string;
  appName: string;
  clockSeparator: string;
  today: string;
  yesterday: string;
  now: string;
  signInLead: string;
  signIn: string;
  signingIn: string;
  signInHint: string;
  useAnotherAddress: string;
  anotherAddressTitle: string;
  familyAddress: string;
  familyAddressPlaceholder: string;
  familyAddressHint: string;
  addressUnreachable: string;
  signInFailed: string;
  continue: string;
  tryAgain: string;
  cancel: string;
  close: string;
  back: string;
  edit: string;
  done: string;
  add: string;
  later: string;
  signOut: string;
  myAccount: string;
  connectionFailedTitle: string;
  connectionFailedBody: string;
  keyTitle: string;
  keyBody: string;
  keyWarning: string;
  keyCopy: string;
  keyCopied: string;
  keySave: string;
  keySaveHint: string;
  keyKept: string;
  unlockTitle: string;
  unlockBody: string;
  keyLabel: string;
  unlockFailed: string;
  unlockUnreachable: string;
  paste: string;
  unlock: string;
  unlockLost: string;
  unlockLostHint: string;
  unlockLostTitle: string;
  unlockLostBody: string;
  unlockLostConfirm: string;
  resetTitle: string;
  resetBody: string;
  resetCancelled: string;
  resetFailed: string;
  primerTitle: string;
  primerTitleNamed: string;
  primerBody: string;
  primerBodyNamed: string;
  primerWarning: string;
  primerCallBanner: string;
  primerMessageBanner: string;
  primerMessageWhen: string;
  familyTitle: string;
  theFrame: string;
  newConversation: string;
  offlineBanner: string;
  photo: string;
  call: string;
  previewMine: string;
  previewFrom: string;
  muted: string;
  mute: string;
  unmute: string;
  markRead: string;
  leaveConversation: string;
  leaveConfirmBody: string;
  leave: string;
  invitedBy: string;
  inviteAccept: string;
  inviteDecline: string;
  inviteFailed: string;
  waitingTitle: string;
  waitingBody: string;
  waitingPairLead: string;
  pairAFrame: string;
  kazimoFrame: string;
  audioCall: string;
  videoCall: string;
  loadingMessages: string;
  attachPhoto: string;
  messagePlaceholder: string;
  send: string;
  typing: string;
  typingOne: string;
  typingMany: string;
  sent: string;
  read: string;
  seenBy: string;
  sending: string;
  notShown: string;
  notSent: string;
  notSentTapToRetry: string;
  retrySend: string;
  deleteMessage: string;
  photoSendFailed: string;
  newGroup: string;
  create: string;
  start: string;
  groupName: string;
  groupNamePlaceholder: string;
  searchSomeone: string;
  familyOnKazimo: string;
  familySelected: string;
  familyHint: string;
  nobodyFound: string;
  createFailed: string;
  encryptedVideoCall: string;
  encryptedAudioCall: string;
  calling: string;
  ringing: string;
  callFailed: string;
  callFailedBody: string;
  micShort: string;
  cameraShort: string;
  speaker: string;
  micOff: string;
  micOn: string;
  cameraOff: string;
  cameraOn: string;
  flipCamera: string;
  hangUp: string;
  leaveCall: string;
  peopleCount: string;
  you: string;
  stateDisconnected: string;
  stateConnecting: string;
  stateReconnecting: string;
  noAnswerTitle: string;
  noAnswerBody: string;
  callUnprotectedTitle: string;
  callUnprotectedBody: string;
  callOverTitle: string;
  callOverBody: string;
  microphoneBlocked: string;
  cameraBlocked: string;
  sendAMessage: string;
  pairTitle: string;
  pairPoint: string;
  pairPointHint: string;
  pairManual: string;
  pairScanShort: string;
  pairEnterCode: string;
  pairCodeLead: string;
  pairFrameId: string;
  pairFrameIdPlaceholder: string;
  pairCode: string;
  pairCodePlaceholder: string;
  pairFailed: string;
  pairWhileChecking: string;
  pairChecking: string;
  pairAction: string;
  pairDone: string;
  pairDoneBody: string;
  enrollTitle: string;
  enrollFinding: string;
  enrollFound: string;
  enrollFoundBody: string;
  enrollName: string;
  enrollNamePlaceholder: string;
  enrollNameHint: string;
  frameLanguage: string;
  frameLanguageHint: string;
  enrollAction: string;
  enrollStageAuthorizing: string;
  enrollStageCreating: string;
  enrollStageSending: string;
  enrollStageConnecting: string;
  enrollWorkingHint: string;
  enrollDone: string;
  enrollDoneLater: string;
  enrollFailLanTitle: string;
  enrollFailLan: string;
  enrollOpenSettings: string;
  enrollFailEnrolledTitle: string;
  enrollFailEnrolled: string;
  enrollFailNoAdminTitle: string;
  enrollFailNoAdmin: string;
  enrollFailTooOld: string;
  enrollFailNotAllowedTitle: string;
  enrollFailNotAllowed: string;
  enrollFailOfflineTitle: string;
  enrollFailOffline: string;
  enrollFailTitle: string;
  enrollFail: string;
  frameLanguageFailed: string;
  frameOnline: string;
  facesOnTheWheel: string;
  addSomeone: string;
  facesHint: string;
  administrators: string;
  adminsHint: string;
  addAdmin: string;
  youSuffix: string;
  removeFromFrame: string;
  removeAdmin: string;
  stepDown: string;
  nameOnTheFrame: string;
  addContactHint: string;
  addAdminHint: string;
  frameLoadFailed: string;
  frameAddFailed: string;
  frameRemoveFailed: string;
  frameRemove: string;
  frameRemoveConfirmBody: string;
  framePromoteFailed: string;
  frameDemote: string;
  frameDemoteConfirmBody: string;
  frameDemoteFailed: string;
  frameStepDownConfirmBody: string;
  callChannel: string;
  callPermissionsTitle: string;
  callPermissionsBody: string;
  ok: string;
  inCall: string;
  missedCall: string;
  newMessage: string;
}

const en: Strings = {
  locale: "en-GB",
  appName: "Kazimo",
  clockSeparator: ":",
  today: "Today",
  yesterday: "Yesterday",
  now: "now",
  signInLead: "Send photos to the frame, write and call, with the whole family.",
  signIn: "Sign in",
  signingIn: "Signing in",
  signInHint: "Use the family account you were given. The sign-in page opens next.",
  useAnotherAddress: "Use another address",
  anotherAddressTitle: "Another address",
  familyAddress: "Your family's address",
  familyAddressPlaceholder: "family.example.org",
  familyAddressHint:
    'The person who set up the frame gave you this address. It looks like "family.example.org", without "https".',
  addressUnreachable: "Can't reach this address. Check the spelling and your internet connection.",
  signInFailed: "Sign in failed. Try again.",
  continue: "Continue",
  tryAgain: "Try again",
  cancel: "Cancel",
  close: "Close",
  back: "Back",
  edit: "Edit",
  done: "Done",
  add: "Add",
  later: "Later",
  signOut: "Sign out",
  myAccount: "My account",
  connectionFailedTitle: "Can't connect",
  connectionFailedBody:
    "Kazimo couldn't reach your family's server. Check your internet connection and try again.",
  keyTitle: "Your security key",
  keyBody:
    "Your messages and photos are encrypted. This key is the only way to read them again on a new phone.",
  keyWarning:
    "Without it, your history stays unreadable. Nobody can recover it for you, not even the administrator.",
  keyCopy: "Copy",
  keyCopied: "Copied",
  keySave: "Save",
  keySaveHint: '"Save" opens the share sheet: choose Passwords or Notes, or print it.',
  keyKept: "I saved my key somewhere safe",
  unlockTitle: "Unlock your messages",
  unlockBody: "Enter the security key you saved on your first phone, in Passwords or Notes.",
  keyLabel: "Security key",
  unlockFailed: "This key does not match. Watch for look-alike characters: o and 0, l and I.",
  unlockUnreachable: "Kazimo couldn't check your key. Check your internet connection and try again.",
  paste: "Paste",
  unlock: "Unlock",
  unlockLost: "I lost my key",
  unlockLostHint: "New messages will still arrive. Only older ones will stay unreadable.",
  unlockLostTitle: "Reset your security key?",
  unlockLostBody:
    "Your older encrypted messages will become unreadable for good, and Kazimo will give you a new security key.",
  unlockLostConfirm: "Reset",
  resetTitle: "Confirm the reset",
  resetBody: "Your account page opens so you can confirm. Then come back here for your new key.",
  resetCancelled: "The reset was not confirmed.",
  resetFailed: "The reset did not finish. Check your connection and try again.",
  primerTitle: "Know when the frame calls you",
  primerTitleNamed: "Know when {name} calls you",
  primerBody:
    "Kazimo rings your phone when the frame calls you, and tells you about new messages, even when it's locked.",
  primerBodyNamed:
    "Kazimo rings your phone when {name} calls you, and tells you about new messages, even when it's locked.",
  primerWarning: "Without notifications, calls won't ring.",
  primerCallBanner: "Kazimo video call",
  primerMessageBanner: "Thank you for the tulips, they're so lovely.",
  primerMessageWhen: "2m ago",
  familyTitle: "Family",
  theFrame: "The frame",
  newConversation: "New conversation",
  offlineBanner: "Offline. Your messages will be sent when you're back online.",
  photo: "Photo",
  call: "Call",
  previewMine: "You: {body}",
  previewFrom: "{name}: {body}",
  muted: "Muted",
  mute: "Mute",
  unmute: "Unmute",
  markRead: "Mark as read",
  leaveConversation: "Leave conversation",
  leaveConfirmBody: "You will no longer receive messages from this conversation.",
  leave: "Leave",
  invitedBy: "Invited by {name}",
  inviteAccept: "Join",
  inviteDecline: "Decline",
  inviteFailed: "The invitation could not be handled.",
  waitingTitle: "The frame will appear here soon",
  waitingBody:
    "As soon as the frame's administrator adds you, its conversation appears here. You'll be able to send photos and call.",
  waitingPairLead: "Setting up the frame yourself?",
  pairAFrame: "Pair a frame",
  kazimoFrame: "Kazimo frame",
  audioCall: "Audio call",
  videoCall: "Video call",
  loadingMessages: "Loading messages",
  attachPhoto: "Send a photo",
  messagePlaceholder: "Message",
  send: "Send",
  typing: "typing",
  typingOne: "{name} is typing",
  typingMany: "Several people are typing",
  sent: "Sent",
  read: "Read",
  seenBy: "Seen by {name}",
  sending: "Sending",
  notShown: "This message can't be shown here.",
  notSent: "Not sent",
  notSentTapToRetry: "Not sent. Tap to try again.",
  retrySend: "Try again",
  deleteMessage: "Delete the message",
  photoSendFailed: "The photo could not be sent.",
  newGroup: "New group",
  create: "Create",
  start: "Start",
  groupName: "Group name",
  groupNamePlaceholder: "Cousins",
  searchSomeone: "Search for someone",
  familyOnKazimo: "Family on Kazimo",
  familySelected: "Family on Kazimo, {count} selected",
  familyHint:
    "People already on Kazimo with you. To bring in someone new, ask the frame's administrator to add them.",
  nobodyFound: "Nobody found. Type a full address, like @name:family.example.org.",
  createFailed: "The conversation could not be created.",
  encryptedVideoCall: "Encrypted video call",
  encryptedAudioCall: "Encrypted audio call",
  calling: "Calling",
  ringing: "Ringing",
  callFailed: "The call could not start",
  callFailedBody: "Check your internet connection, then call again or send a message.",
  micShort: "Mic",
  cameraShort: "Camera",
  speaker: "Speaker",
  micOff: "Mute mic",
  micOn: "Unmute mic",
  cameraOff: "Turn camera off",
  cameraOn: "Turn camera on",
  flipCamera: "Flip camera",
  hangUp: "Hang up",
  leaveCall: "Leave call",
  peopleCount: "{count} people",
  you: "You",
  stateDisconnected: "Disconnected",
  stateConnecting: "Connecting",
  stateReconnecting: "Reconnecting",
  noAnswerTitle: "{name} isn't answering",
  noAnswerBody: "{name} can't pick up right now. Try again a little later, or send a message.",
  callUnprotectedTitle: "This call was stopped",
  callUnprotectedBody:
    "Kazimo couldn't protect this call, and it never makes one that others could listen to. Try again in a moment.",
  callOverTitle: "The call has ended",
  callOverBody: "{name} is no longer on the line. Call again or send a message.",
  microphoneBlocked: "{name} can't hear you: Kazimo isn't allowed to use the microphone.",
  cameraBlocked: "{name} can't see you: Kazimo isn't allowed to use the camera.",
  sendAMessage: "Send a message",
  pairTitle: "Add a frame",
  pairPoint: "Point at the code shown on the frame",
  pairPointHint: "The frame shows this code until someone pairs it. You will become its administrator.",
  pairManual: "Enter the code manually",
  pairScanShort: "Scan",
  pairEnterCode: "Enter the code",
  pairCodeLead: "The frame's address and code are written under the QR code, on its screen.",
  pairFrameId: "Frame address",
  pairFrameIdPlaceholder: "@frame:family.example.org",
  pairCode: "Frame code",
  pairCodePlaceholder: "XXXX-XXXX",
  pairFailed: "The frame didn't recognise this code. Check each character.",
  pairWhileChecking: "While checking",
  pairChecking: "The frame is checking the code",
  pairAction: "Pair",
  pairDone: "Frame paired",
  pairDoneBody: "You are now its administrator. Add the faces it will show.",
  enrollTitle: "Set up the frame",
  enrollFinding: "Looking for the frame on your Wi-Fi",
  enrollFound: "Frame found",
  enrollFoundBody: "Give it a name and choose the language it will speak.",
  enrollName: "Frame name",
  enrollNamePlaceholder: "Grandma",
  enrollNameHint: "The family sees the frame under this name.",
  frameLanguage: "Language",
  frameLanguageHint: "The frame speaks, listens and writes in this language.",
  enrollAction: "Set up",
  enrollStageAuthorizing: "Confirming it is you",
  enrollStageCreating: "Creating the frame's account",
  enrollStageSending: "Sending it to the frame",
  enrollStageConnecting: "Connecting to the frame",
  enrollWorkingHint: "Keep the app open, this takes under a minute.",
  enrollDone: "Frame set up",
  enrollDoneLater: "The frame is set up. It will appear here in a moment.",
  enrollFailLanTitle: "Frame not found",
  enrollFailLan:
    "Connect your phone to the home Wi-Fi, not a guest network, turn off any VPN and allow the Kazimo app to use the local network.",
  enrollOpenSettings: "Open Settings",
  enrollFailEnrolledTitle: "Already set up",
  enrollFailEnrolled: "This frame already has an account. To start again, it must be reset first.",
  enrollFailNoAdminTitle: "Automatic setup unavailable",
  enrollFailNoAdmin:
    "Your server does not allow it. The frame can still be set up by hand, see the installation guide.",
  enrollFailTooOld: "Your server is too old for automatic setup. Ask the person who runs it to update it.",
  enrollFailNotAllowedTitle: "Not allowed",
  enrollFailNotAllowed:
    "Your account cannot create accounts on this server. Ask the person who runs it for administrator rights.",
  enrollFailOfflineTitle: "No internet on the frame",
  enrollFailOffline: "The frame cannot reach your server. Check its connection, then try again.",
  enrollFailTitle: "Setup did not finish",
  enrollFail: "Nothing was kept. You can try again.",
  frameLanguageFailed: "The language could not be changed.",
  frameOnline: "Frame online",
  facesOnTheWheel: "Faces on the wheel",
  addSomeone: "Add someone",
  facesHint: "One click of the wheel, one face. {name} can call each of them.",
  administrators: "Administrators",
  adminsHint: "Administrators choose the faces shown on the frame.",
  addAdmin: "Add an administrator",
  youSuffix: ", you",
  removeFromFrame: "Remove {name} from the frame",
  removeAdmin: "Remove {name} as administrator",
  stepDown: "Stop administering",
  nameOnTheFrame: "Name on the frame",
  addContactHint: "This is the name {name} sees under the face, on the frame.",
  addAdminHint: "An administrator can change the faces and add other administrators.",
  frameLoadFailed: "The frame could not be loaded.",
  frameAddFailed: "This person could not be added.",
  frameRemoveFailed: "This person could not be removed.",
  frameRemove: "Remove",
  frameRemoveConfirmBody: "The frame will no longer show this person.",
  framePromoteFailed: "This person could not be made administrator.",
  frameDemote: "Remove administrator",
  frameDemoteConfirmBody: "This person will no longer be able to manage the frame.",
  frameDemoteFailed: "These rights could not be removed.",
  frameStepDownConfirmBody: "You will no longer be able to manage this frame.",
  callChannel: "Kazimo calls",
  callPermissionsTitle: "Permissions needed",
  callPermissionsBody: "Kazimo needs access to incoming calls",
  ok: "OK",
  inCall: "Kazimo in a call",
  missedCall: "Missed call",
  newMessage: "New message",
};

const fr: Strings = {
  locale: "fr-FR",
  appName: "Kazimo",
  clockSeparator: "\u00a0h\u00a0",
  today: "Aujourd'hui",
  yesterday: "Hier",
  now: "maintenant",
  signInLead: "Envoyez des photos au cadre, écrivez et appelez, avec toute la famille.",
  signIn: "Se connecter",
  signingIn: "Connexion",
  signInHint: "Utilisez le compte familial qu'on vous a donné. La page de connexion s'ouvre ensuite.",
  useAnotherAddress: "Utiliser une autre adresse",
  anotherAddressTitle: "Autre adresse",
  familyAddress: "L'adresse de votre famille",
  familyAddressPlaceholder: "famille.example.org",
  familyAddressHint:
    "La personne qui a installé le cadre vous a donné cette adresse. Elle ressemble à «\u00a0famille.example.org\u00a0», sans «\u00a0https\u00a0».",
  addressUnreachable:
    "Impossible de joindre cette adresse. Vérifiez l'orthographe et votre connexion Internet.",
  signInFailed: "La connexion a échoué. Réessayez.",
  continue: "Continuer",
  tryAgain: "Réessayer",
  cancel: "Annuler",
  close: "Fermer",
  back: "Retour",
  edit: "Modifier",
  done: "OK",
  add: "Ajouter",
  later: "Plus tard",
  signOut: "Se déconnecter",
  myAccount: "Mon compte",
  connectionFailedTitle: "Connexion impossible",
  connectionFailedBody:
    "Kazimo n'a pas pu joindre le serveur de votre famille. Vérifiez votre connexion Internet et réessayez.",
  keyTitle: "Votre clé de sécurité",
  keyBody:
    "Vos messages et vos photos sont chiffrés. Cette clé est le seul moyen de les relire sur un nouveau téléphone.",
  keyWarning:
    "Sans elle, votre historique reste illisible. Personne ne peut la retrouver pour vous, pas même l'administrateur.",
  keyCopy: "Copier",
  keyCopied: "Copiée",
  keySave: "Enregistrer",
  keySaveHint:
    "«\u00a0Enregistrer\u00a0» ouvre le menu de partage\u00a0: choisissez Mots de passe ou Notes, ou imprimez-la.",
  keyKept: "J'ai rangé ma clé en lieu sûr",
  unlockTitle: "Déverrouillez vos messages",
  unlockBody:
    "Saisissez la clé de sécurité enregistrée sur votre premier téléphone, dans Mots de passe ou Notes.",
  keyLabel: "Clé de sécurité",
  unlockFailed:
    "Cette clé ne correspond pas. Attention aux caractères qui se ressemblent\u00a0: o et 0, l et I.",
  unlockUnreachable: "Kazimo n'a pas pu vérifier votre clé. Vérifiez votre connexion Internet et réessayez.",
  paste: "Coller",
  unlock: "Déverrouiller",
  unlockLost: "J'ai perdu ma clé",
  unlockLostHint: "Les nouveaux messages arriveront quand même. Seuls les anciens resteront illisibles.",
  unlockLostTitle: "Réinitialiser votre clé de sécurité\u202f?",
  unlockLostBody:
    "Vos anciens messages chiffrés deviendront définitivement illisibles, et Kazimo vous donnera une nouvelle clé de sécurité.",
  unlockLostConfirm: "Réinitialiser",
  resetTitle: "Confirmez la réinitialisation",
  resetBody:
    "La page de votre compte s'ouvre pour que vous confirmiez. Revenez ensuite ici pour votre nouvelle clé.",
  resetCancelled: "La réinitialisation n'a pas été confirmée.",
  resetFailed: "La réinitialisation n'a pas abouti. Vérifiez votre connexion et réessayez.",
  primerTitle: "Sachez quand le cadre vous appelle",
  primerTitleNamed: "Sachez quand {name} vous appelle",
  primerBody:
    "Kazimo fait sonner votre téléphone quand le cadre vous appelle et vous prévient des nouveaux messages, même verrouillé.",
  primerBodyNamed:
    "Kazimo fait sonner votre téléphone quand {name} vous appelle et vous prévient des nouveaux messages, même verrouillé.",
  primerWarning: "Sans notifications, les appels ne sonnent pas.",
  primerCallBanner: "Appel vidéo Kazimo",
  primerMessageBanner: "Merci pour les tulipes, elles sont si belles.",
  primerMessageWhen: "il y a 2\u00a0min",
  familyTitle: "Famille",
  theFrame: "Le cadre",
  newConversation: "Nouvelle conversation",
  offlineBanner: "Hors ligne. Vos messages partiront dès le retour de la connexion.",
  photo: "Photo",
  call: "Appeler",
  previewMine: "Vous\u00a0: {body}",
  previewFrom: "{name}\u00a0: {body}",
  muted: "En silence",
  mute: "Mettre en silence",
  unmute: "Réactiver",
  markRead: "Marquer comme lu",
  leaveConversation: "Quitter la conversation",
  leaveConfirmBody: "Vous ne recevrez plus les messages de cette conversation.",
  leave: "Quitter",
  invitedBy: "Invitation de {name}",
  inviteAccept: "Rejoindre",
  inviteDecline: "Refuser",
  inviteFailed: "L'invitation n'a pas pu être traitée.",
  waitingTitle: "Le cadre apparaîtra bientôt ici",
  waitingBody:
    "Dès que l'administrateur du cadre vous aura ajouté, sa conversation apparaîtra ici. Vous pourrez envoyer des photos et appeler.",
  waitingPairLead: "Vous installez le cadre vous-même\u202f?",
  pairAFrame: "Jumeler un cadre",
  kazimoFrame: "Cadre Kazimo",
  audioCall: "Appel audio",
  videoCall: "Appel vidéo",
  loadingMessages: "Chargement des messages",
  attachPhoto: "Envoyer une photo",
  messagePlaceholder: "Message",
  send: "Envoyer",
  typing: "en train d'écrire",
  typingOne: "{name} est en train d'écrire",
  typingMany: "Plusieurs personnes écrivent",
  sent: "Envoyé",
  read: "Lu",
  seenBy: "Vu par {name}",
  sending: "Envoi",
  notShown: "Ce message ne peut pas être affiché ici.",
  notSent: "Non envoyé",
  notSentTapToRetry: "Non envoyé. Touchez pour réessayer.",
  retrySend: "Réessayer",
  deleteMessage: "Supprimer le message",
  photoSendFailed: "La photo n'a pas pu être envoyée.",
  newGroup: "Nouveau groupe",
  create: "Créer",
  start: "Commencer",
  groupName: "Nom du groupe",
  groupNamePlaceholder: "Cousins",
  searchSomeone: "Rechercher quelqu'un",
  familyOnKazimo: "Famille sur Kazimo",
  familySelected: "Famille sur Kazimo, sélection\u00a0: {count}",
  familyHint:
    "Les personnes déjà sur Kazimo avec vous. Pour faire venir quelqu'un de nouveau, demandez à l'administrateur du cadre de l'ajouter.",
  nobodyFound: "Aucun résultat. Saisissez une adresse complète, comme @nom:famille.example.org.",
  createFailed: "La conversation n'a pas pu être créée.",
  encryptedVideoCall: "Appel vidéo chiffré",
  encryptedAudioCall: "Appel audio chiffré",
  calling: "Appel en cours",
  ringing: "Ça sonne",
  callFailed: "L'appel n'a pas pu démarrer",
  callFailedBody: "Vérifiez votre connexion à internet, puis rappelez ou envoyez un message.",
  micShort: "Micro",
  cameraShort: "Caméra",
  speaker: "Haut-parleur",
  micOff: "Couper le micro",
  micOn: "Activer le micro",
  cameraOff: "Couper la caméra",
  cameraOn: "Activer la caméra",
  flipCamera: "Retourner la caméra",
  hangUp: "Raccrocher",
  leaveCall: "Quitter l'appel",
  peopleCount: "{count} personnes",
  you: "Vous",
  stateDisconnected: "Déconnecté",
  stateConnecting: "Connexion",
  stateReconnecting: "Reconnexion",
  noAnswerTitle: "{name} ne répond pas",
  noAnswerBody:
    "{name} ne peut pas décrocher pour l'instant. Réessayez un peu plus tard ou envoyez un message.",
  callUnprotectedTitle: "L'appel a été arrêté",
  callUnprotectedBody:
    "Kazimo n'a pas pu protéger cet appel, et n'en passe jamais un que d'autres pourraient écouter. Réessayez dans un instant.",
  callOverTitle: "L'appel est terminé",
  callOverBody: "{name} n'est plus en ligne. Rappelez ou envoyez un message.",
  microphoneBlocked: "{name} ne vous entend pas\u00a0: Kazimo n'a pas accès au micro.",
  cameraBlocked: "{name} ne vous voit pas\u00a0: Kazimo n'a pas accès à la caméra.",
  sendAMessage: "Envoyer un message",
  pairTitle: "Ajouter un cadre",
  pairPoint: "Visez le code affiché sur le cadre",
  pairPointHint:
    "Le cadre affiche ce code jusqu'à ce que quelqu'un le jumelle. Vous en deviendrez l'administrateur.",
  pairManual: "Saisir le code à la main",
  pairScanShort: "Scanner",
  pairEnterCode: "Saisir le code",
  pairCodeLead: "L'adresse et le code du cadre sont écrits sous le QR code, sur son écran.",
  pairFrameId: "Adresse du cadre",
  pairFrameIdPlaceholder: "@cadre:famille.example.org",
  pairCode: "Code du cadre",
  pairCodePlaceholder: "XXXX-XXXX",
  pairFailed: "Le cadre n'a pas reconnu ce code. Vérifiez chaque caractère.",
  pairWhileChecking: "Vérification",
  pairChecking: "Le cadre vérifie le code",
  pairAction: "Jumeler",
  pairDone: "Cadre jumelé",
  pairDoneBody: "Vous en êtes maintenant l'administrateur. Ajoutez les visages qu'il affichera.",
  enrollTitle: "Installer le cadre",
  enrollFinding: "Recherche du cadre sur votre Wi-Fi",
  enrollFound: "Cadre trouvé",
  enrollFoundBody: "Donnez-lui un nom et choisissez la langue qu'il parlera.",
  enrollName: "Nom du cadre",
  enrollNamePlaceholder: "Mamie",
  enrollNameHint: "La famille voit le cadre sous ce nom.",
  frameLanguage: "Langue",
  frameLanguageHint: "Le cadre parle, écoute et écrit dans cette langue.",
  enrollAction: "Installer",
  enrollStageAuthorizing: "Vérification de votre identité",
  enrollStageCreating: "Création du compte du cadre",
  enrollStageSending: "Envoi au cadre",
  enrollStageConnecting: "Connexion au cadre",
  enrollWorkingHint: "Gardez l'application ouverte, cela prend moins d'une minute.",
  enrollDone: "Cadre installé",
  enrollDoneLater: "Le cadre est installé. Il apparaîtra ici dans un instant.",
  enrollFailLanTitle: "Cadre introuvable",
  enrollFailLan:
    "Connectez votre téléphone au Wi-Fi de la maison, pas au réseau invité, coupez tout VPN et autorisez l'application Kazimo à utiliser le réseau local.",
  enrollOpenSettings: "Ouvrir les réglages",
  enrollFailEnrolledTitle: "Déjà installé",
  enrollFailEnrolled: "Ce cadre a déjà un compte. Pour recommencer, il faut d'abord le réinitialiser.",
  enrollFailNoAdminTitle: "Installation automatique indisponible",
  enrollFailNoAdmin:
    "Votre serveur ne le permet pas. Le cadre peut encore être installé à la main, voir le guide d'installation.",
  enrollFailTooOld:
    "Votre serveur est trop ancien pour l'installation automatique. Demandez à la personne qui le gère de le mettre à jour.",
  enrollFailNotAllowedTitle: "Non autorisé",
  enrollFailNotAllowed:
    "Votre compte ne peut pas créer de compte sur ce serveur. Demandez les droits d'administration à la personne qui le gère.",
  enrollFailOfflineTitle: "Pas d'internet sur le cadre",
  enrollFailOffline: "Le cadre n'arrive pas à joindre votre serveur. Vérifiez sa connexion, puis réessayez.",
  enrollFailTitle: "L'installation n'a pas abouti",
  enrollFail: "Rien n'a été conservé. Vous pouvez réessayer.",
  frameLanguageFailed: "La langue n'a pas pu être changée.",
  frameOnline: "Cadre en ligne",
  facesOnTheWheel: "Visages sur la molette",
  addSomeone: "Ajouter quelqu'un",
  facesHint: "Un cran de molette, un visage. {name} peut appeler chacun d'eux.",
  administrators: "Administrateurs",
  adminsHint: "Les administrateurs choisissent les visages affichés sur le cadre.",
  addAdmin: "Ajouter un administrateur",
  youSuffix: ", vous",
  removeFromFrame: "Retirer {name} du cadre",
  removeAdmin: "Retirer {name} des administrateurs",
  stepDown: "Ne plus administrer",
  nameOnTheFrame: "Nom sur le cadre",
  addContactHint: "C'est le nom que {name} voit sous le visage, sur le cadre.",
  addAdminHint: "Un administrateur peut changer les visages et ajouter d'autres administrateurs.",
  frameLoadFailed: "Le cadre n'a pas pu être chargé.",
  frameAddFailed: "Cette personne n'a pas pu être ajoutée.",
  frameRemoveFailed: "Cette personne n'a pas pu être retirée.",
  frameRemove: "Retirer",
  frameRemoveConfirmBody: "Le cadre n'affichera plus cette personne.",
  framePromoteFailed: "Cette personne n'a pas pu devenir administratrice.",
  frameDemote: "Retirer l'administrateur",
  frameDemoteConfirmBody: "Cette personne ne pourra plus gérer le cadre.",
  frameDemoteFailed: "Ces droits n'ont pas pu être retirés.",
  frameStepDownConfirmBody: "Vous ne pourrez plus gérer ce cadre.",
  callChannel: "Appels Kazimo",
  callPermissionsTitle: "Autorisations nécessaires",
  callPermissionsBody: "Kazimo a besoin d'accéder aux appels entrants",
  ok: "OK",
  inCall: "Kazimo en appel",
  missedCall: "Appel manqué",
  newMessage: "Nouveau message",
};

const ptPT: Strings = {
  locale: "pt-PT",
  appName: "Kazimo",
  clockSeparator: ":",
  today: "Hoje",
  yesterday: "Ontem",
  now: "agora",
  signInLead: "Envia fotografias para a moldura, escreve e liga, com toda a família.",
  signIn: "Iniciar sessão",
  signingIn: "A iniciar sessão",
  signInHint: "Usa a conta de família que te deram. A seguir abre-se a página de início de sessão.",
  useAnotherAddress: "Usar outro endereço",
  anotherAddressTitle: "Outro endereço",
  familyAddress: "O endereço da tua família",
  familyAddressPlaceholder: "familia.example.org",
  familyAddressHint:
    "Quem configurou a moldura deu-te este endereço. É parecido com «familia.example.org», sem «https».",
  addressUnreachable: "Não é possível contactar este endereço. Verifica a ortografia e a ligação à Internet.",
  signInFailed: "Não foi possível iniciar sessão. Tenta novamente.",
  continue: "Continuar",
  tryAgain: "Tentar novamente",
  cancel: "Cancelar",
  close: "Fechar",
  back: "Voltar",
  edit: "Editar",
  done: "OK",
  add: "Adicionar",
  later: "Mais tarde",
  signOut: "Terminar sessão",
  myAccount: "A minha conta",
  connectionFailedTitle: "Sem ligação",
  connectionFailedBody:
    "O Kazimo não conseguiu contactar o servidor da tua família. Verifica a ligação à Internet e tenta novamente.",
  keyTitle: "A tua chave de segurança",
  keyBody:
    "As tuas mensagens e fotografias estão cifradas. Esta chave é a única forma de as voltares a ler num telemóvel novo.",
  keyWarning:
    "Sem ela, o teu histórico fica ilegível. Ninguém a pode recuperar por ti, nem sequer o administrador.",
  keyCopy: "Copiar",
  keyCopied: "Copiada",
  keySave: "Guardar",
  keySaveHint: "«Guardar» abre a folha de partilha: escolhe Palavras-passe ou Notas, ou imprime-a.",
  keyKept: "Guardei a minha chave num lugar seguro",
  unlockTitle: "Desbloqueia as tuas mensagens",
  unlockBody:
    "Introduz a chave de segurança que guardaste no teu primeiro telemóvel, em Palavras-passe ou Notas.",
  keyLabel: "Chave de segurança",
  unlockFailed: "Esta chave não corresponde. Atenção aos caracteres parecidos: o e 0, l e I.",
  unlockUnreachable:
    "O Kazimo não conseguiu verificar a tua chave. Verifica a ligação à internet e tenta outra vez.",
  paste: "Colar",
  unlock: "Desbloquear",
  unlockLost: "Perdi a minha chave",
  unlockLostHint: "As mensagens novas continuam a chegar. Só as antigas ficam ilegíveis.",
  unlockLostTitle: "Repor a tua chave de segurança?",
  unlockLostBody:
    "As tuas mensagens cifradas antigas vão ficar ilegíveis para sempre, e o Kazimo dá-te uma nova chave de segurança.",
  unlockLostConfirm: "Repor",
  resetTitle: "Confirma a reposição",
  resetBody: "A página da tua conta abre-se para confirmares. Depois volta aqui para receberes a nova chave.",
  resetCancelled: "A reposição não foi confirmada.",
  resetFailed: "A reposição não terminou. Verifica a ligação e tenta outra vez.",
  primerTitle: "Fica a saber quando a moldura te liga",
  primerTitleNamed: "Fica a saber quando {name} te liga",
  primerBody:
    "O Kazimo faz tocar o teu telemóvel quando a moldura te liga e avisa-te das mensagens novas, mesmo bloqueado.",
  primerBodyNamed:
    "O Kazimo faz tocar o teu telemóvel quando {name} te liga e avisa-te das mensagens novas, mesmo bloqueado.",
  primerWarning: "Sem notificações, as chamadas não tocam.",
  primerCallBanner: "Videochamada Kazimo",
  primerMessageBanner: "Obrigada pelas túlipas, são tão bonitas.",
  primerMessageWhen: "há 2 min",
  familyTitle: "Família",
  theFrame: "A moldura",
  newConversation: "Nova conversa",
  offlineBanner: "Sem ligação. As tuas mensagens serão enviadas quando voltares a estar online.",
  photo: "Fotografia",
  call: "Ligar",
  previewMine: "Tu: {body}",
  previewFrom: "{name}: {body}",
  muted: "Silenciada",
  mute: "Silenciar",
  unmute: "Reativar",
  markRead: "Marcar como lida",
  leaveConversation: "Sair da conversa",
  leaveConfirmBody: "Deixas de receber mensagens desta conversa.",
  leave: "Sair",
  invitedBy: "Convite de {name}",
  inviteAccept: "Entrar",
  inviteDecline: "Recusar",
  inviteFailed: "Não foi possível tratar o convite.",
  waitingTitle: "A moldura vai aparecer aqui em breve",
  waitingBody:
    "Assim que o administrador da moldura te adicionar, a conversa aparece aqui. Vais poder enviar fotografias e ligar.",
  waitingPairLead: "És tu que vais configurar a moldura?",
  pairAFrame: "Emparelhar uma moldura",
  kazimoFrame: "Moldura Kazimo",
  audioCall: "Chamada de voz",
  videoCall: "Videochamada",
  loadingMessages: "A carregar as mensagens",
  attachPhoto: "Enviar uma fotografia",
  messagePlaceholder: "Mensagem",
  send: "Enviar",
  typing: "a escrever",
  typingOne: "{name} está a escrever",
  typingMany: "Várias pessoas estão a escrever",
  sent: "Enviada",
  read: "Lida",
  seenBy: "Vista por {name}",
  sending: "A enviar",
  notShown: "Esta mensagem não pode ser mostrada aqui.",
  notSent: "Não enviada",
  notSentTapToRetry: "Não enviada. Toca para tentar novamente.",
  retrySend: "Tentar novamente",
  deleteMessage: "Eliminar a mensagem",
  photoSendFailed: "Não foi possível enviar a fotografia.",
  newGroup: "Novo grupo",
  create: "Criar",
  start: "Começar",
  groupName: "Nome do grupo",
  groupNamePlaceholder: "Primos",
  searchSomeone: "Procurar alguém",
  familyOnKazimo: "Família no Kazimo",
  familySelected: "Família no Kazimo, seleção: {count}",
  familyHint:
    "Pessoas que já estão no Kazimo contigo. Para trazer alguém novo, pede ao administrador da moldura que o adicione.",
  nobodyFound: "Ninguém encontrado. Escreve um endereço completo, como @nome:familia.example.org.",
  createFailed: "Não foi possível criar a conversa.",
  encryptedVideoCall: "Videochamada cifrada",
  encryptedAudioCall: "Chamada de voz cifrada",
  calling: "A ligar",
  ringing: "A tocar",
  callFailed: "Não foi possível iniciar a chamada",
  callFailedBody: "Verifica a ligação à internet e volta a ligar ou envia uma mensagem.",
  micShort: "Micro",
  cameraShort: "Câmara",
  speaker: "Altifalante",
  micOff: "Desligar microfone",
  micOn: "Ligar microfone",
  cameraOff: "Desligar câmara",
  cameraOn: "Ligar câmara",
  flipCamera: "Virar câmara",
  hangUp: "Desligar",
  leaveCall: "Sair da chamada",
  peopleCount: "{count} pessoas",
  you: "Tu",
  stateDisconnected: "Desligado",
  stateConnecting: "A ligar",
  stateReconnecting: "A restabelecer a ligação",
  noAnswerTitle: "{name} não atende",
  noAnswerBody: "{name} não pode atender agora. Tenta um pouco mais tarde ou envia uma mensagem.",
  callUnprotectedTitle: "A chamada foi interrompida",
  callUnprotectedBody:
    "O Kazimo não conseguiu proteger esta chamada, e nunca faz uma que outros possam escutar. Tenta outra vez daqui a pouco.",
  callOverTitle: "A chamada terminou",
  callOverBody: "{name} já não está em linha. Volta a ligar ou envia uma mensagem.",
  microphoneBlocked: "{name} não te ouve: o Kazimo não tem acesso ao microfone.",
  cameraBlocked: "{name} não te vê: o Kazimo não tem acesso à câmara.",
  sendAMessage: "Enviar uma mensagem",
  pairTitle: "Adicionar uma moldura",
  pairPoint: "Aponta para o código mostrado na moldura",
  pairPointHint: "A moldura mostra este código até alguém a emparelhar. Vais tornar-te o seu administrador.",
  pairManual: "Introduzir o código manualmente",
  pairScanShort: "Digitalizar",
  pairEnterCode: "Introduzir o código",
  pairCodeLead: "O endereço e o código da moldura estão escritos por baixo do código QR, no ecrã.",
  pairFrameId: "Endereço da moldura",
  pairFrameIdPlaceholder: "@moldura:familia.example.org",
  pairCode: "Código da moldura",
  pairCodePlaceholder: "XXXX-XXXX",
  pairFailed: "A moldura não reconheceu este código. Verifica cada carácter.",
  pairWhileChecking: "Durante a verificação",
  pairChecking: "A moldura está a verificar o código",
  pairAction: "Emparelhar",
  pairDone: "Moldura emparelhada",
  pairDoneBody: "Agora és o seu administrador. Adiciona os rostos que ela vai mostrar.",
  enrollTitle: "Configurar a moldura",
  enrollFinding: "À procura da moldura na tua rede Wi-Fi",
  enrollFound: "Moldura encontrada",
  enrollFoundBody: "Dá-lhe um nome e escolhe a língua que vai falar.",
  enrollName: "Nome da moldura",
  enrollNamePlaceholder: "Avó",
  enrollNameHint: "A família vê a moldura com este nome.",
  frameLanguage: "Língua",
  frameLanguageHint: "A moldura fala, ouve e escreve nesta língua.",
  enrollAction: "Configurar",
  enrollStageAuthorizing: "A confirmar que és tu",
  enrollStageCreating: "A criar a conta da moldura",
  enrollStageSending: "A enviar para a moldura",
  enrollStageConnecting: "A ligar à moldura",
  enrollWorkingHint: "Mantém a aplicação aberta, demora menos de um minuto.",
  enrollDone: "Moldura configurada",
  enrollDoneLater: "A moldura está configurada. Vai aparecer aqui dentro de momentos.",
  enrollFailLanTitle: "Moldura não encontrada",
  enrollFailLan:
    "Liga o telemóvel ao Wi-Fi de casa, não à rede de convidados, desliga qualquer VPN e autoriza a aplicação Kazimo a usar a rede local.",
  enrollOpenSettings: "Abrir as definições",
  enrollFailEnrolledTitle: "Já configurada",
  enrollFailEnrolled: "Esta moldura já tem uma conta. Para recomeçar, é preciso repô-la primeiro.",
  enrollFailNoAdminTitle: "Configuração automática indisponível",
  enrollFailNoAdmin:
    "O teu servidor não o permite. A moldura ainda pode ser configurada à mão, vê o guia de instalação.",
  enrollFailTooOld:
    "O teu servidor é demasiado antigo para a configuração automática. Pede a quem o gere para o atualizar.",
  enrollFailNotAllowedTitle: "Sem autorização",
  enrollFailNotAllowed:
    "A tua conta não pode criar contas neste servidor. Pede direitos de administração a quem o gere.",
  enrollFailOfflineTitle: "Moldura sem internet",
  enrollFailOffline: "A moldura não consegue chegar ao teu servidor. Verifica a ligação e tenta outra vez.",
  enrollFailTitle: "A configuração não terminou",
  enrollFail: "Nada ficou guardado. Podes tentar outra vez.",
  frameLanguageFailed: "Não foi possível mudar a língua.",
  frameOnline: "Moldura ligada",
  facesOnTheWheel: "Rostos na roda",
  addSomeone: "Adicionar alguém",
  facesHint: "Um clique na roda, um rosto. {name} pode ligar a cada um deles.",
  administrators: "Administradores",
  adminsHint: "Os administradores escolhem os rostos mostrados na moldura.",
  addAdmin: "Adicionar um administrador",
  youSuffix: ", tu",
  removeFromFrame: "Retirar {name} da moldura",
  removeAdmin: "Retirar {name} dos administradores",
  stepDown: "Deixar de administrar",
  nameOnTheFrame: "Nome na moldura",
  addContactHint: "É o nome que {name} vê por baixo do rosto, na moldura.",
  addAdminHint: "Um administrador pode mudar os rostos e adicionar outros administradores.",
  frameLoadFailed: "Não foi possível carregar a moldura.",
  frameAddFailed: "Não foi possível adicionar esta pessoa.",
  frameRemoveFailed: "Não foi possível retirar esta pessoa.",
  frameRemove: "Retirar",
  frameRemoveConfirmBody: "A moldura deixa de mostrar esta pessoa.",
  framePromoteFailed: "Não foi possível tornar esta pessoa administradora.",
  frameDemote: "Retirar administrador",
  frameDemoteConfirmBody: "Esta pessoa deixa de poder gerir a moldura.",
  frameDemoteFailed: "Não foi possível retirar estes direitos.",
  frameStepDownConfirmBody: "Deixas de poder gerir esta moldura.",
  callChannel: "Chamadas Kazimo",
  callPermissionsTitle: "Permissões necessárias",
  callPermissionsBody: "O Kazimo precisa de aceder às chamadas recebidas",
  ok: "OK",
  inCall: "Kazimo em chamada",
  missedCall: "Chamada perdida",
  newMessage: "Nova mensagem",
};

const es: Strings = {
  locale: "es-ES",
  appName: "Kazimo",
  clockSeparator: ":",
  today: "Hoy",
  yesterday: "Ayer",
  now: "ahora",
  signInLead: "Envía fotos al marco, escribe y llama, con toda la familia.",
  signIn: "Iniciar sesión",
  signingIn: "Iniciando sesión",
  signInHint: "Usa la cuenta familiar que te dieron. Después se abre la página de inicio de sesión.",
  useAnotherAddress: "Usar otra dirección",
  anotherAddressTitle: "Otra dirección",
  familyAddress: "La dirección de tu familia",
  familyAddressPlaceholder: "familia.example.org",
  familyAddressHint:
    "La persona que instaló el marco te dio esta dirección. Se parece a «familia.example.org», sin «https».",
  addressUnreachable:
    "No se puede acceder a esta dirección. Revisa cómo está escrita y tu conexión a Internet.",
  signInFailed: "No se pudo iniciar sesión. Inténtalo de nuevo.",
  continue: "Continuar",
  tryAgain: "Reintentar",
  cancel: "Cancelar",
  close: "Cerrar",
  back: "Atrás",
  edit: "Editar",
  done: "OK",
  add: "Añadir",
  later: "Más tarde",
  signOut: "Cerrar sesión",
  myAccount: "Mi cuenta",
  connectionFailedTitle: "No se puede conectar",
  connectionFailedBody:
    "Kazimo no pudo acceder al servidor de tu familia. Revisa tu conexión a Internet e inténtalo de nuevo.",
  keyTitle: "Tu clave de seguridad",
  keyBody:
    "Tus mensajes y fotos están cifrados. Esta clave es la única forma de volver a leerlos en un móvil nuevo.",
  keyWarning:
    "Sin ella, tu historial queda ilegible. Nadie puede recuperarla por ti, ni siquiera el administrador.",
  keyCopy: "Copiar",
  keyCopied: "Copiada",
  keySave: "Guardar",
  keySaveHint: "«Guardar» abre el menú de compartir: elige Contraseñas o Notas, o imprímela.",
  keyKept: "He guardado mi clave en un lugar seguro",
  unlockTitle: "Desbloquea tus mensajes",
  unlockBody: "Introduce la clave de seguridad que guardaste en tu primer móvil, en Contraseñas o Notas.",
  keyLabel: "Clave de seguridad",
  unlockFailed: "Esta clave no coincide. Cuidado con los caracteres parecidos: o y 0, l e I.",
  unlockUnreachable:
    "Kazimo no ha podido comprobar tu clave. Revisa tu conexión a internet e inténtalo de nuevo.",
  paste: "Pegar",
  unlock: "Desbloquear",
  unlockLost: "He perdido mi clave",
  unlockLostHint: "Los mensajes nuevos seguirán llegando. Solo los antiguos quedarán ilegibles.",
  unlockLostTitle: "¿Restablecer tu clave de seguridad?",
  unlockLostBody:
    "Tus mensajes cifrados antiguos quedarán ilegibles para siempre, y Kazimo te dará una nueva clave de seguridad.",
  unlockLostConfirm: "Restablecer",
  resetTitle: "Confirma el restablecimiento",
  resetBody:
    "Se abre la página de tu cuenta para que lo confirmes. Luego vuelve aquí para recibir tu nueva clave.",
  resetCancelled: "El restablecimiento no se confirmó.",
  resetFailed: "El restablecimiento no terminó. Revisa tu conexión e inténtalo de nuevo.",
  primerTitle: "Entérate cuando el marco te llama",
  primerTitleNamed: "Entérate cuando {name} te llama",
  primerBody:
    "Kazimo hace sonar tu móvil cuando el marco te llama y te avisa de los mensajes nuevos, incluso bloqueado.",
  primerBodyNamed:
    "Kazimo hace sonar tu móvil cuando {name} te llama y te avisa de los mensajes nuevos, incluso bloqueado.",
  primerWarning: "Sin notificaciones, las llamadas no suenan.",
  primerCallBanner: "Videollamada Kazimo",
  primerMessageBanner: "Gracias por los tulipanes, son preciosos.",
  primerMessageWhen: "hace 2 min",
  familyTitle: "Familia",
  theFrame: "El marco",
  newConversation: "Nueva conversación",
  offlineBanner: "Sin conexión. Tus mensajes se enviarán cuando vuelvas a estar en línea.",
  photo: "Foto",
  call: "Llamar",
  previewMine: "Tú: {body}",
  previewFrom: "{name}: {body}",
  muted: "Silenciada",
  mute: "Silenciar",
  unmute: "Reactivar",
  markRead: "Marcar como leída",
  leaveConversation: "Salir de la conversación",
  leaveConfirmBody: "Dejarás de recibir mensajes de esta conversación.",
  leave: "Salir",
  invitedBy: "Invitación de {name}",
  inviteAccept: "Unirse",
  inviteDecline: "Rechazar",
  inviteFailed: "No se pudo tratar la invitación.",
  waitingTitle: "El marco aparecerá aquí pronto",
  waitingBody:
    "En cuanto el administrador del marco te añada, su conversación aparecerá aquí. Podrás enviar fotos y llamar.",
  waitingPairLead: "¿Vas a instalar tú el marco?",
  pairAFrame: "Vincular un marco",
  kazimoFrame: "Marco Kazimo",
  audioCall: "Llamada de voz",
  videoCall: "Videollamada",
  loadingMessages: "Cargando los mensajes",
  attachPhoto: "Enviar una foto",
  messagePlaceholder: "Mensaje",
  send: "Enviar",
  typing: "escribiendo",
  typingOne: "{name} está escribiendo",
  typingMany: "Varias personas están escribiendo",
  sent: "Enviado",
  read: "Leído",
  seenBy: "Visto por {name}",
  sending: "Enviando",
  notShown: "Este mensaje no se puede mostrar aquí.",
  notSent: "No enviado",
  notSentTapToRetry: "No enviado. Toca para reintentar.",
  retrySend: "Reintentar",
  deleteMessage: "Eliminar el mensaje",
  photoSendFailed: "No se pudo enviar la foto.",
  newGroup: "Nuevo grupo",
  create: "Crear",
  start: "Empezar",
  groupName: "Nombre del grupo",
  groupNamePlaceholder: "Primos",
  searchSomeone: "Buscar a alguien",
  familyOnKazimo: "Familia en Kazimo",
  familySelected: "Familia en Kazimo, selección: {count}",
  familyHint:
    "Personas que ya están en Kazimo contigo. Para traer a alguien nuevo, pide al administrador del marco que lo añada.",
  nobodyFound: "Sin resultados. Escribe una dirección completa, como @nombre:familia.example.org.",
  createFailed: "No se pudo crear la conversación.",
  encryptedVideoCall: "Videollamada cifrada",
  encryptedAudioCall: "Llamada de voz cifrada",
  calling: "Llamando",
  ringing: "Sonando",
  callFailed: "No se pudo iniciar la llamada",
  callFailedBody: "Revisa tu conexión a internet y vuelve a llamar o envía un mensaje.",
  micShort: "Micro",
  cameraShort: "Cámara",
  speaker: "Altavoz",
  micOff: "Silenciar micro",
  micOn: "Activar micro",
  cameraOff: "Apagar cámara",
  cameraOn: "Encender cámara",
  flipCamera: "Girar cámara",
  hangUp: "Colgar",
  leaveCall: "Salir de la llamada",
  peopleCount: "{count} personas",
  you: "Tú",
  stateDisconnected: "Desconectado",
  stateConnecting: "Conectando",
  stateReconnecting: "Reconectando",
  noAnswerTitle: "{name} no contesta",
  noAnswerBody: "{name} no puede contestar ahora. Inténtalo un poco más tarde o envía un mensaje.",
  callUnprotectedTitle: "La llamada se ha detenido",
  callUnprotectedBody:
    "Kazimo no ha podido proteger esta llamada, y nunca hace una que otros puedan escuchar. Inténtalo de nuevo en un momento.",
  callOverTitle: "La llamada ha terminado",
  callOverBody: "{name} ya no está en línea. Vuelve a llamar o envía un mensaje.",
  microphoneBlocked: "{name} no te oye: Kazimo no tiene acceso al micrófono.",
  cameraBlocked: "{name} no te ve: Kazimo no tiene acceso a la cámara.",
  sendAMessage: "Enviar un mensaje",
  pairTitle: "Añadir un marco",
  pairPoint: "Apunta al código que muestra el marco",
  pairPointHint:
    "El marco muestra este código hasta que alguien lo vincula. Te convertirás en su administrador.",
  pairManual: "Introducir el código a mano",
  pairScanShort: "Escanear",
  pairEnterCode: "Introducir el código",
  pairCodeLead: "La dirección y el código del marco están escritos debajo del código QR, en su pantalla.",
  pairFrameId: "Dirección del marco",
  pairFrameIdPlaceholder: "@marco:familia.example.org",
  pairCode: "Código del marco",
  pairCodePlaceholder: "XXXX-XXXX",
  pairFailed: "El marco no ha reconocido este código. Revisa cada carácter.",
  pairWhileChecking: "Comprobando",
  pairChecking: "El marco está comprobando el código",
  pairAction: "Vincular",
  pairDone: "Marco vinculado",
  pairDoneBody: "Ahora eres su administrador. Añade las caras que mostrará.",
  enrollTitle: "Configurar el marco",
  enrollFinding: "Buscando el marco en tu wifi",
  enrollFound: "Marco encontrado",
  enrollFoundBody: "Ponle un nombre y elige el idioma que hablará.",
  enrollName: "Nombre del marco",
  enrollNamePlaceholder: "Abuela",
  enrollNameHint: "La familia ve el marco con este nombre.",
  frameLanguage: "Idioma",
  frameLanguageHint: "El marco habla, escucha y escribe en este idioma.",
  enrollAction: "Configurar",
  enrollStageAuthorizing: "Confirmando que eres tú",
  enrollStageCreating: "Creando la cuenta del marco",
  enrollStageSending: "Enviándola al marco",
  enrollStageConnecting: "Conectando con el marco",
  enrollWorkingHint: "Mantén la aplicación abierta, tarda menos de un minuto.",
  enrollDone: "Marco configurado",
  enrollDoneLater: "El marco está configurado. Aparecerá aquí en un momento.",
  enrollFailLanTitle: "Marco no encontrado",
  enrollFailLan:
    "Conecta el teléfono al wifi de casa, no a la red de invitados, desactiva cualquier VPN y permite que la aplicación Kazimo use la red local.",
  enrollOpenSettings: "Abrir ajustes",
  enrollFailEnrolledTitle: "Ya configurado",
  enrollFailEnrolled: "Este marco ya tiene una cuenta. Para empezar de nuevo, primero hay que restablecerlo.",
  enrollFailNoAdminTitle: "Configuración automática no disponible",
  enrollFailNoAdmin:
    "Tu servidor no lo permite. El marco aún se puede configurar a mano, consulta la guía de instalación.",
  enrollFailTooOld:
    "Tu servidor es demasiado antiguo para la configuración automática. Pide a quien lo gestiona que lo actualice.",
  enrollFailNotAllowedTitle: "Sin permiso",
  enrollFailNotAllowed:
    "Tu cuenta no puede crear cuentas en este servidor. Pide permisos de administración a quien lo gestiona.",
  enrollFailOfflineTitle: "El marco no tiene internet",
  enrollFailOffline:
    "El marco no consigue llegar a tu servidor. Comprueba su conexión y vuelve a intentarlo.",
  enrollFailTitle: "La configuración no terminó",
  enrollFail: "No se guardó nada. Puedes volver a intentarlo.",
  frameLanguageFailed: "No se pudo cambiar el idioma.",
  frameOnline: "Marco en línea",
  facesOnTheWheel: "Caras en la rueda",
  addSomeone: "Añadir a alguien",
  facesHint: "Un clic de la rueda, una cara. {name} puede llamar a cada una.",
  administrators: "Administradores",
  adminsHint: "Los administradores eligen las caras que muestra el marco.",
  addAdmin: "Añadir un administrador",
  youSuffix: ", tú",
  removeFromFrame: "Quitar a {name} del marco",
  removeAdmin: "Quitar a {name} de los administradores",
  stepDown: "Dejar de administrar",
  nameOnTheFrame: "Nombre en el marco",
  addContactHint: "Es el nombre que {name} ve debajo de la cara, en el marco.",
  addAdminHint: "Un administrador puede cambiar las caras y añadir otros administradores.",
  frameLoadFailed: "No se pudo cargar el marco.",
  frameAddFailed: "No se pudo añadir a esta persona.",
  frameRemoveFailed: "No se pudo quitar a esta persona.",
  frameRemove: "Quitar",
  frameRemoveConfirmBody: "El marco dejará de mostrar a esta persona.",
  framePromoteFailed: "No se pudo hacer administradora a esta persona.",
  frameDemote: "Quitar administrador",
  frameDemoteConfirmBody: "Esta persona ya no podrá gestionar el marco.",
  frameDemoteFailed: "No se pudieron quitar estos derechos.",
  frameStepDownConfirmBody: "Ya no podrás gestionar este marco.",
  callChannel: "Llamadas Kazimo",
  callPermissionsTitle: "Permisos necesarios",
  callPermissionsBody: "Kazimo necesita acceder a las llamadas entrantes",
  ok: "OK",
  inCall: "Kazimo en llamada",
  missedCall: "Llamada perdida",
  newMessage: "Nuevo mensaje",
};

const byLang: Record<string, Strings> = { en, fr, es, pt: ptPT, "pt-PT": ptPT };

export function stringsFor(lang: string): Strings {
  return byLang[lang] ?? byLang[lang.split("-")[0] ?? ""] ?? en;
}

let cached: Strings | null = null;

export const appStrings = (): Strings => {
  if (!cached) cached = stringsFor(getLocales()[0]?.languageTag ?? "en");
  return cached;
};
