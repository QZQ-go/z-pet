// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS, resolveNativeToolWindowChrome, resolveWindowChromeOs } from "./window-chrome-policy";

describe("window chrome policy", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app" data-os="other"></div>';
  });

  it("opts page-built windows out of the native drag-drop handler so HTML5 drag and drop works", () => {
    expect(HTML5_DRAG_DROP_WEBVIEW_OPTIONS).toEqual({ dragDropEnabled: false });
  });

  it("uses macOS overlay chrome only for macOS", () => {
    document.querySelector<HTMLElement>("#app")?.setAttribute("data-os", "mac");

    expect(resolveWindowChromeOs()).toBe("mac");
    expect(resolveNativeToolWindowChrome()).toMatchObject({
      decorations: true,
      titleBarStyle: "overlay",
      hiddenTitle: true,
      trafficLightPosition: { x: 16, y: 18 },
    });
  });

  it("uses a shadowed custom frame on Windows", () => {
    document.querySelector<HTMLElement>("#app")?.setAttribute("data-os", "windows");

    expect(resolveWindowChromeOs()).toBe("windows");
    expect(resolveNativeToolWindowChrome()).toEqual({ decorations: false, shadow: true });
    expect(resolveNativeToolWindowChrome({ macTitleBar: 'native' })).toEqual({ decorations: false, shadow: true });
  });

  it("keeps native decorations on other platforms", () => {
    expect(resolveWindowChromeOs()).toBe("other");
    expect(resolveNativeToolWindowChrome()).toEqual({ decorations: true });
  });

  it("lets gallery previews retain native macOS chrome", () => {
    document.querySelector<HTMLElement>("#app")?.setAttribute("data-os", "mac");
    expect(resolveNativeToolWindowChrome({ macTitleBar: 'native' })).toEqual({ decorations: true });
  });
});
