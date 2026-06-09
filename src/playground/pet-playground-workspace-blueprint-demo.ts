import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';

function renderConversationWorkspace(): string {
	return `
		<section class="pet-workspace-blueprint__window" aria-labelledby="workspace-blueprint-chat-title" data-workspace-blueprint-conversation>
			<aside class="pet-workspace-blueprint__sidebar" aria-label="会话历史">
				<div class="pet-workspace-blueprint__section-heading">
					<p class="pet-workspace-blueprint__kicker">Conversation</p>
					<h2 id="workspace-blueprint-chat-title">聊天工作区</h2>
					<span>history sidebar · message list · composer</span>
				</div>
				<input class="pet-ui-search-input" value="小智" aria-label="搜索会话" />
				<div class="pet-workspace-blueprint__history-list">
					<button class="pet-ui-sidebar-row" type="button" aria-current="page">
						<span>今天的摸鱼计划</span>
						<small>AI Gateway 已连接</small>
					</button>
					<button class="pet-ui-sidebar-row" type="button">
						<span>参考图命名</span>
						<small>2 张附件</small>
					</button>
					<button class="pet-ui-sidebar-row" type="button">
						<span>动作建议</span>
						<small>有 action trace</small>
					</button>
				</div>
			</aside>
			<main class="pet-workspace-blueprint__chat-main">
				<header class="pet-workspace-blueprint__toolbar">
					<div>
						<p class="pet-workspace-blueprint__kicker">Companion Chat</p>
						<h3>小智</h3>
						<span>当前桌宠 · 文本与 AI 动作</span>
					</div>
					<div class="pet-workspace-blueprint__toolbar-actions">
						<span class="pet-ui-tag pet-workspace-blueprint__tag">streaming</span>
						<button class="pet-ui-button pet-ui-button--ghost" type="button">打开记忆</button>
					</div>
				</header>
				<div class="pet-workspace-blueprint__message-list" data-workspace-blueprint-message-list>
					<article class="pet-workspace-blueprint__message pet-workspace-blueprint__message--pet">
						<strong>小智</strong>
						<p>我把今天的生成任务摘要放右侧，先看缺口再继续。</p>
						<div class="pet-workspace-blueprint__message-actions">
							<button class="pet-ui-pill-action" type="button">复制</button>
							<button class="pet-ui-pill-action" type="button">重试</button>
						</div>
					</article>
					<article class="pet-workspace-blueprint__message pet-workspace-blueprint__message--user">
						<strong>你</strong>
						<p>把需要审阅的槽位和参考图列出来。</p>
					</article>
					<article class="pet-ui-surface-card pet-workspace-blueprint__artifact-preview" data-workspace-blueprint-artifact-preview>
						<div>
							<p class="pet-workspace-blueprint__kicker">Artifact Preview</p>
							<strong>slot coverage · 8 / 17</strong>
						</div>
						<span class="pet-ui-tag pet-workspace-blueprint__tag" data-tone="warning">needs-review</span>
					</article>
				</div>
				<footer class="pet-ui-composer-surface pet-workspace-blueprint__composer" data-workspace-blueprint-composer>
					<div class="pet-workspace-blueprint__attachment-tray" data-workspace-blueprint-attachment-tray>
						<span class="pet-ui-tag pet-workspace-blueprint__tag">ref.png</span>
						<span class="pet-ui-tag pet-workspace-blueprint__tag">action trace</span>
					</div>
					<textarea class="pet-ui-borderless-textarea" aria-label="聊天输入">继续分析 package review...</textarea>
					<div class="pet-workspace-blueprint__composer-actions">
						<button class="pet-ui-button pet-ui-button--ghost" type="button">gpt-5.5</button>
						<button class="pet-ui-button pet-ui-button--primary" type="button">发送</button>
					</div>
				</footer>
			</main>
			<aside class="pet-workspace-blueprint__context-pane" aria-label="上下文面板" data-workspace-blueprint-context-pane>
				<p class="pet-workspace-blueprint__kicker">Context Pane</p>
				<h3>桌宠记忆</h3>
				<ul>
					<li>喜欢短句提醒</li>
					<li>最近在生成小智套组</li>
					<li>允许 action suggestion</li>
				</ul>
			</aside>
		</section>
	`;
}

