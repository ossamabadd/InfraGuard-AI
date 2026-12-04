import { registerRootComponent } from "expo";
import App from "./App";
import { Platform } from "react-native";

registerRootComponent(App);

if (
  Platform.OS === "web" &&
  !__DEV__ &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator
) {
  void navigator.serviceWorker.register("./offline.js").catch(() => {
    // Some browser privacy modes disable service workers. The online preview still works.
  });
}
