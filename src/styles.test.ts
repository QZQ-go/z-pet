import * as csstree from 'css-tree';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	actionEditorStyles,
	labStyles,
	stylesEntrypoint,
} from './styles-contract-test-helper';

const tokensStyles = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8');

// 系统尺度 key：只允许出现在 tokens.css 的纯 `:root` 作用域；主题作用域不得重定义尺度。
const SCALE_KEY_PATTERN = /^--pet-ui-(font|space|shell|radius|motion)-/;

// 主题契约的 canonical key 集合：light / dark 都必须完整提供这组 key，
// 出现未登记 key 视为破坏契约。
const THEME_TOKEN_KEYS: readonly string[] = [
	// 基础色卡
	'--pet-ui-bg',
	'--pet-ui-sidebar-bg',
	'--pet-ui-surface',
	'--pet-ui-surface-strong',
	'--pet-ui-surface-soft',
	'--pet-ui-border',
	'--pet-ui-border-strong',
	'--pet-ui-text',
	'--pet-ui-text-muted',
	'--pet-ui-text-subtle',
	'--pet-ui-accent',
	'--pet-ui-accent-hover',
	'--pet-ui-danger',
	'--pet-ui-danger-hover',
	'--pet-ui-danger-soft',
	'--pet-ui-danger-border',
	'--pet-ui-danger-border-strong',
	// 语义 surface
	'--pet-ui-surface-chrome',
	'--pet-ui-surface-scene',
	'--pet-ui-surface-raised',
	'--pet-ui-surface-hover',
	'--pet-ui-surface-inset',
	// 素材舞台底（2026-10-18）：角色图片预览 / 缩略图 / 画布节点的统一语义底色
	'--pet-ui-surface-media-stage',
	'--pet-ui-surface-desktop-bubble',
	'--pet-ui-surface-desktop-bubble-highlight',
	// code theme family（ZP-2026-0097.5）：聊天代码块的两主题固定深色表面对，归 canonical
	'--pet-ui-code-surface',
	'--pet-ui-code-text',
	// overlay / scrim
	'--pet-ui-overlay-surface',
	'--pet-ui-overlay-border',
	'--pet-ui-dialog-surface',
	'--pet-ui-scrim',
	'--pet-ui-scrim-strong',
	// 语义 content
	'--pet-ui-content-primary',
	'--pet-ui-content-secondary',
	'--pet-ui-content-low',
	'--pet-ui-content-disabled',
	// 语义 action
	'--pet-ui-action-primary',
	'--pet-ui-action-primary-hover',
	'--pet-ui-action-pressed',
	'--pet-ui-action-solid',
	'--pet-ui-action-solid-hover',
	'--pet-ui-action-solid-pressed',
	'--pet-ui-action-quiet-hover',
	'--pet-ui-action-quiet-hover-border',
	'--pet-ui-action-selected-bg',
	'--pet-ui-action-selected-text',
	// on-action
	'--pet-ui-on-action',
	// 语义 status
	'--pet-ui-status-danger',
	'--pet-ui-status-danger-hover',
	'--pet-ui-status-danger-soft',
	'--pet-ui-status-danger-border',
	'--pet-ui-status-danger-border-strong',
	'--pet-ui-status-success',
	'--pet-ui-status-warning',
	// 语义 focus
	'--pet-ui-focus-ring',
	'--pet-ui-focus-outline',
	'--pet-ui-focus-field-outline',
	'--pet-ui-focus-quiet-bg',
	'--pet-ui-focus-quiet-ring',
	// 语义 field / state
	'--pet-ui-field-bg',
	'--pet-ui-disabled-opacity',
	// shadow（独立暗色值）
	'--pet-ui-shadow-soft',
	'--pet-ui-shadow-card',
	'--pet-ui-shadow-surface',
	'--pet-ui-shadow-dialog',
	'--pet-ui-shadow-secondary-window',
	'--pet-ui-shadow-toast',
	// 微浮层阴影（ZP-2026-0097.5）：聊天 action tooltip / 轻量提示共用
	'--pet-ui-shadow-tooltip',
	// 透明工具窗悬浮卡片阴影（2026-10-12）：quick input 等收敛双层浮影
	'--pet-ui-shadow-floating',
];

// =============================================================================
// ZP-2026-0097.6 边界门禁 + token 作用域解析（css-tree AST，单一解析世界）
// -----------------------------------------------------------------------------
// 选择器与声明值（含自定义属性 token 流）全部走 css-tree；解析错误和被降级为
// Raw 的块内容（未支持的 nesting 等）直接失败，不静默跳过。检查是纯函数：
// 仓库文件与内存 fixture 同一路径，输出 文件 / selector / property / 违规依赖。
// 首批覆盖已收敛范围（.1/.2/.3）：共享 primitive 层、adapter 层、已迁移
// AI / backup / legacy 页面与 console 页面族。
// ZP-2026-0097.5 首批追加：chat.css / quick-input.css 纳入 raw color、
// 跨 surface alias 与 token 登记门禁；chat 与 console-toast 业务族从 adapter
// 层退役；页面重绘门禁增加本批已迁移 business chrome 类别（titlebar 按钮、
// 历史 row / menu、composer 图标 / route chip / route / attachment 菜单、
// 发送按钮、dialog 族、伙伴菜单入口、快捷输入 close / submit / textarea、
// console toast root / action / dismiss）。消息内容控件与舞台领域结构不属于
// 已迁移 chrome，不进入该类别；lab / playground / action-editor 等其余债务
// 仍留给后续批次，不做例外账本或数值评分。
// ZP-2026-0097.5 第二批（suite / gallery）追加：console-suite、
// console-assets-gallery、gallery-preview 三张 sheet 纳入 raw / alias / token /
// 重绘门禁。console-suite / console-assets-gallery 的 own namespace 是
// console：页面本地几何命名（--pet-console-suite-menu-top / -left 定位值、
// 消费 console 外壳的 --pet-console-image-preview-inset）合法，不改名、不
// 提升 ui canonical；但历史配色 alias（--pet-console-text / bg / surface /
// font 等回流）仍须在实现里实际清零（不走本门禁逐 token 豁免）。gallery-preview
// 活窗口 own 为空，删除全部 console / context alias。adapter 退役族追加
// suite-delete、suite-menu（含 trigger）、gallery-card menu / trigger，不能
// 借此禁所有 console 或 action-editor 消费者；business chrome 类别追加
// suite 菜单 / trigger、gallery 菜单 / trigger、gallery-preview name-input、
// 分页容器与 suite 卡根 + __status / __active-action / __details（选中 /
// 焦点 / 选中 tag / 禁用状态由共享 --selectable 与 tag--selected 变体承接）；
// 共享控件主体族新增 surface-card（已核对已迁页面无 pet-ui-surface-card
// 旧覆盖）。gallery caption / status / 图片 / stage 与 suite 卡 __preview /
// __coverage 等子领域结构属于领域内容，不是控件，不进入类别。
// ZP-2026-0097.5 批次 C（console family）追加：console-assistant-skills、
// console-divider、action-editor、action-editor-card、action-editor-picker
// 五张 sheet 纳入 raw / alias / token / 重绘门禁。assistant-skills 的
// --pet-console-* 配色 / 字体 alias 已在实现里逐项清零（own 为空）；
// divider / action-editor 族仍消费 console 外壳的合法 token（stage 几何、
// 迁移途中的配色 alias），own 记 ['console'] 而不是逐 token 豁免，也不
// 粗暴清零页面几何命名。action-editor 自身 namespace（--pet-action-editor-*）
// 不在跨面 alias 模式内，--pet-action-editor-preview-tile-size 等页面几何
// token 天然合法。分页按钮、预览玻璃按钮与 picker 图片底的 raw 色及页面级
// disabled / hover / focus 重绘同批删除，由共享 owner 接管。
// =============================================================================

interface SheetRule {
	file: string;
	selector: string; // 源码切片的选择器文本（不支持 nesting 改写）
	atRule: string; // '' 或 'media (max-width:520px)'
	declarations: csstree.Declaration[];
	subjects: string[]; // 主体（最后一个 compound，正向匹配）里的类名
	classes: string[]; // 选择器里出现的全部类名（含伪类参数与祖先）
}

const RAW_COLOR_FUNCTIONS = new Set([
	'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'device-cmyk',
]);
// transparent / currentcolor 是 CSS 语义关键字而非色板值；inherit / unset 等
// CSS-wide 关键字本来就不匹配 <color>。
const CSS_COLOR_SEMANTIC_KEYWORDS = new Set(['transparent', 'currentcolor']);

const CROSS_SURFACE_ALIAS_PATTERN = /^--pet-(?:console|chat|lab|ai|backup|legacy|menu|context-menu)-/;
// ZP-2026-0097.5 退役族：AI / backup / legacy（.3）+ chat 全族与 console-toast 全族（首批）；
// 第二批追加 suite-delete 全族、suite-menu（含 trigger）与 gallery-card menu / trigger。
// console 只退役以上族，不能借此禁止所有 pet-console-* / pet-action-editor-* 消费者
//（批次 I 后 adapter 已无业务消费者；action-editor tag-row 的专属变体已回到共享
// primitive，console field range / output 已上移共享 pet-ui-field 基线，compact textarea
// 随 traits quiet 迁移退役，由下方 adapter 闭合白名单锁定空消费者闭集）。
const RETIRED_ADAPTER_FAMILY_PATTERN = /^pet-(?:ai|backup|legacy|chat)-|^pet-console-toast(?:$|[-_])|^pet-console-suite-delete-|^pet-console-suite-menu(?:$|[-_])|^pet-gallery-card__menu(?:$|[-_])/;
const RETIRED_ADAPTER_PROPERTY_PATTERN = /^--pet-(?:ai|backup|legacy|chat)-|^--pet-console-toast[-_]|^--pet-console-suite-delete-|^--pet-console-suite-menu-|^--pet-gallery-card__menu-/;
const SHARED_CONTROL_CLASS_PATTERN = /^pet-ui-(?:button|icon-button|branch-button|pill-action|route-chip|input|text-input|search-input|search-field|borderless-textarea|textarea|select|menu|dialog|tag|secondary-window|field|modal|link-action|settings|surface-card)(?:$|[-_])/;
const BUSINESS_BUTTON_CLASS_PATTERN = /^pet-console-button(?:$|--)/;
const BUSINESS_WINDOW_CLASS_PATTERN = /^pet-(?:ai|chat|console|backup|legacy)-[a-z0-9-]*(?:dialog|modal)(?:$|__|--)/;
// ZP-2026-0097.5 已迁移 business chrome。首批：聊天 titlebar 图标按钮、历史
// row / menu、composer 图标按钮 / route chip / route 菜单 / 附件菜单、发送按钮
// （不含字形子元素）、伙伴舞台菜单入口；快捷输入 close / submit / textarea；
// console toast root 与子元素（不含 -region 布局壳）。
// 第二批：suite 菜单 / trigger、gallery 菜单 / trigger、gallery-preview
// name-input；suite 卡根 + __status / __active-action /
// __details（选中环 / 焦点环 / 选中 tag / 禁用态迁共享 --selectable /
// tag--selected / ghost disabled 变体），不含 __preview / __coverage 等子领域
// 结构。消息内容控件（pet-chat-message*、code-block、editor）、gallery
// caption / status / 图片 / stage 与舞台领域结构不属于已迁移 chrome，
// 不得加入此列表。gallery 分页容器已随共享 pet-ui-pagination 重设计整体退役。
// 批次 C 后续：action-editor 的隐藏原生筛选代理与材料菜单入口已复用共享
// select/menu-trigger 状态，不再由页面定义控件外壳；新增动作预览菜单入口同样只保留
// 定位与尺寸。
const MIGRATED_CHROME_CLASS_PATTERN = /^pet-chat-(?:titlebar-toolbar__button|history__row|history__menu|composer__icon-button|composer__route-chip|composer__route-menu|composer__attachment-menu|send|companion-stage__menu-trigger)$|^quick-input-surface__(?:close|submit|textarea)$|^pet-console-toast(?:$|__)|^pet-console-suite-menu(?:-trigger)?$|^pet-gallery-card__menu(?:-trigger)?$|^pet-gallery-preview-window__name-input$|^pet-console-suite-card(?:$|__(?:status|active-action|details))$|^pet-action-editor-(?:list-controls__filter-select|gallery-row__material-menu-trigger|create-group-page__menu-trigger)$/;

