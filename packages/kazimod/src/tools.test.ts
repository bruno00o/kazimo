import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { Contact } from "@kazimo/shared";
import type { AgentConfig } from "./config";
import { itemImage, matchContacts, requestedPlace, searchReport } from "./tools";

describe("searchReport", () => {
  const agent = (overrides: Partial<AgentConfig>) =>
    ({
      searchUrl: "https://tavily.test/search",
      searchKey: "key",
      searxngUrl: "http://searxng.test:8080",
      ...overrides,
    }) as AgentConfig;
  const hit = (title: string) => ({ title, url: `https://ex.com/${title}`, content: `about ${title}` });
  const answer = (results: unknown[]) => new Response(JSON.stringify({ results }));

  afterEach(() => {
    spyOn(globalThis, "fetch").mockRestore();
  });

  test("tavily answers first without calling searxng", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(answer([hit("first")]));
    expect(await searchReport(agent({}), "qui", "fr")).toContain("first");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("https://tavily.test/search");
  });

  test("searxng takes over when tavily fails", async () => {
    const fetchSpy = spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(answer([hit("backup")]));
    expect(await searchReport(agent({}), "qui", "fr")).toContain("backup");
    const url = fetchSpy.mock.calls[1]?.[0] as URL;
    expect(url.href).toBe("http://searxng.test:8080/search?q=qui&format=json&language=fr");
  });

  test("searxng takes over when tavily finds nothing", async () => {
    spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(answer([]))
      .mockResolvedValueOnce(answer([hit("backup")]));
    expect(await searchReport(agent({}), "qui", "fr")).toContain("backup");
  });

  test("without a tavily key searxng is the only path and is capped", async () => {
    const titles = Array.from({ length: 30 }, (_, index) => `t${index}`);
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(answer(titles.map(hit)));
    const report = await searchReport(agent({ searchKey: null }), "qui", "fr");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(report.split(" | ")).toHaveLength(8);
    expect(report).toStartWith("t0 (https://ex.com/t0): about t0");
  });

  test("without searxng tavily is the only path", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(answer([hit("only")]));
    expect(await searchReport(agent({ searxngUrl: null }), "qui", "fr")).toContain("only");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  test("every search empty reports no results", async () => {
    spyOn(globalThis, "fetch").mockResolvedValueOnce(answer([])).mockResolvedValueOnce(answer([]));
    expect(await searchReport(agent({}), "qui", "fr")).toBe("The search returned no results.");
  });

  test("every search failing is an error, not an empty answer", async () => {
    spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    await expect(searchReport(agent({}), "qui", "fr")).rejects.toThrow("down");
  });

  test("nothing configured says so", async () => {
    expect(await searchReport(agent({ searxngUrl: null, searchKey: null }), "qui", "fr")).toContain(
      "not configured",
    );
  });
});

describe("requestedPlace", () => {
  test("a null value written as text means no place", () => {
    for (const absent of ["None", "none", "null", "undefined", "", "  ", undefined]) {
      expect(requestedPlace(absent)).toBeNull();
    }
  });

  test("a real place name is kept", () => {
    expect(requestedPlace(" Porto ")).toBe("Porto");
  });
});

describe("itemImage", () => {
  test("finds an enclosure image", () => {
    const item = `<item><title>t</title><enclosure url="https://ex.com/a.jpg" type="image/jpeg"/></item>`;
    expect(itemImage(item)).toBe("https://ex.com/a.jpg");
  });

  test("finds a media:content image by extension", () => {
    const item = `<item><media:content url="https://ex.com/b.png" width="640"/></item>`;
    expect(itemImage(item)).toBe("https://ex.com/b.png");
  });

  test("finds a media:content image by medium attribute", () => {
    const item = `<item><media:content medium="image" url="https://ex.com/c"/></item>`;
    expect(itemImage(item)).toBe("https://ex.com/c");
  });

  test("returns null when the item has no image", () => {
    expect(itemImage("<item><title>t</title></item>")).toBeNull();
  });

  test("ignores audio enclosures", () => {
    const item = `<item><enclosure url="https://ex.com/a.mp3" type="audio/mpeg"/></item>`;
    expect(itemImage(item)).toBeNull();
  });
});

describe("itemImage rtp style", () => {
  test("finds a plain img src and decodes entities", () => {
    const item = `<item><title>t</title><img src="https://cdn.ex.pt/a?w=350&amp;q=50"/></item>`;
    expect(itemImage(item)).toBe("https://cdn.ex.pt/a?w=350&q=50");
  });
});

describe("matchContacts", () => {
  const contacts: Contact[] = [
    { userId: "@joao:ex.pt", displayName: "João Silva", roomId: "!a" },
    { userId: "@maria:ex.pt", displayName: "Maria", roomId: "!b" },
    { userId: "@mariana:ex.pt", displayName: "Mariana", roomId: "!c" },
  ];

  test("matches ignoring case and diacritics", () => {
    expect(matchContacts(contacts, "joao silva").map((c) => c.userId)).toEqual(["@joao:ex.pt"]);
  });

  test("matches by first name", () => {
    expect(matchContacts(contacts, "João").map((c) => c.userId)).toEqual(["@joao:ex.pt"]);
  });

  test("prefers an exact name over a partial one", () => {
    expect(matchContacts(contacts, "maria").map((c) => c.userId)).toEqual(["@maria:ex.pt"]);
  });

  test("returns every partial match when nothing is exact", () => {
    expect(matchContacts(contacts, "mari").map((c) => c.userId)).toEqual(["@maria:ex.pt", "@mariana:ex.pt"]);
  });

  test("returns nothing for an unknown or empty name", () => {
    expect(matchContacts(contacts, "Rui")).toEqual([]);
    expect(matchContacts(contacts, "  ")).toEqual([]);
  });
});
