import { beforeEach, expect, it, vi } from "vitest";
import { trackPetInteractionOccupancy } from "./pet-interaction";

const { listen, windows } = vi.hoisted(() => ({ listen: vi.fn(), windows: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/window", () => ({ getAllWindows: windows }));
vi.mock("./runtime-environment", () => ({ isTauriRuntime: () => true }));

beforeEach(() => {
  listen.mockReset();
  windows.mockReset();
});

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

it("rechecks on a preset result without waiting for a native hide notification", async () => {
  const change = vi.fn();
  const checked = vi.fn();
  let notify!: () => Promise<boolean>;
  listen.mockImplementation(async (_event, handler) => { notify = handler; return vi.fn(); });
  const quick = vi.fn().mockResolvedValue(true);
  windows.mockResolvedValue([{ label: "pet-quick-input", isVisible: quick }]);
  const stop = trackPetInteractionOccupancy(change, checked);
  try {
    await vi.waitFor(() => expect(checked).toHaveBeenCalledWith(false, true));
    expect(listen).toHaveBeenCalledWith("z-pet://interaction/interrupt", notify, { target: "main" });
    checked.mockClear();
    change.mockClear();

    let finishOpening!: (visible: boolean) => void;
    quick.mockImplementationOnce(() => new Promise<boolean>(resolve => { finishOpening = resolve; }));
    const opening = notify();
    await vi.waitFor(() => expect(quick).toHaveBeenCalledTimes(2));
    quick.mockResolvedValue(false);
    const afterResult = stop.refresh();
    expect(change.mock.calls).toEqual([[true], [true]]);
    expect(checked).not.toHaveBeenCalled();
    expect(await afterResult).toBe(true);
    expect(change).toHaveBeenLastCalledWith(false);
    finishOpening(true);
    await opening;
    expect(checked).toHaveBeenCalledExactlyOnceWith(false, false);
    expect(change).toHaveBeenLastCalledWith(false);
  } finally {
    stop();
  }
});

it("does not release a pending result when chat takes over or the pet unmounts mid-check", async () => {
  const checked = vi.fn();
  const change = vi.fn();
  let notify!: () => Promise<boolean>;
  listen.mockImplementation(async (_event, handler) => { notify = handler; return vi.fn(); });
  windows.mockResolvedValue([]);
  const stop = trackPetInteractionOccupancy(change, checked);
  await vi.waitFor(() => expect(checked).toHaveBeenCalledWith(false, false));
  checked.mockClear();
  change.mockClear();

  let finishRead!: (list: unknown[]) => void;
  windows.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
  const afterResult = stop.refresh();
  await vi.waitFor(() => expect(finishRead).toBeDefined());
  windows.mockResolvedValue([{ label: "pet-chat", isVisible: async () => true }]);
  await notify();
  finishRead([]);
  expect(await afterResult).toBe(false);
  expect(checked).toHaveBeenCalledExactlyOnceWith(true, false);

  windows.mockResolvedValue([]);
  const pending = stop.refresh();
  stop();
  expect(await pending).toBe(false);
  expect(await stop.refresh()).toBe(false);
  expect(checked).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalledWith(false);
});

it("does not supersede an explicit launch check when the listener finishes subscribing", async () => {
  const checked = vi.fn();
  let ready!: () => void;
  listen.mockReturnValue(new Promise(resolve => { ready = () => resolve(vi.fn()); }));
  windows.mockResolvedValue([]);
  const stop = trackPetInteractionOccupancy(vi.fn(), checked);
  const launch = stop.refresh();
  ready();
  expect(await launch).toBe(true);
  expect(windows).toHaveBeenCalledOnce();
  expect(checked).toHaveBeenCalledExactlyOnceWith(false, false);
  stop();
});

it("keeps an unknown input occupied until a successful recheck", async () => {
  const checked = vi.fn();
  listen.mockResolvedValue(vi.fn());
  windows.mockRejectedValueOnce(new Error("windows unavailable"));
  const stop = trackPetInteractionOccupancy(vi.fn(), checked);
  try {
    await vi.waitFor(() => expect(checked).toHaveBeenCalledWith(true, true));
    windows.mockResolvedValueOnce([{ label: "pet-quick-input", isVisible: async () => { throw new Error("unavailable"); } }]);
    expect(await stop.refresh()).toBe(false);
    expect(checked).toHaveBeenLastCalledWith(false, true);
    windows.mockResolvedValueOnce([]);
    expect(await stop.refresh()).toBe(true);
    expect(checked).toHaveBeenLastCalledWith(false, false);
  } finally {
    stop();
  }
});