function renderSettingsWorkspace(): string {
	return `
		<section class="pet-workspace-blueprint__window pet-workspace-blueprint__window--settings" aria-labelledby="workspace-blueprint-settings-title" data-workspace-blueprint-settings>
			<aside class="pet-workspace-blueprint__sidebar" aria-label="设置导航">
				<div class="pet-workspace-blueprint__section-heading">
					<p class="pet-workspace-blueprint__kicker">Settings</p>
					<h2 id="workspace-blueprint-settings-title">设置工作区</h2>
					<span>provider list · detail · diagnostics</span>
				</div>
				<input class="pet-ui-search-input" value="OpenAI" aria-label="搜索设置" />
				<div class="pet-workspace-blueprint__history-list">
					<button class="pet-ui-sidebar-row" type="button" aria-current="page">
						<span>OpenAI Compatible</span>
						<small>默认模型已配置</small>
					</button>
					<button class="pet-ui-sidebar-row" type="button">
						<span>Gemini</span>
						<small>缺少 API Key</small>
					</button>
					<button class="pet-ui-sidebar-row" type="button">
						<span>本地模拟</span>
						<small>仅文本聊天</small>
					</button>
				</div>
			</aside>
			<main class="pet-workspace-blueprint__settings-detail">
				<header class="pet-workspace-blueprint__toolbar">
					<div>
						<p class="pet-workspace-blueprint__kicker">Provider Detail</p>
						<h3>OpenAI Compatible</h3>
						<span>连接正常 · 文本与 AI 动作</span>
					</div>
					<div class="pet-workspace-blueprint__toolbar-actions">
						<span class="pet-ui-tag pet-workspace-blueprint__tag" data-tone="success">connected</span>
						<button class="pet-ui-button pet-ui-button--ghost" type="button">测试连接</button>
					</div>
				</header>
				<section class="pet-workspace-blueprint__settings-grid">
					<div class="pet-workspace-blueprint__credential-section" data-workspace-blueprint-credential-section>
						<div class="pet-workspace-blueprint__card-header">
							<div>
								<p class="pet-workspace-blueprint__kicker">Credential</p>
								<strong>凭据状态</strong>
							</div>
							<span class="pet-ui-tag pet-workspace-blueprint__tag" data-tone="success">saved</span>
						</div>
						<div class="pet-workspace-blueprint__field-stack">
							<label class="pet-ui-field">
								<span class="pet-ui-field__title">API Key</span>
								<input class="pet-ui-text-input" type="password" value="saved-token" />
								<span class="pet-ui-field__hint">只展示保存状态，不回填明文 secret。</span>
							</label>
							<label class="pet-ui-field">
								<span class="pet-ui-field__title">API 地址</span>
								<input class="pet-ui-text-input" value="https://api.example.test" />
							</label>
						</div>
					</div>
					<div class="pet-workspace-blueprint__model-manager" data-workspace-blueprint-model-manager>
						<div class="pet-workspace-blueprint__card-header">
							<div>
								<p class="pet-workspace-blueprint__kicker">Model Manager</p>
								<strong>启用模型</strong>
							</div>
							<button class="pet-ui-button pet-ui-button--ghost" type="button">刷新</button>
						</div>
						<ul class="pet-workspace-blueprint__model-list">
							<li><span>gpt-5.5</span><span class="pet-ui-tag pet-workspace-blueprint__tag">default</span></li>
							<li><span>gpt-5.4-mini</span><span class="pet-ui-tag pet-workspace-blueprint__tag">fast</span></li>
							<li><span>vision-preview</span><span class="pet-ui-tag pet-workspace-blueprint__tag">image</span></li>
						</ul>
					</div>
					<div class="pet-workspace-blueprint__diagnostics-panel" data-workspace-blueprint-diagnostics-panel>
						<details class="pet-ui-disclosure">
							<summary class="pet-ui-disclosure__summary">高级诊断</summary>
							<p class="pet-ui-disclosure__body">endpoint path、headers、兼容模式和最近错误进入折叠诊断，不进入概览主层。</p>
						</details>
					</div>
				</section>
			</main>
		</section>
	`;
}

export const petPlaygroundConversationWorkspaceBlueprintDemo: PetPlaygroundDemoDefinition = {
	id: 'conversation-workspace-blueprint',
	label: '聊天工作区蓝图',
	description: 'Companion conversation workspace standalone blueprint',
	render: () => `
		<section class="pet-playground-demo pet-workspace-blueprint" data-workspace-blueprint-demo-root>
			${renderConversationWorkspace()}
		</section>
	`.trim(),
	setup: () => () => {},
};

export const petPlaygroundSettingsWorkspaceBlueprintDemo: PetPlaygroundDemoDefinition = {
	id: 'settings-workspace-blueprint',
	label: '设置工作区蓝图',
	description: 'Provider settings workspace standalone blueprint',
	render: () => `
		<section class="pet-playground-demo pet-workspace-blueprint" data-workspace-blueprint-demo-root>
			${renderSettingsWorkspace()}
		</section>
	`.trim(),
	setup: () => () => {},
};
