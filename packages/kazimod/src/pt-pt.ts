const LETTER_OR_DIGIT = "\\p{L}\\p{N}";

const word = (pattern: string) =>
  new RegExp(`(?<![${LETTER_OR_DIGIT}])(?:${pattern})(?![${LETTER_OR_DIGIT}-])`, "iu");

const ESTAR = "estou|estás|está|estamos|estão|estava|estavas|estávamos|estavam|esteja|estejas|estivesse";

const NOT_GERUNDS = new Set(["quando", "lindo", "fundo", "mundo", "segundo", "comando", "bando", "brando"]);

const GERUND_AFTER_ESTAR = new RegExp(
  `(?<![${LETTER_OR_DIGIT}])(?:${ESTAR})\\s+(\\p{L}+(?:ando|endo|indo))(?![${LETTER_OR_DIGIT}])`,
  "giu",
);

export interface BrazilianMarker {
  readonly brazilian: string;
  readonly european: string;
  readonly found: (text: string) => string | null;
}

const byPattern = (brazilian: string, european: string, pattern: RegExp): BrazilianMarker => ({
  brazilian,
  european,
  found: (text) => pattern.exec(text)?.[0] ?? null,
});

const progressiveGerund: BrazilianMarker = {
  brazilian: "estar + gerund (está fazendo)",
  european: "estar a + infinitive (está a fazer)",
  found: (text) => {
    for (const match of text.matchAll(GERUND_AFTER_ESTAR)) {
      if (!NOT_GERUNDS.has((match[1] ?? "").toLowerCase())) return match[0];
    }
    return null;
  },
};

export const BRAZILIAN_MARKERS: readonly BrazilianMarker[] = [
  progressiveGerund,
  byPattern("você", "tu, with tu verb forms (E tu, como estás?)", word("vocês?")),
  byPattern(
    "a clitic opening the sentence (Me diga)",
    "the clitic after the verb (Diga-me)",
    /(?:^|[.!?]\s+)(?:me|te|lhe)\s+\p{L}/iu,
  ),
  byPattern(
    "a circumflex before m or n (econômico, Antônio, cômodo)",
    "an acute accent (económico, António, cómodo)",
    /[êô][mn][aeiouáéíóú]/iu,
  ),
  byPattern("ônibus", "autocarro", word("ônibus|onibus")),
  byPattern("trem", "comboio", word("trem|trens")),
  byPattern("café da manhã", "pequeno-almoço", /café da manhã/iu),
  byPattern("banheiro", "casa de banho", word("banheiros?")),
  byPattern("celular", "telemóvel", word("celular|celulares")),
  byPattern("geladeira", "frigorífico", word("geladeiras?")),
  byPattern(
    "dezesseis, dezessete, dezenove",
    "dezasseis, dezassete, dezanove",
    word("deze(?:sseis|ssete|nove)"),
  ),
  byPattern("esporte", "desporto", word("esportes?|esportiv\\p{L}*")),
  byPattern("tela", "ecrã", word("na tela|da tela|à tela|a tela do")),
  byPattern("time", "equipa", word("o time|do time|um time|seu time|teu time|os times")),
  byPattern("de fato", "de facto", word("de fato|o fato de")),
  byPattern("contato", "contacto", word("contatos?")),
  byPattern("registro", "registo", word("registros?")),
  byPattern("usuário", "utilizador", word("usuári\\p{L}*")),
  byPattern("conosco", "connosco", word("conosco")),
  byPattern("planejar", "planear", /planej/iu),
  byPattern("xícara", "chávena", word("xícaras?")),
  byPattern("sorvete", "gelado", word("sorvetes?")),
  byPattern("oi, tchau", "olá, adeus", word("oi|tchau")),
  byPattern("pra, pro", "para", word("pra|pro")),
];

export const brazilianMarkersIn = (text: string): string[] =>
  BRAZILIAN_MARKERS.flatMap((marker) => {
    const found = marker.found(text);
    return found ? [`${marker.brazilian} instead of ${marker.european} ("${found.trim()}")`] : [];
  });

export const europeanPortugueseRule =
  "Write the European Portuguese of Portugal, never Brazilian Portuguese. " +
  "Speak to the person as tu and keep every verb and pronoun in the tu form (estás, queres, diz-me, contigo), never você. " +
  `Use the European forms: ${BRAZILIAN_MARKERS.map((marker) => `${marker.european}, not ${marker.brazilian}`).join("; ")}.`;
