import { describe, expect, it } from 'vitest';
import tauriConfig from '../src-tauri/tauri.conf.json';
import tauriWindowsConfig from '../src-tauri/tauri.windows.conf.json';
import packageMetadata from '../package.json';
import { resolvePetWindowLayout } from './pet-app/layout';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface TauriWindowConfig {
  width: number;
  height: number;
  decorations: boolean;
  transparent: boolean;
  alwaysOnTop: boolean;
  acceptFirstMouse: boolean;
  /** 关闭 Tauri 原生 drag-drop handler，页内 HTML5 拖放（模型池排序）才能收到 drop。 */
  dragDropEnabled: boolean;
  resizable: boolean;
  shadow: boolean;
  visible: boolean;
  skipTaskbar: boolean;
  /** 由壳层在 setup 里建立：隔离实例的 WebView 数据按 identifier 分库（ZP-2026-0181）。 */
  create: boolean;
}

interface TauriBundleConfig {
  active: boolean;
  targets: string[];
}

interface TauriSecurityConfig {
  csp: { 'img-src': string };
  assetProtocol: {
    enable: boolean;
    scope: { allow: string[] };
  };
}

describe('tauri window config', () => {
  it('uses a frameless transparent always-on-top shell for the desktop pet', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
      bundle: TauriBundleConfig;
    };

    expect(config.app.windows).toHaveLength(1);
    expect(config.app.windows[0]).toMatchObject({
      width: 360,
      height: 480,
      decorations: false,
      transparent: true,
      alwaysOnTop: true,
      acceptFirstMouse: true,
      dragDropEnabled: false,
      resizable: true,
      shadow: false,
      visible: false,
      skipTaskbar: true,
      create: false,
    });

    expect(config.bundle.active).toBe(true);
    expect(config.bundle.targets).toEqual(['app', 'dmg', 'nsis']);
  });

  it('keeps every webview free of the native drag-drop handler so in-page HTML5 drag and drop works', () => {
    // Tauri 默认的 drag-drop handler 接管 WebView 的整段拖放会话（回调无条件返回 true），
    // 页内拖放只剩 dragstart 而收不到 drop；模型池排序依赖 HTML5 拖放，宿主与前端都不消费
    // tauri://drag-* 事件。主窗口走配置，托盘 / 命令建的工具窗口走 Rust builder，页面自建的
    // 工具窗口走 `new WebviewWindow` 选项；同一个控制台 / 聊天窗口可能由任一路径创建，必须同时关闭。
    const windowingSource = readFileSync(resolve('src-tauri/src/platform/windowing.rs'), 'utf8');
    const buildToolWindow = windowingSource.slice(
      windowingSource.indexOf('fn build_tool_window<'),
      windowingSource.indexOf('pub(crate) fn create_deferred_windows<'),
    );

    expect(buildToolWindow).toContain('.disable_drag_drop_handler()');
    expect(windowingSource.match(/WebviewWindowBuilder::new\(/g)).toHaveLength(1);

    const pageBuiltWindows = readdirSync(resolve('src/shell'))
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .map((file) => ({ file, source: readFileSync(resolve('src/shell', file), 'utf8') }))
      .filter(({ source }) => source.includes('new WebviewWindow('));
    expect(pageBuiltWindows.map(({ file }) => file)).toEqual(
      expect.arrayContaining(['pet-console-window.ts', 'pet-chat-window.ts']),
    );
    for (const { file, source } of pageBuiltWindows) {
      expect(source, `${file} 必须关闭原生 drag-drop handler`).toContain('...HTML5_DRAG_DROP_WEBVIEW_OPTIONS');
    }
    expect(readFileSync(resolve('src/shell/window-chrome-policy.ts'), 'utf8')).toMatch(
      /export const HTML5_DRAG_DROP_WEBVIEW_OPTIONS = \{ dragDropEnabled: false \} as const;/,
    );

    expect(readFileSync(resolve('src/main.ts'), 'utf8')).toContain('installExternalFileDropGuard()');
  });

  it('keeps the hidden startup size distinct from the effective runtime layout', () => {
    const config = tauriConfig as {
      app: { windows: TauriWindowConfig[] };
    };
    const hiddenStartupSize = {
      width: config.app.windows[0].width,
      height: config.app.windows[0].height,
    };
    const effectiveRuntimeSize = resolvePetWindowLayout(1, false);

    expect(hiddenStartupSize).toEqual({ width: 360, height: 480 });
    expect(effectiveRuntimeSize).toEqual({ width: 392, height: 512 });
    expect(hiddenStartupSize).not.toEqual(effectiveRuntimeSize);
  });
});