// --pet-ui- 命名空间三段式：系统尺度查 tokens.css 声明；theme canonical 族
// （content/surface/action/status/on-action/scrim/focus/field/disabled/bg/text/
// accent/danger/border/shadow/code 等）查 THEME_TOKEN_KEYS 闭集；组件参数只认
// 已知 primitive 参数族，且由 ui-primitives.css 显式声明或带 fallback 的
// var 输入登记（status-strip 是组件，其余 status-* 是 theme 族）。
// code 族（--pet-ui-code-surface / --pet-ui-code-text）是 canonical theme key，
// 不是组件参数。
const THEME_FAMILY_PATTERN = /^--pet-ui-(?:bg|sidebar-bg|surface|border|text|accent|danger|content|action|status(?!-strip)|on-action|scrim|focus|field-bg|disabled|shadow|overlay|dialog-surface|code)(?:$|-)/;
const COMPONENT_FAMILIES = [
	'borderless-textarea', 'branch-button', 'button', 'card', 'compact-empty', 'compact-field',
	'composer-surface', 'control', 'dialog', 'disclosure', 'field-feedback', 'icon-button',
	'list-row', 'menu-item', 'menu-trigger', 'modal', 'pill-action', 'route-chip', 'search-field',
	'search-input', 'secondary-window', 'segmented-control', 'select-menu', 'settings-block',
	'settings-group', 'settings-row', 'sidebar-action', 'sidebar-row', 'status-strip', 'tag',
];

function tokenFamily(key: string): 'scale' | 'theme' | 'component' | 'unknown' {
	if (SCALE_KEY_PATTERN.test(key)) return 'scale';
	if (THEME_FAMILY_PATTERN.test(key)) return 'theme';
	return COMPONENT_FAMILIES.some((family) => key.startsWith(`--pet-ui-${family}-`)) ? 'component' : 'unknown';
}

function parseSheet(file: string, content: string): SheetRule[] {
	const errors: string[] = [];
	const ast = csstree.parse(content, {
		positions: true,
		// var() fallback 与自定义属性 token 流都解析成可 walk 的节点，而不是 Raw。
		parseCustomProperty: true,
		onParseError: (error: Error) => errors.push(error.message),
	});
	const rules: SheetRule[] = [];
	const atRuleStack: string[] = [];

	csstree.walk(ast, {
		enter: (node: csstree.CssNode) => {
			if (node.type === 'Atrule') {
				atRuleStack.push(node.prelude ? `${node.name} ${csstree.generate(node.prelude).trim()}` : node.name);
				return;
			}
			if (node.type !== 'Rule' || !node.block || !node.prelude.loc) return;

			// 选择器保留源码切片；CSS nesting（&）不支持手工改写，直接失败。
			const selector = content.slice(node.prelude.loc.start.offset, node.prelude.loc.end.offset).trim();

			try {
				const selectorAst = csstree.parse(selector, { context: 'selectorList' }) as csstree.SelectorList;
				const classes: string[] = [];
				csstree.walk(selectorAst, {
					visit: 'ClassSelector',
					enter: (node: csstree.ClassSelector) => classes.push(node.name),
				});
				csstree.walk(selectorAst, {
					visit: 'NestingSelector',
					enter: () => errors.push(`${selector}: CSS nesting (&) is not supported by the boundary gate parser`),
				});
				for (const child of node.block.children) {
					if (child.type !== 'Declaration' && child.type !== 'Comment' && child.type !== 'Rule' && child.type !== 'Atrule') {
						errors.push(`${selector}: unparsed block content "${csstree.generate(child).slice(0, 40)}"`);
					}
				}
				rules.push({
					file,
					selector,
					atRule: atRuleStack.join(' && '),
					declarations: node.block.children.toArray().filter(
						(child): child is csstree.Declaration => child.type === 'Declaration',
					),
					subjects: selectorSubjects(selectorAst.children),
					classes,
				});
			} catch (error) {
				errors.push(`${selector}: ${(error as Error).message}`);
			}
		},
		leave: (node: csstree.CssNode) => {
			if (node.type === 'Atrule') atRuleStack.pop();
		},
	});

	if (errors.length > 0) {
		throw new Error(`${file} must be parseable CSS (css-tree): ${errors.join(' | ')}`);
	}

	return rules;
}

// 主体 = 最后一个 compound；:is/:where 参数按同一规则递归取其最后 compound
// （函数型伪类参数外层多包一个 SelectorList）；:not/:has 等排除或后代参数
// 不视作主体。
function selectorSubjects(list: csstree.List<csstree.CssNode> | null): string[] {
	if (!list) return [];
	const subjects: string[] = [];
	for (const node of list) {
		if (node.type === 'SelectorList') {
			subjects.push(...selectorSubjects(node.children));
			continue;
		}
		if (node.type !== 'Selector' || !node.children) continue;

		const parts = node.children.toArray();
		let lastCombinator = -1;
		parts.forEach((part, index) => {
			if (part.type === 'Combinator') lastCombinator = index;
		});
		for (const part of lastCombinator === -1 ? parts : parts.slice(lastCombinator + 1)) {
			if (part.type === 'ClassSelector') subjects.push(part.name);
			else if (part.type === 'PseudoClassSelector' && (part.name === 'is' || part.name === 'where')) {
				subjects.push(...selectorSubjects(part.children ?? null));
			}
		}
	}
	return subjects;
}

// 声明值遍历：parseCustomProperty 已把 var() fallback 与自定义属性 token 流
// 解析成可 walk 节点（字符串 / url 天然跳过）；此时仍出现的 Raw 只能是无法
// 解析的值，带上下文直接失败，不静默跳过。
function eachValueNode(rule: SheetRule, declaration: csstree.Declaration, visit: (node: csstree.CssNode) => void): void {
	const value = declaration.value;
	if (!value) return;
	csstree.walk(value, {
		enter: (node: csstree.CssNode) => {
			if (node.type === 'Raw') {
				throw new Error(`${rule.file} ${rule.selector} ${declaration.property}: unparseable value (${node.value.trim().slice(0, 40)})`);
			}
			visit(node);
		},
	});
}

function firstVarName(node: csstree.CssNode): { name: string; fallback: boolean } | null {
	if (node.type !== 'Function' || node.name.toLowerCase() !== 'var' || !node.children) return null;
	const first = node.children.first;
	if (!first || first.type !== 'Identifier') return null;
	return { name: first.name, fallback: node.children.toArray().length > 1 };
}

function isRawColorKeyword(node: csstree.Identifier): boolean {
	const name = node.name.toLowerCase();
	return !CSS_COLOR_SEMANTIC_KEYWORDS.has(name) && csstree.lexer.matchType('color', node).matched !== null;
}

type BoundaryRuleName =
	| 'raw-color'
	| 'cross-surface-alias'
	| 'retired-family-adapter'
	| 'page-control-restyle'
	| 'unregistered-token'
	| 'non-token-declaration';

interface BoundaryViolation {
	rule: BoundaryRuleName;
	file: string;
	selector: string;
	property: string;
	detail: string;
}

function violation(rule: BoundaryRuleName, entry: SheetRule, property: string, detail: string): BoundaryViolation {
	const selector = entry.atRule ? `${entry.selector} [${entry.atRule}]` : entry.selector;
	return { rule, file: entry.file, selector, property: property === '' ? '(selector)' : property, detail };
}

function formatBoundaryViolation(finding: BoundaryViolation): string {
	return `${finding.rule} | ${finding.file} | ${finding.selector} | ${finding.property} | ${finding.detail}`;
}

// 页面重写共享控件时拒绝的声明：color / background / border / focus / box-shadow /
// backdrop-filter
// 及对应组件变量（--pet-ui-*(color|bg|border|shadow|outline)）；border-radius、
// --pet-ui-button-radius、--pet-ui-menu-trigger-size 等几何上下文与
// z-index / width / min-height / 定位 / 响应式布局属于允许的布局声明。
// caret-color 例外：输入插入符是页面领域反馈（quick-input 等显式保留），
// 不属于共享控件外壳状态。
function isRejectedRestyleProperty(property: string): boolean {
	if (property.startsWith('--pet-ui-')) return /(?:color|bg|border|shadow|outline)$/.test(property);
	if (property === 'color' || (property.endsWith('-color') && property !== 'caret-color')) return true;
	if (property.startsWith('background')) return true;
	if (property.startsWith('border') && !property.includes('radius')) return true;
	if (property.startsWith('outline')) return true;
	if (property === 'box-shadow') return true;
	return property.includes('backdrop-filter');
}

function rawColorFindings(rules: SheetRule[]): BoundaryViolation[] {
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		for (const declaration of rule.declarations) {
			eachValueNode(rule, declaration, (node) => {
				if (node.type === 'Hash') findings.push(violation('raw-color', rule, declaration.property, `#${node.value}`));
				else if (node.type === 'Function' && RAW_COLOR_FUNCTIONS.has(node.name.toLowerCase())) findings.push(violation('raw-color', rule, declaration.property, `${node.name.toLowerCase()}()`));
				else if (node.type === 'Identifier' && isRawColorKeyword(node)) findings.push(violation('raw-color', rule, declaration.property, node.name.toLowerCase()));
			});
		}
	}
	return findings;
}

// ownNamespaces 声明该文件自己的页面命名空间（AI 页拥有 --pet-ai-*）。
function crossSurfaceAliasFindings(rules: SheetRule[], ownNamespaces: readonly string[]): BoundaryViolation[] {
	const own = ownNamespaces.length === 0 ? undefined : new RegExp(`^--pet-(?:${ownNamespaces.join('|')})-`);
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		for (const declaration of rule.declarations) {
			eachValueNode(rule, declaration, (node) => {
				const reference = firstVarName(node);
				if (reference && CROSS_SURFACE_ALIAS_PATTERN.test(reference.name) && !own?.test(reference.name)) {
					findings.push(violation('cross-surface-alias', rule, declaration.property, reference.name));
				}
			});
		}
	}
	return findings;
}

// 已从 adapter 层退役的 AI / backup / legacy（.3）与 chat / console-toast（.5）
// 业务族：任何选择器位置（含祖先、@media、新名字）或该族自定义属性声明都算回流。
function retiredFamilyFindings(rules: SheetRule[]): BoundaryViolation[] {
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		const hit = rule.classes.find((name) => RETIRED_ADAPTER_FAMILY_PATTERN.test(name));
		if (hit) findings.push(violation('retired-family-adapter', rule, '', hit));
		for (const declaration of rule.declarations) {
			if (RETIRED_ADAPTER_PROPERTY_PATTERN.test(declaration.property)) {
				findings.push(violation('retired-family-adapter', rule, declaration.property, declaration.property));
			}
		}
	}
	return findings;
}

// 主体是共享控件类、对应业务 button / 窗口类，或本批已迁移 business chrome
// 类别，却声明视觉外壳 / 状态。
function controlRestyleFindings(rules: SheetRule[]): BoundaryViolation[] {
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		const shared = rule.subjects.find((name) => SHARED_CONTROL_CLASS_PATTERN.test(name));
		const business = rule.subjects.find(
			(name) => BUSINESS_BUTTON_CLASS_PATTERN.test(name) || BUSINESS_WINDOW_CLASS_PATTERN.test(name),
		);
		const chrome = rule.subjects.find((name) => MIGRATED_CHROME_CLASS_PATTERN.test(name));
		if (!shared && !business && !chrome) continue;
		const reason = shared
			? `shared control ${shared}`
			: business ? `business control ${business}` : `business chrome ${chrome}`;
		for (const declaration of rule.declarations) {
			if (isRejectedRestyleProperty(declaration.property)) {
				findings.push(violation('page-control-restyle', rule, declaration.property, reason));
			}
		}
	}
	return findings;
}

interface UiTokenRegistry {
	scaleKeys: Set<string>;
	componentKeys: Set<string>;
}

function buildTokenRegistry(tokensRules: SheetRule[], primitivesRules: SheetRule[]): UiTokenRegistry {
	const scaleKeys = new Set<string>();
	for (const rule of tokensRules) {
		for (const declaration of rule.declarations) {
			if (tokenFamily(declaration.property) === 'scale') scaleKeys.add(declaration.property);
		}
	}

	const componentKeys = new Set<string>();
	for (const rule of primitivesRules) {
		for (const declaration of rule.declarations) {
			if (tokenFamily(declaration.property) === 'component') componentKeys.add(declaration.property);
			eachValueNode(rule, declaration, (node) => {
				const reference = firstVarName(node);
				if (reference && reference.fallback && tokenFamily(reference.name) === 'component') componentKeys.add(reference.name);
			});
		}
	}
	return { scaleKeys, componentKeys };
}

