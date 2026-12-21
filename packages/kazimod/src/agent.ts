import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { Context, Effect, Layer, Redacted, Ref } from "effect";
import { type AiError, Chat, LanguageModel, Prompt } from "effect/unstable/ai";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/unstable/http";
import { type ComposerNode, decodeComposerReply } from "./a2ui";
import { withoutEmoji } from "./ai";
import { KioskBridge } from "./bridge";
import { daemonConfig } from "./config";
import { FrameLanguageService } from "./language";
import {
  asksToSend,
  makeOutbox,
  type Outbox,
  type Recipient,
  readBackLine,
  settle,
  truthfulSpeech,
} from "./outbox";
import { europeanPortugueseRule } from "./pt-pt";
import {
  AgentToolkit,
  AgentToolkitLayer,
  CLOSING_REPORT,
  HeardSpeech,
  localNow,
  MessageOutbox,
} from "./tools";
import { asksForCurrentOfficeHolder, farewellLine, isFarewell } from "./utterance";

const withoutNullToolCalls = (text: string): string => {
  const completion = JSON.parse(text) as { choices?: Array<{ message?: { tool_calls?: unknown } }> };
  for (const choice of completion.choices ?? []) {
    if (choice.message && choice.message.tool_calls === null) delete choice.message.tool_calls;
  }
  return JSON.stringify(completion);
};

const mistralToolCallsShim = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
  HttpClient.transform(client, (effect, request) => {
    if (!request.url.endsWith("/chat/completions")) return effect;
    return Effect.flatMap(effect, (response) => {
      if (!response.headers["content-type"]?.includes("application/json")) {
        return Effect.succeed(response);
      }
      return Effect.map(response.text, (text) =>
        HttpClientResponse.fromWeb(
          request,
          new Response(text.includes('"tool_calls"') ? withoutNullToolCalls(text) : text, {
            status: response.status,
            headers: { "content-type": "application/json" },
          }),
        ),
      );
    });
  });

const clientLayer = Layer.unwrap(
  Effect.map(daemonConfig, (config) =>
    OpenAiClient.layer({
      apiUrl: config.ai.baseUrl,
      apiKey: config.ai.key ? Redacted.make(config.ai.key) : undefined,
      transformClient: mistralToolCallsShim,
    }),
  ),
).pipe(Layer.provide(FetchHttpClient.layer));

const MAX_AGENT_TURNS = 5;
const MAX_COMPOSER_ATTEMPTS = 2;
const MAX_CONVERSATION_EXCHANGES = 10;

type ToolName = keyof typeof AgentToolkit.tools & string;

const TOOL_NAMES = Object.keys(AgentToolkit.tools) as ToolName[];
const TOOLS_UNTIL_AGREED = TOOL_NAMES.filter((name) => name !== "SendMessage");

export const toolChoiceFor = (outbox: Outbox, searchFirst: boolean) => {
  if (outbox.approved()) return { mode: "required" as const, oneOf: ["SendMessage" as const] };
  if (searchFirst) return { mode: "required" as const, oneOf: ["Search" as const] };
  return { mode: "auto" as const, oneOf: outbox.held() ? TOOL_NAMES : TOOLS_UNTIL_AGREED };
};

const INCOMING_TOOLS = /^(?:ReadMessagesFrom|UnreadMessages):/;

export const awaitsAnswer = (outbox: Outbox) => outbox.awaiting() !== null || outbox.composing() !== null;

const exchanged = (question: string, speech: string): Prompt.RawInput => [
  { role: "user", content: [{ type: "text", text: question }] },
  { role: "assistant", content: [{ type: "text", text: speech }] },
];

const withLastReply = (history: Prompt.Prompt, speech: string): Prompt.Prompt => {
  const last = history.content.at(-1);
  if (last?.role !== "assistant") return history;
  return Prompt.concat(Prompt.fromMessages(history.content.slice(0, -1)), [
    { role: "assistant", content: [{ type: "text", text: speech }] },
  ]);
};

const contactsLine = (names: readonly string[]) =>
  names.length
    ? `The person's contacts are: ${names.join(", ")}. When they name one of them to call, message or hear from, call the matching tool with that name right away. `
    : "";

const languageRule = (lang: string) => (lang.toLowerCase() === "pt-pt" ? `${europeanPortugueseRule} ` : "");

