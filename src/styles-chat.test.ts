import { describe, expect, it } from 'vitest';
import {
	styles,
	chatStyles,
	appShellStyles,
	expectRuleContainsFrom,
	expectRuleContains,
	expectRuleOmits,
	expectNoRule,
} from './styles-contract-test-helper';

describe('chat styles contract', () => {
	it('styles the chat window as a quiet Apple-like companion surface', () => {
    expectRuleContains('.pet-chat-shell', [
      /--pet-console-bg:\s*var\(--pet-ui-bg\);/,
      /--pet-console-surface:\s*var\(--pet-ui-surface\);/,
      /--pet-console-surface-strong:\s*var\(--pet-ui-surface-strong\);/,
      /--pet-console-border:\s*var\(--pet-ui-border\);/,
      /--pet-console-text:\s*var\(--pet-ui-text\);/,
      /--pet-console-muted:\s*var\(--pet-ui-text-muted\);/,
      /--pet-console-subtle:\s*var\(--pet-ui-text-subtle\);/,
      /--pet-console-accent:\s*var\(--pet-ui-accent\);/,
      /--pet-console-hover:\s*var\(--pet-ui-accent-hover\);/,
      /--pet-console-shadow:\s*var\(--pet-ui-shadow-soft\);/,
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
      /background:\s*var\(--pet-console-bg\);/,
      /color:\s*var\(--pet-console-text\);/,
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
    ]);
    expectRuleContains('.pet-chat-history', [
      /position:\s*relative;/,
      /width:\s*var\(--pet-chat-sidebar-width\);/,
      /border-right:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /border-radius:\s*0;/,
      /background:\s*var\(--pet-console-sidebar-bg\);/,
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
      /--pet-ui-icon-button-bg:\s*transparent;/,
      /--pet-ui-icon-button-color:\s*rgba\(29,\s*29,\s*31,\s*0\.48\);/,
      /--pet-ui-icon-button-hover-bg:\s*rgba\(29,\s*29,\s*31,\s*0\.07\);/,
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
    expectRuleContains('.pet-chat-header', [
      /display:\s*flex;/,
      /justify-content:\s*space-between;/,
      /padding:\s*0;/,
      /border:\s*0;/,
      /border-radius:\s*0;/,
      /background:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-header__avatar', [
      /width:\s*32px;/,
      /height:\s*32px;/,
      /border-radius:\s*999px;/,
      /background:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('.pet-chat-header__summary', [
      /margin:\s*2px\s+0\s+0;/,
      /font-size:\s*12px;/,
      /line-height:\s*1\.3;/,
    ]);
    expectRuleContains('.pet-chat-header[data-chat-header-identity-visible="false"]', [
      /height:\s*0;/,
      /overflow:\s*hidden;/,
      /visibility:\s*hidden;/,
      /opacity:\s*0;/,
      /transform:\s*translateY\(-6px\);/,
    ]);
    expectRuleContains('.pet-chat-workspace', [
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+auto;/,
      /gap:\s*12px;/,
      /padding:\s*28px\s+32px\s+20px;/,
      /background:\s*var\(--pet-console-bg\);/,
    ]);
    expectRuleContains('.pet-chat-messages', [
      /overflow:\s*auto;/,
      /scrollbar-width:\s*none;/,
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
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\);/,
      /align-items:\s*end;/,
      /justify-items:\s*center;/,
      /border-left:\s*1px\s+solid\s+var\(--pet-console-border\);/,
      /overflow:\s*hidden;/,
      /opacity:\s*1;/,
      /transform:\s*translateX\(0\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__top', [
      /display:\s*grid;/,
      /width:\s*100%;/,
      /gap:\s*10px;/,
      /justify-items:\s*center;/,
      /transition:\s*opacity\s+var\(--pet-chat-sidebar-motion\),\s*transform\s+var\(--pet-chat-sidebar-motion\);/,
    ]);
    expectRuleContains('.pet-chat-shell[data-chat-companion-presence-folded="true"] .pet-chat-companion-stage__top', [
      /opacity:\s*0;/,
      /transform:\s*translateX\(22px\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__identity', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /justify-content:\s*center;/,
      /width:\s*100%;/,
      /gap:\s*12px;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__avatar', [
      /width:\s*38px;/,
      /height:\s*38px;/,
      /border-radius:\s*999px;/,
      /background:\s*var\(--pet-console-text\);/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__status-card', [
      /box-sizing:\s*border-box;/,
      /display:\s*grid;/,
      /width:\s*min\(100%,\s*208px\);/,
      /min-width:\s*0;/,
      /margin:\s*0;/,
      /gap:\s*6px;/,
      /padding:\s*10px\s+12px;/,
      /border:\s*1px\s+solid\s+color-mix\(in\s+srgb,\s*var\(--pet-console-border\)\s+72%,\s*transparent\);/,
      /border-radius:\s*8px;/,
      /font-size:\s*13px;/,
      /line-height:\s*1\.3;/,
      /overflow-wrap:\s*anywhere;/,
      /white-space:\s*normal;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__status-row', [
      /display:\s*flex;/,
      /align-items:\s*baseline;/,
      /justify-content:\s*space-between;/,
      /gap:\s*10px;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__status-label', [
      /color:\s*var\(--pet-console-subtle\);/,
      /font-size:\s*12px;/,
      /font-weight:\s*500;/,
    ]);
    expectRuleContains('.pet-chat-companion-stage__status-value', [
      /color:\s*var\(--pet-console-muted\);/,
      /font-size:\s*13px;/,
      /font-weight:\s*600;/,
      /text-align:\s*right;/,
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
    expectNoRule('.pet-chat-companion-stage__menu-trigger');
    expectNoRule('.pet-chat-companion-stage__menu');
    expectNoRule('.pet-chat-companion-stage__bubble');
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
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*132px\)\);/,
      /z-index:\s*48;/,
    ]);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(chatStyles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s*{[\s\S]*?min-height:\s*200px;[\s\S]*?border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/);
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
      /color:\s*var\(--pet-console-muted\);/,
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
      /background:\s*var\(--pet-ui-search-input-bg,\s*color-mix\(in srgb,\s*var\(--pet-ui-surface\)\s*82%,\s*var\(--pet-ui-surface-soft\)\s*18%\)\);/,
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
      /--pet-ui-sidebar-row-current-bg:\s*rgba\(29,\s*29,\s*31,\s*0\.065\);/,
    ]);
    expectRuleContains('.pet-chat-history__row-copy', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-history__menu', [
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*148px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*88px\)\);/,
      /z-index:\s*48;/,
    ]);
    expectRuleContains('.pet-chat-companion-menu', [
      /left:\s*min\(var\(--pet-chat-history-menu-x,\s*0px\),\s*calc\(100vw\s*-\s*168px\)\);/,
      /top:\s*min\(var\(--pet-chat-history-menu-y,\s*0px\),\s*calc\(100vh\s*-\s*132px\)\);/,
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
      /background:\s*var\(--pet-console-accent\);/,
      /color:\s*#fff;/,
    ]);
    expectRuleContains('.pet-chat-message__stack', [
      /display:\s*grid;/,
      /gap:\s*5px;/,
      /min-width:\s*0;/,
    ]);
    expectRuleContains('.pet-chat-message--error .pet-chat-message__bubble', [
      /border-color:\s*rgba\(207,\s*45,\s*86,\s*0\.18\);/,
      /background:\s*rgba\(207,\s*45,\s*86,\s*0\.08\);/,
    ]);
    expectRuleContains('.pet-chat-message__content', [
      /display:\s*grid;/,
      /gap:\s*6px;/,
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
      /background:\s*#1d1d1f;/,
    ]);
    expectRuleContains('.pet-chat-message__actions', [
      /display:\s*inline-flex;/,
      /gap:\s*6px;/,
      /opacity:\s*0;/,
      /pointer-events:\s*none;/,
    ]);
    expectRuleContains('.pet-chat-message:hover .pet-chat-message__actions,\n.pet-chat-message:focus-within .pet-chat-message__actions', [
      /opacity:\s*1;/,
      /pointer-events:\s*auto;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-pill-action', [
      /border-radius:\s*var\(--pet-ui-pill-action-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /font-size:\s*var\(--pet-ui-pill-action-font-size,\s*11px\);/,
      /font-weight:\s*var\(--pet-ui-pill-action-font-weight,\s*600\);/,
    ]);
    expectRuleContains('.pet-chat-message__branches', [
      /display:\s*inline-flex;/,
      /align-items:\s*center;/,
      /gap:\s*6px;/,
      /font-size:\s*11px;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button', [
      /width:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /height:\s*var\(--pet-ui-branch-button-size,\s*24px\);/,
      /border-radius:\s*var\(--pet-ui-branch-button-radius,\s*var\(--pet-ui-radius-pill\)\);/,
      /cursor:\s*pointer;/,
    ]);
    expectRuleContainsFrom(styles, '.pet-ui-branch-button:disabled', [
      /cursor:\s*default;/,
      /opacity:\s*0\.38;/,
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
      /--pet-ui-icon-button-bg:\s*transparent;/,
      /--pet-ui-icon-button-hover-border:\s*transparent;/,
      /--pet-ui-icon-button-hover-shadow:\s*none;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__icon-button svg', [
      /display:\s*block;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-chip', [
      /--pet-ui-route-chip-max-width:\s*min\(320px, 38vw\);/,
      /--pet-ui-route-chip-bg:\s*transparent;/,
      /--pet-ui-route-chip-border:\s*transparent;/,
      /--pet-ui-route-chip-hover-border:\s*transparent;/,
      /--pet-ui-route-chip-hover-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-chip[aria-expanded="true"]', [
      /border-color:\s*transparent;/,
      /box-shadow:\s*none;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-composer__route-select', [
      /flex:\s*0\s+0\s+auto;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-send', [
      /--pet-ui-icon-button-size:\s*32px;/,
    ]);
    expectRuleContainsFrom(styles, /}\s*\.pet-chat-send/, [
      /--pet-ui-icon-button-bg:\s*var\(--pet-console-text,\s*var\(--pet-ui-text\)\);/,
      /--pet-ui-icon-button-color:\s*#fff;/,
      /--pet-ui-icon-button-disabled-bg:\s*var\(--pet-console-surface-strong,\s*var\(--pet-ui-surface-strong\)\);/,
      /--pet-ui-icon-button-disabled-color:\s*var\(--pet-console-subtle,\s*var\(--pet-ui-text-subtle\)\);/,
    ]);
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
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\s*{[\s\S]*?grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-history\s*{[\s\S]*?width:\s*100%;[\s\S]*?max-height:\s*min\(292px,\s*36vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s*{[\s\S]*?grid-template-rows:\s*0\s+minmax\(0,\s*1fr\)\s+minmax\(200px,\s*26vh\);/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-shell\[data-chat-sidebar-collapsed="true"\]\s+\.pet-chat-history\s*{[\s\S]*?width:\s*0;[\s\S]*?max-height:\s*0;[\s\S]*?border-bottom-color:\s*transparent;/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*720px\)\s*{[\s\S]*?\.pet-chat-companion-stage\s*{[\s\S]*?min-height:\s*200px;[\s\S]*?border-top:\s*1px\s+solid\s+var\(--pet-console-border\);/);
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
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\);/,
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
    expectNoRule('.pet-chat-rail-tabs');
    expectNoRule('.pet-chat-rail-tabs__title');
    expectNoRule('.pet-chat-rail-switcher');
    expectNoRule('.pet-chat-history__stage-toolbar');
    expectRuleContainsFrom(chatStyles, '.pet-chat-rail-mode-header', [
      /display:\s*flex;/,
      /align-items:\s*center;/,
      /justify-content:\s*space-between;/,
      /min-height:\s*44px;/,
      /padding:\s*6px\s+4px\s+6px\s+12px;/,
      /border-bottom:\s*1px\s+solid\s+transparent;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__section .pet-chat-rail-mode-header', [
      /border-bottom-color:\s*rgba\(29,\s*29,\s*31,\s*0\.06\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-rail-mode-header__title', [
      /color:\s*var\(--pet-console-muted\);/,
      /font-size:\s*13px;/,
      /font-weight:\s*600;/,
      /text-overflow:\s*ellipsis;/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-rail-toggle', [
      /width:\s*32px;/,
      /height:\s*32px;/,
      /place-items:\s*center;/,
      /border-radius:\s*9px;/,
      /background:\s*transparent;/,
      /color:\s*rgba\(29,\s*29,\s*31,\s*0\.48\);/,
    ]);
    expectRuleContainsFrom(chatStyles, '.pet-chat-rail-toggle svg', [
      /animation:\s*pet-chat-rail-toggle-icon-in\s+180ms\s+cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\);/,
    ]);
    expect(chatStyles).toMatch(/@keyframes\s+pet-chat-rail-toggle-icon-in\s*{[\s\S]*?transform:\s*scale\(0\.86\)\s+rotate\(-8deg\);[\s\S]*?transform:\s*scale\(1\)\s+rotate\(0deg\);/);
    expectRuleContainsFrom(chatStyles, '.pet-chat-rail-toggle:hover', [
      /color:\s*rgba\(29,\s*29,\s*31,\s*0\.72\);/,
      /background:\s*rgba\(29,\s*29,\s*31,\s*0\.045\);/,
    ]);
    expectNoRule('.pet-chat-rail-return');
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
    expectRuleContainsFrom(chatStyles, '.pet-chat-history__stage-panel > .pet-chat-rail-mode-header', [
      /margin:\s*0\s+10px;/,
    ]);
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-history__header .pet-chat-rail-toggle');
    expectRuleContainsFrom(chatStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-titlebar-toolbar--presence', [
      /display:\s*none;/,
    ]);
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__top');
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__brand');
    expectNoRule('.pet-chat-shell[data-chat-layout-variant="rail-stage"][data-chat-rail-stage-view="stage"] .pet-chat-sidebar__actions');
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
      /border-top:\s*1px\s+solid\s+rgba\(29,\s*29,\s*31,\s*0\.06\);/,
      /linear-gradient\(180deg,\s*rgba\(29,\s*29,\s*31,\s*0\.035\),\s*transparent\s+22px\)/,
    ]);
    expectRuleContainsFrom(appShellStyles, '.pet-chat-shell[data-chat-layout-variant="rail-stage"] .pet-chat-companion-stage__floor', [
      /left:\s*var\(--pet-chat-companion-floor-x,\s*50%\);/,
      /top:\s*var\(--pet-chat-companion-floor-y,\s*calc\(100%\s*-\s*57px\)\);/,
      /bottom:\s*auto;/,
      /width:\s*min\(calc\(var\(--pet-chat-companion-fit-width,\s*320px\)\s*\*\s*0\.66\),\s*86%\);/,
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
      /max-width:\s*100%;/,
      /max-height:\s*100%;/,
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
});
