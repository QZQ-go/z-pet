import { openPetStoryWindow } from "../shell/pet-story-window";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { openPetQuickInputSurface } from "../shell/pet-quick-input-window";

export function createDefaultControlSurfaceWindowActions(): {
  openChatWindow: () => Promise<void>;
  openQuickInputWindow: () => Promise<void>;
  openStoryWindow: () => Promise<void>;
  openSettingsWindow: () => Promise<void>;
} {
  return {
    openChatWindow() {
      return openPetChatWindow();
    },
    openQuickInputWindow() {
      return openPetQuickInputSurface();
    },
    openStoryWindow() {
      return openPetStoryWindow();
    },
    openSettingsWindow() {
      return openPetConsoleWindow();
    },
  };
}