function tokenKeyFinding(rule: SheetRule, property: string, key: string, registry: UiTokenRegistry, isTokensSheet: boolean, declared: boolean): BoundaryViolation | null {
	const family = tokenFamily(key);
	if (family === 'scale') {
		if (!registry.scaleKeys.has(key)) return violation('unregistered-token', rule, property, `system scale key ${key} not declared in tokens.css`);
		if (declared && !isTokensSheet) return violation('unregistered-token', rule, property, `system scale key ${key} declared outside tokens.css`);
		return null;
	}
	if (family === 'theme') {
		if (!THEME_TOKEN_KEYS.includes(key)) return violation('unregistered-token', rule, property, `theme canonical key ${key} outside closed registry`);
		if (declared && !isTokensSheet) return violation('unregistered-token', rule, property, `theme canonical key ${key} declared outside tokens.css`);
		return null;
	}
	if (family === 'component') {
		if (isTokensSheet && declared) return violation('unregistered-token', rule, property, `component parameter ${key} does not belong in tokens.css`);
		if (!registry.componentKeys.has(key)) return violation('unregistered-token', rule, property, `component parameter ${key} not registered by ui-primitives.css`);
		return null;
	}
	return violation('unregistered-token', rule, property, `unknown --pet-ui- namespace ${key}`);
}

function tokenFindings(rules: SheetRule[], registry: UiTokenRegistry, isTokensSheet: boolean): BoundaryViolation[] {
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		for (const declaration of rule.declarations) {
			eachValueNode(rule, declaration, (node) => {
				const reference = firstVarName(node);
				if (!reference || !reference.name.startsWith('--pet-ui-')) return;
				const finding = tokenKeyFinding(rule, declaration.property, reference.name, registry, isTokensSheet, false);
				if (finding) findings.push(finding);
			});
			if (!declaration.property.startsWith('--pet-ui-')) continue;
			const finding = tokenKeyFinding(rule, declaration.property, declaration.property, registry, isTokensSheet, true);
			if (finding) findings.push(finding);
		}
	}
	return findings;
}

const repoRuleCache = new Map<string, SheetRule[]>();

function repoRules(name: string): SheetRule[] {
	const cached = repoRuleCache.get(name);
	if (cached) return cached;
	const sheet = name === 'src/styles/tokens.css'
		? { name, content: tokensStyles }
		: readOtherStylesheets().find((candidate) => candidate.name === name);
	if (!sheet) throw new Error(`boundary gates expect stylesheet ${name} to exist`);
	const rules = parseSheet(sheet.name, sheet.content);
	repoRuleCache.set(name, rules);
	return rules;
}

interface TokensScope {
	selector: string;
	keys: string[];
	declarations: Map<string, string>;
}

function tokensScopesFromRules(source: string, rules: SheetRule[]): TokensScope[] {
	const scopes: TokensScope[] = [];
	for (const rule of rules) {
		const declarations = new Map<string, string>();
		for (const declaration of rule.declarations) {
			const loc = declaration.value?.loc;
			declarations.set(declaration.property, loc ? source.slice(loc.start.offset, loc.end.offset).trim() : '');
		}
		// 不按“是否有 --pet-ui- 声明”过滤：background 之类的根级污染规则也必须
		// 进入作用域并由 nonTokenDeclarationFindings 报告，不能无声跳过。
		scopes.push({
			selector: rule.selector,
			keys: rule.declarations.map((declaration) => declaration.property).filter((key) => /^--pet-ui-[a-z0-9-]+$/.test(key)),
			declarations,
		});
	}
	return scopes;
}

// token 文件的规则只允许 --pet-ui- token 声明：背景等真实属性（如
// html { background: red } 根级污染）或非 token 自定义属性都算违规。
function nonTokenDeclarationFindings(rules: SheetRule[]): BoundaryViolation[] {
	const findings: BoundaryViolation[] = [];
	for (const rule of rules) {
		for (const declaration of rule.declarations) {
			if (!/^--pet-ui-[a-z0-9-]+$/.test(declaration.property)) {
				findings.push(violation('non-token-declaration', rule, declaration.property, declaration.property));
			}
		}
	}
	return findings;
}

const tokenScopes = tokensScopesFromRules(tokensStyles, repoRules('src/styles/tokens.css'));
const scaleScopes = tokenScopes.filter((scope) => scope.selector === ':root');
const themeScopes = tokenScopes.filter((scope) => scope.selector.includes('[data-pet-theme='));
const lightThemeScope = themeScopes.find((scope) => scope.selector.includes('[data-pet-theme="light"]'));

function getTokenDeclaration(scope: TokensScope, key: string): string {
	const value = scope.declarations.get(key);

	expect(value, `Expected ${key} declaration in tokens.css scope ${scope.selector}`).toBeDefined();

	return value ?? '';
}

// ZP-2026-0160：单次测试执行内复用 src 下 CSS 清单与内容。文件隔离模式下
// 每次运行（含 watch rerun）都重新评估本模块，缓存不会跨运行携带过期内容；
// 调用方均为只读遍历，这里返回浅拷贝防止意外改动缓存本体。
let otherStylesheetsCache: { name: string; content: string }[] | undefined;

function readOtherStylesheets(): { name: string; content: string }[] {
	if (otherStylesheetsCache) {
		return [...otherStylesheetsCache];
	}

	function readDirectory(directory: URL, relativeDirectory: string): { name: string; content: string }[] {
		return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
			const relativePath = `${relativeDirectory}${entry.name}`;
			if (entry.isDirectory()) {
				return readDirectory(new URL(`${entry.name}/`, directory), `${relativePath}/`);
			}
			if (!entry.isFile() || !entry.name.endsWith('.css') || relativePath === 'styles/tokens.css') {
				return [];
			}
			return [{
				name: `src/${relativePath}`,
				content: readFileSync(new URL(entry.name, directory), 'utf8'),
			}];
		});
	}

	otherStylesheetsCache = readDirectory(new URL('./', import.meta.url), '');
	return [...otherStylesheetsCache];
}

const EXPECTED_STYLE_IMPORTS = [
	'./styles/base.css',
	'./styles/tokens.css',
	'./styles/app-shell.css',
	'./styles/ui-primitives.css',
	'./styles/ui-primitive-adapters.css',
	'./styles/pet-speech-bubble.css',
	'./styles/pet-stage.css',
	'./styles/console.css',
	'./styles/console-ai-settings.css',
	'./styles/console-backup.css',
	'./styles/console-legacy-recovery.css',
	'./styles/console-divider.css',
	'./styles/console-traits.css',
	'./styles/console-suite.css',
	'./styles/console-responsive.css',
	'./styles/console-assistant-skills.css',
	'./styles/action-editor.css',
	'./styles/action-editor-card.css',
	'./styles/action-editor-picker-page.css',
	'./styles/action-editor-create-group.css',
	'./styles/action-editor-picker.css',
	'./styles/action-editor-material-pool.css',
	'./styles/console-assets-gallery.css',
	'./styles/console-gallery-clip-player.css',
	'./styles/console-action-templates.css',
	'./styles/playground.css',
	'./styles/playground-ui-governance.css',
	'./styles/action-authoring-workflow.css',
	'./styles/playground-motion-reel.css',
	'./styles/gallery-preview.css',
	'./styles/console-controls.css',
	'./styles/lab.css',
	'./styles/chat.css',
	'./styles/chat-assistant.css',
	'./styles/quick-input.css',
	'./styles/pet-reply-bubble.css',
	'./styles/assistant-space.css',
	'./styles/chat-story.css',
	'./styles/story-window.css',
	'./styles/resize-editor.css',
	'./styles/responsive.css',
	'./styles/motion-keyframes.css',
	'./styles/window-chrome.css',
];

function normalizedCss(source: string): string {
	return csstree.generate(csstree.parse(source));
}

const expectedEntrypoint = EXPECTED_STYLE_IMPORTS.map((path) => `@import "${path}";`).join('\n');

describe('styles entrypoint contract', () => {
	it('loads exactly the documented style sequence', () => {
		expect(normalizedCss(stylesEntrypoint)).toBe(normalizedCss(expectedEntrypoint));
	});

	it.each([
		'@import "./styles/base.css";',
		"@import './styles/extra.css';",
		'@import url("./styles/extra.css");',
		'@import "./styles/extra.css" screen;',
		'.extra { color: red; }',
	])('rejects additional entrypoint content: %s', (extra) => {
		expect(normalizedCss(`${expectedEntrypoint}\n${extra}`)).not.toBe(normalizedCss(expectedEntrypoint));
	});

	it('normalizes harmless whitespace, quotes and comments without dropping imports', () => {
		const equivalent = EXPECTED_STYLE_IMPORTS.map((path) => `/* layer */ @import '${path}' ;`).join('\n');
		expect(normalizedCss(equivalent)).toBe(normalizedCss(expectedEntrypoint));
	});

	it('keeps Lab on shared UI primitives instead of redefining base controls', () => {
		expect(labStyles).not.toMatch(/\.pet-lab-hero\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-grid\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-panel\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-button\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-button--primary\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-field\s+(?:input|textarea)\b/);
		expect(labStyles).not.toMatch(/\.pet-lab-field\s+(?:input|textarea):focus\b/);

		const forbiddenBaseShellDeclarations = [
			/\.pet-lab-panel\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-panel\s*\{[^}]*\bbackground\s*:/,
			/\.pet-lab-panel\s*\{[^}]*\bborder-radius\s*:/,
			/\.pet-lab-task\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-task\s*\{[^}]*\bbackground\s*:/,
			/\.pet-lab-package-review\s*\{[^}]*\bborder\s*:/,
			/\.pet-lab-package-review\s*\{[^}]*\bbackground\s*:/,
		];

		for (const declaration of forbiddenBaseShellDeclarations) {
			expect(labStyles).not.toMatch(declaration);
		}
	});

	it('lets large action authoring stages show runtime motion without clipping', () => {
		expect(actionEditorStyles).toMatch(
			/\.pet-action-editor-action-card__runtime-preview-stage\.pet-stage\[data-console-pet-stage-variant="authoring-main"\]\s*\{[^}]*\boverflow:\s*visible;/,
		);
	});
});

