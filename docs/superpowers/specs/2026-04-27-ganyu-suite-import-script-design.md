# Q版甘雨套组导入脚本设计

## 目标

从 `/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出` 导入已准备好的 `.webp` 图片，创建一个新的、可直接切换使用的 `Q版甘雨` 桌宠套组。

脚本必须同时满足两点：

- 主版本图片绑定到新套组的动作/外观槽位，使新套组可以直接运行。
- 同目录中的候选变体图片也进入图库，但不绑定到动作组，方便后续手动替换。

## 方案选择

采用“主版本优先”的本地导入脚本。

备选方案包括：

1. 只导入图库，不创建 suite。实现最小，但不能满足“直接使用新桌宠套组”。
2. 把图片复制到 `src/assets` 并注册成系统内置素材。适合官方预装，但需要改源码并重新构建，不适合作为本次本机制作试验。
3. 写入 app data asset store 并追加本地 suite。它符合长期架构中 user asset / suite library 的边界，也不会覆盖现有套组。本次采用该方案。

## 数据流

1. 扫描素材目录中的 `.webp` 文件。
2. 为每张图片生成稳定的 `user:upload/ganyu-...` asset id。
3. 复制图片到 app data asset store 的 `pet-images/uploads/` 下。
4. 更新 installed asset index，使 resolver 能把这些 user assets 投影成 webview 可加载的 `src`。
5. 更新 preferences：
   - 追加图库条目，包含所有导入图片。
   - 追加 `Q版甘雨` suite。
   - suite 的 `appearanceRefs` 只绑定主版本图片。
   - 保持现有 active suite 不变，除非脚本显式带 `--activate`。

## 默认绑定规则

主版本优先：同一语义下优先选择不带 `-2` / `-3` 的文件；如果没有主版本，再选编号最小的候选。

初始绑定建议：

- `idle` -> `Q版甘雨.webp`
- `working` -> `Q版甘雨（工作态）.webp`
- `rest-phone` -> `Q版甘雨（休息态-玩手机）.webp`
- `rest-popsicle` -> `Q版甘雨（休息态-吃冰棍）.webp`
- `rest-looking` -> `Q版甘雨（休息态-张望-2）.webp`，因为当前目录没有无编号张望主版本。
- `rest-tiptoe` -> `Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp`
- `feedback-shy` -> `Q版甘雨（触发态-害羞）.webp`
- `feedback-phone-call` -> `Q版甘雨（触发态-打电话）.webp`
- `feedback-head-pat` -> `Q版甘雨（触发态-摸头-3）.webp`，因为当前目录没有无编号摸头主版本。
- 表情类图片全部进入图库；只有当前 runtime 已有对应槽位时才绑定。

## 安全与幂等

脚本只接受 `.webp` 文件，不读取子目录。

脚本使用确定性 asset id，重复执行时覆盖同 id 的 asset index 条目，不重复追加同名 suite。若 `Q版甘雨` suite 已存在，默认更新它的素材引用；不删除用户已有其他套组。

脚本不写入 API key、窗口状态、临时 UI 状态或本机私有路径到 suite。图片文件内容进入 app data asset store，preferences 只保存逻辑 asset ref 与图库元数据。

## 验证

实现后需要验证：

- 相关单元测试通过，尤其是 preferences、asset store、asset registry 和 console suite 测试。
- 脚本 dry run 能列出所有 34 张图片，并标出哪些会绑定到 suite。
- 实际运行后 preferences 中出现 `Q版甘雨` suite，且现有 active suite 未被破坏。
- 新 suite 的 `appearanceRefs` 都是 `user:upload/ganyu-*`，没有本机绝对路径。
