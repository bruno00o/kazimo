import type { FrameLanguage } from "@kazimo/shared";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "react-native";
import {
  canDemote,
  demoteAdmin,
  type FrameAdmin,
  frameAdmins,
  frameSettings,
  profileName,
  promoteAdmin,
  removeFrameContact,
  setFrameContact,
  setFrameLanguage,
  stepDownAdmin,
} from "../../src/frame";
import { useFrame } from "../../src/frame-context";
import { appStrings } from "../../src/i18n";
import { knownPeopleOf, type Person, pickablePeople, searchPeople } from "../../src/people";
import { defaultServerFrom, localpartOf } from "../../src/rooms";
import { type AddSheet, type FrameMember, FrameView, type LanguageSheetState } from "../../src/screens/frame";
import { conversations } from "../../src/session";
import { useSession } from "../../src/session-context";

const t = appStrings();

const NO_POWER = 0;
const SEARCH_DELAY_MS = 300;

type SheetState = { kind: AddSheet["kind"]; query: string; chosen: Person | null; name: string };

export default function FrameAdminScreen() {
  const { client, homeserver, identity } = useSession();
  const frame = useFrame();
  const router = useRouter();
  const [admins, setAdmins] = useState<FrameAdmin[]>([]);
  const [adminNames, setAdminNames] = useState<Record<string, string>>({});
  const [myLevel, setMyLevel] = useState(NO_POWER);
  const [editing, setEditing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [sheetPending, setSheetPending] = useState(false);
  const [sheetFailure, setSheetFailure] = useState<string | null>(null);
  const [known, setKnown] = useState<Person[]>([]);
  const [found, setFound] = useState<Person[]>([]);
  const [language, setLanguage] = useState<FrameLanguage | null>(null);
  const [languageSheet, setLanguageSheet] = useState<LanguageSheetState | null>(null);
  const link = frame.link;
  const defaultServer = useMemo(() => defaultServerFrom(homeserver) ?? "", [homeserver]);

  useEffect(() => {
    if (frame.loaded && !link) router.replace("/pair");
  }, [frame.loaded, link, router]);

  const reloadAdmins = useCallback(async () => {
    if (!link) return;
    const rights = await frameAdmins(client, link.controlRoomId, link.frameUserId).catch(() => null);
    if (rights === null) {
      setFailure(t.frameLoadFailed);
      return;
    }
    setAdmins(rights.admins);
    setMyLevel(rights.myLevel);
  }, [client, link]);

  useEffect(() => {
    void reloadAdmins();
  }, [reloadAdmins]);

  useEffect(() => {
    if (!link) return;
    let cancelled = false;
    void frameSettings(client, link.controlRoomId)
      .then((settings) => {
        if (!cancelled) setLanguage(settings.lang);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, link]);

  const chooseLanguage = useCallback(
    async (lang: FrameLanguage) => {
      if (!link || languageSheet?.pending) return;
      const previous = language;
      setLanguage(lang);
      setLanguageSheet({ pending: true, failure: null });
      try {
        await setFrameLanguage(client, link.controlRoomId, lang);
        setLanguageSheet({ pending: false, failure: null });
      } catch {
        setLanguage(previous);
        setLanguageSheet({ pending: false, failure: t.frameLanguageFailed });
      }
    },
    [client, language, languageSheet?.pending, link],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      admins.map(async (admin) => [admin.userId, await profileName(client, admin.userId)] as const),
    )
      .then((resolved) => {
        if (!cancelled) setAdminNames(Object.fromEntries(resolved.filter(([, name]) => name.length > 0)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [admins, client]);

  const excluded = useMemo(() => new Set(frame.frameUserIds), [frame.frameUserIds]);

  const sheetOpen = sheet !== null;

  useEffect(() => {
    if (!sheetOpen) return;
    let cancelled = false;
    void conversations(client)
      .then((list) => {
        if (cancelled) return;
        const people = knownPeopleOf(list, excluded);
        const me = { userId: identity.userId, name: localpartOf(identity.userId), avatarUrl: null };
        setKnown([me, ...people]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, excluded, identity.userId, sheetOpen]);

  const query = sheet?.query ?? "";
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchPeople(client, query)
        .then((people) => {
          if (!cancelled) setFound(people);
        })
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [client, query]);

  const taken = useMemo(() => {
    if (sheet?.kind === "admin") return new Set([...excluded, ...admins.map((admin) => admin.userId)]);
    return new Set([...excluded, ...frame.contacts.map((contact) => contact.userId)]);
  }, [sheet?.kind, excluded, admins, frame.contacts]);

  const candidates = useMemo(
    () => pickablePeople({ known, found, query, defaultServer, excluded: taken }),
    [known, found, query, defaultServer, taken],
  );

  const openSheet = useCallback((kind: AddSheet["kind"]) => {
    setSheetFailure(null);
    setSheet({ kind, query: "", chosen: null, name: "" });
  }, []);

  const confirmSheet = useCallback(async () => {
    if (!sheet?.chosen || !link || sheetPending) return;
    const chosen = sheet.chosen;
    setSheetPending(true);
    setSheetFailure(null);
    try {
      if (sheet.kind === "contact") {
        await setFrameContact(client, link.controlRoomId, chosen.userId, sheet.name.trim() || chosen.name);
        frame.refresh();
      } else {
        await promoteAdmin(client, link.controlRoomId, chosen.userId);
        await reloadAdmins();
      }
      setSheet(null);
    } catch {
      setSheetFailure(sheet.kind === "contact" ? t.frameAddFailed : t.framePromoteFailed);
    } finally {
      setSheetPending(false);
    }
  }, [client, frame, link, reloadAdmins, sheet, sheetPending]);

  const confirmRemove = useCallback(
    (member: FrameMember) => {
      if (!link) return;
      Alert.alert(member.name, t.frameRemoveConfirmBody, [
        { text: t.cancel, style: "cancel" },
        {
          text: t.frameRemove,
          style: "destructive",
          onPress: () => {
            setFailure(null);
            void removeFrameContact(client, link.controlRoomId, member.userId)
              .then(() => frame.refresh())
              .catch(() => setFailure(t.frameRemoveFailed));
          },
        },
      ]);
    },
    [client, frame, link],
  );

  const confirmDemote = useCallback(
    (member: FrameMember) => {
      if (!link) return;
      const label = member.you ? t.stepDown : t.frameDemote;
      const body = member.you ? t.frameStepDownConfirmBody : t.frameDemoteConfirmBody;
      Alert.alert(label, body, [
        { text: t.cancel, style: "cancel" },
        {
          text: label,
          style: "destructive",
          onPress: () => {
            setFailure(null);
            const done = member.you
              ? stepDownAdmin(client, link).then(() => {
                  frame.refresh();
                  router.replace("/");
                })
              : demoteAdmin(client, link.controlRoomId, member.userId).then(reloadAdmins);
            void done.catch(() => setFailure(t.frameDemoteFailed));
          },
        },
      ]);
    },
    [client, frame, link, reloadAdmins, router],
  );

  const contacts: FrameMember[] = frame.contacts.map((contact) => ({
    userId: contact.userId,
    name: contact.name,
    tint: frame.tintOf(contact.userId),
    you: contact.userId === identity.userId,
    removable: true,
  }));

  const adminMembers: FrameMember[] = admins.map((admin) => ({
    userId: admin.userId,
    name: adminNames[admin.userId] ?? localpartOf(admin.userId),
    tint: frame.tintOf(admin.userId),
    you: admin.isSelf,
    removable: canDemote(admin, myLevel),
  }));

  const sheetModel: AddSheet | null =
    sheet === null
      ? null
      : {
          kind: sheet.kind,
          query: sheet.query,
          name: sheet.name,
          pending: sheetPending,
          failure: sheetFailure,
          people: [
            ...(sheet.chosen && !candidates.some((person) => person.userId === sheet.chosen?.userId)
              ? [sheet.chosen]
              : []),
            ...candidates,
          ].map((person) => ({
            ...person,
            tint: frame.tintOf(person.userId),
            selected: person.userId === sheet.chosen?.userId,
          })),
        };

  return (
    <FrameView
      frameName={frame.name ?? t.theFrame}
      online={null}
      contacts={contacts}
      admins={adminMembers}
      editing={editing}
      failure={failure}
      sheet={sheetModel}
      language={language}
      languageSheet={languageSheet}
      handlers={{
        onLanguage: () => setLanguageSheet({ pending: false, failure: null }),
        onLanguageSelect: (lang) => void chooseLanguage(lang),
        onLanguageClose: () => setLanguageSheet(null),
        onToggleEdit: () => setEditing((current) => !current),
        onAddContact: () => openSheet("contact"),
        onAddAdmin: () => openSheet("admin"),
        onRemoveContact: confirmRemove,
        onDemote: confirmDemote,
        onSheetQuery: (next) => setSheet((current) => (current ? { ...current, query: next } : current)),
        onSheetToggle: (userId) =>
          setSheet((current) => {
            if (!current) return current;
            if (current.chosen?.userId === userId) return { ...current, chosen: null, name: "" };
            const person = candidates.find((candidate) => candidate.userId === userId) ?? null;
            return { ...current, chosen: person, name: person?.name ?? "" };
          }),
        onSheetName: (name) => setSheet((current) => (current ? { ...current, name } : current)),
        onSheetCancel: () => setSheet(null),
        onSheetConfirm: () => void confirmSheet(),
      }}
    />
  );
}
