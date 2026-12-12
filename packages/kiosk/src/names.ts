const PARTICLES = new Set([
  "da",
  "das",
  "de",
  "del",
  "des",
  "di",
  "do",
  "dos",
  "du",
  "e",
  "la",
  "le",
  "van",
  "von",
  "y",
]);
const NO_BREAK_SPACE = String.fromCodePoint(0x00a0);

export const boundName = (name: string): string => {
  const words = name.trim().split(/\s+/);
  return words.reduce((bound, word, index) => {
    if (index === 0) return word;
    const previous = words[index - 1] ?? "";
    return `${bound}${PARTICLES.has(previous.toLowerCase()) ? NO_BREAK_SPACE : " "}${word}`;
  }, "");
};

export const initialOf = (name: string): string => [...name.trim()][0]?.toUpperCase() ?? "";
