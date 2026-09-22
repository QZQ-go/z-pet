import type { PetPreferences } from "../state/pet-preferences-types";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";

/**
 * 内置套组导入脚本（Firefly / Ganyu URL 导入）的 preferences 读写端口：
 * 读取当前 canonical 快照，变更经 operations 的整库恢复语义提交（首算后绑定
 * revision、冲突不自动 rebase），不再直写 legacy `z-pet:preferences`。
 */
export interface BundledSuiteImportPreferencesPort {
	getCurrent(): PetPreferences;
	commit(next: PetPreferences): Promise<PetPreferencesSubmitOutcome>;
}
