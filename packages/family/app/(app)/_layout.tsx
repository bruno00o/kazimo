import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { frameAccess, profileName } from "../../src/frame";
import { FrameProvider } from "../../src/frame-context";
import { photoUri } from "../../src/media";
import { MediaProvider } from "../../src/media-context";
import { SessionProvider, useSession } from "../../src/session-context";
import { useTheme } from "../../src/theme";

const frameNameOf = async (client: ClientLike): Promise<string | null> => {
  const access = await frameAccess(client);
  const frameUserId = access.link?.frameUserId ?? access.frameUserIds[0];
  if (!frameUserId) return null;
  const name = await profileName(client, frameUserId);
  return name.length > 0 ? name : null;
};

function SessionScope({ children }: { children: ReactNode }) {
  const { client } = useSession();
  return (
    <FrameProvider client={client}>
      <MediaProvider resolve={(ref, edge) => photoUri(client, ref, edge)}>{children}</MediaProvider>
    </FrameProvider>
  );
}

export default function AppLayout() {
  const { color } = useTheme();
  return (
    <SessionProvider frameName={frameNameOf}>
      <SessionScope>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="new" options={{ presentation: "modal" }} />
          <Stack.Screen name="pair" options={{ presentation: "modal" }} />
          <Stack.Screen name="frame" />
          <Stack.Screen
            name="call/[roomId]"
            options={{ presentation: "fullScreenModal", animation: "fade" }}
          />
        </Stack>
      </SessionScope>
    </SessionProvider>
  );
}