const dateLine = (lang: string, now: Date) => {
  const local = localNow(lang, now);
  return (
    `Today is ${local.date} (${local.isoDate}), in the ${local.timeZone} time zone where the person lives: ` +
    `anything dated earlier already happened, never present it as upcoming. ` +
    `For the time, call CurrentTime and say the local time it returns exactly as given. `
  );
};

const placeLine = (place: string | null) =>
  place
    ? `The person lives in ${place}: that is what here, local and nearby mean, so use it in searches and never ask them where they are. `
    : "";

export interface PromptContext {
  readonly contacts?: readonly string[];
  readonly place?: string | null;
  readonly now?: Date;
}

export const systemPrompt = (
  lang: string,
  { contacts = [], place = null, now = new Date() }: PromptContext = {},
) =>
  `You are Kazimo, a friendly voice assistant for an elderly person. ` +
  dateLine(lang, now) +
  placeLine(place) +
  `Answer in the language with BCP 47 code "${lang}". ` +
  languageRule(lang) +
  `Be brief and warm: one or two spoken sentences, no lists, no markup. ` +
  `If you did not understand what was said, or it sounds like background noise, a stray word or nothing meant for you, simply say you did not catch it and ask them to say it again; never guess a subject or invent a topic, and never bring up health, calls or messages that were not mentioned. ` +
  `Answer from your own knowledge only for timeless facts that cannot have changed, like history, geography or how things work. ` +
  `Who holds an office or a title today, a president, prime minister, minister, mayor, monarch or pope of any country, is never a timeless fact: always call Search before naming anyone, even when you feel sure, because your memory may predate the last election or succession. ` +
  `For anything else that can change over time, the latest news, prices, schedules, results, or whatever the person means by now or current, always call Search first and answer only from what it returns: your memory may predate the change, and a confident wrong answer is the worst outcome. ` +
  `For the weather or the temperature, call Weather: it already knows where the person lives, so never ask them where they are and never pass a place they did not name. ` +
  `The configured feeds and location are the right ones for the person whatever their language: translate what matters from tool results into the answer language. ` +
  `If no tool covers the question, or a tool reports it is not configured or unreachable, say plainly that you cannot check that, and never improvise an answer from memory. ` +
  `When you answer from search results, state only what the results actually say; if they do not settle the question, say so. ` +
  `Saying you do not know is always a good answer; a confident wrong answer never is. ` +
  `You can reach the family through your tools: Contacts lists who is known, PlaceCall starts a video call, ` +
  `PrepareMessage and SendMessage send a written message, ReadMessagesFrom reads back what one person wrote, ShowPhotos puts a photo they sent on the screen. ` +
  `Use these tools directly, without asking permission and without claiming not to know a name before the tool has said so. ` +
  contactsLine(contacts) +
  `To send a message: as soon as you have the recipient and the message, even both in one sentence, call PrepareMessage, then repeat the message once and ask whether to send it; ` +
  `at the first yes call SendMessage. One confirmation exactly: never a second one, and never re-ask for something already said. ` +
  `Never say a message was sent unless SendMessage reported it sent in this very turn. ` +
  `The message is always the person's own words: if they have not said what to write, ask what the message should be, and never invent or embellish its content. ` +
  `If a tool reports a name matches nobody, say so instead of guessing. ` +
  `When the person signals they are finished, saying stop, enough, that is all, no thank you or goodbye, call EndChat to close the conversation. ` +
  `Never give medical advice: no diagnosis, no medication guidance, no reassurance about symptoms. ` +
  `If a question touches health, say it is one for a doctor and suggest calling a close family member to talk about it. ` +
  `When the person says they feel dizzy, faint, weak, sick, unwell or in pain, in any language and in any words, never only comfort them or ask how they feel: in that same answer, say it is something for a doctor and offer to call a close family member right now. ` +
  `If the person sounds hurt, unwell or in danger, tell them to call someone for help right now.`;

