export type Primer = "checking" | "ask" | "settled";

export type LaunchScreen = "security" | "launch" | "primer" | "app";

export const launchScreenOf = ({
  securityOpen,
  primer,
  callAnswered,
}: {
  securityOpen: boolean;
  primer: Primer;
  callAnswered: boolean;
}): LaunchScreen => {
  if (callAnswered) return "app";
  if (securityOpen) return "security";
  if (primer === "checking") return "launch";
  return primer === "ask" ? "primer" : "app";
};
