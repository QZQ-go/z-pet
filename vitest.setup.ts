// Node >= 25 在没有提供有效 `--localstorage-file` 时会暴露一个残缺的 `localStorage`
// 全局（没有 getItem/setItem，访问时还会打 warning）。vitest 的 jsdom 环境不会覆盖
// Node 已有的全局键，DOM 测试里 `window.localStorage` 会拿到这个空壳而不是 jsdom
// 的真实 Storage，触发 `storage.getItem is not a function`。这里检测到该情况时
// 装回一份可用的 Storage，恢复 Node < 25 时代的测试语义。
if (typeof window !== "undefined" && typeof window.localStorage?.getItem !== "function") {
  const { JSDOM } = await import("jsdom");
  const storage = new JSDOM("", { url: "http://localhost:3000/" }).window.localStorage;
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    writable: true,
    configurable: true,
  });
}
