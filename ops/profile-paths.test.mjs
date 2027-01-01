import { isAbsolute, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_IDENTIFIER,
  applicationSupportDataDir,
  dedicatedWorkspacePath,
  resolveInstanceProfileHome,
  resolveProfilePaths,
} from "./profile-paths.mjs";

// ZP-2026-0181：Node / ops 侧的路径合同必须与 src-tauri/src/profile.rs 一致。
// 夹具一律用不存在的路径，避免大小写不敏感或带符号链接的宿主解析到真实位置。
const user = { HOME: "/nonexistent/users/example", USERPROFILE: undefined };
const windowsUser = { HOME: undefined, USERPROFILE: "C:\\nonexistent\\example", APPDATA: "C:\\nonexistent\\example\\AppData\\Roaming" };
const userProfilePath = (...segments) => join(user.HOME, ...segments);

function isWithinDirectory(root, candidate) {
  const relativePath = relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

describe("profile layout", () => {
  it("places canonical user data and workspaces under the user profile", () => {
    const paths = resolveProfilePaths(user);
    expect(paths.home).toBe(userProfilePath(".zpet"));
    expect(paths).toMatchObject({
      dataRoot: userProfilePath(".zpet", "data"),
      settingsStorePath: userProfilePath(".zpet", "data", "settings", "ai-settings.json"),
      preferencesPath: userProfilePath(".zpet", "data", "suite-library", "preferences.json"),
      chatDatabasePath: userProfilePath(".zpet", "data", "conversations", "chat.sqlite"),
      assetsRoot: userProfilePath(".zpet", "data", "assets"),
      skillsRoot: userProfilePath(".zpet", "data", "skills"),
      sharedWorkspace: userProfilePath(".zpet", "workspace"),
      credentialsFile: userProfilePath(".zpet", "credentials.json"),
    });
  });

  it("keeps workspaces out of canonical data and vice versa", () => {
    const paths = resolveProfilePaths(user);
    expect(isWithinDirectory(paths.dataRoot, paths.sharedWorkspace)).toBe(false);
    expect(isWithinDirectory(paths.sharedWorkspace, paths.dataRoot)).toBe(false);
  });

  it("honours explicit profile and credential overrides independently", () => {
    const paths = resolveProfilePaths({
      ...user,
      ZPET_PROFILE_HOME: "/nonexistent/relocated",
      ZPET_CREDENTIALS_FILE: "/nonexistent/secrets/credentials.json",
    });
    expect(paths.home).toBe("/nonexistent/relocated");
    expect(paths.credentialsFile).toBe("/nonexistent/secrets/credentials.json");
    expect(() => resolveProfilePaths({ ...user, ZPET_PROFILE_HOME: "relative/profile" })).toThrow(/absolute/);
    expect(resolveProfilePaths({ ...user, ZPET_PROFILE_HOME: "   " }).home).toBe(userProfilePath(".zpet"));
  });

  it("names dedicated workspaces by the first 12 hex digits of the suite id hash", async () => {
    const { createHash } = await import("node:crypto");
    const suiteId = "suite-550e8400-e29b-41d4-a716-446655440000";
    expect(createHash("sha256").update(suiteId).digest("hex").slice(0, 12)).toBe("01c550b5d112");
    expect(dedicatedWorkspacePath(suiteId, user)).toBe(userProfilePath(".zpet", "workspace-01c550b5d112"));
  });
});

describe("identifier isolation", () => {
  // 期望值同样用宿主 path.join 拼接，避免分隔符差异掩盖真实的布局差异。
  it("shares the user profile only with the daily identifier", () => {
    expect(resolveInstanceProfileHome({ identifier: DEFAULT_IDENTIFIER, env: user })).toBe(userProfilePath(".zpet"));
    expect(
      resolveInstanceProfileHome({ identifier: "com.qzq.zpet.agent.x", env: user, platformName: "darwin" }),
    ).toBe(join(user.HOME, "Library", "Application Support", "com.qzq.zpet.agent.x", "profile"));
    const windowsRoaming = join(windowsUser.APPDATA, "com.qzq.zpet.ci", "profile");
    expect(
      resolveInstanceProfileHome({ identifier: "com.qzq.zpet.ci", env: windowsUser, platformName: "win32" }),
    ).toBe(windowsRoaming);
  });

  it("keeps an isolated profile outside the daily profile", () => {
    const isolated = resolveProfilePaths({
      ...user,
      ZPET_PROFILE_HOME: resolveInstanceProfileHome({ identifier: "com.qzq.zpet.agent.x", env: user, platformName: "darwin" }),
    });
    const daily = resolveProfilePaths(user);
    expect(isWithinDirectory(daily.dataRoot, isolated.dataRoot)).toBe(false);
    expect(isWithinDirectory(isolated.dataRoot, daily.dataRoot)).toBe(false);
  });

  it("derives the application support directory per platform", () => {
    expect(applicationSupportDataDir("com.qzq.zpet.x", user, "darwin")).toBe(join(user.HOME, "Library", "Application Support", "com.qzq.zpet.x"));
    expect(applicationSupportDataDir("com.qzq.zpet.x", windowsUser, "win32")).toBe(join(windowsUser.APPDATA, "com.qzq.zpet.x"));
    expect(applicationSupportDataDir("com.qzq.zpet.x", user, "linux")).toBe(join(user.HOME, ".local", "share", "com.qzq.zpet.x"));
  });

  it("lets an explicit profile home win over identifier isolation", () => {
    expect(
      resolveInstanceProfileHome({
        identifier: "com.qzq.zpet.agent.x",
        env: { ...user, ZPET_PROFILE_HOME: "/nonexistent/explicit" },
        platformName: "darwin",
      }),
    ).toBe("/nonexistent/explicit");
  });
});
