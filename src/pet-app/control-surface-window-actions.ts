import { openPetChatWindow } from "../shell/pet-chat-window";
import {
  isPetConsoleWindowOpen,
  openPetConsoleWindow,
} from "../shell/pet-console-window";

export function createDefaultControlSurfaceWindowActions(): {
  openChatWindow: () => Promise<void>;
  openSettingsWindow: () => Promise<void>;
  isSettingsWindowOpen: () => Promise<boolean>;
} {
  return {
    openChatWindow() {
      return openPetChatWindow();
    },
    openSettingsWindow() {
      return openPetConsoleWindow();
    },
    isSettingsWindowOpen() {
      return isPetConsoleWindowOpen();
    },
  };
}
