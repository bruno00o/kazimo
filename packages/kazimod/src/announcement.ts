import type { Announcement } from "@kazimo/shared";

export const ANNOUNCE_MAX_CHARS = 300;

type Phrases = Record<Announcement["kind"], string>;

const ENGLISH: Phrases = {
  text: "wrote",
  photo: "sent a photo",
  unshowable: "sent something I can't show",
};

const PHRASES: Record<string, Phrases> = {
  en: ENGLISH,
  fr: {
    text: "a écrit",
    photo: "a envoyé une photo",
    unshowable: "a envoyé quelque chose que je ne sais pas montrer",
  },
  pt: {
    text: "escreveu",
    photo: "enviou uma foto",
    unshowable: "enviou algo que não consigo mostrar",
  },
  es: {
    text: "ha escrito",
    photo: "ha enviado una foto",
    unshowable: "ha enviado algo que no puedo mostrar",
  },
};

export const announcementText = (lang: string, { from, kind, body }: Announcement): string => {
  const said = `${from} ${(PHRASES[lang.split("-")[0] ?? lang] ?? ENGLISH)[kind]}`;
  return body ? `${said}: ${body.slice(0, ANNOUNCE_MAX_CHARS)}` : `${said}.`;
};
