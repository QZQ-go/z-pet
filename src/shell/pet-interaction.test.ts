import { expect, it, vi } from "vitest";
import { trackPetInteractionOccupancy } from "./pet-interaction";

const { listen, windows } = vi.hoisted(() => ({ listen: vi.fn(), windows: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/window", () => ({ getAllWindows: windows }));
vi.mock("./runtime-environment", () => ({ isTauriRuntime: () => true }));

it("keeps input occupied across a retained quick window and ignores an obsolete visibility read", async () => {
  const change = vi.fn();
  const stop = vi.fn();
  let notify!: () => Promise<void>;
  listen.mockImplementation(async (_event, handler) => { notify = handler; return stop; });
  const quick = vi.fn().mockResolvedValue(true);
  const chat = vi.fn().mockResolvedValue(false);
  windows.mockResolvedValue([
    { label: "main", isVisible: async () => true },
    { label: "pet-quick-input", isVisible: quick },
    { label: "pet-chat", isVisible: chat },
  ]);
  const dispose = trackPetInteractionOccupancy(change);
  await vi.waitFor(() => expect(quick).toHaveBeenCalledOnce());
  expect(change).toHaveBeenLastCalledWith(true);
  let release!: () => void;
  quick.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(false); }));
  const hiding = notify();
  await vi.waitFor(() => expect(quick).toHaveBeenCalledTimes(2));
  quick.mockResolvedValue(false);
  chat.mockResolvedValue(true);
  await notify();
  release();
  await hiding;
  expect(change).not.toHaveBeenCalledWith(false);
  chat.mockResolvedValue(false);
  await notify();
  expect(change).toHaveBeenLastCalledWith(false);
  dispose();
  await notify();
  expect(stop).toHaveBeenCalledOnce();
  expect(change).toHaveBeenLastCalledWith(false);
});
