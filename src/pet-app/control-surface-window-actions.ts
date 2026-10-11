import { openPetStoryWindow } from "../shell/pet-story-window";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { openPetConsoleWindow } from "../shell/pet-console-window";

export function createDefaultControlSurfaceWindowActions(): {
  openChatWindow: () => Promise<void>;
  openStoryWindow: () => Promise<void>;
  openSettingsWindow: () => Promise<void>;
} {
  return {
    openChatWindow() {
      return openPetChatWindow();
    },
    openStoryWindow() {
      return openPetStoryWindow();
    },
    openSettingsWindow() {
      return openPetConsoleWindow({ section: 'ai', aiSetup: 'first-run' });
    },
  };
}