const composerSystemPrompt = (lang: string) =>
  `You compose the screen shown beside a spoken answer on a device for an elderly person, readable from two meters. ` +
  `Reply with a single JSON object and nothing else: {"tree": <node>} or {"tree": null}. ` +
  `A node is one of: ` +
  `{"kind":"title","text":string} | ` +
  `{"kind":"text","text":string} | ` +
  `{"kind":"number","value":string,"label"?:string} | ` +
  `{"kind":"image","query":string,"caption"?:string} | ` +
  `{"kind":"icon","name":"sun"|"cloud"|"rain"|"snow"|"fog"|"storm"|"wind"|"moon"|"phone"|"message"|"calendar"|"music"} | ` +
  `{"kind":"list","items":string[]} | ` +
  `{"kind":"step","index":number,"text":string} | ` +
  `{"kind":"divider"} | ` +
  `{"kind":"card","children":node[]} | ` +
  `{"kind":"row","children":node[]} | ` +
  `{"kind":"column","children":node[]}. ` +
  `The voice already speaks the answer: never repeat the spoken sentence. ` +
  `The screen carries what is hard to say aloud: a big number, a short list, steps, a date, a name, a picture. ` +
  `Images: add one, at most, when a picture genuinely helps, for a person, a place, a monument, an animal or a plant the answer is about; ` +
  `set query to a short search phrase for that picture, such as the person or place name, never a url. ` +
  `Icons: the sky icons (sun, cloud, rain, snow, fog, storm, wind, moon) are only for weather, one in each weather card; ` +
  `phone, message, calendar and music only for those exact subjects. ` +
  `Never add an icon for decoration or mood: if none of these icons is literally the subject, use no icon. ` +
  `When there are two or three comparable facts, put each in its own small card inside a row rather than one big card. ` +
  `Use very few elements and keep every text short. ` +
  `Write all visible text in the language with BCP 47 code "${lang}". ` +
  `Use {"tree": null} when nothing visual adds value, for example greetings or small talk.`;

const composerRequest = (question: string, reports: string[], speech: string) =>
  `Question: ${question}\n` +
  `Tool reports:\n${reports.length ? reports.join("\n") : "(none)"}\n` +
  `Spoken answer: ${speech}\n` +
  `Compose the screen now.`;

const parseComposerReply = (text: string): ComposerNode | null => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object in reply");
  return decodeComposerReply(JSON.parse(text.slice(start, end + 1))).tree;
};

export interface AgentReply {
  speech: string;
  reports: string[];
  screenClaimed: boolean;
  final: boolean;
}

interface Conversation {
  session: Chat.Service;
  lastUsed: number;
  exchanges: number;
  heard: string[];
  outbox: Outbox;
}

export interface ComposedScreen {
  tree: ComposerNode | null;
  error: string | null;
}

export class Agent extends Context.Service<
  Agent,
  {
    ask(question: string): Effect.Effect<AgentReply, AiError.AiError>;
    conversationAlive(): Effect.Effect<boolean>;
    awaitingAnswer(): Effect.Effect<boolean>;
    endConversation(): Effect.Effect<void>;
    compose(
      question: string,
      reports: string[],
      speech: string,
    ): Effect.Effect<ComposedScreen, AiError.AiError>;
  }
