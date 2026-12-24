import { describe, expect, test } from "bun:test";
import { ANNOUNCE_MAX_CHARS, announcementText } from "./announcement";

describe("announcementText", () => {
  test("reads a message with the name of who wrote it", () => {
    expect(announcementText("pt-PT", { from: "Rui", kind: "text", body: "Bom dia" })).toBe(
      "Rui escreveu: Bom dia",
    );
  });

  test("announces a photo with or without a caption", () => {
    expect(announcementText("fr-FR", { from: "Rui", kind: "photo", body: null })).toBe(
      "Rui a envoyé une photo.",
    );
    expect(announcementText("en-GB", { from: "Rui", kind: "photo", body: "The garden" })).toBe(
      "Rui sent a photo: The garden",
    );
  });

  test("says that something came when the frame cannot show it", () => {
    const announcement = { from: "Rui", kind: "unshowable", body: null } as const;
    expect(announcementText("pt-PT", announcement)).toBe("Rui enviou algo que não consigo mostrar.");
    expect(announcementText("fr-FR", announcement)).toBe(
      "Rui a envoyé quelque chose que je ne sais pas montrer.",
    );
    expect(announcementText("es-ES", announcement)).toBe("Rui ha enviado algo que no puedo mostrar.");
    expect(announcementText("en-GB", announcement)).toBe("Rui sent something I can't show.");
  });

  test("speaks english in a language it does not know", () => {
    expect(announcementText("de-DE", { from: "Rui", kind: "photo", body: null })).toBe("Rui sent a photo.");
  });

  test("keeps the voice short on a very long message", () => {
    const spoken = announcementText("en-GB", { from: "Rui", kind: "text", body: "a".repeat(900) });
    expect(spoken).toHaveLength("Rui wrote: ".length + ANNOUNCE_MAX_CHARS);
  });
});
