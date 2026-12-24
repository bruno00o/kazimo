import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { Stack } from "expo-router";
import { type ReactNode, useCallback, useEffect } from "react";
import { useForeground } from "../../src/foreground";
import { frameAccess, profileName } from "../../src/frame";
import { FrameProvider, useFrame } from "../../src/frame-context";
import { modalPresentation, sheetPresentation, useHeaderOptions } from "../../src/header";
import { photoUri } from "../../src/media";
import { MediaProvider } from "../../src/media-context";
import { publishVoipToken } from "../../src/pushkit";
import { SessionProvider, useSession } from "../../src/session-context";

const frameNameOf = async (client: ClientLike): Promise<string | null> => {
  const access = await frameAccess(client);
  const frameUserId = access.link?.frameUserId ?? access.frameUserIds[0];
  if (!frameUserId) return null;
  const name = await profileName(client, frameUserId);
  return name.length > 0 ? name : null;
};

function VoipTokenOnFrameRoom() {
  const { client, identity } = useSession();
  const { roomId, roomJoined } = useFrame();
  const publish = useCallback(() => {
    if (!roomId || !roomJoined || !identity.deviceId) return;
    void publishVoipToken(client, identity.deviceId, roomId).catch((error) =>
      console.error("voip token publish failed", error),
    );
  }, [client, identity.deviceId, roomId, roomJoined]);
  useEffect(publish, [publish]);
  useForeground(publish);
  return null;
}

function SessionScope({ children }: { children: ReactNode }) {
  const { client } = useSession();
  return (
    <FrameProvider client={client}>
      <VoipTokenOnFrameRoom />
      <MediaProvider resolve={(ref, edge) => photoUri(client, ref, edge)}>{children}</MediaProvider>
    </FrameProvider>
  );
}

const HEADERLESS = { headerShown: false } as const;

export default function AppLayout() {
  const headerOptions = useHeaderOptions();
  return (
    <SessionProvider frameName={frameNameOf}>
      <SessionScope>
        <Stack screenOptions={headerOptions}>
          <Stack.Screen name="index" />
          <Stack.Screen name="new" options={sheetPresentation} />
          <Stack.Screen name="pair" options={modalPresentation} />
          <Stack.Screen name="frame" />
          <Stack.Screen name="chat/[roomId]" />
          <Stack.Screen
            name="call/[roomId]"
            options={{ ...HEADERLESS, presentation: "fullScreenModal", animation: "fade" }}
          />
        </Stack>
      </SessionScope>
    </SessionProvider>
  );
}