describe('tauri updater config', () => {
  it('ships signed macOS/Windows updater artifacts and one stable HTTPS feed', () => {
    const config = tauriConfig as {
      bundle: { createUpdaterArtifacts?: boolean; targets: string[]; macOS?: { signingIdentity?: string } };
      plugins?: { updater?: { pubkey?: string; endpoints?: string[]; windows?: { installMode?: string } } };
    };

    expect(config.bundle.createUpdaterArtifacts).toBe(true);
    expect(config.bundle.targets).toEqual(['app', 'dmg', 'nsis']);
    expect(config.bundle.macOS?.signingIdentity).toBe('-');
    expect(config.plugins?.updater?.pubkey).toMatch(/^dW50cnVzdGVkIGNvbW1lbnQ6/);
    expect(config.plugins?.updater?.endpoints).toEqual([
      'https://qzq.zone/z-pet-updates/stable/latest.json',
    ]);
    expect(config.plugins?.updater?.endpoints?.every((endpoint) => endpoint.startsWith('https://'))).toBe(true);
    expect(config.plugins?.updater?.windows?.installMode).toBe('passive');
  });

  it('keeps the shipped first release independent of GitHub', () => {
    const config = tauriConfig as { plugins?: { updater?: { endpoints?: string[] } } };
    const endpoints = config.plugins?.updater?.endpoints ?? [];
    expect(endpoints.length).toBeGreaterThan(0);
    expect(endpoints.some((endpoint) => /github\.com|githubusercontent\.com/.test(endpoint))).toBe(false);
    expect(endpoints).toContain('https://qzq.zone/z-pet-updates/stable/latest.json');
  });
});

