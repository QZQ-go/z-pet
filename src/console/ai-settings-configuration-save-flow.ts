import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiSettingsConfiguration, AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { createAiConnectionCredentialRef, isAiConnectionCredentialRef } from "../ai/ai-credential-store";
import { createAiSettingsConnectionTestFailureDiagnostic, createAiSettingsConnectionTestSnapshot } from "./ai-settings-connection-test-actions";
import { createSnapshotFromConfiguration } from "./ai-settings-form-draft";
import type { ConsoleAiSettingsFormDraft } from "./ai-settings-state";
import type { PetConsoleToastController } from "./pet-console-toast";

type SaveSession = { saving: boolean; verifying: boolean; cancelled: boolean };
const sessions = new WeakMap<AiSettingsStore, SaveSession>();

export interface AiSettingsConfigurationSaveFlowController {
	saveConfiguration(options: { closeForm: boolean; showToast: boolean }): Promise<AiSettingsConfiguration | null>;
	testAndSaveConfiguration(): void;
	cancelPendingTests(): void;
}

export function createAiSettingsConfigurationSaveFlowController({
	initialIsTestingAiConnection, editingConfigurationId, aiSettingsStore, aiCredentialStore,
	aiConnectionTester, readDraft, readApiKey, clearApiKeyInput, readSaveValidationError,
	onSaveValidationError, refreshDraftFromSettings, hasTestSaveBlocker, updateTestSaveControls,
	setAiSettings, setAiSettingsFormDraft, setAiSettingsFormHasDraftApiKey, setAiModelDiscoveryResult,
	setAiConnectionDiagnostic, setAiSettingsFormModeClosed, setIsTestingAiConnection,
	isCurrentForm, onFormClosed, onPendingChange, onValidationProgress, onConfigurationCommitted,
	syncMarkup, syncMarkupPreservingDialogScroll, toastController,
}: {
	initialIsTestingAiConnection: boolean;
	editingConfigurationId: string | null;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: (input: AiSettingsSnapshot) => Promise<AiConnectionDiagnostic>;
	readDraft: () => ConsoleAiSettingsFormDraft;
	readApiKey: () => string;
	clearApiKeyInput: () => void;
	readSaveValidationError: () => string | null;
	onSaveValidationError?: (message: string) => void;
	refreshDraftFromSettings: (aiSettings: AiSettingsSnapshot) => ConsoleAiSettingsFormDraft;
	hasTestSaveBlocker: () => boolean;
	updateTestSaveControls: () => void;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (draft: ConsoleAiSettingsFormDraft) => void;
	setAiSettingsFormHasDraftApiKey: (value: boolean) => void;
	setAiModelDiscoveryResult: (result: import("../ai/ai-model-discovery").AiModelDiscoveryResult | null) => void;
	setAiConnectionDiagnostic: (diagnostic: AiConnectionDiagnostic | null) => void;
	setAiSettingsFormModeClosed: () => void;
	setIsTestingAiConnection: (value: boolean) => void;
	isCurrentForm?: () => boolean;
	onFormClosed?: () => void;
	onPendingChange?: (pending: boolean) => void;
	onConfigurationCommitted?: (configuration: AiSettingsConfiguration) => void;
	onValidationProgress?: (message: string, pending: boolean) => void;
	syncMarkup: () => void;
	syncMarkupPreservingDialogScroll: () => void;
	toastController: PetConsoleToastController;
}): AiSettingsConfigurationSaveFlowController {
	const currentForm = (): boolean => !isCurrentForm || isCurrentForm();
	const readExisting = (): AiSettingsConfiguration | undefined => aiSettingsStore.getConfigurations().find((configuration) => configuration.id === editingConfigurationId);
	const creationId = `service-${crypto.randomUUID()}`;

	const saveConfiguration = async ({ closeForm, showToast }: { closeForm: boolean; showToast: boolean }): Promise<AiSettingsConfiguration | null> => {
		const session = sessions.get(aiSettingsStore);
		if (session?.saving || (session?.verifying && closeForm)) return null;
		const validationError = readSaveValidationError();
		if (validationError) {
			onSaveValidationError?.(validationError);
			toastController.show({ title: "配置无法保存", message: validationError });
			return null;
		}
		const active = session ?? { saving: false, verifying: false, cancelled: false };
		active.saving = true;
		sessions.set(aiSettingsStore, active);
		onPendingChange?.(true);
		const existingBeforeSave = readExisting();
		try {
			const draft = readDraft();
			const apiKey = readApiKey();
			const id = editingConfigurationId ?? (isAiConnectionCredentialRef(draft.credentialRef) ? draft.credentialRef.slice("ai-connection:".length) : creationId);
			const previous = existingBeforeSave ?? aiSettingsStore.getConfigurations().find((configuration) => configuration.id === id);
			const saved = aiSettingsStore.saveConfiguration({ ...draft, id, credentialRef: editingConfigurationId ? draft.credentialRef : createAiConnectionCredentialRef(id) }, { invalidateTests: Boolean(apiKey) || draft.clearStoredCredential });
			try {
				if (apiKey) await aiCredentialStore.setCredential(saved.credentialRef, apiKey);
				else if (draft.clearStoredCredential) await aiCredentialStore.deleteCredential(saved.credentialRef, "block-legacy-fallback");
			} catch (error) {
				const current = aiSettingsStore.getConfigurations().find((configuration) => configuration.id === saved.id);
				if (current?.testRevision !== saved.testRevision) throw new Error("配置冲突：凭据写入失败期间服务已被其他窗口修改或删除，请刷新后重新编辑。");
				if (previous) {
					const restored = aiSettingsStore.saveConfiguration(previous);
					if (currentForm()) onConfigurationCommitted?.(restored);
				}
				else aiSettingsStore.deleteConfiguration(saved.id);
				try { await aiSettingsStore.flush?.(); } catch { /* The primary credential failure remains actionable. */ }
				throw error;
			}
			if (!aiSettingsStore.getConfigurations().some((configuration) => configuration.id === saved.id && configuration.testRevision === saved.testRevision)) throw new Error("配置冲突：保存期间服务已被其他窗口修改或删除，请刷新后重新编辑。");
			if (currentForm()) onConfigurationCommitted?.(saved);
			try {
				await aiSettingsStore.flush?.();
			} catch {
				toastController.show({ title: "AI 配置未能写入本机磁盘", message: "当前会话中的修改可能在重启后丢失；草稿已保留，请检查本机存储后重试。" });
				return null;
			}
			if (currentForm()) {
				const next = { ...createSnapshotFromConfiguration(saved), modelIds: saved.modelIds, models: saved.models };
				setAiSettings(next);
				setAiSettingsFormDraft(refreshDraftFromSettings(next));
				setAiSettingsFormHasDraftApiKey(false);
				clearApiKeyInput();
				setAiModelDiscoveryResult(null);
				if (closeForm) {
					setAiConnectionDiagnostic(null);
					setAiSettingsFormModeClosed();
					syncMarkup();
					onFormClosed?.();
				}
			}
			if (showToast) toastController.show({ title: "AI 配置已保存", message: "模型已保存；本次未发送验证请求。", tone: "success" });
			return saved;
		} catch (error) {
			toastController.show({ title: "AI 配置保存失败", message: error instanceof Error && error.message.startsWith("配置冲突") ? error.message : "配置或本机 Key 暂时无法保存，草稿已保留，请检查后重试。" });
			return null;
		} finally {
			active.saving = false;
			if (currentForm()) onPendingChange?.(false);
			if (!active.verifying) sessions.delete(aiSettingsStore);
		}
	};

	const testAndSaveConfiguration = (): void => {
		if (initialIsTestingAiConnection || sessions.get(aiSettingsStore)?.saving || sessions.get(aiSettingsStore)?.verifying) return;
		if (hasTestSaveBlocker()) { updateTestSaveControls(); return; }
		const previous = readExisting();
		let keyChanged: boolean;
		try { keyChanged = Boolean(readApiKey()) || Boolean(readDraft().clearStoredCredential); }
		catch (error) { toastController.show({ title: "AI 配置保存失败", message: error instanceof Error ? error.message : "草稿无法保存，请刷新后重新编辑。" }); return; }
		const active: SaveSession = { saving: false, verifying: true, cancelled: false };
		sessions.set(aiSettingsStore, active);
		setIsTestingAiConnection(true);
		setAiConnectionDiagnostic(null);
		void saveConfiguration({ closeForm: false, showToast: false }).then(async (saved) => {
			if (!saved) return;
			const requestFields = (configuration: AiSettingsConfiguration): string => JSON.stringify([configuration.providerId, configuration.servicePresetId, configuration.baseURL, configuration.apiFormat, configuration.authPolicy]);
			const requestChanged = keyChanged || !previous || requestFields(previous) !== requestFields(saved);
			const modelIds = saved.models.filter((model) => (model.added ?? model.enabled) && model.enabled
				&& (requestChanged || !previous?.models.some((old) => old.id === model.id && (old.added ?? old.enabled)
					&& old.apiFormat === model.apiFormat && old.upstreamModelId === model.upstreamModelId && old.modelAlias === model.modelAlias))).map((model) => model.id);
			let tested = 0;
			let failed = 0;
			let interrupted = false;
			for (const modelId of modelIds) {
				const current = aiSettingsStore.getConfigurations().find((configuration) => configuration.id === saved.id);
				if (active.cancelled) break;
				if (!current || current.testRevision !== saved.testRevision) { interrupted = true; break; }
				if (!current.models.some((model) => model.id === modelId && (model.added ?? model.enabled) && model.enabled)) continue;
				if (currentForm()) onValidationProgress?.(`已保存 · 正在验证 ${tested + 1}/${modelIds.length}：${modelId}`, true);
				const diagnostic = await aiConnectionTester(createAiSettingsConnectionTestSnapshot(saved, modelId)).catch(() => createAiSettingsConnectionTestFailureDiagnostic(saved, modelId));
				if (diagnostic.modelId === modelId && aiSettingsStore.recordConnectionTest(saved.id, { ...diagnostic, testedAt: new Date().toISOString() }, saved.testRevision)) {
					tested += 1;
					if (!diagnostic.ok) failed += 1;
					if (currentForm()) setAiConnectionDiagnostic(diagnostic);
				} else { interrupted = true; break; }
			}
			await aiSettingsStore.flush?.();
			toastController.show({ title: "AI 配置已保存", message: interrupted ? `已验证 ${tested} 个模型；配置已被其他窗口修改或删除，已停止后续验证，请刷新后检查。` : active.cancelled ? `已验证 ${tested} 个模型；已取消尚未发出的验证。` : modelIds.length ? `已验证 ${tested} 个模型${failed ? `，${failed} 个未通过，可在模型池修复或重试` : "，全部通过"}。` : "显示名称等修改已保存，无需重新验证。", ...(failed || interrupted ? {} : { tone: "success" as const }) });
			if (currentForm() && !interrupted) {
				setAiSettingsFormModeClosed();
				setIsTestingAiConnection(false);
				syncMarkup();
				onFormClosed?.();
			}
		}).catch(() => {
			toastController.show({ title: "配置已保存，验证记录写入失败", message: "模型配置仍然保留，请检查本机存储后重新测试。" });
		}).finally(() => {
			active.verifying = false;
			sessions.delete(aiSettingsStore);
			setIsTestingAiConnection(false);
			if (currentForm()) { onPendingChange?.(false); syncMarkupPreservingDialogScroll(); }
		});
	};

	return { saveConfiguration, testAndSaveConfiguration, cancelPendingTests: () => { const active = sessions.get(aiSettingsStore); if (active) active.cancelled = true; } };
}
