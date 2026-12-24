import { useEffect, useRef } from "react";
import { AppState } from "react-native";

export const useForeground = (run: () => void): void => {
  const latest = useRef(run);

  useEffect(() => {
    latest.current = run;
  }, [run]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") latest.current();
    });
    return () => subscription.remove();
  }, []);
};