describe('tauri Windows installer config', () => {
  it('uses the maintained NSIS template for in-place manual upgrades', () => {
    const config = tauriConfig as {
      bundle: { windows?: { nsis?: { template?: string } } };
    };
    const templatePath = config.bundle.windows?.nsis?.template;
    const templateSource = readFileSync(resolve('src-tauri', templatePath ?? ''), 'utf8');

    expect(templatePath).toBe('windows/installer.nsi');
    expect(existsSync(resolve('src-tauri', templatePath ?? ''))).toBe(true);
    expect(templateSource).toMatch(
      /\$\{If\} \$PassiveMode = 0\s+\$\{AndIf\} \$WixMode = 0\s+\$\{AndIf\} \$R0 >= 0\s+Abort/,
    );
    expect(templateSource).toContain('${ElseIf} $R0 = -1');
    expect(templateSource).toContain('$(newerVersionInstalled)');
  });

  it('ships the Microsoft VC++ terms and gates first consent before a silent install', () => {
    const licenseFile = tauriWindowsConfig.bundle.licenseFile;
    expect(licenseFile).toBe('windows/dependency-notices/Microsoft-VC-Runtime-Terms.txt');
    const terms = readFileSync(resolve('src-tauri', licenseFile), 'utf8');
    expect(terms).toContain('Cpp_2015-2022_CHS.2052');
    expect(terms).toContain('Cpp_2015-2022_ENU.1033');

    const template = readFileSync(resolve('src-tauri/windows/installer.nsi'), 'utf8');
    const gate = template.indexOf('SetErrorLevel 2');
    expect(gate).toBeGreaterThan(template.indexOf('Function .onInit'));
    expect(gate).toBeLessThan(template.indexOf('Section EarlyChecks'));
    expect(template).toMatch(/MUI_PAGE_CUSTOMFUNCTION_PRE ShowVCRuntimeTerms\s+!define MUI_PAGE_CUSTOMFUNCTION_LEAVE AcceptVCRuntimeTerms\s+!insertmacro MUI_PAGE_LICENSE/);
    expect(template).toMatch(/Function ShowVCRuntimeTerms\s+ReadRegStr.+VC_RUNTIME_TERMS_VALUE/);
  });

  it('keeps the welcome / finish sidebar bitmap in proportion under every wizard font', () => {
    const templateSource = readFileSync(resolve('src-tauri/windows/installer.nsi'), 'utf8');

    // 位图控件按对话框单位定尺寸，像素形状随向导字体变化；默认 FitControl 把图硬拉进控件，
    // 中文字体下小Z 会被纵向压矮。STRETCH 必须排在欢迎 / 完成页宏之前才生效。
    const stretch = templateSource.indexOf('!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight');
    expect(stretch).toBeGreaterThan(templateSource.indexOf('!define MUI_WELCOMEFINISHPAGE_BITMAP'));
    expect(stretch).toBeLessThan(templateSource.indexOf('!insertmacro MUI_PAGE_WELCOME'));
    expect(stretch).toBeLessThan(templateSource.indexOf('!insertmacro MUI_PAGE_FINISH'));
  });

  it('defines every custom wizard string for each installer language', () => {
    const languages = tauriWindowsConfig.bundle.windows.nsis.languages;
    const templateSource = readFileSync(resolve('src-tauri/windows/installer.nsi'), 'utf8');

    // 欢迎页标题是小Z口吻的入口；页面 define 只能写在 MUI_PAGE_* 宏之前才生效。
    expect(templateSource.indexOf('!define MUI_WELCOMEPAGE_TITLE "$(zpetWelcomeTitle)"'))
      .toBeLessThan(templateSource.indexOf('!insertmacro MUI_PAGE_WELCOME'));

    const referenced = new Set(Array.from(templateSource.matchAll(/\$\(((?:zpet|vcRuntime)\w+)\)/g), (match) => match[1]));
    const definedLanguages = new Map<string, Set<string>>();
    for (const match of templateSource.matchAll(/^LangString ((?:zpet|vcRuntime)\w+) \$\{LANG_(\w+)\} "/gm)) {
      const languageSet = definedLanguages.get(match[1]) ?? new Set<string>();
      languageSet.add(match[2]);
      definedLanguages.set(match[1], languageSet);
    }

    // NSIS 对某语言缺一条 LangString 只告警并渲染成空白，所以按安装语言逐条核对。
    for (const name of referenced) {
      for (const language of languages) {
        expect(definedLanguages.get(name), `${name} missing for installer language ${language}`)
          .toContain(language.toUpperCase());
      }
    }
    // 没有任何页面引用的文案是死字符串。
    expect([...definedLanguages.keys()].filter((name) => !referenced.has(name))).toEqual([]);
    // ${LANG_*} 常量在 !insertmacro MUI_LANGUAGE 之后才存在，文案块必须排在其后。
    expect(templateSource.search(/^LangString zpet/m))
      .toBeGreaterThan(templateSource.indexOf('!insertmacro MUI_LANGUAGE'));
  });
});

describe('Pi runtime resource config', () => {
  it('builds and maps the complete worker, skills and authoring directory into app resources', () => {
    expect(packageMetadata.scripts['build:pi']).toBe('node ops/pi/build-runtime.mjs');
    expect(packageMetadata.scripts.build).toContain('npm run build:pi');
    // The managed Python runtime is prepared by an explicit build step and is
    // never committed; the tracked README keeps the resource mapping valid.
    expect(packageMetadata.scripts['build:python']).toBe('node ops/authoring/prepare-python-runtime.mjs');
    expect(packageMetadata.scripts.build).toContain('npm run build:authoring');
    expect(packageMetadata.scripts['build:authoring']).toBe('node ops/build-authoring-components.mjs');
    expect(tauriConfig.build.beforeDevCommand).toBe('npm run dev');
    expect(tauriConfig.build.beforeBuildCommand).toBe('npm run build');
    expect(tauriConfig.bundle.resources).toEqual({
      'resources/pi/': 'pi/',
      'resources/skills/': 'skills/',
      'resources/authoring/': 'authoring/',
      '../NOTICE.md': 'licenses/NOTICE.txt',
      '../LICENSE': 'licenses/z-pet-MIT.txt',
      '../src/assets/LICENSE.md': 'licenses/assets-CC-BY-NC-SA-4.0.txt',
      '../ops/authoring/vendor/zpet-tool-v2/LICENSE': 'licenses/zpet-tool-v2-MIT.txt',
      'resources/dependency-notices/': 'licenses/dependencies/',
      'windows/tauri-installer-MIT.txt': 'licenses/tauri-installer-MIT.txt',
    });
    expect(existsSync(resolve('src-tauri/resources/authoring/README.md'))).toBe(true);
  });

  it('ships the project, artwork and Windows installer license sources referenced by the bundle', () => {
    const notice = readFileSync(resolve('NOTICE.md'), 'utf8');
    const projectLicense = readFileSync(resolve('LICENSE'), 'utf8');
    const assetLicense = readFileSync(resolve('src/assets/LICENSE.md'), 'utf8');
    const authoringLicense = readFileSync(resolve('ops/authoring/vendor/zpet-tool-v2/LICENSE'), 'utf8');

    expect(notice).toContain('licenses/z-pet-MIT.txt');
    expect(notice).toContain('licenses/assets-CC-BY-NC-SA-4.0.txt');
    expect(notice).toContain('licenses/zpet-tool-v2-MIT.txt');
    expect(notice).toContain('Windbell story artwork');
    expect(notice).toContain('pi/THIRD-PARTY-NOTICES.txt');
    expect(notice).toContain('licenses/windows-installer/THIRD-PARTY-NOTICES.txt');
    expect(tauriWindowsConfig.bundle.resources).toMatchObject({
      'windows/dependency-notices/': 'licenses/windows-installer/',
    });
    const installerNoticeDir = resolve('src-tauri/windows/dependency-notices');
    const installerNotice = readFileSync(resolve(installerNoticeDir, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
    for (const filename of [
      'NSIS-3.11-COPYING.txt',
      'NSIS-3.11-Modern-UI-2-LICENSE.txt',
      'NSIS-3.11-NSISdl-LICENSE.txt',
      'nsis-tauri-utils-0.5.3-LICENSE-MIT.txt',
      'nsis-tauri-utils-0.5.3-LICENSE-APACHE-2.0.txt',
      'nsis-tauri-utils-0.5.3-RUST-PROVENANCE.txt',
      'nsis-tauri-utils-0.5.3-RUST-LICENSES.txt',
    ]) {
      expect(installerNotice).toContain(filename);
      expect(existsSync(resolve(installerNoticeDir, filename)), filename).toBe(true);
    }
    expect(projectLicense).toContain('MIT License');
    expect(projectLicense).toContain('Copyright (c) 2026 qzq');
    expect(assetLicense).toContain('CC BY-NC-SA 4.0');
    expect(assetLicense).toContain('qzq / z-pet');
    expect(authoringLicense).toContain('MIT License');
  });

  it('ships the Rust and native notices named in the project notice', () => {
    const notice = readFileSync(resolve('NOTICE.md'), 'utf8');
    for (const filename of ['RUST-THIRD-PARTY-NOTICES.txt', 'NATIVE-NOTICES.txt', 'NATIVE-BINARY-NOTICES.txt']) {
      expect(notice).toContain(`licenses/dependencies/${filename}`);
      expect(existsSync(resolve('src-tauri/resources/dependency-notices', filename)), filename).toBe(true);
    }
  });

});

describe('tauri dev watcher', () => {
  // Tauri CLI（2.10.1，`crates/tauri-cli/src/interface/rust.rs`）的 dev watcher 不读 .gitignore：
  // 它只收集 src-tauri 内的 .taurignore，再并入内置的 node_modules/ target/ gen/ Cargo.lock。
  // 构建期生成物（Pi 运行时、随包 Node、authoring 组件、JS 许可清单）都在 src-tauri/ 下且只被
  // 根 .gitignore 忽略，于是同一 checkout 里并发的 `npm run build` 或第二个 dev 启动器重写它们时，
  // watcher 把每个路径都当成源码变更，逐轮 kill 并重启桌宠（2027-01-01 一次构建触发了 6 轮）。
  // 这里把两份清单钉在一起：根 .gitignore 新增 /src-tauri/ 生成物时必须同步进 .taurignore。
  it('keeps every gitignored generated output under src-tauri out of the dev watcher', () => {
    const generatedOutputs = readFileSync(resolve('.gitignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('/src-tauri/'))
      .map((line) => line.slice('/src-tauri'.length).replace(/\/+$/, ''));
    const watcherIgnoreLines = readFileSync(resolve('src-tauri/.taurignore'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));

    expect(generatedOutputs.length).toBeGreaterThan(0);
    // 目录模式不写尾斜杠：已删除目录的事件到达时路径已不存在，`path.is_dir()` 为 false，
    // 纯目录模式（如 `foo/`）会漏掉它；`prepare-node-runtime.mjs` 清理 `.node-extract-*` 正是这种事件。
    expect(watcherIgnoreLines.every((line) => !line.endsWith('/'))).toBe(true);
    expect([...watcherIgnoreLines].sort()).toEqual([...generatedOutputs].sort());
  });
});

describe('tauri asset protocol config', () => {
  // ZP-2026-0181：用户素材与聊天附件是用户 profile 里的 canonical user data
  // （`~/.zpet/data/assets`、`~/.zpet/data/conversations/attachments`），不再位于
  // Tauri 的 AppLocalData。静态 scope 必须为空：原生启动时只按当前 profile 的解析
  // 结果登记这两棵子树，隔离 profile 因此无法经 `asset://` 触达日常 profile，
  // 会话库、其 WAL、备份、偏好、凭据与工作区也都不在放行范围内。运行时登记的
  // 目录由 `src-tauri/src/lib.rs` 的
  // `only_user_assets_and_chat_attachments_are_registered_for_the_asset_protocol` 固定。
  it('ships an empty static scope so only the runtime-registered profile directories are readable', () => {
    const config = tauriConfig as {
      app: { security: TauriSecurityConfig };
    };

    expect(config.app.security.assetProtocol).toEqual({
      enable: true,
      scope: { allow: [] },
    });
    expect(config.app.security.csp['img-src']).toContain('asset:');
    expect(config.app.security.csp['img-src']).toContain('http://asset.localhost');
  });
});
