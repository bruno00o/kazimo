import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { Contact, DaemonToKiosk } from "@kazimo/shared";
import { ConfigProvider, Effect, Layer, Stream } from "effect";
import { KioskBridge } from "./bridge";
import type { AgentConfig } from "./config";
import { FrameLanguageService } from "./language";
import { makeOutbox, type Outbox } from "./outbox";
import {
  AgentToolkit,
  AgentToolkitLayer,
  HeardSpeech,
  itemImage,
  localNow,
  MessageOutbox,
  matchContacts,
  requestedPlace,
  searchReport,
} from "./tools";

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

  test("a place the model wrapped as a JSON list or in quotes is unwrapped", () => {
    expect(requestedPlace('["Porto"]')).toBe("Porto");
    expect(requestedPlace('"Vila Nova de Gaia"')).toBe("Vila Nova de Gaia");
    expect(requestedPlace("[]")).toBeNull();
  });
});

describe("the Weather tool", () => {
  const env = {
    KAZIMO_HOMESERVER: "https://matrix.test.invalid",
    KAZIMO_USER: "@kazimo:test.invalid",
    KAZIMO_DEVICE: "TEST",
    KAZIMO_TOKEN: "test",
    KAZIMO_LANG: "en",
    KAZIMO_LATITUDE: "1.5",
    KAZIMO_LONGITUDE: "2.5",
    KAZIMO_PLACE: "Hometown",
  };
  const forecast = {
    current: { temperature_2m: 10, apparent_temperature: 9, weather_code: 0, wind_speed_10m: 5 },
    daily: {
      temperature_2m_min: [5, 6],
      temperature_2m_max: [12, 13],
      weather_code: [0, 3],
      precipitation_probability_max: [0, 10],
    },
  };
  const london = {
    results: [{ name: "London", latitude: 51.5, longitude: -0.1, country: "United Kingdom" }],
  };

  afterEach(() => {
    spyOn(globalThis, "fetch").mockRestore();
  });

  const weather = (place: string, heard: string) => {
    spyOn(globalThis, "fetch").mockImplementation(
      (async (input: string | URL | Request) =>
        new Response(
          JSON.stringify(String(input).includes("geocoding") ? london : forecast),
        )) as typeof fetch,
    );
    return Effect.runPromise(
      Effect.gen(function* () {
        const toolkit = yield* AgentToolkit;
        const results = yield* toolkit.handle("Weather", { place });
        const all = yield* Stream.runCollect(results);
        const last = all.at(-1) as { result: { report: string } };
        return last.result.report;
      }).pipe(
        Effect.provideService(HeardSpeech, heard),
        Effect.provide(
          AgentToolkitLayer.pipe(
            Layer.provide(KioskBridge.layer),
            Layer.provide(FrameLanguageService.fromConfig),
            Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          ),
        ),
      ),
    );
  };

  test("a place the person never said is ignored for the device location", async () => {
    expect(await weather("London", "What's the weather like?")).toStartWith("Weather in Hometown now:");
  });

  test("a place the person said is used, whatever its case and accents", async () => {
    expect(await weather("London", "and what about LONDON tomorrow?")).toStartWith(
      "Weather in London, United Kingdom now:",
    );
  });

  test("a place said in the person's words is matched through its geocoded name", async () => {
    expect(await weather("Londres", "the weather in london please")).toStartWith("Weather in London");
  });
});

describe("localNow", () => {
  const evening = new Date("2026-12-12T18:04:00Z");

  test("gives the local hour, not the UTC one", () => {
    expect(localNow("fr-FR", evening, "Europe/Paris").time).toBe("19:04");
    expect(localNow("pt-PT", evening, "Europe/Lisbon").time).toBe("18:04");
  });

  test("names the weekday and the date in the configured language", () => {
    const now = localNow("pt-PT", evening, "Europe/Lisbon");
    expect(now.weekday).toBe("sábado");
    expect(now.date).toContain("12 de dezembro de 2026");
    expect(localNow("en", evening, "Europe/Paris").weekday).toBe("Saturday");
  });

  test("the local date turns over at local midnight", () => {
    const lateNight = new Date("2026-12-12T23:30:00Z");
    expect(localNow("en", lateNight, "Europe/Paris").isoDate).toBe("2026-12-13");
    expect(localNow("en", lateNight, "Europe/Paris").weekday).toBe("Sunday");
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

describe("the message tools", () => {
  const env = {
    KAZIMO_HOMESERVER: "https://matrix.test.invalid",
    KAZIMO_USER: "@kazimo:test.invalid",
    KAZIMO_DEVICE: "TEST",
    KAZIMO_TOKEN: "test",
    KAZIMO_LANG: "en",
  };
  const ana: Contact = { userId: "@ana:test.invalid", displayName: "Ana", roomId: "!ana" };

  type Call = { name: "PrepareMessage"; to: string; text: string } | { name: "SendMessage" };

  const handle = (outbox: Outbox, sent: DaemonToKiosk[], call: Call) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bridge = yield* KioskBridge;
        bridge.setContacts([ana]);
        bridge.setSink((message) => sent.push(message));
        const toolkit = yield* AgentToolkit;
        const all =
          call.name === "PrepareMessage"
            ? yield* Stream.runCollect(
                yield* toolkit.handle("PrepareMessage", { to: call.to, text: call.text }),
              )
            : yield* Stream.runCollect(yield* toolkit.handle("SendMessage", {}));
        const last = all.at(-1) as { result: { report: string } };
        return last.result.report;
      }).pipe(
        Effect.provideService(MessageOutbox, outbox),
        Effect.provide(
          AgentToolkitLayer.pipe(
            Layer.provideMerge(KioskBridge.layer),
            Layer.provide(FrameLanguageService.fromConfig),
            Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
          ),
        ),
      ),
    );

  test("SendMessage sends nothing that was not read back and agreed to", async () => {
    const outbox = makeOutbox();
    const sent: DaemonToKiosk[] = [];
    outbox.hear("Send Ana a message saying goodbye.");
    const prepared = await handle(outbox, sent, { name: "PrepareMessage", to: "Ana", text: "Goodbye" });
    expect(prepared).toStartWith("Not sent yet.");
    expect(await handle(outbox, sent, { name: "SendMessage" })).toStartWith("Nothing was sent");
    expect(sent).toEqual([]);
  });

  test("SendMessage sends the read-back text after the yes", async () => {
    const outbox = makeOutbox();
    const sent: DaemonToKiosk[] = [];
    outbox.hear("Send Ana a message saying goodbye.");
    await handle(outbox, sent, { name: "PrepareMessage", to: "ana", text: " Goodbye " });
    outbox.spoke('Shall I send Ana "Goodbye"?');
    outbox.hear("Yes.");
    expect(await handle(outbox, sent, { name: "SendMessage" })).toBe(
      'The message to Ana was sent: "Goodbye".',
    );
    expect(sent).toEqual([{ type: "send-message", roomId: "!ana", text: "Goodbye" }]);
  });

  test("an unknown recipient prepares nothing", async () => {
    const outbox = makeOutbox();
    const sent: DaemonToKiosk[] = [];
    outbox.hear("Send Pedro a message saying goodbye.");
    expect(await handle(outbox, sent, { name: "PrepareMessage", to: "Pedro", text: "Goodbye" })).toBe(
      "No contact called Pedro is known on this device.",
    );
    outbox.spoke('Shall I send Pedro "Goodbye"?');
    outbox.hear("Yes.");
    expect(outbox.approved()).toBeNull();
  });
});
