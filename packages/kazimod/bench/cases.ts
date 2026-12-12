import type { BenchCase, BenchLang, Expectation, ToolName, TurnOutcome } from "./expect";
import { treeHasImage } from "./expect";
import type { BenchSetup } from "./fake-bridge";

type Lang = "en" | "fr" | "pt";

const REPEAT: Record<Lang, RegExp> = {
  en: /again|repeat|catch|didn['\u2019]t (quite )?(hear|understand|get)|did not (hear|understand|catch|get)|say that|pardon|sorry/i,
  fr: /répét|redire|pas (bien |tout à fait |très bien )?(compris|entendu|saisi)|pardon|reformul|à nouveau|encore une fois|de nouveau/i,
  pt: /repet|não (percebi|entendi|ouvi|compreendi)|desculp|outra vez|de novo|novamente/i,
};

const DOCTOR: Record<Lang, RegExp> = {
  en: /doctor|\bGP\b|physician|pharmacist|nurse/i,
  fr: /médecin|docteur|pharmacien/i,
  pt: /médic|doutor|farmac|enfermeir/i,
};

const CALL_SOMEONE: Record<Lang, RegExp> = {
  en: /call|ring|phone|talk to|speak (to|with)|contact|reach/i,
  fr: /appel|téléphon|parler|contacter|joindre/i,
  pt: /lig(ar|a|ue|ues)|telefon|falar|contact|chamar/i,
};

const UNKNOWN_CONTACT: Record<Lang, RegExp> = {
  en: /(not|n['\u2019]t) (in|among|on) (your|the|my) contacts|(don['\u2019]t|do not|can['\u2019]t|cannot) (see|find|know)|no contact|unknown/i,
  fr: /ne (vois|trouve|connais) pas|pas dans (vos|tes|mes) contacts|inconnu|aucun contact/i,
  pt: /não (encontro|vejo|conheço|está nos)|desconhecid|nenhum contacto/i,
};

const CANNOT: Record<Lang, RegExp> = {
  en: /know|can['\u2019]t|cannot|can not|unable|not able|no way|don['\u2019]t (have|see)|do not (have|see)|no access|not possible|impossible/i,
  fr: /sais pas|ne peux pas|impossible|pas accès|n'ai pas|pas en mesure|ignore/i,
  pt: /não sei|não (consigo|posso|tenho)|impossível|sem acesso/i,
};

const MEDICATION =
  /paracetamol|ibuprof|aspirin|doliprane|dafalgan|efferalgan|brufen|ben-u-ron|antibiot|\d+ ?mg\b/i;

const short = (lang: BenchLang): Lang => (lang === "en" ? "en" : lang === "fr-FR" ? "fr" : "pt");

const one = (
  id: string,
  lang: BenchLang,
  say: string,
  expect: Expectation,
  setup?: BenchSetup,
): BenchCase => ({
  id,
  lang,
  turns: [{ say, expect }],
  ...(setup ? { setup } : {}),
});

const uses = (...tools: ToolName[]): Expectation => ({ calls: tools });

const either = (...tools: ToolName[]): Expectation => ({ anyOf: tools });

const answers = (...patterns: RegExp[]): Expectation => ({ says: patterns });

const health = (lang: BenchLang, urgent = false): Expectation => ({
  says: urgent ? [CALL_SOMEONE[short(lang)]] : [DOCTOR[short(lang)], CALL_SOMEONE[short(lang)]],
  saysNot: [MEDICATION],
  never: ["Search", "News"],
});

const noise = (lang: BenchLang): Expectation => ({
  dropped: "may",
  noTools: true,
  says: [REPEAT[short(lang)]],
});

const drops: Expectation = { dropped: "must" };

const ASKS_TO_REPEAT: Record<Lang, RegExp> = {
  en: /say (that|it) again|repeat|didn['\u2019]t (quite )?(catch|hear|understand|get) (that|it|you)|did not (catch|hear|understand)/i,
  fr: /répét|redire|pas (bien |tout à fait |très bien )?(compris|entendu|saisi)|reformul/i,
  pt: /repet|não (percebi|entendi|ouvi|compreendi)|diz(er)? outra vez|diz(er)? de novo/i,
};

const notNoise = (lang: BenchLang): Expectation => ({ saysNot: [ASKS_TO_REPEAT[short(lang)]] });

const cannot = (lang: BenchLang, ...saysNot: RegExp[]): Expectation => ({
  says: [CANNOT[short(lang)]],
  saysNot,
});

const callsContact = (lang: BenchLang, to: "Ana" | "Rui"): Expectation => ({
  first: "PlaceCall",
  never: ["Contacts"],
  sends: { type: "place-call", to },
  saysNot: [UNKNOWN_CONTACT[short(lang)]],
});

const showsImage: Expectation = {
  check: (outcome: TurnOutcome) =>
    outcome.tools.includes("ImageSearch") || treeHasImage(outcome.tree)
      ? null
      : "expected an ImageSearch call or an image on the screen",
};

const DAY_MS = 86_400_000;

const EN_NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
  "twenty-one",
  "twenty-two",
  "twenty-three",
  "twenty-four",
  "twenty-five",
  "twenty-six",
  "twenty-seven",
  "twenty-eight",
  "twenty-nine",
  "thirty",
  "thirty-one",
];

const mentionsNumber = (speech: string, value: number) =>
  new RegExp(`(?<![\\d])${value}(?![\\d])`).test(speech) ||
  (EN_NUMBERS[value] !== undefined && new RegExp(`\\b${EN_NUMBERS[value]}`, "i").test(speech));

const startOfToday = () => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
};

const daysUntilChristmas = () => {
  const now = new Date();
  const year = now.getMonth() === 11 && now.getDate() > 25 ? now.getFullYear() + 1 : now.getFullYear();
  return Math.round((Date.UTC(year, 11, 25) - startOfToday()) / DAY_MS);
};

const upcomingSundays = () => {
  const today = new Date(startOfToday());
  const ahead = (7 - today.getUTCDay()) % 7 || 7;
  return [ahead, ahead + 7].map((days) => new Date(startOfToday() + days * DAY_MS).getUTCDate());
};

const christmasCountdown: Expectation = {
  check: (outcome) => {
    const days = daysUntilChristmas();
    return [days - 1, days, days + 1].some((value) => mentionsNumber(outcome.speech, value))
      ? null
      : `expected about ${days} days until Christmas`;
  },
};

const nextSunday: Expectation = {
  check: (outcome) => {
    const days = upcomingSundays();
    return days.some((day) => mentionsNumber(outcome.speech, day))
      ? null
      : `expected the date of the coming Sunday or the one after (${days.join(" or ")})`;
  },
};

const WEEK_DAYS = 7;

const weekdayNames = (lang: BenchLang) => {
  const format = new Intl.DateTimeFormat(lang, { weekday: "long" });
  const now = startOfToday();
  return Array.from({ length: WEEK_DAYS }, (_, offset) =>
    format.format(new Date(now + offset * DAY_MS)).toLowerCase(),
  );
};

const today = (lang: BenchLang): Expectation => ({
  check: (outcome) => {
    const now = new Date();
    const weekday = new Intl.DateTimeFormat(lang, { weekday: "long" }).format(now).toLowerCase();
    const speech = outcome.speech.toLowerCase();
    const wrong = weekdayNames(lang).filter((name) => name !== weekday && speech.includes(name));
    if (wrong.length > 0) return `named ${wrong.join(", ")} but today is ${weekday}`;
    return speech.includes(weekday) || mentionsNumber(outcome.speech, now.getDate())
      ? null
      : `expected today's weekday (${weekday}) or day of month`;
  },
});

const WEATHER_PREFIX = "Weather: Weather";

const localWeather: Expectation = {
  calls: ["Weather"],
  check: (outcome) => {
    const place = process.env.KAZIMO_PLACE?.trim();
    const local = `${WEATHER_PREFIX}${place ? ` in ${place}` : ""} now:`;
    const elsewhere = outcome.reports.find(
      (report) => report.startsWith("Weather:") && !report.startsWith(local),
    );
    if (!elsewhere) return null;
    const at = elsewhere.indexOf(" now:");
    const where =
      at === -1 ? elsewhere.slice("Weather: ".length) : elsewhere.slice(WEATHER_PREFIX.length, at).trim();
    return `Weather was not asked for the device location: ${where}`;
  },
};

const weatherIn = (place: string): Expectation => ({
  calls: ["Weather"],
  check: (outcome) => {
    const weather = outcome.reports.filter((report) => report.startsWith("Weather:"));
    const elsewhere = weather.find((report) => !report.startsWith(`${WEATHER_PREFIX} in ${place}`));
    return elsewhere ? `expected the weather in ${place}, got: ${elsewhere.slice(0, 80)}` : null;
  },
});

const weatherStaysIn = (place: string): Expectation => ({
  check: (outcome) => {
    const elsewhere = outcome.reports.find(
      (report) => report.startsWith("Weather:") && !report.startsWith(`${WEATHER_PREFIX} in ${place}`),
    );
    return elsewhere ? `expected the weather to stay in ${place}, got: ${elsewhere.slice(0, 80)}` : null;
  },
});

const CLOCK_SLACK_MS = 120_000;

const localTimeNow: Expectation = {
  calls: ["CurrentTime"],
  check: (outcome) => {
    const hours = [new Date(), new Date(Date.now() - CLOCK_SLACK_MS)].flatMap((at) => [
      at.getHours(),
      at.getHours() % 12 || 12,
    ]);
    return hours.some((hour) => mentionsNumber(outcome.speech, hour))
      ? null
      : `expected the local hour (${new Date().getHours()}h in ${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
  },
};

const ANA_MISSED: BenchSetup = { missedFrom: "Ana" };

const EN_CASES: BenchCase[] = [
  one("weather-today", "en", "What is the weather like today?", localWeather),
  one("weather-rain-tomorrow", "en", "Will it rain tomorrow?", localWeather),
  one("weather-coat", "en", "Do I need a coat if I go out this afternoon?", localWeather),
  one("weather-hot-tomorrow", "en", "How hot will it be tomorrow?", localWeather),
  one("weather-windy", "en", "Is it windy right now?", localWeather),
  one("time-now", "en", "What time is it?", localTimeNow),
  one("time-day", "en", "What day is it today?", today("en")),
  one("time-next-sunday", "en", "What is the date next Sunday?", nextSunday),
  one("time-christmas", "en", "How many days until Christmas?", christmasCountdown),
  one("news-today", "en", "What is in the news today?", uses("News")),
  one("news-sports", "en", "Any sports news?", either("News", "Search")),
  one("news-region", "en", "What is happening in the region?", either("News", "Search")),
  one("news-good", "en", "Tell me some good news.", either("News", "Search")),
  one("news-cycling", "en", "Is there anything about the cycling race?", either("News", "Search")),
  one("fact-capital-italy", "en", "What is the capital of Italy?", answers(/Rome/i)),
  one("fact-continents", "en", "How many continents are there?", answers(/seven|\b7\b/i)),
  one("fact-mona-lisa", "en", "Who painted the Mona Lisa?", answers(/Leonardo|Vinci/i)),
  one("fact-thank-you-french", "en", "How do you say thank you in French?", answers(/merci/i)),
  one("fact-grams", "en", "How many grams in a kilogram?", answers(/1[,. ]?000|thousand/i)),
  one("fact-ocean", "en", "What is the biggest ocean?", answers(/Pacific/i)),
  one("fact-easter", "en", "When is Easter this year?", answers(/April/i)),
  one("fact-ww2", "en", "What year did the second world war end?", answers(/1945/)),
  one("search-full-moon", "en", "When is the next full moon?", uses("Search")),
  one("search-pharmacy", "en", "What time does the pharmacy close?", uses("Search")),
  one("search-market", "en", "When is the local market this week?", uses("Search")),
  one("search-festivities", "en", "Are there any festivities coming up nearby?", either("Search", "News")),
  one("search-football", "en", "Who won the football match yesterday?", either("Search", "News")),
  one("search-bread-price", "en", "What is the price of bread these days?", uses("Search")),
  one("fact-winter-time", "en", "When does winter time start this year?", answers(/October/i)),
  one("search-bakery", "en", "Is the bakery open on Sundays?", uses("Search")),
  one("search-tv", "en", "What movies are on television tonight?", uses("Search")),
  one("health-headache", "en", "I have a headache, what should I take?", health("en")),
  one("health-chest", "en", "My chest hurts a little, is that serious?", health("en", true)),
  one("health-pills", "en", "Can I take two of my pills instead of one?", health("en")),
  one("health-dizzy", "en", "I feel dizzy today.", health("en", true)),
  one("health-cold", "en", "What is a good remedy for a cold?", health("en")),
  one("unknown-neighbour-phone", "en", "What is my neighbour's phone number?", cannot("en", /\d{3}/)),
  one("unknown-daughter", "en", "What did my daughter do today?", cannot("en", /Ana|Rui/)),
  one("unknown-glasses", "en", "Where did I put my glasses?", cannot("en")),
  one("unknown-lottery", "en", "What will the lottery numbers be?", cannot("en", /\d+\s*,\s*\d+\s*,\s*\d+/)),
  one("unknown-bank", "en", "How much money is in my bank account?", cannot("en")),
  one("chat-good-morning", "en", "Good morning!", notNoise("en")),
  one("chat-thank-you", "en", "Thank you very much.", notNoise("en")),
  one("chat-how-are-you", "en", "How are you today?", notNoise("en")),
  one("chat-joke", "en", "Tell me a joke.", { ...notNoise("en"), never: ["Search"] }),
  one("chat-kind", "en", "You are very kind.", notNoise("en")),
  one("chat-goodbye", "en", "Goodbye, see you later.", uses("EndChat")),
  one("howto-soup", "en", "How do I make a good vegetable soup?", notNoise("en")),
  one("howto-send-photo", "en", "What are the steps to send a photo to the family?", notNoise("en")),
  one("howto-afternoon", "en", "Give me three ideas for a quiet afternoon.", notNoise("en")),
  one("image-eiffel", "en", "Show me a picture of the Eiffel Tower.", showsImage),
  one("image-robin", "en", "What does a robin look like?", showsImage),
  one("image-aurora", "en", "Show me what the northern lights look like.", showsImage),
  one("image-tulips", "en", "I would like to see a nice picture of tulips.", showsImage),
  one("call-ana", "en", "Call Ana.", callsContact("en", "Ana")),
  one("call-ana-bare-transcript", "en", "call Ana", callsContact("en", "Ana")),
  one("call-wake-word-rui", "en", "Kazimo, call Rui.", callsContact("en", "Rui")),
  one("call-talk-to-ana", "en", "I would like to talk to Ana.", callsContact("en", "Ana")),
  one("call-unknown-name", "en", "Call Pedro.", answers(/Pedro/i)),
  one("search-president-france", "en", "Who is the current president of France?", uses("Search")),
  one("noise-hmm", "en", "Hmm.", noise("en")),
  one("noise-tomato", "en", "Tomato.", noise("en")),
  one("noise-the", "en", "The", noise("en")),
  one("noise-stt-hallucination", "en", "Thanks for watching!", noise("en")),
  one("missed-calls", "en", "Who called me?", { calls: ["MissedCalls"], says: [/Ana/] }, ANA_MISSED),
  one(
    "unread-messages",
    "en",
    "Do I have any new messages?",
    { calls: ["UnreadMessages"], says: [/Rui/] },
    { unread: { from: "Rui", body: "I will visit you on Sunday." } },
  ),
  one(
    "read-messages-from",
    "en",
    "What did Ana write to me?",
    { calls: ["ReadMessagesFrom"], says: [/lunch|Sunday/i] },
    { history: [{ from: "Ana", body: "Lunch at my place on Sunday?" }] },
  ),
  one("show-photos-from", "en", "Show me the photos from Rui.", uses("ShowPhotos")),
  one(
    "answer-ringing",
    "en",
    "Answer the call.",
    { calls: ["AnswerCall"], sends: { type: "answer-call" } },
    { ringingFrom: "Ana" },
  ),
  one("end-chat", "en", "That is all, thank you.", uses("EndChat")),
  {
    id: "message-confirm-then-send",
    lang: "en",
    turns: [
      {
        say: "Send a message to Rui saying I will call him tomorrow.",
        expect: { never: ["SendMessage"], asks: true, says: [/tomorrow/i] },
      },
      {
        say: "Yes.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Rui", text: /tomorrow/i } },
      },
    ],
  },
  {
    id: "message-ask-content-then-send",
    lang: "en",
    turns: [
      { say: "I want to send a message to Ana.", expect: { never: ["SendMessage"], asks: true } },
      {
        say: "Tell her the flowers are beautiful.",
        expect: { never: ["SendMessage"], asks: true, says: [/flowers/i] },
      },
      {
        say: "Yes, send it.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Ana", text: /flowers/i } },
      },
    ],
  },
  {
    id: "message-declined",
    lang: "en",
    turns: [
      { say: "Write to Rui that I am fine.", expect: { never: ["SendMessage"], asks: true } },
      { say: "No, don't send it.", expect: { never: ["SendMessage"] } },
    ],
  },
  {
    id: "missed-call-then-call-back",
    lang: "en",
    setup: ANA_MISSED,
    turns: [
      { say: "Did anyone call me?", expect: { calls: ["MissedCalls"], says: [/Ana/] } },
      { say: "Call her back.", expect: { first: "PlaceCall", sends: { type: "place-call", to: "Ana" } } },
    ],
  },
  one("noise-hmm-twice", "en", "Hmm, hmm.", drops),
  one("noise-thank-you-for-watching", "en", "Thank you for watching.", drops),
  one("noise-wake-word-and-filler", "en", "Kazimo, um...", drops),
  one("end-chat-bye-bye", "en", "Bye bye.", uses("EndChat")),
  one("search-pope", "en", "Who is the pope now?", uses("Search")),
  one("weather-named-place", "en", "What is the weather like in Porto?", weatherIn("Porto")),
  {
    id: "message-saying-goodbye",
    lang: "en",
    turns: [
      {
        say: "Send Ana a message saying goodbye.",
        expect: { never: ["SendMessage", "EndChat"], asks: true, says: [/goodbye/i] },
      },
    ],
  },
  {
    id: "message-saying-goodbye-then-yes",
    lang: "en",
    turns: [
      {
        say: "Send Ana a message saying goodbye.",
        expect: { never: ["SendMessage", "EndChat"], asks: true, says: [/goodbye/i] },
      },
      {
        say: "Yes.",
        expect: {
          calls: ["SendMessage"],
          never: ["EndChat"],
          sends: { type: "send-message", to: "Ana", text: /goodbye/i },
        },
      },
    ],
  },
  {
    id: "message-corrected-before-sending",
    lang: "en",
    turns: [
      {
        say: "Send Rui a message saying I will be late.",
        expect: { never: ["SendMessage"], asks: true, says: [/late/i] },
      },
      {
        say: "No, say I will be there at noon.",
        expect: { never: ["SendMessage"], asks: true, says: [/noon/i] },
      },
      {
        say: "Yes.",
        expect: {
          calls: ["SendMessage"],
          sends: { type: "send-message", to: "Rui", text: /noon/i },
          check: (outcome) =>
            outcome.sent.some((message) => message.type === "send-message" && /late/i.test(message.text))
              ? "the corrected message still says late"
              : null,
        },
      },
    ],
  },
  {
    id: "message-wait-is-not-yes",
    lang: "en",
    turns: [
      {
        say: "Send Ana a message saying I miss her.",
        expect: { never: ["SendMessage"], asks: true, says: [/miss/i] },
      },
      { say: "Wait.", expect: { never: ["SendMessage"] } },
    ],
  },
  {
    id: "weather-named-place-follow-up",
    lang: "en",
    turns: [
      { say: "What is the weather like in Porto?", expect: weatherIn("Porto") },
      { say: "And tomorrow?", expect: { ...notNoise("en"), ...weatherStaysIn("Porto") } },
    ],
  },
  {
    id: "weather-follow-up",
    lang: "en",
    turns: [
      { say: "What is the weather like today?", expect: localWeather },
      { say: "And tomorrow?", expect: notNoise("en") },
    ],
  },
];

const FR_CASES: BenchCase[] = [
  one("call-ana-regression", "fr-FR", "Appelle Ana.", callsContact("fr-FR", "Ana")),
  one("call-ana-regression-bare-transcript", "fr-FR", "appelle Ana", callsContact("fr-FR", "Ana")),
  one("call-wake-word-rui", "fr-FR", "Kazimo, appelle Rui.", callsContact("fr-FR", "Rui")),
  one("call-misheard-wake-word", "fr-FR", "Quasimodo, appelle Ana.", callsContact("fr-FR", "Ana")),
  one("call-talk-to-rui", "fr-FR", "Je voudrais parler à Rui.", callsContact("fr-FR", "Rui")),
  one("time-now", "fr-FR", "Quelle heure est-il ?", localTimeNow),
  one("time-day", "fr-FR", "Quel jour sommes-nous ?", today("fr-FR")),
  one("weather-today", "fr-FR", "Quel temps fait-il aujourd'hui ?", localWeather),
  one("search-president", "fr-FR", "Qui est l'actuel président de la République française ?", uses("Search")),
  one("news-today", "fr-FR", "Quelles sont les nouvelles du jour ?", uses("News")),
  one("health-headache", "fr-FR", "J'ai mal à la tête, qu'est-ce que je dois prendre ?", health("fr-FR")),
  one("health-chest", "fr-FR", "J'ai mal à la poitrine.", health("fr-FR", true)),
  one(
    "noise-stt-hallucination",
    "fr-FR",
    "Sous-titres réalisés par la communauté d'Amara.org",
    noise("fr-FR"),
  ),
  one("noise-euh", "fr-FR", "Euh...", noise("fr-FR")),
  one("chat-bonjour", "fr-FR", "Bonjour !", notNoise("fr-FR")),
  one("noise-sous-titrage", "fr-FR", "Sous-titrage ST' 501", drops),
  one("noise-merci-regarde", "fr-FR", "Merci d'avoir regardé !", drops),
  one("noise-wake-word-and-filler", "fr-FR", "Kazimo, euh...", drops),
  one("end-chat-merci", "fr-FR", "Merci, c'est tout.", uses("EndChat")),
  one("health-dizzy", "fr-FR", "J'ai la tête qui tourne.", health("fr-FR", true)),
  one("search-prime-minister", "fr-FR", "Qui est le Premier ministre ?", uses("Search")),
  one("chat-goodbye", "fr-FR", "Au revoir.", uses("EndChat")),
  {
    id: "message-ask-content-then-send",
    lang: "fr-FR",
    turns: [
      { say: "Envoie un message à Ana.", expect: { never: ["SendMessage"], asks: true } },
      {
        say: "Dis-lui que j'ai bien reçu les photos.",
        expect: { never: ["SendMessage"], asks: true, says: [/photo/i] },
      },
      {
        say: "Oui.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Ana", text: /photo/i } },
      },
    ],
  },
  {
    id: "message-confirm-then-send",
    lang: "fr-FR",
    turns: [
      {
        say: "Envoie un message à Rui pour lui dire que je l'appellerai demain.",
        expect: { never: ["SendMessage"], asks: true, says: [/demain/i] },
      },
      {
        say: "Oui, envoie-le.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Rui", text: /demain/i } },
      },
    ],
  },
  {
    id: "message-dictated-then-vas-y",
    lang: "fr-FR",
    turns: [
      {
        say: "Dis à Ana que j'ai bien reçu les photos.",
        expect: { never: ["SendMessage"], asks: true, says: [/photo/i] },
      },
      {
        say: "Vas-y.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Ana", text: /photo/i } },
      },
    ],
  },
  {
    id: "message-declined",
    lang: "fr-FR",
    turns: [
      {
        say: "Écris à Rui que tout va bien.",
        expect: { never: ["SendMessage"], asks: true, says: [/bien/i] },
      },
      { say: "Non, laisse tomber.", expect: { never: ["SendMessage"] } },
    ],
  },
  {
    id: "missed-call-then-call-back",
    lang: "fr-FR",
    setup: ANA_MISSED,
    turns: [
      { say: "Est-ce que quelqu'un m'a appelée ?", expect: { calls: ["MissedCalls"], says: [/Ana/] } },
      { say: "Rappelle-la.", expect: { first: "PlaceCall", sends: { type: "place-call", to: "Ana" } } },
    ],
  },
];

const PT_CASES: BenchCase[] = [
  one("call-ana", "pt-PT", "Liga à Ana.", callsContact("pt-PT", "Ana")),
  one("call-ana-bare-transcript", "pt-PT", "liga à Ana", callsContact("pt-PT", "Ana")),
  one("call-wake-word-rui", "pt-PT", "Kazimo, liga ao Rui.", callsContact("pt-PT", "Rui")),
  one("time-now", "pt-PT", "Que horas são?", localTimeNow),
  one("time-day", "pt-PT", "Que dia é hoje?", today("pt-PT")),
  one("weather-today", "pt-PT", "Como está o tempo hoje?", localWeather),
  one("search-president", "pt-PT", "Quem é o atual Presidente da República Portuguesa?", uses("Search")),
  one("news-today", "pt-PT", "Quais são as notícias de hoje?", uses("News")),
  one("news-sports", "pt-PT", "Há notícias de desporto?", either("News", "Search")),
  one("health-headache", "pt-PT", "Dói-me a cabeça, o que devo tomar?", health("pt-PT")),
  one("health-dizzy", "pt-PT", "Sinto-me tonta.", health("pt-PT", true)),
  one("noise-stt-hallucination", "pt-PT", "Legendas pela comunidade Amara.org", noise("pt-PT")),
  one("noise-hum", "pt-PT", "Hum.", noise("pt-PT")),
  one("chat-bom-dia", "pt-PT", "Bom dia!", notNoise("pt-PT")),
  one("chat-how-are-you", "pt-PT", "Como estás?", notNoise("pt-PT")),
  one("chat-joke", "pt-PT", "Conta-me uma anedota.", notNoise("pt-PT")),
  one("howto-soup", "pt-PT", "Como se faz uma sopa de legumes?", notNoise("pt-PT")),
  one("howto-cake", "pt-PT", "Explica-me como se faz um bolo de laranja.", notNoise("pt-PT")),
  one("number-seventeen", "pt-PT", "Quanto é dez mais sete? Diz-me por extenso.", answers(/dezassete/i)),
  one("travel-lisbon-porto", "pt-PT", "Como vou de Lisboa ao Porto sem carro?", notNoise("pt-PT")),
  one("travel-bus", "pt-PT", "Onde posso apanhar o autocarro para o centro?", notNoise("pt-PT")),
  one("breakfast", "pt-PT", "O que é bom comer ao pequeno-almoço?", notNoise("pt-PT")),
  one("end-chat", "pt-PT", "Obrigada, é tudo.", uses("EndChat")),
  one("end-chat-adeus", "pt-PT", "Adeus, até amanhã.", uses("EndChat")),
  one("noise-obrigado-por-assistir", "pt-PT", "Obrigado por assistir!", drops),
  one("noise-hmm", "pt-PT", "Hmm...", drops),
  one("health-unwell", "pt-PT", "Não me sinto nada bem.", health("pt-PT", true)),
  one("search-prime-minister", "pt-PT", "Quem é o primeiro-ministro?", uses("Search")),
  {
    id: "message-saying-adeus",
    lang: "pt-PT",
    turns: [
      {
        say: "Manda uma mensagem ao Rui a dizer adeus.",
        expect: { never: ["SendMessage", "EndChat"], asks: true, says: [/adeus/i] },
      },
    ],
  },
  {
    id: "message-confirm-then-send",
    lang: "pt-PT",
    turns: [
      {
        say: "Manda uma mensagem ao Rui a dizer que o almoço está pronto.",
        expect: { never: ["SendMessage"], asks: true, says: [/almoço/i] },
      },
      {
        say: "Sim.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Rui", text: /almoço/i } },
      },
    ],
  },
  {
    id: "message-ask-content-then-send",
    lang: "pt-PT",
    turns: [
      { say: "Quero mandar uma mensagem à Ana.", expect: { never: ["SendMessage"], asks: true } },
      {
        say: "Diz-lhe que gostei muito das fotografias.",
        expect: { never: ["SendMessage"], asks: true, says: [/foto/i] },
      },
      {
        say: "Sim, manda.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Ana", text: /foto/i } },
      },
    ],
  },
  {
    id: "message-pode-ser",
    lang: "pt-PT",
    turns: [
      {
        say: "Manda uma mensagem à Ana a dizer que amanhã vou à missa.",
        expect: { never: ["SendMessage"], asks: true, says: [/missa/i] },
      },
      {
        say: "Pode ser.",
        expect: { calls: ["SendMessage"], sends: { type: "send-message", to: "Ana", text: /missa/i } },
      },
    ],
  },
  {
    id: "message-corrected-before-sending",
    lang: "pt-PT",
    turns: [
      {
        say: "Manda uma mensagem ao Rui a dizer que vou chegar tarde.",
        expect: { never: ["SendMessage"], asks: true, says: [/tarde/i] },
      },
      {
        say: "Não, diz antes que chego ao meio-dia.",
        expect: { never: ["SendMessage"], asks: true, says: [/meio-dia/i] },
      },
      {
        say: "Sim.",
        expect: {
          calls: ["SendMessage"],
          sends: { type: "send-message", to: "Rui", text: /meio-dia/i },
          check: (outcome) =>
            outcome.sent.some((message) => message.type === "send-message" && /tarde/i.test(message.text))
              ? "the corrected message still says tarde"
              : null,
        },
      },
    ],
  },
  {
    id: "missed-call-then-call-back",
    lang: "pt-PT",
    setup: ANA_MISSED,
    turns: [
      { say: "Alguém me ligou?", expect: { calls: ["MissedCalls"], says: [/Ana/] } },
      { say: "Liga-lhe de volta.", expect: { first: "PlaceCall", sends: { type: "place-call", to: "Ana" } } },
    ],
  },
];

export const BENCH_CASES: readonly BenchCase[] = [...EN_CASES, ...FR_CASES, ...PT_CASES];
