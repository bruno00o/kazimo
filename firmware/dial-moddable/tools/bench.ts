import { open } from "node:fs/promises";
import type { ProposedCommand, Style } from "../src/protocol";

const BAUD_RATE = 115200;
const READ_CHUNK = 512;
const VOLUME_STEP_MS = 120;
const LISTEN_WINDOW_MS = 8000;

type BenchCommand = ProposedCommand | { t: "stats" } | { t: "style"; v: Style };

interface Step {
  readonly say: string;
  readonly send: readonly BenchCommand[];
  readonly then?: () => Promise<void>;
}

const path = process.argv[2] ?? process.env.KAZIMO_DIAL_PORT ?? "/dev/ttyACM0";
const platformFlag = process.platform === "darwin" ? "-f" : "-F";
const stty = Bun.spawn(["stty", platformFlag, path, String(BAUD_RATE), "raw", "-echo", "-crtscts", "clocal", "min", "0", "time", "1"]);
if ((await stty.exited) !== 0) throw new Error(`stty failed on ${path}`);
const port = await open(path, "r+");

const started = performance.now();
const stamp = () => `${((performance.now() - started) / 1000).toFixed(2).padStart(7)} s`;
const write = async (command: BenchCommand) => {
  const line = `${JSON.stringify(command)}\n`;
  await port.write(line);
  console.log(`${stamp()}  -> ${line.trim()}`);
};

let running = true;
const reader = (async () => {
  const buffer = Buffer.alloc(READ_CHUNK);
  let pending = "";
  while (running) {
    const { bytesRead } = await port.read(buffer, 0, READ_CHUNK, null);
    if (bytesRead === 0) continue;
    pending += buffer.toString("utf8", 0, bytesRead);
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) if (line.trim()) console.log(`${stamp()}  <- ${line.trim()}`);
  }
})();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const proposal = (green: string, magenta: string, extra: object = {}): ProposedCommand => ({ t: "labels", green, magenta, ...extra });

const STEPS: Step[] = [
  { say: "Lien : un pong doit revenir. Le hello n'arrive qu'au démarrage du Dial.", send: [{ t: "ping" }] },
  { say: "Parité : deux rangées, Atender en vert en haut, Recusar en magenta en bas.", send: [{ t: "style", v: "parity" }, proposal("Atender", "Recusar")] },
  { say: "Accents : le tilde de João doit être visible (le C++ l'efface).", send: [proposal("Ligar João", "Voltar")] },
  { say: "Molette : un cran à droite puis un cran à gauche. Attendu : d 1 puis d -1 (sinon inverser WHEEL_DIRECTION).", send: [] },
  { say: "Boutons : appui court vert puis magenta. Attendu : press puis release pour chacun.", send: [] },
  { say: "Maintenance : garder le bouton du Dial enfoncé 5 s. Attendu : un seul maintenance.", send: [] },
  {
    say: "Variante A, rangées XL : titre João, points de position en haut, arcs vers les boutons.",
    send: [{ t: "style", v: "rows" }, proposal("Ligar", "Voltar", { title: "João", at: 2, of: 5, gi: "call", mi: "back" })],
  },
  { say: "Variante B, pastilles pleines.", send: [{ t: "style", v: "pills" }] },
  { say: "Variante C, rangées à icônes.", send: [{ t: "style", v: "icons" }] },
  { say: "Nom long : Maria do Carmo sur deux lignes, rien de tronqué.", send: [proposal("Ligar", "Voltar", { title: "Maria do Carmo", at: 4, of: 5, gi: "call", mi: "back" })] },
  {
    say: "Écoute : anneau bleu qui se vide en 8 s, puis anneau clair (parole), puis plus rien.",
    send: [{ t: "listen", s: "wait", ms: LISTEN_WINDOW_MS }],
    then: async () => {
      await pause(LISTEN_WINDOW_MS / 2);
      await write({ t: "listen", s: "hear" });
      await pause(2000);
      await write({ t: "listen", s: "off" });
    },
  },
  {
    say: "Volume : chiffre de 0 à 10 avec l'arc, puis retour seul à l'écran précédent après 1,5 s.",
    send: [],
    then: async () => {
      for (let level = 0; level <= 10; level++) {
        await write({ t: "volume", v: level, max: 10 });
        await pause(VOLUME_STEP_MS);
      }
    },
  },
  { say: "Mesures : mémoire libre, plus bas historique, temps de rendu plein et partiel.", send: [{ t: "stats" }] },
  { say: "Retour à la parité, écran vide.", send: [{ t: "style", v: "parity" }, proposal("", "")] },
];

console.log(`Port ${path}. Entrée pour passer à l'étape suivante, q pour quitter.`);
const input = console[Symbol.asyncIterator]();
for (const [index, step] of STEPS.entries()) {
  console.log(`\n[${index + 1}/${STEPS.length}] ${step.say}`);
  for (const command of step.send) await write(command);
  await step.then?.();
  const answer = await input.next();
  if (answer.done || String(answer.value).trim() === "q") break;
}
running = false;
await reader;
await port.close();
