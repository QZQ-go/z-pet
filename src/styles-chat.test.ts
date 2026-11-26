import { describe, expect, it } from 'vitest';
import {
	styles,
	chatStyles,
	chatAssistantStyles,
	chatStoryStyles,
	windowChromeStyles,
	petReplyBubbleStyles,
	speechBubbleStyles,
	appShellStyles,
	expectRuleContainsFrom,
	expectRuleContains,
	expectRuleOmits,
	expectRuleOmitsFrom,
	expectNoRule,
	expectNoRuleIn,
} from './styles-contract-test-helper';

describe('chat styles contract', () => {
	it('styles the chat window as a quiet companion surface', () => {
    expectRuleContains('.pet-chat-shell', [
      /--pet-chat-sidebar-open-width:\s*var\(--pet-ui-shell-chat-sidebar-open-width\);/,
      /--pet-chat-rail-stage-width:\s*var\(--pet-chat-sidebar-open-width\);/,
      /--pet-chat-rail-stage-nudge-x:\s*0px;/,
      /--pet-chat-rail-stage-nudge-y:\s*0px;/,
      /--pet-chat-sidebar-width:\s*var\(--pet-chat-sidebar-user-width,\s*var\(--pet-chat-sidebar-open-width\)\);/,
      /--pet-chat-sidebar-resizer-width:\s*10px;/,
      /--pet-chat-companion-stage-width:\s*clamp\(260px,\s*24vw,\s*340px\);/,
      /--pet-chat-sidebar-motion:\s*var\(--pet-ui-motion-sidebar\);/,
      /--pet-chat-titlebar-safe-top:\s*var\(--pet-ui-shell-titlebar-safe-top\);/,
      /--pet-chat-titlebar-toolbar-left:\s*84px;/,
      /--pet-chat-titlebar-toolbar-right:\s*14px;/,
      /--pet-chat-titlebar-control-size:\s*24px;/,
      /--pet-chat-titlebar-icon-size:\s*18px;/,
      /--pet-chat-titlebar-control-center-y:\s*16px;/,
      /width:\s*100%;/,
      /height:\s*100%;/,
      /grid-template-columns:\s*auto\s+var\(--pet-chat-sidebar-resizer-width\)\s+minmax\(0,\s*1fr\)\s+var\(--pet-chat-companion-stage-width\);/,
      /min-height:\s*100%;/,
      /padding:\s*0;/,
      /gap:\s*0;/,
      /overflow:\s*hidden;/,
      /background:\s*var\(--pet-ui-bg\);/,
      /color:\s*var\(--pet-ui-text\);/,
      /transition:\s*grid-template-columns\s+var\(--pet-chat-sidebar-motion\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"]', [
      /--pet-chat-sidebar-width:\s*var\(--pet-ui-shell-chat-sidebar-collapsed-width\);/,
      /--pet-chat-sidebar-resizer-width:\s*0px;/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"]', [
      /--pet-chat-companion-stage-width:\s*0px;/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-companion-stage', [
      /border-left-color:\s*transparent;/,
      /background:\s*transparent;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
      /transform:\s*translateX\(18px\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-companion-stage__runtime', [
      /opacity:\s*0;/,
      /transform:\s*translateX\(24px\)\s+scale\(0\.98\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-companion-stage__floor', [
      /opacity:\s*0;/,
      /transform:\s*translateX\(calc\(-50%\s+\+\s24px\)\)\s+scaleX\(0\.72\);/,
    ]);
    expectRuleOmits('.pet-chat-shell', [
      /background-image:\s*radial-gradient/,
      /--pet-console-(?:bg|sidebar-bg|surface|border|text|accent|hover|shadow|font-)/,
    ]);
    expectRuleContains('.pet-chat-history', [
      /position:\s*relative;/,
      /width:\s*var\(--pet-chat-sidebar-width\);/,
      /border-right:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /border-radius:\s*0;/,
      /background:\s*var\(--pet-ui-sidebar-bg\);/,
      /box-shadow:\s*none;/,
      /backdrop-filter:\s*none;/,
      /transition:\s*width\s+var\(--pet-chat-sidebar-motion\),\s*border-color\s+var\(--pet-chat-sidebar-motion\),\s*background-color\s+var\(--pet-chat-sidebar-motion\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history', [
      /border-right-width:\s*0;/,
      /border-right-color:\s*transparent;/,
      /background:\s*transparent;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-sidebar-resizer', [
      /position:\s*relative;/,
      /z-index:\s*5;/,
      /display:\s*grid;/,
      /width:\s*var\(--pet-chat-sidebar-resizer-width\);/,
      /height:\s*100%;/,
      /cursor:\s*col-resize;/,
      /touch-action:\s*none;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContains('.pet-chat-sidebar-resizer__line', [
      /width:\s*1px;/,
      /min-height:\s*100%;/,
      /border-radius:\s*999px;/,
      /background:\s*transparent;/,
    ]);
    expectRuleContains('.pet-chat-titlebar-toolbar', [
      /position:\s*absolute;/,
      /top:\s*calc\(var\(--pet-chat-titlebar-control-center-y\)\s*-\s*var\(--pet-chat-titlebar-control-size\)\s*\/\s*2\);/,
      /left:\s*var\(--pet-chat-titlebar-toolbar-left\);/,
      /z-index:\s*6;/,
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /height:\s*var\(--pet-chat-titlebar-control-size\);/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContains('.pet-chat-titlebar-toolbar--presence', [
      /right:\s*var\(--pet-chat-titlebar-toolbar-right\);/,
      /left:\s*auto;/,
    ]);
    expectRuleContains('.pet-chat-titlebar-toolbar__button', [
      /--pet-ui-icon-button-size:\s*var\(--pet-chat-titlebar-control-size\);/,
      /--pet-ui-icon-button-radius:\s*6px;/,
    ]);
    expectRuleOmits('.pet-chat-titlebar-toolbar__button', [
      /--pet-ui-icon-button-color:/,
      /--pet-ui-icon-button-hover-bg:/,
      /--pet-ui-icon-button-hover-color:/,
    ]);
    expectRuleContains('.pet-chat-titlebar-toolbar__button svg', [
      /display:\s*block;/,
      /width:\s*var\(--pet-chat-titlebar-icon-size\);/,
      /height:\s*var\(--pet-chat-titlebar-icon-size\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-titlebar-toolbar__toggle', [
      /transform:\s*rotate\(180deg\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-titlebar-toolbar__presence-toggle', [
      /transform:\s*rotate\(180deg\);/,
    ]);
    expectRuleContains('.pet-chat-workspace', [
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
      /gap:\s*12px;/,
      /padding:\s*28px\s+32px\s+20px;/,
      /background:\s*var\(--pet-ui-bg\);/,
    ]);
    expectRuleContains('.pet-chat-messages', [
      /overflow:\s*auto;/,
      /scrollbar-width:\s*none;/,
      /user-select:\s*text;/,
      /-webkit-user-select:\s*text;/,
    ]);
    expectRuleContains('.pet-chat-messages::-webkit-scrollbar', [
      /width:\s*0;/,
      /height:\s*0;/,
    ]);
    expectRuleOmits('.pet-chat-messages', [
      /scrollbar-gutter:\s*stable;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage', [
      /box-sizing:\s*border-box;/,
      /display:\s*grid;/,
      /grid-template-rows:\s*minmax\(0,\s*1fr\);/,
      /align-items:\s*end;/,
      /justify-items:\s*center;/,
      /border-left:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /overflow:\s*hidden;/,
      /opacity:\s*1;/,
      /transform:\s*translateX\(0\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__runtime', [
      /display:\s*grid;/,
      /align-items:\s*end;/,
      /justify-items:\s*center;/,
      /transition:\s*opacity\s+var\(--pet-chat-sidebar-motion\),\s*transform\s+var\(--pet-chat-sidebar-motion\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__floor', [
      /position:\s*absolute;/,
      /border-radius:\s*999px;/,
      /pointer-events:\s*none;/,
    ]);
    expectNoRule('.pet-chat-companion-stage__menu-wrap');
    expectNoRule('.pet-chat-companion-stage__menu');
    expectNoRule('.pet-chat-companion-stage__bubble');
    expectRuleContains('.pet-chat-companion-stage__menu-trigger', [
      /position:\s*absolute;/,
      /top:\s*calc\(var\(--pet-chat-titlebar-safe-top\)\s*\+\s*4px\);/,
      /right:\s*12px;/,
      /z-index:\s*3;/,
      /--pet-ui-menu-trigger-size:\s*28px;/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage__menu-trigger', [
      /top:\s*8px;/,
      /right:\s*10px;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage .pet-stage--embedded', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /min-width:\s*0;/,
      /min-height:\s*380px;/,
      /align-items:\s*end;/,
      /overflow:\s*hidden;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage .pet-subject-frame', [
      /width:\s*min\(100%,\s*var\(--pet-subject-frame-width\)\);/,
      /height:\s*min\(100%,\s*var\(--pet-subject-frame-height\)\);/,
      /min-width:\s*0;/,
      /max-width:\s*100%;/,
    ]);
    expectRuleContains('.pet-chat-companion-menu', [
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*168px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*202px\)\);/,
      /z-index:\s*48;/,
    ]);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s*{[\s\S]*?min-height:\s*200px;[\s\S]*?border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s+\.pet-subject-frame\s*{[\s\S]*?transform:\s*scale\(0\.54\);[\s\S]*?transform-origin:\s*bottom\s+right;/);
    expectNoRule('.pet-chat-runtime-status');
    expectNoRule('.pet-chat-runtime-status__detail');
    expectNoRule('.pet-chat-sidebar__top');
    expectNoRule('.pet-chat-sidebar__brand');
    expectNoRule('.pet-chat-sidebar__logo');
    expectNoRule('.pet-chat-sidebar__brand-copy');
    expectRuleContains('.pet-chat-sidebar__actions', [
      /display:\s*grid;/,
      /padding:\s*calc\(var\(--pet-chat-titlebar-safe-top\)\s+-\s+4px\)\s+8px\s+12px;/,
      /border-top:\s*0;/,
      /border-bottom:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-history__section', [
      /position:\s*relative;/,
      /display:\s*flex;/,
      /flex:\s*1\s+1\s+auto;/,
      /flex-direction:\s*column;/,
      /gap:\s*8px;/,
      /min-height:\s*0;/,
      /padding:\s*10px\s+10px\s+12px;/,
      /transform:\s*translateY\(0\);/,
      /transition:\s*opacity\s+180ms\s+ease,\s*transform\s+220ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\);/,
    ]);
    expectRuleOmits('.pet-chat-history__section', [
      /visibility\s+\d+ms/,
    ]);
    expectRuleContains('.pet-chat-history__header', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /min-height:\s*16px;/,
      /padding:\s*0\s+8px;/,
    ]);
    expectNoRule('.pet-chat-history__eyebrow');
    expectRuleContains('.pet-chat-history__title', [
      /color:\s*var\(--pet-ui-text-muted\);/,
      /font-size:\s*11\.5px;/,
      /line-height:\s*1\.33;/,
      /font-weight:\s*600;/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-sidebar__actions,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-sidebar__action-label,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history__section,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history__stage-panel,\n.pet-chat-shell[data-chat-sidebar-collapsed="true"] .pet-chat-history__search', [
      /visibility:\s*hidden;/,
      /opacity:\s*0;/,
      /transform:\s*translateX\(-8px\);/,
      /pointer-events:\s*none;/,
    ]);
    expect(styles).toMatch(/\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history__section,\s*\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history__stage-panel,\s*\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history__search\s*{[\s\S]*?position:\s*absolute;/);
    expectRuleContainsFrom(styles, '.pet-ui-search-input', [
      /min-height:\s*var\(--pet-ui-search-input-min-height,\s*38px\);/,
      /border-radius:\s*var\(--pet-ui-search-input-radius,\s*var\(--pet-ui-radius-control\)\);/,
      /background:\s*var\(--pet-ui-search-input-bg,\s*var\(--pet-ui-field-bg\)\);/,
    ]);
    expectRuleContains(/}\s*\.pet-chat-history__search-summary/, [
      /padding:\s*0\s+2px;/,
    ]);
    expectRuleContains('.pet-chat-history__list', [
      /gap:\s*4px;/,
      /scrollbar-color:\s*transparent\s+transparent;/,
      /scrollbar-width:\s*thin;/,
    ]);
    expectRuleContains('.pet-chat-history__item', [
      /position:\s*relative;/,
      /display:\s*block;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-sidebar-row', [
      /grid-template-columns:\s*minmax\(0,\s*1fr\);/,
      /min-height:\s*var\(--pet-ui-sidebar-row-min-height,\s*38px\);/,
      /padding:\s*var\(--pet-ui-sidebar-row-padding,\s*0\s+12px\);/,
      /border-radius:\s*var\(--pet-ui-sidebar-row-radius,\s*var\(--pet-ui-radius-control\)\);/,
      /background:\s*var\(--pet-ui-sidebar-row-bg,\s*transparent\);/,
    ]);
    expectRuleContains('.pet-chat-history__row', [
      /--pet-ui-sidebar-row-min-height:\s*38px;/,
      /--pet-ui-sidebar-row-padding:\s*0\s+12px;/,
      /--pet-ui-sidebar-row-radius:\s*8px;/,
    ]);
    expectRuleOmits('.pet-chat-history__row', [
      /--pet-ui-sidebar-row-current-bg:/,
    ]);
    expectRuleContains('.pet-chat-history__row-copy', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-history__menu', [
      /position:\s*fixed;/,
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*148px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*88px\)\);/,
      /z-index:\s*48;/,
    ]);
    expectRuleContains('.pet-chat-companion-menu', [
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*168px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*202px\)\);/,
      /z-index:\s*48;/,
    ]);
    // 消息区右键菜单替换 WebView 原生菜单；定位由脚本按实测尺寸收敛，样式只保证固定层。
    expectRuleContains('.pet-chat-text-menu', [
      /position:\s*fixed;/,
      /z-index:\s*48;/,
    ]);
    expectNoRule('.pet-chat-history__menu-trigger');
    expectNoRule('.pet-chat-history__row-side');
    expectNoRule('.pet-chat-history__row-preview');
    expectRuleContains('.pet-chat-history__row-copy strong', [
      /font-size:\s*13px;/,
      /line-height:\s*1\.22;/,
      /font-weight:\s*500;/,
    ]);
    expectNoRule('.pet-chat-history__row::before');
    expectNoRule('.pet-chat-history__row[aria-current="page"]::before');
    expectNoRule('.pet-chat-context');
    expectNoRule('.pet-chat-suggestions');
    expectNoRule('.pet-chat-suggestion');
    expectNoRule('.pet-chat-suggestion:hover');
    expectRuleContains('.pet-chat-message--user .pet-chat-message__bubble', [
      /justify-self:\s*end;/,
      /--pet-speech-bubble-fill:\s*color-mix\(in srgb, var\(--pet-ui-accent\) 14%, var\(--pet-ui-surface\)\);/,
      /--pet-speech-bubble-outline:\s*transparent;/,
    ]);
    expectRuleContains('.pet-chat-message--pet .pet-chat-message__bubble', [
      /justify-self:\s*start;/,
    ]);
    expectRuleContains('.pet-chat-message__bubble', [
      /--pet-speech-bubble-tail-top:\s*calc\(100% - var\(--pet-speech-bubble-radius\) - 16px\);/,
      /--pet-speech-bubble-tail-shift:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-message--editing .pet-chat-message__bubble::after', [
      /content:\s*none;/,
    ]);
    expectNoRuleIn(chatStyles, '.pet-chat-message--pet:not(.pet-chat-message--error) .pet-chat-message__bubble');
    expectNoRuleIn(chatStyles, '.pet-chat-message--pet .pet-chat-message__bubble::after');
    expectRuleContainsFrom(speechBubbleStyles, '.pet-speech-bubble', [
      /--pet-speech-bubble-fill:\s*var\(--pet-ui-surface\);/,
      /--pet-speech-bubble-outline:\s*var\(--pet-ui-border-strong\);/,
      /--pet-speech-bubble-radius:\s*12px;/,
      /border:\s*0;/,
      /border-radius:\s*var\(--pet-speech-bubble-radius\);/,
      /background:\s*var\(--pet-speech-bubble-fill\);/,
      /filter:\s*drop-shadow\(0 0 1px var\(--pet-speech-bubble-outline\)\);/,
    ]);
    expectRuleContainsFrom(speechBubbleStyles, '.pet-speech-bubble::after', [
      /right:\s*calc\(100% - 1px\);/,
      /top:\s*var\(--pet-speech-bubble-tail-top\);/,
      /width:\s*15px;/,
      /height:\s*18px;/,
      /background:\s*var\(--pet-speech-bubble-fill\);/,
      /clip-path:\s*path\("M15 0 C14 6 9 10 1 13 Q-1 14 2 15 C7 16 12 15 15 14 Z"\);/,
      /transform:\s*var\(--pet-speech-bubble-tail-shift\);/,
    ]);
    expectRuleContainsFrom(speechBubbleStyles, '.pet-speech-bubble[data-pet-speech-bubble-side="right"]::after', [
      /left:\s*calc\(100% - 1px\);/,
      /scale:\s*-1 1;/,
    ]);
    expectRuleContains('.pet-chat-message__stack', [
      /display:\s*grid;/,
      /gap:\s*5px;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-message--editing .pet-chat-message__bubble', [
      /justify-self:\s*stretch;/,
    ]);
    expectRuleContains('.pet-chat-message--error .pet-chat-message__bubble', [
      /--pet-speech-bubble-fill:\s*color-mix\(in srgb,\s*var\(--pet-ui-danger\)\s*8%,\s*var\(--pet-ui-surface\)\);/,
      /--pet-speech-bubble-outline:\s*var\(--pet-ui-danger-border-strong\);/,
    ]);
    expectRuleContains('.pet-chat-message__content', [
      /display:\s*grid;/,
      /gap:\s*6px;/,
      /user-select:\s*text;/,
      /-webkit-user-select:\s*text;/,
    ]);
    expectRuleContains('.pet-chat-message__content h1,\n.pet-chat-message__content h2,\n.pet-chat-message__content h3,\n.pet-chat-message__content h4,\n.pet-chat-message__content h5,\n.pet-chat-message__content h6', [
      /font-size:\s*1em;/,
      /font-weight:\s*700;/,
    ]);
    expectRuleContains('.pet-chat-message__content a', [
      /color:\s*inherit;/,
      /text-decoration:\s*underline;/,
      /text-underline-offset:\s*3px;/,
    ]);
    expectRuleContains('.pet-chat-message__content table', [
      /display:\s*block;/,
      /max-width:\s*min\(560px,\s*68vw\);/,
      /overflow:\s*auto;/,
    ]);
    expectRuleContains('.pet-chat-message__content th,\n.pet-chat-message__content td', [
      /border:\s*1px\s+solid\s+color-mix\(in srgb,\s*currentColor\s+16%,\s*transparent\);/,
      /vertical-align:\s*top;/,
    ]);
    expectRuleContains('.pet-chat-code-block pre', [
      /max-width:\s*min\(560px,\s*68vw\);/,
      /overflow:\s*auto;/,
      /border-radius:\s*8px;/,
      /background:\s*var\(--pet-ui-code-surface\);/,
      /color:\s*var\(--pet-ui-code-text\);/,
    ]);
    expectRuleContains('.pet-chat-message__actions', [
      /display:\s*inline-flex;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-message:hover .pet-chat-message__actions,\n.pet-chat-message:focus-within .pet-chat-message__actions,\n.pet-chat-message__actions:has([data-copy-state])', [
      /opacity:\s*1;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-pill-action', [
      /border-radius:\s*var\(--pet-ui-pill-action-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /font-size:\s*var\(--pet-ui-pill-action-font-size,\s*11px\);/,
      /font-weight:\s*var\(--pet-ui-pill-action-font-weight,\s*600\);/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button', [
      /width:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /height:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /border-radius:\s*var\(--pet-ui-branch-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /cursor:\s*pointer;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button:disabled', [
      /cursor:\s*default;/,
      /opacity:\s*var\(--pet-ui-disabled-opacity\);/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-composer-surface', [
      /display:\s*grid;/,
      /border-radius:\s*var\(--pet-ui-composer-surface-radius,\s*24px\);/,
      /backdrop-filter:\s*blur\(18px\)\s+saturate\(140%\);/,
    ]);
    expectNoRule('.pet-chat-composer__surface:focus-within');
    expectRuleContainsFrom(styles, '.pet-ui-borderless-textarea:focus,\n.pet-ui-borderless-textarea:focus-visible', [
      /outline:\s*none;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-icon-button', [
      /width:\s*var\(--pet-ui-icon-button-size,\s*38px\);/,
      /height:\s*var\(--pet-ui-icon-button-size,\s*38px\);/,
      /border-radius:\s*var\(--pet-ui-icon-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
    ]);
    expectNoRule('.pet-chat-sidebar__collapse');
    expect(styles).not.toMatch(/\.pet-chat-sidebar__collapse\[aria-pressed="true"\]/);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__icon-button', [
      /--pet-ui-icon-button-size:\s*32px;/,
    ]);
    expectRuleOmitsFrom(chatStyles, '.pet-chat-composer__icon-button', [
      /--pet-ui-icon-button-color:/,
      /--pet-ui-icon-button-hover-bg:/,
      /--pet-ui-icon-button-hover-color:/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__icon-button svg', [
      /display:\s*block;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-chip', [
      /--pet-ui-route-chip-min-height:\s*32px;/,
      /--pet-ui-route-chip-max-width:\s*min\(320px, 38vw\);/,
      /--pet-ui-route-chip-padding:\s*0\s*7px;/,
      /--pet-ui-route-chip-font-size:\s*12\.5px;/,
    ]);
    expectRuleOmitsFrom(chatStyles, '.pet-chat-composer__route-chip', [
      /--pet-ui-route-chip-bg:/,
      /--pet-ui-route-chip-border:/,
      /--pet-ui-route-chip-color:/,
      /--pet-ui-route-chip-hover-bg:/,
      /--pet-ui-route-chip-hover-border:/,
      /--pet-ui-route-chip-hover-color:/,
    ]);
    expectNoRuleIn(chatStyles, '.pet-chat-composer__route-chip[aria-expanded="true"]');
    expectRuleContainsFrom(chatStyles, '.pet-chat-send', [
      /--pet-ui-icon-button-size:\s*32px;/,
    ]);
    // ZP-2026-0097.5：发送 / 停止的底色、hover 与 focus 交给共享
    // pet-ui-icon-button--solid 变体，页面不再重写颜色。
    expectRuleOmitsFrom(chatStyles, '.pet-chat-send', [
      /--pet-ui-icon-button-bg:/,
      /--pet-ui-icon-button-color:/,
      /--pet-ui-icon-button-hover-bg:/,
      /--pet-ui-icon-button-hover-color:/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-stop:hover:not(:disabled)', [
      /transform:\s*none;/,
    ]);
    expectNoRuleIn(chatStyles, '.pet-chat-send:focus,\n.pet-chat-send:focus-visible');
    expectNoRuleIn(chatStyles, '.pet-chat-send:focus-visible:not(:disabled),\n.pet-chat-stop:focus-visible:not(:disabled)');
    expectRuleContains('.pet-chat-composer', [
      /min-height:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-composer__toolbar', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
    ]);
    expectNoRule('.pet-chat-composer__status');
    expectNoRule('.pet-chat-composer__status-dot');
    expectNoRule('.pet-chat-composer__mode');
    expectNoRule('.pet-chat-composer__mode-mark');
    expectNoRule('.pet-chat-composer__context');
    // ZP-2026-0134：输入区不再常驻演示说明；上下文提示跟随用户轮次落在消息区。
    expectNoRule('.pet-chat-composer__preview');
    expectRuleContainsFrom(chatStyles, '.pet-chat-context-budget-slot', [
      /align-self:\s*flex-end;/,
      /max-width:\s*min\(680px,\s*88%\);/,
    ]);
    expectRuleOmitsFrom(chatStyles, '.pet-chat-context-budget__detail', [/position:\s*absolute;/]);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history\s*{[\s\S]*?width:\s*100%;[\s\S]*?max-height:\s*min\(292px,\s*36vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s*{[\s\S]*?grid-template-rows:\s*0\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history\s*{[\s\S]*?width:\s*0;[\s\S]*?max-height:\s*0;[\s\S]*?border-bottom-color:\s*transparent;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s*{[\s\S]*?min-height:\s*200px;[\s\S]*?border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-sidebar__actions\s*{[\s\S]*?padding:\s*calc\(var\(--pet-chat-titlebar-safe-top\)\s+-\s+4px\)\s+10px\s+8px;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history__list\s*{[\s\S]*?flex-direction:\s*row;[\s\S]*?overflow-x:\s*auto;[\s\S]*?overflow-y:\s*hidden;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history__item\s*{[\s\S]*?flex:\s*0\s+0\s+min\(228px,\s*76vw\);/);
    expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{[\s\S]*?\.pet-chat-history,[\s\S]*?\.pet-chat-history__search\s*{[\s\S]*?transition-duration:\s*1ms;/);
  });

  it('supports the rail-stage chat layout variant without a right companion column', () => {
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"]', [
      /grid-template-columns:\s*auto\s+var\(--pet-chat-sidebar-resizer-width\)\s+minmax\(0,\s*1fr\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-companion-presence-folded="false"]:not([data-chat-sidebar-collapsed="true"])', [
      /--pet-chat-sidebar-width:\s*var\(--pet-chat-sidebar-user-width,\s*var\(--pet-chat-rail-stage-width\)\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__stage-panel', [
      /display:\s*grid;/,
      /grid-template-rows:\s*minmax\(0,\s*1fr\);/,
      /flex:\s*1\s+1\s+auto;/,
      /min-height:\s*0;/,
      /min-width:\s*0;/,
      /transform:\s*translateY\(0\);/,
      /transform\s+260ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/,
      /will-change:\s*opacity,\s*transform;/,
    ]);
    expectRuleOmits('.pet-chat-history__stage-panel', [
      /visibility\s+\d+ms/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__stage-panel[aria-hidden="true"],\n.pet-chat-history__section[aria-hidden="true"]', [
      /position:\s*absolute;/,
      /visibility:\s*hidden;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
      /transform:\s*translateX\(var\(--pet-chat-rail-panel-hidden-x,\s*0\)\)\s+translateY\(4px\)\s+scale\(0\.985\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-rail-stage-view="stage"] .pet-chat-history__section[aria-hidden="true"]', [
      /--pet-chat-rail-panel-hidden-x:\s*10px;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-rail-stage-view="history"] .pet-chat-history__stage-panel[aria-hidden="true"]', [
      /--pet-chat-rail-panel-hidden-x:\s*-10px;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__header', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /justify-content:\s*space-between;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-history__section', [
      /gap:\s*8px;/,
      /padding:\s*0\s+10px\s+12px;/,
      /border-top:\s*0;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-titlebar-toolbar--presence', [
      /display:\s*none;/,
    ]);
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__top');
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__brand');
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__actions', [/grid-area:\s*1\s*\/\s*1;/]);
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__action');
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__action-icon');
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__action-label');
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /align-items:\s*stretch;/,
      /justify-items:\s*stretch;/,
      /padding:\s*8px\s+14px\s+16px;/,
      /border-left:\s*0;/,
      /border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /background:\s*var\(--pet-ui-surface-media-stage\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage__floor', [
      /left:\s*var\(--pet-chat-companion-floor-x,\s*50%\);/,
      /top:\s*var\(--pet-chat-companion-floor-y,\s*calc\(100%\s*-\s*57px\)\);/,
      /bottom:\s*auto;/,
      /width:\s*min\(calc\(var\(--pet-chat-companion-visual-width,\s*190px\)\s*\*\s*1\.1\),\s*86%\);/,
      /height:\s*var\(--pet-chat-companion-floor-height,\s*clamp\(38px,\s*calc\(var\(--pet-chat-companion-fit-height,\s*440px\)\s*\*\s*0\.1\),\s*72px\)\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] [data-chat-companion-stage][data-chat-companion-stage-mode="compact"] .pet-chat-companion-stage__floor', [
      /height:\s*var\(--pet-chat-companion-floor-height,\s*clamp\(18px,\s*calc\(var\(--pet-chat-companion-fit-height,\s*440px\)\s*\*\s*0\.06\),\s*34px\)\);/,
      /opacity:\s*0\.44;/,
      /transform:\s*translateX\(-50%\)\s+scaleX\(0\.64\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] [data-chat-companion-stage][data-chat-companion-stage-mode="hidden"] .pet-chat-companion-stage__runtime', [
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
      /transform:\s*scale\(0\.92\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] [data-chat-companion-stage][data-chat-companion-stage-mode="hidden"] .pet-chat-companion-stage__floor', [
      /opacity:\s*0;/,
      /transform:\s*translateX\(-50%\)\s+scaleX\(0\.42\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] [data-chat-companion-stage] .pet-subject-frame', [
      /transform:\s*none;/,
      /transform-origin:\s*bottom\s+center;/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] [data-chat-companion-stage] .pet-stage--embedded', [
      /min-height:\s*0;/,
      /align-items:\s*start;/,
      /justify-content:\s*start;/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage__runtime', [
      /width:\s*100%;/,
      /height:\s*100%;/,
      /align-self:\s*stretch;/,
      /justify-self:\s*stretch;/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage .pet-central-stage,\n.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage .pet-subject-frame', [
      /width:\s*var\(--pet-subject-frame-width\);/,
      /height:\s*var\(--pet-subject-frame-height\);/,
      /max-width:\s*none;/,
      /max-height:\s*none;/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage .pet-central-stage', [
      /justify-self:\s*start;/,
      /translate:\s*var\(--pet-stage-offset-x,\s*var\(--pet-chat-rail-stage-nudge-x\)\)\s+var\(--pet-stage-offset-y,\s*var\(--pet-chat-rail-stage-nudge-y\)\);/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage .pet-subject-frame', [
      /align-items:\s*center;/,
    ]);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-layout-variant="rail-stage"\]\s*{[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\);/);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-layout-variant="rail-stage"\]\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-layout-variant="rail-stage"\]\s+\[data-chat-companion-stage\]\s+\.pet-subject-frame\s*{[\s\S]*?transform:\s*none;/);
  });

  it('migrates chat chrome onto canonical shared tokens and primitives (ZP-2026-0097.5)', () => {
    // chat.css 不再消费旧 console / context-menu alias。
    expect(chatStyles).not.toMatch(/--pet-console-/);
    expect(chatStyles).not.toMatch(/--pet-context-menu-/);
    // 重命名 / 删除 dialog 由 pet-ui-modal + pet-ui-dialog 承接，页面只保留
    // 14px 圆角 / 15px 字号 / 46px 高度的输入几何。
    expectNoRuleIn(chatStyles, '.pet-chat-dialog');
    expectNoRuleIn(chatStyles, '.pet-chat-dialog__scrim');
    expectNoRuleIn(chatStyles, '.pet-chat-dialog__panel');
    expectNoRuleIn(chatStyles, '.pet-chat-dialog__input');
    expectNoRuleIn(chatStyles, '.pet-chat-dialog__button');
    expectRuleContainsFrom(chatStyles, '[data-chat-rename-dialog] .pet-ui-text-input', [
      /--pet-ui-control-radius:\s*14px;/,
      /--pet-ui-control-font-size:\s*15px;/,
      /min-height:\s*46px;/,
    ]);
    // 会话行菜单保留视口定位契约，视觉外壳交给 pet-ui-menu。
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__menu', [
      /position:\s*fixed;/,
      /z-index:\s*48;/,
    ]);
    // 附件 / route 菜单同样只保留页面定位与滚动几何。
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__attachment-menu', [
      /position:\s*absolute;/,
      /bottom:\s*calc\(100%\s+\+\s*6px\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-menu', [
      /position:\s*absolute;/,
      /bottom:\s*calc\(100%\s+\+\s*6px\);/,
    ]);
    // 已确认无 renderer 的死规则不再回流。
    expectNoRuleIn(chatStyles, '.pet-chat-history__new');
    expectNoRuleIn(chatStyles, '.pet-chat-history__load-more');
    // 舞台调整面板消费 canonical overlay token，不再借 context-menu 色板。
    expectRuleContainsFrom(chatStyles, '.pet-chat-stage-adjustment', [
      /border:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /background:\s*var\(--pet-ui-overlay-surface\);/,
      /bottom:\s*20px;/,
      /right:\s*20px;/,
      /width:\s*min\(246px,\s*calc\(100vw - 40px\)\);/,
      /box-shadow:\s*var\(--pet-ui-shadow-floating\);/,
      /color:\s*var\(--pet-ui-text\);/,
    ]);
    // 收尾收敛：页面不保留 raw 色值；代码块底 / 文案与 tooltip 阴影走中央语义 token。
    expect(chatStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(chatStyles).not.toMatch(/rgba?\(/);
    expectRuleContainsFrom(chatStyles, '.pet-chat-code-block pre', [
      /background:\s*var\(--pet-ui-code-surface\);/,
      /color:\s*var\(--pet-ui-code-text\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-message__action-tooltip', [
      /box-shadow:\s*var\(--pet-ui-shadow-tooltip\);/,
    ]);
    // composer 表面阴影由 pet-ui-composer-surface--subtle 承接，form 不再注入 surface 变量。
    expectRuleOmitsFrom(chatStyles, '.pet-chat-composer', [
      /--pet-ui-composer-surface-shadow:/,
    ]);
    // route radio 保留显式勾选标记：选中 / 未选中同几何，不靠颜色唯一表达选中。
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-option-check', [
      /flex:\s*0\s+0\s+16px;/,
      /text-align:\s*center;/,
    ]);
  });

  it('derives the companion stage surface, floor and rail-stage chrome from canonical tokens (ZP-2026-0097.5 批次 D)', () => {
    // companion stage 领域视觉保留：底部 floor、rail-stage 边线与舞台底
    // 只把 raw 色换成 --pet-ui-* semantic / color-mix，light/dark 自动跟随；
    // 2026-10-22 舞台底与素材舞台统一消费 --pet-ui-surface-media-stage。
    expectRuleContainsFrom(appShellStyles, '.pet-chat-companion-stage', [
      /background:\s*var\(--pet-ui-surface-media-stage\);/,
    ]);
    // 2026-10-22：舞台改用素材舞台白底后，顶部 wash 与侧边压暗垫层一并撤除。
    expectNoRuleIn(appShellStyles, '.pet-chat-companion-stage::before');
    expectNoRuleIn(appShellStyles, '.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-companion-stage::before');
    expectRuleContainsFrom(appShellStyles, '.pet-chat-companion-stage__floor', [
      /radial-gradient\(ellipse at center,\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+16%,\s*transparent\)\s+0%,\s*color-mix\(in srgb,\s*var\(--pet-ui-text\)\s+8%,\s*transparent\)\s+42%,\s*transparent\s+72%\)/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage', [
      /border-top:\s*1px\s+solid\s+var\(--pet-ui-border\);/,
      /background:\s*var\(--pet-ui-surface-media-stage\);/,
    ]);
    // app-shell 不再携带 raw 色值（布局与 console/chat 外壳 alias 保持不变）。
    expect(appShellStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(appShellStyles).not.toMatch(/rgba?\(/);
  });

  it('keeps production chat extensions and window chrome on canonical theme tokens (ZP-2026-0097 review)', () => {
    expect(chatAssistantStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expectRuleContainsFrom(chatAssistantStyles, '.pet-chat-assistant__permission[data-permission="full"]', [
      /color:\s*var\(--pet-ui-status-warning\);/,
    ]);
		expectNoRuleIn(chatAssistantStyles, '.pet-chat-assistant__permission .pet-ui-select-menu__trigger');
		expectRuleContainsFrom(chatAssistantStyles, '.pet-chat-assistant__permission .pet-ui-select-menu__list', [
			/bottom:\s*calc\(100%\s+\+\s+4px\);/,
			/width:\s*max-content;/,
		]);
    expectRuleContainsFrom(chatAssistantStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-history', [
      /box-shadow:\s*var\(--pet-ui-shadow-floating\);/,
    ]);

    expect(chatStoryStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expectRuleContainsFrom(chatStoryStyles, '.pet-adventure__art-expand', [
      /background:\s*var\(--pet-ui-code-surface\);/,
      /color:\s*var\(--pet-ui-code-text\);/,
    ]);
    expectRuleContainsFrom(chatStoryStyles, '.pet-adventure__art-dialog::backdrop', [
      /background:\s*var\(--pet-ui-scrim-strong\);/,
    ]);
    expectRuleContainsFrom(chatStoryStyles, '.pet-adventure__art-dialog', [
      /box-shadow:\s*none;/,
    ]);

    expect(windowChromeStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expectRuleContainsFrom(windowChromeStyles, '.pet-window-caption--close:hover:not(:disabled)', [
      /background:\s*var\(--pet-ui-status-danger\);/,
      /color:\s*var\(--pet-ui-on-action\);/,
    ]);
    expectRuleContainsFrom(windowChromeStyles, '.pet-window-caption--close:active:not(:disabled)', [
      /background:\s*var\(--pet-ui-status-danger-hover\);/,
    ]);

    expect(petReplyBubbleStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expectRuleContainsFrom(petReplyBubbleStyles, '.pet-reply-bubble-host', [
      /--pet-reply-fill:[^;]*var\(--pet-ui-surface-raised\)/,
      /--pet-speech-bubble-fill:\s*var\(--pet-reply-fill\);/,
      /--pet-speech-bubble-radius:\s*18px;/,
      /color: var\(--pet-ui-content-primary\);/,
      /filter:[^;]*var\(--pet-ui-scrim\)/,
    ]);
  });

  it('grows chat text fields without drawing a native resize grip', () => {
    // composer 与消息编辑框都由 JS 自增高，CSS 不能再保留 resize，否则浏览器会在
    // 输入区右下角画出缩放拖柄（2026-10-22 实机评审确认的视觉缺陷）。
    expectRuleContainsFrom(chatStyles, '.pet-chat-message-editor textarea', [
      /resize:\s*none;/,
      /min-height:\s*72px;/,
      /max-height:\s*min\(240px,\s*30vh\);/,
    ]);
  });
});
