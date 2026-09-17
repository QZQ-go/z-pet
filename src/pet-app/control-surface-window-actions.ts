import { openPetStoryWindow } from "../shell/pet-story-window";
import { openPetChatWindow } from "../shell/pet-chat-window";
import {
  isPetConsoleWindowOpen,
  openPetConsoleWindow,
} from "../shell/pet-console-window";

export function createDefaultControlSurfaceWindowActions(): {
  openChatWindow: () => Promise<void>;
  openStoryWindow: () => Promise<void>;
  openSettingsWindow: () => Promise<void>;
  isSettingsWindowOpen: () => Promise<boolean>;
} {
  return {
    openChatWindow() {
      return openPetChatWindow();
    },
    openStoryWindow() {
      return openPetStoryWindow();
    },
    openSettingsWindow() {
      return openPetConsoleWindow();
    },
    isSettingsWindowOpen() {
      return isPetConsoleWindowOpen();
    },
  };
}