describe('semantic token contract', () => {
	it('splits system scale and theme values into separate scopes', () => {
		expect(scaleScopes, 'tokens.css must declare exactly one plain :root system scale scope').toHaveLength(1);
		expect(themeScopes.map((scope) => scope.selector.replace(/\s+/g, ' '))).toEqual([
			':root, :root[data-pet-theme="light"]',
			':root[data-pet-theme="dark"]',
		]);
		expect(lightThemeScope, 'tokens.css must declare the light theme scope').toBeDefined();

		// 默认（未设置 data-pet-theme）必须解析到 light：light 作用域选择器需包含纯 :root。
		expect(
			lightThemeScope?.selector.split(',').map((part) => part.trim()),
			'light theme scope must also match plain :root so the default theme resolves to light',
		).toContain(':root');

		const scaleScope = scaleScopes[0] as TokensScope;

		for (const key of scaleScope.keys) {
			expect(SCALE_KEY_PATTERN.test(key), `plain :root must only hold system scale keys, found ${key}`).toBe(true);
		}

		for (const scope of themeScopes) {
			for (const key of scope.keys) {
				expect(SCALE_KEY_PATTERN.test(key), `theme scope must not redefine system scale key ${key}`).toBe(false);
			}
		}

		// tokens.css 只声明 token：任何作用域都不填充背景等真实属性。
		expect(
			nonTokenDeclarationFindings(repoRules('src/styles/tokens.css')).map(formatBoundaryViolation),
			'tokens.css must only declare tokens',
		).toEqual([]);
	});

	it('declares every token key at most once per scope', () => {
		for (const scope of tokenScopes) {
			const duplicatedKeys = scope.keys.filter((key, index) => scope.keys.indexOf(key) !== index);

			expect(duplicatedKeys, `scope ${scope.selector} duplicates keys`).toEqual([]);
		}
	});

	it('keeps the canonical theme key set complete and registration closed per theme', () => {
		// light / dark 覆盖同一闭集，不通过回落浅色掩盖漏项。
		for (const scope of themeScopes) {
			const declaredKeys = new Set(scope.keys);

			for (const key of THEME_TOKEN_KEYS) {
				expect(declaredKeys.has(key), `theme scope ${scope.selector} is missing canonical key ${key}`).toBe(true);
			}

			for (const key of declaredKeys) {
				expect(THEME_TOKEN_KEYS.includes(key), `theme scope ${scope.selector} declares unregistered key ${key}`).toBe(true);
			}
		}
	});

	it('defines theme tokens only in tokens.css', () => {
		for (const sheet of readOtherStylesheets()) {
			for (const key of THEME_TOKEN_KEYS) {
				expect(
					sheet.content,
					`${sheet.name} must not define theme token ${key}`,
				).not.toMatch(new RegExp(`${key}\\s*:`));
			}
		}
	});

	it('keeps shared tokens free of page alias dependencies', () => {
		for (const scope of tokenScopes) {
			for (const [key, value] of scope.declarations) {
				expect(value, `token ${key} must not reference page aliases`).not.toMatch(/--pet-(console|chat|lab)-/);
			}
		}
	});

	it('keeps light desktop speech on the plain raised surface without a highlight', () => {
		const light = lightThemeScope as TokensScope;
		expect(getTokenDeclaration(light, '--pet-ui-surface-desktop-bubble')).toBe('var(--pet-ui-surface-raised)');
		expect(getTokenDeclaration(light, '--pet-ui-surface-desktop-bubble-highlight')).toBe('none');
	});

	it('derives accent and danger transparency from their base tokens', () => {
		expect(lightThemeScope).toBeDefined();
		const theme = lightThemeScope as TokensScope;

		expect(getTokenDeclaration(theme, '--pet-ui-focus-ring')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)\s+10%,\s*transparent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-focus-outline')).toMatch(/var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-focus-field-outline')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)\s+72%,\s*white\s+28%\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-action-selected-bg')).toMatch(/color-mix\(in srgb, var\(--pet-ui-accent\)/);
		expect(getTokenDeclaration(theme, '--pet-ui-action-primary')).toBe('var(--pet-ui-accent)');
		expect(getTokenDeclaration(theme, '--pet-ui-action-primary-hover')).toBe('var(--pet-ui-accent-hover)');
		expect(getTokenDeclaration(theme, '--pet-ui-action-pressed')).toBe('var(--pet-ui-accent-hover)');
		expect(getTokenDeclaration(theme, '--pet-ui-status-success')).toBe('var(--pet-ui-accent-hover)');

		for (const key of ['--pet-ui-danger-soft', '--pet-ui-danger-border', '--pet-ui-danger-border-strong'] as const) {
			expect(getTokenDeclaration(theme, key)).toMatch(/color-mix\(in srgb, var\(--pet-ui-danger\)/);
		}

		for (const key of [
			'--pet-ui-status-danger',
			'--pet-ui-status-danger-hover',
			'--pet-ui-status-danger-soft',
			'--pet-ui-status-danger-border',
			'--pet-ui-status-danger-border-strong',
		] as const) {
			expect(getTokenDeclaration(theme, key)).toMatch(/var\(--pet-ui-danger/);
		}
	});

	it.each(themeScopes)('keeps scrim, shadows and on-action independent in $selector', (theme) => {
		for (const key of [
			'--pet-ui-scrim',
			'--pet-ui-scrim-strong',
			'--pet-ui-shadow-soft',
			'--pet-ui-shadow-card',
			'--pet-ui-shadow-surface',
			'--pet-ui-shadow-dialog',
			'--pet-ui-shadow-secondary-window',
			'--pet-ui-shadow-toast',
			'--pet-ui-shadow-tooltip',
		] as const) {
			const value = getTokenDeclaration(theme, key);
			expect(value, `${key} must be an independent dark color`).toMatch(/rgba\((?:0, 0, 0|29, 29, 31|15, 23, 42),/);
			expect(value, `${key} must not derive from content colors`).not.toContain('var(');
		}
		expect(getTokenDeclaration(theme, '--pet-ui-on-action')).toBe('#ffffff');
	});

	it('keeps theme branches out of page CSS and the document canvas transparent', () => {
		for (const sheet of readOtherStylesheets()) {
			if (sheet.name !== 'src/styles/base.css') {
				expect(sheet.content, `${sheet.name} must consume tokens, not branch on themes`).not.toContain('data-pet-theme');
			}
		}
		const rules = repoRules('src/styles/base.css');
		const themeRules = rules.filter((rule) => rule.selector.includes('data-pet-theme'));
		expect(themeRules.map((rule) => rule.selector)).toEqual([':root[data-pet-theme="dark"] #app']);
		expect(themeRules[0].declarations.map((node) => csstree.generate(node))).toEqual(['color-scheme:dark']);
		const root = rules.find((rule) => rule.selector === ':root')!;
		expect(root.declarations.map((node) => csstree.generate(node))).toContain('color-scheme:light');
		for (const rule of rules.filter((rule) => rule.selector === ':root' || rule.selector.includes('html,'))) {
			expect(rule.declarations.filter((declaration) => declaration.property === 'background').map((node) => csstree.generate(node)))
				.toEqual(['background:transparent']);
		}
	});
});

// =============================================================================
// ZP-2026-0097.6 门禁 wiring + fixture 自测（与仓库文件同一检查路径）
// ZP-2026-0097.5 首批把 chat / quick-input 纳入 raw color、alias 与 token 登记，
// 并把两页加入页面重绘门禁的受检 sheet。
// 第二批把 console-suite / console-assets-gallery / gallery-preview 纳入同类
// 门禁。console-suite / console-assets-gallery 的 own namespace 是 console：
// 页面几何命名（suite-menu 定位值、image-preview-inset 输入）合法，历史配色
// alias 由实现实际清零；gallery-preview 活窗口 own 为空，不保留任何
// console / context alias。
// 批次 C 把 console-assistant-skills / console-divider / action-editor /
// action-editor-card / action-editor-picker 纳入同类门禁：assistant-skills
// 配色 / 字体 alias 实际清零（own 为空）；批次 E 又清零 divider / action-editor
// 族的颜色 / 字体 alias。四张 sheet 的 own 仍是 console，仅用于 stage 几何 /
// motion token；canonical visual gate 单独禁止旧颜色 / 字体 alias，页面自身
// namespace 不在跨面 alias 模式内。
// ZP-2026-0097 批次 G1（clean pages）把 action-editor-picker-page /
// assistant-space / playground-ui-governance / story-window 从 acknowledgedDebt
// 提升为 gated：四张 sheet 现状已验证零 raw color、零跨面 alias、零控件重绘，
// own namespace 为空，只消费 --pet-ui-* canonical / component token；纳入
// raw / alias / 重绘闭集时不新增 chrome 类别、own namespace 或豁免。
// 批次 G2 把 console-traits 的视觉 alias 清零并纳入 console-family alias / repaint
// 闭集，但保留 avatar crop 的领域 raw；批次 G3 清掉 playground 的 console shim。
// =============================================================================

// ZP-2026-0097 批次 G1 clean-page sheet：action-editor-picker-page、
// assistant-space、playground-ui-governance、story-window 现状已验证零 raw
// color / 零跨面 alias / 零控件重绘，own namespace 为空，只消费 --pet-ui-*
// token；提升为 gated 后由 raw / alias / 重绘闭集锁定，不新增豁免。
const CLEAN_PAGE_SHEET_NAMES = [
	'action-editor-picker-page', 'assistant-space', 'playground-ui-governance', 'story-window',
] as const;
const MIGRATED_PLAYGROUND_SHEET_NAMES = ['playground'] as const;
const RAW_COLOR_SHEET_NAMES = [
	'ui-primitives', 'console-ai-settings', 'console-backup', 'console-legacy-recovery',
	'chat', 'quick-input', 'console-suite', 'console-assets-gallery', 'gallery-preview',
	'console-gallery-clip-player',
	'console-assistant-skills', 'console-divider', 'action-editor', 'action-editor-card', 'action-editor-picker',
	'console', 'action-editor-create-group', 'action-editor-material-pool',
	'console-action-templates',
	// ZP-2026-0097 review convergence: production chat extensions, Lab, reply bubble,
	// and the shared custom titlebar now consume canonical theme values as well.
	'chat-assistant', 'chat-story', 'lab', 'pet-reply-bubble', 'pet-speech-bubble', 'window-chrome',
	...CLEAN_PAGE_SHEET_NAMES,
	...MIGRATED_PLAYGROUND_SHEET_NAMES,
] as const;
const ALIAS_SCOPES: readonly (readonly [string, readonly string[]])[] = [
	['tokens', []],
	['ui-primitives', []],
	['console-ai-settings', ['ai']],
	['console-backup', ['backup']],
	['console-legacy-recovery', ['legacy']],
	['chat', ['chat']],
	['quick-input', []],
	['console-suite', ['console']],
	['console-assets-gallery', ['console']],
	['console-gallery-clip-player', []],
	['gallery-preview', []],
	// ZP-2026-0097.5 批次 C：assistant-skills 的 --pet-console-* 配色 / 字体
	// alias 已逐项替换为 --pet-ui-* canonical / semantic，own 为空即可断言零回流。
	['console-assistant-skills', []],
	['console', ['console']],
	['action-editor-create-group', ['console']],
	['action-editor-material-pool', []],
	// divider / action-editor 族仍消费少量 console 几何 token，own 暂保留
	// 为 console；颜色 / 字体 alias 与 motion token 由下方 canonical gate 收紧。
	// --pet-action-editor-* 自身 namespace 不在跨面 alias 模式内，页面几何 token 不受影响。
	['console-divider', ['console']],
	['action-editor', ['console']],
	['action-editor-card', ['console']],
	['action-editor-picker', ['console']],
	['console-action-templates', []],
	// 批次 G1：四张 clean-page sheet own 为空，页面没有需要保留的业务
	// namespace，console / chat 等任何跨面 alias 都是回流。
	['action-editor-picker-page', []],
	['assistant-space', []],
	['playground-ui-governance', []],
	['story-window', []],
	// Review convergence: these production sheets must not reintroduce a page alias.
	['chat-assistant', []],
	['chat-story', []],
	['lab', ['lab']],
	['pet-reply-bubble', []],
	['pet-speech-bubble', []],
	// 批次 G2：traits 继续消费 stage / row 几何 console token，own 保留 console；
	// 视觉 alias 已清零，由 console-family canonical gate 单独守护。
	['console-traits', ['console']],
	// 批次 G3：playground 不再声明或消费 console alias。
	['playground', []],
];
const MIGRATED_CONSOLE_PAGE_SHEET_NAMES = [
	'console', 'console-controls', 'console-ai-settings', 'console-backup', 'console-legacy-recovery',
	'console-responsive', 'responsive',
] as const;
const MIGRATED_CHAT_QUICK_PAGE_SHEET_NAMES = ['chat', 'quick-input', 'chat-assistant'] as const;
const MIGRATED_SUITE_GALLERY_PAGE_SHEET_NAMES = ['console-suite', 'console-assets-gallery', 'console-gallery-clip-player', 'gallery-preview'] as const;
const MIGRATED_CONSOLE_FAMILY_SHEET_NAMES = [
	'console-assistant-skills', 'console-divider', 'action-editor', 'action-editor-card', 'action-editor-picker',
	'console', 'action-editor-create-group', 'action-editor-material-pool', 'console-traits',
	'console-action-templates',
] as const;
// console-traits 的 avatar crop dialog 是 body-hosted 领域窗口：它保留
// `--pet-ui-secondary-window-*` 密度输入与裁切专属外壳，不把该领域窗口误判为
// 已迁移的 shared control repaint；traits 的视觉 alias 仍由上面的 canonical gate 守护。
const MIGRATED_CONSOLE_FAMILY_REPAINT_SHEET_NAMES = [
	'console-assistant-skills', 'console-divider', 'action-editor', 'action-editor-card', 'action-editor-picker',
	'console', 'action-editor-create-group', 'action-editor-material-pool',
	'console-action-templates',
] as const;
const CONSOLE_VISUAL_ALIAS_PATTERN = /^--pet-console-(?:bg|sidebar-bg|surface(?:-strong|-soft)?|border(?:-strong)?|text|muted|subtle|accent|hover|shadow|font-(?:display|body|mono|ui))(?:$|-)/;
const PAGE_REPAINT_SHEET_NAMES = [
	...MIGRATED_CONSOLE_PAGE_SHEET_NAMES,
	...MIGRATED_CHAT_QUICK_PAGE_SHEET_NAMES,
	...MIGRATED_SUITE_GALLERY_PAGE_SHEET_NAMES,
	...MIGRATED_CONSOLE_FAMILY_REPAINT_SHEET_NAMES,
	...CLEAN_PAGE_SHEET_NAMES,
	...MIGRATED_PLAYGROUND_SHEET_NAMES,
] as const;
const repoSheet = (name: string): SheetRule[] => repoRules(`src/styles/${name}.css`);
const ALL_STYLE_SHEET_NAMES = [
	'src/styles/tokens.css',
	...readOtherStylesheets().map((sheet) => sheet.name),
];
const STYLE_SHEET_CLASSIFICATIONS = {
	gated: new Set([
		'src/styles.css',
		'src/styles/tokens.css',
		'src/styles/ui-primitives.css',
		'src/styles/ui-primitive-adapters.css',
		'src/styles/console.css',
		'src/styles/console-controls.css',
		'src/styles/console-ai-settings.css',
		'src/styles/console-backup.css',
		'src/styles/console-legacy-recovery.css',
		'src/styles/console-responsive.css',
		'src/styles/responsive.css',
		'src/styles/chat.css',
		'src/styles/quick-input.css',
		'src/styles/console-suite.css',
		'src/styles/console-assets-gallery.css',
		'src/styles/console-gallery-clip-player.css',
		// 动作模板查看器页（console-action-templates）：新 console 页面 sheet，
		// 只消费 --pet-ui-* token 与自身 --console-action-templates-* 命名。
		'src/styles/console-action-templates.css',
		'src/styles/gallery-preview.css',
		'src/styles/console-assistant-skills.css',
		'src/styles/console-divider.css',
		'src/styles/action-editor.css',
		'src/styles/action-editor-card.css',
		'src/styles/action-editor-picker.css',
		'src/styles/action-editor-create-group.css',
		'src/styles/action-editor-material-pool.css',
		// ZP-2026-0097 批次 G2/G3：traits 视觉 alias 与 playground shim 已收口；
		// traits 的 crop overlay raw 仍由领域 owner 负责，不进入 raw 闭集。
		'src/styles/console-traits.css',
		'src/styles/playground.css',
		// ZP-2026-0097 批次 G1 提升的 clean-page sheet
		'src/styles/action-editor-picker-page.css',
		'src/styles/assistant-space.css',
		'src/styles/playground-ui-governance.css',
		// README 动效片段页：只给 playground 的录制场景排布，消费 --pet-ui-* token。
		'src/styles/playground-motion-reel.css',
		'src/styles/story-window.css',
		// Review convergence: production chat extensions, Lab, reply bubble and
		// custom titlebar are now covered by the raw-color gate.
		'src/styles/chat-assistant.css',
		'src/styles/chat-story.css',
		'src/styles/lab.css',
		'src/styles/pet-reply-bubble.css',
		'src/styles/pet-speech-bubble.css',
	]),
	domain: new Set([
		'src/styles/base.css',
		'src/styles/app-shell.css',
		'src/styles/pet-stage.css',
		'src/styles/resize-editor.css',
		'src/styles/window-chrome.css',
		'src/styles/motion-keyframes.css',
	]),
	acknowledgedDebt: new Set([
		'src/styles/action-authoring-workflow.css',
		// Legacy file link retained for historical blueprint records.
		'src/styles/playground-action-orchestration-workflow.css',
	]),
} as const;

describe('UI boundary gates (ZP-2026-0097.6)', () => {
	it('classifies every stylesheet so new surfaces cannot bypass governance', () => {
		const categories = Object.entries(STYLE_SHEET_CLASSIFICATIONS);
		const discovered = new Set(ALL_STYLE_SHEET_NAMES);
		const declared = new Map<string, string[]>();
		for (const [category, names] of categories) {
			for (const name of names) {
				const owners = declared.get(name) ?? [];
				owners.push(category);
				declared.set(name, owners);
			}
		}
		const missing = [...discovered].filter((name) => !declared.has(name));
		const unknown = [...declared.keys()].filter((name) => !discovered.has(name));
		const duplicated = [...declared.entries()]
			.filter(([, owners]) => owners.length > 1)
			.map(([name, owners]) => `${name}: ${owners.join(', ')}`);

		expect(missing, 'every stylesheet must have an intentional governance category').toEqual([]);
		expect(unknown, 'governance categories must point to existing stylesheets').toEqual([]);
		expect(duplicated, 'each stylesheet must have exactly one governance category').toEqual([]);
	});

	it('keeps shared primitives and migrated pages free of raw colors', () => {
		const findings = RAW_COLOR_SHEET_NAMES.flatMap((name) => rawColorFindings(repoSheet(name)));

		expect(findings.map(formatBoundaryViolation), 'raw color gate findings').toEqual([]);
	}, 30_000);

	it('keeps shared layers and migrated pages off cross-surface aliases', () => {
		const findings = ALIAS_SCOPES.flatMap(([name, ownNamespaces]) =>
			crossSurfaceAliasFindings(repoSheet(name), ownNamespaces));

		expect(findings.map(formatBoundaryViolation), 'cross-surface alias gate findings').toEqual([]);
	}, 30_000);

	it('keeps console-family color and font consumers on canonical UI tokens', () => {
		const findings: string[] = [];
		for (const sheetName of MIGRATED_CONSOLE_FAMILY_SHEET_NAMES) {
			for (const rule of repoSheet(sheetName)) {
				for (const declaration of rule.declarations) {
					eachValueNode(rule, declaration, (node) => {
						const reference = firstVarName(node);
						if (reference && CONSOLE_VISUAL_ALIAS_PATTERN.test(reference.name)) {
							findings.push(`${sheetName} | ${rule.selector} | ${declaration.property} | ${reference.name}`);
						}
					});
				}
			}
		}

		expect(findings, 'legacy console visual aliases').toEqual([]);
	});

	it('keeps the app shell free of retired console visual aliases (ZP-2026-0097.5 批次 L)', () => {
		// alias 转发层已从 app-shell.css 终局删除：既不允许重新声明
		// --pet-console-* 视觉 alias，也不允许 shell 消费者绕回旧名字；
		// 该前缀仅保留 navigation / titlebar / stage 等几何 token。
		const findings: string[] = [];
		for (const rule of repoSheet('app-shell')) {
			for (const declaration of rule.declarations) {
				if (CONSOLE_VISUAL_ALIAS_PATTERN.test(declaration.property)) {
					findings.push(`${rule.selector} | declares ${declaration.property}`);
				}
				eachValueNode(rule, declaration, (node) => {
					const reference = firstVarName(node);
					if (reference && CONSOLE_VISUAL_ALIAS_PATTERN.test(reference.name)) {
						findings.push(`${rule.selector} | ${declaration.property} | ${reference.name}`);
					}
				});
			}
		}

		expect(findings, 'app-shell retired console visual aliases').toEqual([]);
	});

	it('keeps retired AI/backup/legacy/chat/console-toast/suite/gallery families out of the primitive adapter layer', () => {
		expect(retiredFamilyFindings(repoSheet('ui-primitive-adapters')).map(formatBoundaryViolation), 'retired family gate findings').toEqual([]);
	});

	it('keeps ui-primitive-adapters.css a closed whitelist of live adapter consumers', () => {
		// ZP-2026-0097 review convergence：action-editor tag 变体已回到共享 primitive，
		// adapter 当前不再保留业务视觉消费者。
		// console field range / output 已上移共享 pet-ui-field 基线，compact
		// textarea 已随 traits quiet 迁移退役，已删除家族不得回流；新增或退役
		// adapter 消费者必须同步修改这份闭集，不允许借退役族之外的新业务视觉回到 adapter。
		const allowedSelectors: string[] = [];
		const selectors = repoSheet('ui-primitive-adapters').flatMap((rule) => {
			const selectorList = csstree.parse(rule.selector, { context: 'selectorList' }) as csstree.SelectorList;
			return selectorList.children.toArray().map((node) => csstree.generate(node));
		});

		expect([...selectors].sort(), 'adapter closed selector whitelist').toEqual([...allowedSelectors].sort());
	});

	it('keeps migrated console, chat, quick-input, suite, gallery, console-family and clean pages from restyling shared control shells and states', () => {
		const findings = PAGE_REPAINT_SHEET_NAMES.flatMap((name) => controlRestyleFindings(repoSheet(name)));

		expect(findings.map(formatBoundaryViolation), 'page control restyle gate findings').toEqual([]);
	});

	it('keeps console action template variables local to their owning sheet', () => {
		const namespace = '--console-action-templates-';
		const namespacePattern = new RegExp(`^${namespace}`);
		const owner = repoSheet('console-action-templates');
		const declared = new Set(owner.flatMap((rule) => rule.declarations
			.filter((declaration) => namespacePattern.test(declaration.property))
			.map((declaration) => declaration.property)));
		const external: string[] = [];
		for (const sheetName of ALL_STYLE_SHEET_NAMES) {
			if (sheetName === 'src/styles.css') continue;
			const shortName = sheetName === 'src/styles/tokens.css'
				? 'tokens'
				: sheetName.replace(/^src\/styles\//, '').replace(/\.css$/, '');
			for (const rule of repoSheet(shortName)) {
				for (const declaration of rule.declarations) {
					if (sheetName !== 'src/styles/console-action-templates.css' && namespacePattern.test(declaration.property)) {
						external.push(`${sheetName} | ${rule.selector} | ${declaration.property}`);
					}
					eachValueNode(rule, declaration, (node) => {
						const reference = firstVarName(node);
						if (reference && namespacePattern.test(reference.name) &&
							(sheetName !== 'src/styles/console-action-templates.css' || !declared.has(reference.name))) {
							external.push(`${sheetName} | ${rule.selector} | ${declaration.property} | ${reference.name}`);
						}
					});
				}
			}
		}
		expect(external, 'action template local namespace ownership').toEqual([]);
	});

	it('keeps the --pet-ui- namespace registered and owned by the shared layer', () => {
		const registry = buildTokenRegistry(repoSheet('tokens'), repoSheet('ui-primitives'));
		// canonical / 尺度闭集与作用域纯度由上方既有测试保证；这里断言三类登记
		// 不互相冒充：modal-scrim-bg 只以 primitives 的 fallback 输入登记。
		expect(registry.scaleKeys.has('--pet-ui-space-4')).toBe(true);
		expect(registry.componentKeys.has('--pet-ui-button-min-height')).toBe(true);
		expect(registry.componentKeys.has('--pet-ui-modal-scrim-bg')).toBe(true);
		expect(registry.componentKeys.has('--pet-ui-accent')).toBe(false);

		const scopes = ALL_STYLE_SHEET_NAMES.map((name) => [name, name === 'src/styles/tokens.css'] as const);
		const findings = scopes.flatMap(([name, isTokensSheet]) => tokenFindings(repoRules(name), registry, isTokensSheet));

		expect(findings.map(formatBoundaryViolation), 'token registry gate findings').toEqual([]);
	});
});

describe('UI boundary gate fixtures', () => {
	const rows = (findings: BoundaryViolation[]) => findings.map((finding) => [finding.selector, finding.property, finding.detail]);
	const run = (finder: (rules: SheetRule[]) => BoundaryViolation[], file: string, source: string) =>
		rows(finder(parseSheet(file, source)));

	it('raw color: flags named colors, modern functions, hex, custom property backflow and fallback literals', () => {
		expect(run(rawColorFindings, 'fixture:raw.css', `
/* 注释里的 #ff0000 与 rgba(0, 0, 0, 1) 不是声明值 */
.pet-fixture-card { color: crimson; background: linear-gradient(180deg, #ffffff, oklch(0.9 0.02 200)); border-color: color(display-p3 1 0 0); border-left-color: red; --pet-fixture-tint: lab(50% 40 59); --pet-fixture-ink: rebeccapurple; }
.pet-fixture-card::after { content: "rgba(9, 9, 9, 0.9) 与 red 只是字符串"; }
.pet-fixture-logo { background-image: url("data:image/svg+xml;utf8,<svg fill='#ff0000'/>"); }
.pet-fixture-fallback { background: var(--pet-ui-surface, red); --pet-fixture-tint: var(--pet-ui-text, oklch(0.5 0.1 20)); }
`)).toEqual([
			['.pet-fixture-card', 'color', 'crimson'],
			['.pet-fixture-card', 'background', '#ffffff'],
			['.pet-fixture-card', 'background', 'oklch()'],
			['.pet-fixture-card', 'border-color', 'color()'],
			['.pet-fixture-card', 'border-left-color', 'red'],
			['.pet-fixture-card', '--pet-fixture-tint', 'lab()'],
			['.pet-fixture-card', '--pet-fixture-ink', 'rebeccapurple'],
			['.pet-fixture-fallback', 'background', 'red'],
			['.pet-fixture-fallback', '--pet-fixture-tint', 'oklch()'],
		]);

		// var() / color-mix() 的 token 派生（含多层 fallback）与 transparent /
		// currentcolor / inherit / unset 等 CSS 语义关键字不算裸颜色。
		expect(run(rawColorFindings, 'fixture:raw-clean.css', `
.pet-fixture-clean { color: var(--pet-ui-content-primary); background: color-mix(in srgb, var(--pet-ui-accent) 10%, transparent); outline: var(--pet-ui-focus-outline); }
.pet-fixture-clean--plain { background: transparent; border-color: currentcolor; border-bottom-color: inherit; text-decoration-color: unset; }
.pet-fixture-clean--fallback { background: var(--pet-ui-surface, var(--pet-ui-surface-strong)); color: var(--pet-ui-text, color-mix(in srgb, var(--pet-ui-content) 60%, transparent)); border-color: var(--pet-ui-border, currentcolor); }
`)).toEqual([]);

		// ZP-2026-0097.5 批次 C 负例：divider / action-editor 玻璃表面里的
		// Apple Blue、白色透明层与暗色 tooltip 底都在消灭范围内；token /
		// color-mix 派生才是合法形态。
		expect(run(rawColorFindings, 'fixture:console-family-raw.css', `
.pet-fixture-divider-line { border-top: 1px solid rgba(29, 29, 31, 0.48); box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.44); }
.pet-fixture-zone { background: linear-gradient(180deg, rgba(0, 113, 227, 0.16), rgba(0, 113, 227, 0.05)); }
.pet-fixture-glass { background: rgba(255, 255, 255, 0.86); border-color: rgba(255, 255, 255, 0.72); }
.pet-fixture-tooltip { background: rgba(29, 29, 31, 0.88); color: #ffffff; }
`)).toEqual([
			['.pet-fixture-divider-line', 'border-top', 'rgba()'],
			['.pet-fixture-divider-line', 'box-shadow', 'rgba()'],
			['.pet-fixture-zone', 'background', 'rgba()'],
			['.pet-fixture-zone', 'background', 'rgba()'],
			['.pet-fixture-glass', 'background', 'rgba()'],
			['.pet-fixture-glass', 'border-color', 'rgba()'],
			['.pet-fixture-tooltip', 'background', 'rgba()'],
			['.pet-fixture-tooltip', 'color', '#ffffff'],
		]);
	});

	it('cross-surface alias: flags other surfaces and alias backflow inside fallbacks', () => {
		const source = `
.pet-fixture-ai-card { color: var(--pet-console-muted, var(--pet-ui-text-muted)); background: var(--pet-ai-accent-softer); border-top: 1px solid var(--pet-context-menu-border); --pet-fixture-ink: var(--pet-ui-text, var(--pet-chat-text)); }
`;

		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:ai-page.css', source), ['ai']))).toEqual([
			['.pet-fixture-ai-card', 'color', '--pet-console-muted'],
			['.pet-fixture-ai-card', 'border-top', '--pet-context-menu-border'],
			['.pet-fixture-ai-card', '--pet-fixture-ink', '--pet-chat-text'],
		]);

		// 共享层视角：--pet-ai-* 同样是页面 alias。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:shared.css', source), []))).toEqual([
			['.pet-fixture-ai-card', 'color', '--pet-console-muted'],
			['.pet-fixture-ai-card', 'background', '--pet-ai-accent-softer'],
			['.pet-fixture-ai-card', 'border-top', '--pet-context-menu-border'],
			['.pet-fixture-ai-card', '--pet-fixture-ink', '--pet-chat-text'],
		]);

		// 聊天页视角（ZP-2026-0097.5）：--pet-chat-* 是自己的 namespace，
		// 其他页面 alias（含 console / ai）仍然算回流。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:chat-page.css', `
.pet-chat-fixture-row { color: var(--pet-chat-titlebar-control-size); border-top: 1px solid var(--pet-console-border); background: var(--pet-ai-accent); }
`), ['chat']))).toEqual([
			['.pet-chat-fixture-row', 'border-top', '--pet-console-border'],
			['.pet-chat-fixture-row', 'background', '--pet-ai-accent'],
		]);

		// 快捷输入（ZP-2026-0097.5）：没有自己的页面 namespace，只能消费 --pet-ui-*。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:quick-input-page.css', `
.quick-input-surface__fixture { color: var(--pet-chat-titlebar-control-size); }
`), []))).toEqual([
			['.quick-input-surface__fixture', 'color', '--pet-chat-titlebar-control-size'],
		]);

		// suite / gallery 页（ZP-2026-0097.5 第二批修正）：console 是本页 own
		// namespace，页面几何命名（suite-menu 定位值、image-preview-inset 输入）
		// 合法，不改名也不提升 ui canonical；其他页面 alias 仍算回流。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:suite-page.css', `
.pet-console-suite-fixture-menu { top: var(--pet-console-suite-menu-top, 0); left: var(--pet-console-suite-menu-left, 0); right: var(--pet-console-image-preview-inset); background: var(--pet-chat-route-tint); }
`), ['console']))).toEqual([
			['.pet-console-suite-fixture-menu', 'background', '--pet-chat-route-tint'],
		]);

		// gallery-preview 活窗口 own 为空：console 几何 token 同样被拒。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:gallery-preview-page.css', `
.pet-gallery-preview-fixture-input { padding: var(--pet-console-image-preview-inset, 8px); }
`), []))).toEqual([
			['.pet-gallery-preview-fixture-input', 'padding', '--pet-console-image-preview-inset'],
		]);

		// 批次 C：assistant-skills 的 console 配色 / 字体 alias 已实际清零，
		// own 为空，任何 --pet-console-* 消费都是回流。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:assistant-skills-page.css', `
.pet-assistant-skills-fixture__copy { color: var(--pet-console-muted); font-family: var(--pet-console-font-display); background: var(--pet-ui-surface-raised); }
`), []))).toEqual([
			['.pet-assistant-skills-fixture__copy', 'color', '--pet-console-muted'],
			['.pet-assistant-skills-fixture__copy', 'font-family', '--pet-console-font-display'],
		]);

		// 批次 C：divider / action-editor 族 own 是 console，stage 几何 token
		// 合法；--pet-action-editor-* 自身 namespace 不在跨面 alias 模式内，
		// 页面几何 token（preview-tile-size）不受门禁误伤，其他页面 alias 仍算回流。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:action-editor-page.css', `
.pet-action-editor-fixture-stage { width: var(--pet-console-stage-frame-width); color: var(--pet-chat-route-tint); }
.pet-action-editor-fixture-rail { --pet-action-editor-fixture-tile: var(--pet-action-editor-preview-tile-size); }
`), ['console']))).toEqual([
			['.pet-action-editor-fixture-stage', 'color', '--pet-chat-route-tint'],
		]);

		// 批次 G1：action-editor-picker-page / assistant-space /
		// playground-ui-governance / story-window 四张 clean-page sheet own 为空，
		// 只能消费 --pet-ui-* token；console / chat 跨面 alias（含 fallback 内
		// 回流）都是违规。
		expect(rows(crossSurfaceAliasFindings(parseSheet('fixture:clean-page.css', `
.pet-story-window-fixture { background: var(--pet-ui-bg); border-bottom: 1px solid var(--pet-console-border); color: var(--pet-chat-text, var(--pet-ui-text)); }
.pet-assistant-space-fixture { color: var(--pet-ui-text); background: var(--pet-ui-surface); }
`), []))).toEqual([
			['.pet-story-window-fixture', 'border-bottom', '--pet-console-border'],
			['.pet-story-window-fixture', 'color', '--pet-chat-text'],
		]);

		expect(run((rules) => crossSurfaceAliasFindings(rules, []), 'fixture:shared-clean.css',
			'.pet-fixture-field { color: var(--pet-ui-text); border: 1px solid var(--pet-ui-border); }')).toEqual([]);
	});

	it('retired family: flags any selector position, media nesting and family custom properties', () => {
		// ZP-2026-0097.5：chat / console-toast（首批）与 suite-delete、suite-menu、
		// gallery-card menu（第二批）加入退役集合。
		expect(run(retiredFamilyFindings, 'fixture:adapters.css', `
.pet-ai-provider-workspace__menu { border: 1px solid var(--pet-ui-border); }
.pet-backup-dialog__hint .pet-ui-tag { --pet-ui-tag-bg: var(--pet-ui-surface); }
@media (max-width: 520px) { .pet-legacy-recovery-row__actions { grid-template-columns: minmax(0, 1fr); } }
.pet-chat-dialog__panel { border: 1px solid var(--pet-ui-border); }
.pet-chat-history__menu .pet-ui-menu__item { color: var(--pet-ui-text); }
.pet-console-toast__action:hover { background: var(--pet-ui-surface-strong); }
.pet-console-toast { padding: 14px 16px; }
.pet-console-toast-region__announcer { position: absolute; }
.pet-console-suite-delete-modal { place-items: center; }
.pet-console-suite-delete-scrim { position: absolute; }
.pet-console-suite-delete-dialog { padding: 24px; }
.pet-console-suite-menu { z-index: 45; }
.pet-console-suite-menu-trigger { color: var(--pet-ui-text); }
.pet-gallery-card__menu { border: 1px solid var(--pet-ui-border); }
.pet-gallery-card__menu-trigger { color: var(--pet-ui-text); }
.pet-fixture-mix { --pet-chat-route-tint: var(--pet-ui-accent); --pet-console-toast-ink: var(--pet-ui-text); --pet-console-suite-delete-ink: var(--pet-ui-text); --pet-console-suite-menu-tint: var(--pet-ui-accent); --pet-gallery-card__menu-ink: var(--pet-ui-text); }
`)).toEqual([
			['.pet-ai-provider-workspace__menu', '(selector)', 'pet-ai-provider-workspace__menu'],
			['.pet-backup-dialog__hint .pet-ui-tag', '(selector)', 'pet-backup-dialog__hint'],
			['.pet-legacy-recovery-row__actions [media (max-width:520px)]', '(selector)', 'pet-legacy-recovery-row__actions'],
			['.pet-chat-dialog__panel', '(selector)', 'pet-chat-dialog__panel'],
			['.pet-chat-history__menu .pet-ui-menu__item', '(selector)', 'pet-chat-history__menu'],
			['.pet-console-toast__action:hover', '(selector)', 'pet-console-toast__action'],
			['.pet-console-toast', '(selector)', 'pet-console-toast'],
			['.pet-console-toast-region__announcer', '(selector)', 'pet-console-toast-region__announcer'],
			['.pet-console-suite-delete-modal', '(selector)', 'pet-console-suite-delete-modal'],
			['.pet-console-suite-delete-scrim', '(selector)', 'pet-console-suite-delete-scrim'],
			['.pet-console-suite-delete-dialog', '(selector)', 'pet-console-suite-delete-dialog'],
			['.pet-console-suite-menu', '(selector)', 'pet-console-suite-menu'],
			['.pet-console-suite-menu-trigger', '(selector)', 'pet-console-suite-menu-trigger'],
			['.pet-gallery-card__menu', '(selector)', 'pet-gallery-card__menu'],
			['.pet-gallery-card__menu-trigger', '(selector)', 'pet-gallery-card__menu-trigger'],
			['.pet-fixture-mix', '--pet-chat-route-tint', '--pet-chat-route-tint'],
			['.pet-fixture-mix', '--pet-console-toast-ink', '--pet-console-toast-ink'],
			['.pet-fixture-mix', '--pet-console-suite-delete-ink', '--pet-console-suite-delete-ink'],
			['.pet-fixture-mix', '--pet-console-suite-menu-tint', '--pet-console-suite-menu-tint'],
			['.pet-fixture-mix', '--pet-gallery-card__menu-ink', '--pet-gallery-card__menu-ink'],
		]);

		// action-editor 菜单 / trigger 已直接接入共享 primitive，action-card __toolbar
		// 无 renderer 也已删除；ZP-2026-0097 批次 B 起 console field range / output
		// 与 compact textarea 同步退役（上移共享 field 基线 / traits quiet 变体），
		// action-editor tag-row 的两个领域变体已由共享 primitive 承接，不能重新落回 adapter。
		expect(repoSheet('ui-primitive-adapters')).toEqual([]);
	});

	it('control restyle: flags direct and nested subjects, keeps geometry and non-subjects clean', () => {
		expect(run(controlRestyleFindings, 'fixture:console-page.css', `
.pet-fixture-save, .pet-fixture-row :is(.pet-ui-button[data-fixture-primary], .pet-ui-tag):where(:hover) { background: var(--pet-fixture-tint); color: var(--pet-fixture-ink); box-shadow: 0 0 0 2px var(--pet-fixture-ring); }
.pet-fixture-dialog .pet-console-button { --pet-ui-button-bg: var(--pet-fixture-tint); outline: none; }
.pet-fixture-input:focus-visible, .pet-fixture-input .pet-ui-text-input { border-color: var(--pet-fixture-edge); }
.pet-fixture-form .pet-ui-textarea { background: var(--pet-fixture-tint); }
.pet-fixture-modal .pet-ui-dialog { --pet-ui-modal-scrim-bg: var(--pet-fixture-tint); --pet-ui-focus-outline: 2px solid var(--pet-fixture-edge); }
@media (max-width: 760px) { .pet-fixture-card .pet-ui-select-menu__list { background: var(--pet-fixture-menu-bg); } }
`)).toEqual([
			['.pet-fixture-save, .pet-fixture-row :is(.pet-ui-button[data-fixture-primary], .pet-ui-tag):where(:hover)', 'background', 'shared control pet-ui-button'],
			['.pet-fixture-save, .pet-fixture-row :is(.pet-ui-button[data-fixture-primary], .pet-ui-tag):where(:hover)', 'color', 'shared control pet-ui-button'],
			['.pet-fixture-save, .pet-fixture-row :is(.pet-ui-button[data-fixture-primary], .pet-ui-tag):where(:hover)', 'box-shadow', 'shared control pet-ui-button'],
			['.pet-fixture-dialog .pet-console-button', '--pet-ui-button-bg', 'business control pet-console-button'],
			['.pet-fixture-dialog .pet-console-button', 'outline', 'business control pet-console-button'],
			['.pet-fixture-input:focus-visible, .pet-fixture-input .pet-ui-text-input', 'border-color', 'shared control pet-ui-text-input'],
			['.pet-fixture-form .pet-ui-textarea', 'background', 'shared control pet-ui-textarea'],
			['.pet-fixture-modal .pet-ui-dialog', '--pet-ui-modal-scrim-bg', 'shared control pet-ui-dialog'],
			['.pet-fixture-modal .pet-ui-dialog', '--pet-ui-focus-outline', 'shared control pet-ui-dialog'],
			['.pet-fixture-card .pet-ui-select-menu__list [media (max-width:760px)]', 'background', 'shared control pet-ui-select-menu__list'],
		]);

		// z-index / width / min-height / padding / border-radius / 定位 / 几何组件
		// 变量（--pet-ui-menu-trigger-size、--pet-ui-button-radius、
		// --pet-ui-secondary-window-width）是合法布局；:not / :has 参数和 :is 内
		// 后代不是主体；裸元素选择器与 wrapper class 不在 direct-subject 门禁内。
		expect(run(controlRestyleFindings, 'fixture:console-layout.css', `
.pet-fixture-card .pet-ui-select-menu__list { z-index: 24; min-width: 100%; width: 100%; min-height: 180px; padding: 4px; border-radius: 6px; position: absolute; top: calc(100% + 6px); overflow: auto; --pet-ui-menu-item-min-height: 30px; --pet-ui-select-menu-list-max-height: 320px; }
.pet-fixture-form .pet-ui-textarea { min-height: 140px; resize: vertical; }
.pet-fixture-menu-trigger { --pet-ui-menu-trigger-size: 32px; --pet-ui-button-radius: 8px; }
.pet-backup-fixture-dialog { --pet-ui-secondary-window-width: min(520px, 100%); }
.pet-fixture-actions > .pet-console-button { white-space: nowrap; min-width: 96px; flex: 1 1 auto; }
.pet-fixture-nav button { padding: 8px 0; border-bottom: 2px solid transparent; color: var(--pet-ui-text-muted); }
.pet-fixture-card:not(.pet-ui-button) { background: var(--pet-fixture-tint); }
.pet-fixture-panel :is(.pet-ui-button span) { color: var(--pet-fixture-ink); }
.pet-ui-button .pet-fixture-icon { color: var(--pet-fixture-ink); }
.pet-fixture-note { --pet-fixture-tint: var(--pet-fixture-ink); background: var(--pet-fixture-tint); }
`)).toEqual([]);
	});

	it.each(['field', 'field-feedback--danger', 'modal__scrim', 'link-action', 'settings-group', 'settings-block', 'settings-row--standalone'])(
		'protects the %s shared shell and state from page color overrides', (family) => {
			const className = `pet-ui-${family}`;
			expect(run(controlRestyleFindings, 'fixture:shared-shell.css',
				`.pet-fixture-panel .${className}:focus-visible { background: var(--pet-ui-surface); }`,
			)).toEqual([[`.pet-fixture-panel .${className}:focus-visible`, 'background', `shared control ${className}`]]);
		},
	);

	it('control restyle: flags ZP-2026-0097.5 migrated chat / quick-input / toast chrome repaints', () => {
		expect(run(controlRestyleFindings, 'fixture:chat-page.css', `
.pet-chat-history__row { background: var(--pet-ui-surface); }
.pet-chat-session-search .pet-chat-history__row { --pet-ui-sidebar-row-hover-bg: var(--pet-ui-surface-strong); --pet-ui-sidebar-row-current-bg: var(--pet-ui-surface-strong); }
.pet-chat-titlebar-toolbar__button { color: var(--pet-ui-on-action); }
.pet-chat-composer__icon-button { background: color-mix(in srgb, var(--pet-ui-text) 7%, transparent); }
.pet-chat-composer__route-chip[aria-expanded="true"] { background: var(--pet-ui-surface-strong); }
.pet-chat-composer__route-menu { box-shadow: var(--pet-ui-shadow-card); }
.pet-chat-composer__attachment-menu { border: 1px solid var(--pet-ui-border); }
.pet-chat-send { --pet-ui-icon-button-color: var(--pet-ui-on-action); }
.pet-chat-companion-stage__menu-trigger { background: var(--pet-ui-surface-strong); }
.pet-chat-dialog__button { color: var(--pet-ui-text); }
.quick-input-surface__close { background: var(--pet-ui-surface-strong); }
.quick-input-surface__textarea { border-color: transparent; }
.quick-input-surface__submit { --pet-ui-button-bg: var(--pet-ui-accent); }
.pet-console-toast { box-shadow: var(--pet-ui-shadow-card); }
.pet-console-toast__action:hover { background: var(--pet-ui-surface-strong); }
.pet-console-toast__dismiss { color: var(--pet-ui-text-subtle); }
`)).toEqual([
			['.pet-chat-history__row', 'background', 'business chrome pet-chat-history__row'],
			['.pet-chat-session-search .pet-chat-history__row', '--pet-ui-sidebar-row-hover-bg', 'business chrome pet-chat-history__row'],
			['.pet-chat-session-search .pet-chat-history__row', '--pet-ui-sidebar-row-current-bg', 'business chrome pet-chat-history__row'],
			['.pet-chat-titlebar-toolbar__button', 'color', 'business chrome pet-chat-titlebar-toolbar__button'],
			['.pet-chat-composer__icon-button', 'background', 'business chrome pet-chat-composer__icon-button'],
			['.pet-chat-composer__route-chip[aria-expanded="true"]', 'background', 'business chrome pet-chat-composer__route-chip'],
			['.pet-chat-composer__route-menu', 'box-shadow', 'business chrome pet-chat-composer__route-menu'],
			['.pet-chat-composer__attachment-menu', 'border', 'business chrome pet-chat-composer__attachment-menu'],
			['.pet-chat-send', '--pet-ui-icon-button-color', 'business chrome pet-chat-send'],
			['.pet-chat-companion-stage__menu-trigger', 'background', 'business chrome pet-chat-companion-stage__menu-trigger'],
			['.pet-chat-dialog__button', 'color', 'business control pet-chat-dialog__button'],
			['.quick-input-surface__close', 'background', 'business chrome quick-input-surface__close'],
			['.quick-input-surface__textarea', 'border-color', 'business chrome quick-input-surface__textarea'],
			['.quick-input-surface__submit', '--pet-ui-button-bg', 'business chrome quick-input-surface__submit'],
			['.pet-console-toast', 'box-shadow', 'business chrome pet-console-toast'],
			['.pet-console-toast__action:hover', 'background', 'business chrome pet-console-toast__action'],
			['.pet-console-toast__dismiss', 'color', 'business chrome pet-console-toast__dismiss'],
		]);

		// 几何 / 定位 / 密度上下文与 caret-color 领域反馈允许；消息内容控件与舞台
		// 结构（pet-chat-message*、code-block、editor、pet-chat-stop 字形）不属于
		// 已迁移 chrome，重绘它们不在此门禁内。
		expect(run(controlRestyleFindings, 'fixture:chat-layout.css', `
.pet-chat-history__row { min-height: 66px; --pet-ui-sidebar-row-min-height: 38px; --pet-ui-sidebar-row-padding: 0 12px; --pet-ui-sidebar-row-radius: 8px; }
.pet-chat-history__menu { position: fixed; left: 0; top: 0; z-index: 48; }
.pet-chat-titlebar-toolbar__button { --pet-ui-icon-button-size: 24px; --pet-ui-icon-button-radius: 6px; }
.pet-chat-composer__icon-button { --pet-ui-icon-button-size: 32px; }
.pet-chat-composer__route-chip { --pet-ui-route-chip-min-height: 32px; --pet-ui-route-chip-max-width: min(320px, 38vw); --pet-ui-route-chip-font-size: 12.5px; text-align: left; }
.pet-chat-composer__route-menu { position: absolute; right: 0; bottom: calc(100% + 6px); padding: 6px; }
.pet-chat-composer__attachment-menu { min-width: 160px; max-height: min(240px, 60vh); overflow-y: auto; }
.pet-chat-send { --pet-ui-icon-button-size: 32px; }
.pet-chat-send:hover:not(:disabled) { transform: translateY(-1px); }
.pet-chat-companion-stage__menu-trigger { position: absolute; --pet-ui-menu-trigger-size: 28px; }
.quick-input-surface__close { --pet-ui-icon-button-size: 24px; --pet-ui-icon-button-radius: 7px; font-size: 15px; }
.quick-input-surface__textarea { caret-color: var(--pet-ui-accent); padding: 9px 11px; resize: none; }
.quick-input-surface__submit { --pet-ui-button-padding: 5px 14px; --pet-ui-button-font-weight: 600; --pet-ui-button-radius: var(--pet-ui-radius-pill); }
.pet-chat-message__action { --pet-ui-pill-action-bg: transparent; --pet-ui-pill-action-hover-bg: var(--pet-ui-surface-strong); }
.pet-chat-code-block pre { background: var(--pet-ui-code-surface); color: var(--pet-ui-code-text); }
.pet-chat-stop__icon { background: currentcolor; }
`)).toEqual([]);
	});

	it('control restyle: flags ZP-2026-0097.5 suite / gallery chrome repaints, keeps domain content out', () => {
		expect(run(controlRestyleFindings, 'fixture:suite-gallery-page.css', `
.pet-console-suite-menu { background: var(--pet-ui-overlay-surface); }
.pet-console-suite-menu-trigger { color: var(--pet-ui-text); }
.pet-gallery-card__menu { border: 1px solid var(--pet-ui-border); box-shadow: var(--pet-ui-shadow-card); }
.pet-gallery-card__menu-trigger { --pet-ui-icon-button-color: var(--pet-ui-text-muted); }
.pet-gallery-preview-window__name-input { border-color: var(--pet-ui-border); background: var(--pet-ui-surface); }
.pet-gallery-preview-window__name-input:focus-visible { outline: none; box-shadow: var(--pet-ui-focus-ring); }
.pet-console-suite-card { --pet-ui-card-shadow: none; }
.pet-console-suite-card[data-suite-active="true"] { border-color: color-mix(in srgb, var(--pet-ui-accent) 64%, var(--pet-ui-border)); box-shadow: 0 0 0 1px color-mix(in srgb, var(--pet-ui-accent) 24%, transparent); }
.pet-console-suite-card:not([data-suite-active="true"]):focus-within { border-color: color-mix(in srgb, var(--pet-ui-accent) 52%, var(--pet-ui-border)); }
.pet-console-suite-card__status { --pet-ui-tag-bg: color-mix(in srgb, var(--pet-ui-accent) 9%, var(--pet-ui-surface)); --pet-ui-tag-color: var(--pet-ui-accent-hover); }
.pet-console-suite-card__active-action:disabled { border-color: color-mix(in srgb, var(--pet-ui-accent) 18%, var(--pet-ui-border)); background: color-mix(in srgb, var(--pet-ui-accent) 8%, var(--pet-ui-surface)); color: var(--pet-ui-accent-hover); }
`)).toEqual([
			['.pet-console-suite-menu', 'background', 'business chrome pet-console-suite-menu'],
			['.pet-console-suite-menu-trigger', 'color', 'business chrome pet-console-suite-menu-trigger'],
			['.pet-gallery-card__menu', 'border', 'business chrome pet-gallery-card__menu'],
			['.pet-gallery-card__menu', 'box-shadow', 'business chrome pet-gallery-card__menu'],
			['.pet-gallery-card__menu-trigger', '--pet-ui-icon-button-color', 'business chrome pet-gallery-card__menu-trigger'],
			['.pet-gallery-preview-window__name-input', 'border-color', 'business chrome pet-gallery-preview-window__name-input'],
			['.pet-gallery-preview-window__name-input', 'background', 'business chrome pet-gallery-preview-window__name-input'],
			['.pet-gallery-preview-window__name-input:focus-visible', 'outline', 'business chrome pet-gallery-preview-window__name-input'],
			['.pet-gallery-preview-window__name-input:focus-visible', 'box-shadow', 'business chrome pet-gallery-preview-window__name-input'],
			['.pet-console-suite-card', '--pet-ui-card-shadow', 'business chrome pet-console-suite-card'],
			['.pet-console-suite-card[data-suite-active="true"]', 'border-color', 'business chrome pet-console-suite-card'],
			['.pet-console-suite-card[data-suite-active="true"]', 'box-shadow', 'business chrome pet-console-suite-card'],
			['.pet-console-suite-card:not([data-suite-active="true"]):focus-within', 'border-color', 'business chrome pet-console-suite-card'],
			['.pet-console-suite-card__status', '--pet-ui-tag-bg', 'business chrome pet-console-suite-card__status'],
			['.pet-console-suite-card__status', '--pet-ui-tag-color', 'business chrome pet-console-suite-card__status'],
			['.pet-console-suite-card__active-action:disabled', 'border-color', 'business chrome pet-console-suite-card__active-action'],
			['.pet-console-suite-card__active-action:disabled', 'background', 'business chrome pet-console-suite-card__active-action'],
			['.pet-console-suite-card__active-action:disabled', 'color', 'business chrome pet-console-suite-card__active-action'],
		]);

		// 菜单定位与 name-input 几何（含 control 变量与 caret）允许；
		// suite 卡只保留圆角等几何，选中环 / 焦点环 / 选中 tag / 禁用态由共享变体承接；
		// gallery caption / 图片 / stage 与 suite 卡 __preview 等子领域
		// 结构是领域内容，不是控件，重绘不在此门禁内。
		expect(run(controlRestyleFindings, 'fixture:suite-gallery-layout.css', `
.pet-console-suite-menu { position: fixed; top: var(--pet-console-suite-menu-top, 0); left: var(--pet-console-suite-menu-left, 0); z-index: 45; max-width: calc(100vw - 16px); }
.pet-console-suite-menu-trigger { --pet-ui-menu-trigger-size: 32px; }
.pet-gallery-card__menu { position: absolute; top: 44px; right: 12px; z-index: 6; }
.pet-gallery-card__menu-trigger { --pet-ui-menu-trigger-size: 32px; }
.pet-gallery-preview-window__name-input { width: 100%; min-height: 36px; padding: 0 12px; --pet-ui-control-radius: 12px; caret-color: var(--pet-ui-accent); }
.pet-gallery-card__caption { color: var(--pet-ui-text-subtle); font-size: 12px; text-align: center; }
.pet-console-suite-card { --pet-ui-card-radius: 8px; display: grid; grid-template-rows: auto 1fr auto; overflow: hidden; }
.pet-console-suite-card__status { --pet-ui-tag-letter-spacing: 0; font-weight: 600; white-space: nowrap; }
.pet-console-suite-card__details { min-width: 0; }
.pet-console-suite-card__preview { height: clamp(220px, 21vw, 280px); border: 0; background: color-mix(in srgb, var(--pet-ui-surface-soft) 64%, transparent); }
.pet-gallery-card__image { object-fit: contain; object-position: center; }
.pet-gallery-preview-window__stage { cursor: zoom-in; background: color-mix(in srgb, var(--pet-ui-surface) 72%, transparent); }
.pet-gallery-preview-window__image { transition: transform 120ms ease; user-select: none; }
`)).toEqual([]);
	});

	it('control restyle: flags ZP-2026-0097.5 batch C/F console-family repaints, keeps geometry and domain rows clean', () => {
		expect(run(controlRestyleFindings, 'fixture:console-family-page.css', `
.pet-action-editor-pagination > .pet-ui-button { --pet-ui-button-color: var(--pet-ui-text); --pet-ui-button-hover-bg: color-mix(in srgb, var(--pet-ui-text) 6%, transparent); --pet-ui-button-focus-shadow: none; box-shadow: none; }
.pet-action-editor-pagination > .pet-ui-button:disabled { color: var(--pet-ui-text-subtle); opacity: 1; }
`)).toEqual([
			['.pet-action-editor-pagination > .pet-ui-button', '--pet-ui-button-color', 'shared control pet-ui-button'],
			['.pet-action-editor-pagination > .pet-ui-button', '--pet-ui-button-hover-bg', 'shared control pet-ui-button'],
			['.pet-action-editor-pagination > .pet-ui-button', '--pet-ui-button-focus-shadow', 'shared control pet-ui-button'],
			['.pet-action-editor-pagination > .pet-ui-button', 'box-shadow', 'shared control pet-ui-button'],
			['.pet-action-editor-pagination > .pet-ui-button:disabled', 'color', 'shared control pet-ui-button'],
		]);

		// 分页几何密度、菜单上翻定位、business button 的 white-space 与领域
		// row / status 排印允许；[data-action-editor-manage-materials] 是纯
		// attribute 主体（共享 menu item DOM），不在 direct-subject 门禁内，
		// 其死 button-vars 块由 styles-action-editor 负断言锁定删除。
		expect(run(controlRestyleFindings, 'fixture:console-family-layout.css', `
.pet-action-editor-pagination { display: inline-flex; align-items: center; gap: 4px; }
.pet-action-editor-pagination > .pet-ui-button { --pet-ui-button-min-height: 30px; --pet-ui-button-padding: 0 8px; --pet-ui-button-radius: 7px; --pet-ui-button-font-size: 13px; }
.pet-action-editor-pagination__status { min-width: 62px; color: var(--pet-ui-content-low); font-size: 13px; text-align: center; }
.pet-assistant-skills__source-actions .pet-console-button { white-space: nowrap; }
.pet-action-editor-gallery-row--advanced [data-action-editor-manage-materials] { min-height: 28px; }
.pet-action-editor-gallery-row__material-tile { border: 1px solid var(--pet-ui-border); background: color-mix(in srgb, var(--pet-ui-surface) 88%, transparent); }
`)).toEqual([]);
	});

	it('control restyle: guards create-group menu trigger states without rejecting its geometry', () => {
		const selector = '.pet-action-editor-create-group-page__menu-trigger';
		const reason = 'business chrome pet-action-editor-create-group-page__menu-trigger';
		for (const state of ['', ':hover', ':focus-visible', '[aria-expanded="true"]', ':disabled']) {
			expect(run(controlRestyleFindings, 'fixture:create-group-repaint.css', `
${selector}${state} { color: var(--pet-ui-text); background: transparent; border-color: transparent; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; }
`)).toEqual(['color', 'background', 'border-color', 'box-shadow', 'backdrop-filter', '-webkit-backdrop-filter'].map((property) => [
				`${selector}${state}`, property, reason,
			]));
		}
		expect(run(controlRestyleFindings, 'fixture:create-group-layout.css', `
${selector} { position: absolute; top: 10px; right: 10px; z-index: 5; width: 38px; min-width: 38px; min-height: 36px; padding: 0; }
`)).toEqual([]);
		expect(run(controlRestyleFindings, 'fixture:create-group-responsive.css', `
@media (max-width: 760px) { ${selector}:focus-visible { --pet-ui-button-focus-shadow: none; } }
`)).toEqual([[
			`${selector}:focus-visible [media (max-width:760px)]`, '--pet-ui-button-focus-shadow', reason,
		]]);
	});

	it('token registry: primitives mutations are caught; fallbacks do not register', () => {
		const registry = buildTokenRegistry(
			parseSheet('fixture:tokens.css', ':root { --pet-ui-space-4: 16px; }'),
			parseSheet('fixture:primitives.css', `
.pet-ui-button { min-height: var(--pet-ui-button-min-height, 30px); color: var(--pet-ui-text); }
.pet-ui-button--wide { --pet-ui-button-min-height: 40px; }
`),
		);

		// 直接修改 ui-primitives.css 自身同样被抓：canonical 族 / 尺度 / 未知
		// 命名空间不能靠“写在共享层”自动登记。
		expect(rows(tokenFindings(parseSheet('fixture:primitives-mutated.css', `
.pet-ui-button { min-height: var(--pet-ui-button-min-height, 30px); color: var(--pet-ui-content-typo, 13px); padding: var(--pet-ui-space-cozy, 4px); }
.pet-ui-button--wide { --pet-ui-button-min-height: 40px; --pet-ui-widget-size: 4px; --pet-ui-surface: #ffffff; }
`), registry, false))).toEqual([
			['.pet-ui-button', 'color', 'theme canonical key --pet-ui-content-typo outside closed registry'],
			['.pet-ui-button', 'padding', 'system scale key --pet-ui-space-cozy not declared in tokens.css'],
			['.pet-ui-button--wide', '--pet-ui-widget-size', 'unknown --pet-ui- namespace --pet-ui-widget-size'],
			['.pet-ui-button--wide', '--pet-ui-surface', 'theme canonical key --pet-ui-surface declared outside tokens.css'],
		]);

		// 页面侧：var fallback 不算登记；未登记组件参数、fallback 里的未知
		// 命名空间与未知 token 都报。
		expect(rows(tokenFindings(parseSheet('fixture:page.css', `
.pet-fixture-card .pet-ui-button { min-height: var(--pet-ui-button-tall-height, 40px); color: var(--pet-ui-text); }
.pet-fixture-window { --pet-ui-fixture-window-bg: var(--pet-ui-surface); }
.pet-fixture-card { padding: var(--pet-ui-space-4, var(--pet-ui-widget-size, 4px)); }
`), registry, false))).toEqual([
			['.pet-fixture-card .pet-ui-button', 'min-height', 'component parameter --pet-ui-button-tall-height not registered by ui-primitives.css'],
			['.pet-fixture-window', '--pet-ui-fixture-window-bg', 'unknown --pet-ui- namespace --pet-ui-fixture-window-bg'],
			['.pet-fixture-card', 'padding', 'unknown --pet-ui- namespace --pet-ui-widget-size'],
		]);

		// 已登记组件参数可在页面声明（几何上下文）；canonical / 尺度引用合法。
		expect(rows(tokenFindings(parseSheet('fixture:page-clean.css', `
.pet-fixture-actions .pet-ui-button { --pet-ui-button-min-height: 32px; }
.pet-fixture-field { color: var(--pet-ui-accent); padding: var(--pet-ui-space-4); }
`), registry, false))).toEqual([]);
	});

	it('fails loudly on unsupported nesting and unparsed values instead of silently skipping', () => {
		// 无 & 的 nesting 被 css-tree 降级为 Raw 块内容：直接失败，不给绿灯。
		expect(() => parseSheet('fixture:degraded.css', '.pet-fixture-panel { color: red; .pet-fixture-nested { color: blue } }'))
			.toThrow(/fixture:degraded\.css must be parseable CSS/);

		// & nesting 不做手工选择器改写（会误伤 [data-label="&"] 之类的字符串）：
		// 明确拒绝并失败，不降级成部分检查。
		expect(() => parseSheet('fixture:nested.css', '.pet-fixture-panel { &:hover { color: red; } }'))
			.toThrow(/fixture:nested\.css must be parseable CSS.*CSS nesting \(&\) is not supported/);

		// parseCustomProperty 下无法解析的值（含自定义属性 token 流）直接失败。
		expect(() => parseSheet('fixture:broken-value.css', '.pet-fixture-broken { --pet-fixture-gradient: ) red; }'))
			.toThrow(/fixture:broken-value\.css must be parseable CSS/);
	});

	it('token sheets: background-only rules and non-token custom properties are pollution', () => {
		expect(rows(nonTokenDeclarationFindings(parseSheet('fixture:tokens-dirty.css', `
:root { --pet-ui-space-4: 16px; }
html { background: red; --pet-fixture-ink: #ffffff; }
:root[data-pet-theme="light"] { --pet-ui-accent: #2563eb; color: inherit; }
`)))).toEqual([
			['html', 'background', 'background'],
			['html', '--pet-fixture-ink', '--pet-fixture-ink'],
			[':root[data-pet-theme="light"]', 'color', 'color'],
		]);
	});
});
