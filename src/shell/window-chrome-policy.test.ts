// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { resolveNativeToolWindowChrome, resolveWindowChromeOs } from "./window-chrome-policy";

describe("window chrome policy", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app" data-os="other"></div>';
  });

  it("uses macOS overlay chrome only for macOS", () => {
    document.querySelector<HTMLElement>("#app")?.setAttribute("data-os", "mac");

    expect(resolveWindowChromeOs()).toBe("mac");
    expect(resolveNativeToolWindowChrome()).toMatchObject({
      titleBarStyle: "overlay",
      hiddenTitle: true,
      trafficLightPosition: { x: 16, y: 18 },
    });
  });

  it.each(["windows", "other"] as const)("keeps %s windows on native chrome", (os) => {
    document.querySelector<HTMLElement>("#app")?.setAttribute("data-os", os);

    expect(resolveWindowChromeOs()).toBe(os);
    expect(resolveNativeToolWindowChrome()).toEqual({});
  });
});