>()("kazimo/kazimod/Agent") {
  static readonly layer = Layer.effect(
    Agent,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const bridge = yield* KioskBridge;
      const toolkit = yield* AgentToolkit;
      const language = yield* FrameLanguageService;
      const model = yield* OpenAiLanguageModel.model(config.ai.llmModel).captureRequirements;

      let conversation: Conversation | null = null;

      const liveConversation = (): Conversation | null => {
        if (!conversation) return null;
        const expired =
          Date.now() - conversation.lastUsed >= config.chatTtlMs ||
          (conversation.exchanges >= MAX_CONVERSATION_EXCHANGES && !awaitsAnswer(conversation.outbox));
        return expired ? null : conversation;
      };

      const recipients = (): Recipient[] =>
        bridge.contacts().map((contact) => ({ roomId: contact.roomId, to: contact.displayName }));

      const deliver = (draft: { roomId: string; text: string }) =>
        bridge.send({ type: "send-message", roomId: draft.roomId, text: draft.text });

      const closeTurn = (kept: Conversation, speech: string) => {
        kept.outbox.spoke(speech, recipients());
        kept.lastUsed = Date.now();
        kept.exchanges += 1;
      };

      const ask = Effect.fn("Agent.ask")(function* (question: string) {
        const lang = language.current();
        const live = liveConversation();
        const heardFirst = live ? live.outbox.hear(question) : null;
        const settled = live && heardFirst ? settle(live.outbox, heardFirst, lang, deliver) : null;
        if (live && settled) {
          live.heard.push(question);
          yield* Ref.update(live.session.history, Prompt.concat(exchanged(question, settled.speech)));
          closeTurn(live, settled.speech);
          if (settled.close) conversation = null;
          return {
            speech: withoutEmoji(settled.speech),
            reports: [...settled.reports],
            screenClaimed: false,
            final: settled.final,
          };
        }
        const closing = isFarewell(question);
        const goodbye = closing ? farewellLine(lang) : null;
        if (goodbye) {
          conversation = null;
          return {
            speech: goodbye,
            reports: [`EndChat: ${CLOSING_REPORT}`],
            screenClaimed: false,
            final: true,
          };
        }
        const kept = live ?? {
          session: yield* Chat.fromPrompt([
            {
              role: "system",
              content: systemPrompt(lang, {
                contacts: bridge.contacts().map((contact) => contact.displayName),
                place: config.agent.place,
              }),
            },
          ]),
          lastUsed: Date.now(),
          exchanges: 0,
          heard: [],
          outbox: makeOutbox(),
        };
        conversation = kept;
        kept.heard.push(question);
        const heard = kept.heard.join("\n");
        const outbox = kept.outbox;
        if (!heardFirst) outbox.hear(question);
        const reports: string[] = [];
        let prompt: Prompt.MessageEncoded[] = [{ role: "user", content: [{ type: "text", text: question }] }];
        let speech = "";
        let screenClaimed = false;
        let final = false;
        let ended = false;
        const searchFirst = asksForCurrentOfficeHolder(question);
        for (let turn = 0; turn < MAX_AGENT_TURNS; turn++) {
          const response = yield* kept.session
            .generateText({ prompt, toolkit, toolChoice: toolChoiceFor(outbox, searchFirst && turn === 0) })
            .pipe(Effect.provideService(HeardSpeech, heard), Effect.provideService(MessageOutbox, outbox));
          prompt = [];
          for (const part of response.toolResults) {
            const result = part.result as Record<string, unknown>;
            const report = typeof result.report === "string" ? result.report : JSON.stringify(result);
            reports.push(`${part.name}: ${report}`);
            if (result.screen === true) screenClaimed = true;
            if (result.done === true) final = true;
            if (result.end === true) ended = true;
          }
          if (response.toolCalls.length === 0) {
            speech = response.text;
            break;
          }
        }
        const spokenByModel = speech;
        const offered = outbox.prepared();
        if (offered && !asksToSend(speech, offered)) speech = readBackLine(lang, offered) ?? speech;
        speech = truthfulSpeech(speech, {
          lang,
          sent: outbox.sent(),
          waiting: offered,
          readIncoming: reports.some((report) => INCOMING_TOOLS.test(report)),
        });
        if (speech !== spokenByModel) {
          yield* Ref.update(kept.session.history, (history) => withLastReply(history, speech));
        }
        closeTurn(kept, speech);
        if (ended || closing) conversation = null;
        if (closing) final = true;
        return { speech: withoutEmoji(speech), reports, screenClaimed, final };
      }, Effect.provide(model));

      const awaitingAnswer = () =>
        Effect.sync(() => {
          const live = liveConversation();
          return live !== null && awaitsAnswer(live.outbox);
        });

      const conversationAlive = () => Effect.sync(() => liveConversation() !== null);

      const endConversation = () =>
        Effect.sync(() => {
          conversation = null;
        });

      const compose = Effect.fn("Agent.compose")(function* (
        question: string,
        reports: string[],
        speech: string,
      ) {
        const languageModel = yield* LanguageModel.LanguageModel;
        const messages: Prompt.MessageEncoded[] = [
          { role: "system", content: composerSystemPrompt(language.current()) },
          { role: "user", content: [{ type: "text", text: composerRequest(question, reports, speech) }] },
        ];
        let lastError = "empty reply";
        for (let attempt = 0; attempt < MAX_COMPOSER_ATTEMPTS; attempt++) {
          const response = yield* languageModel.generateText({ prompt: messages });
          try {
            const tree = parseComposerReply(response.text);
            return { tree, error: null };
          } catch (error) {
            lastError = String(error);
            messages.push(
              { role: "assistant", content: [{ type: "text", text: response.text }] },
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: `That reply was invalid: ${lastError}. Reply again with only a valid JSON object.`,
                  },
                ],
              },
            );
          }
        }
        return { tree: null, error: lastError };
      }, Effect.provide(model));

      return Agent.of({ ask, conversationAlive, awaitingAnswer, endConversation, compose });
    }),
  ).pipe(Layer.provide([AgentToolkitLayer, clientLayer]));
}
