# z-pet

## 一款**所有人**，都可以**自由定制**的助理**桌宠**！

![一款所有人都可以自由定制的助理桌宠](docs/assets/readme-slogan.webp)

## 超简易桌宠结构！
组成桌宠动效的就是「图片」+「动作模板」

只要把你创作的桌宠图片安放在给定槽位，锵锵，一只桌宠就会跃然出现在你桌面！换状态的时候，整张卡会真的绕 Y 轴翻过去，露出另一副样子。

![左边是图片库：每张图对应一个动作槽位；右边是交互蓝图：把摸头、点击身体、AI 情绪这些触发接到动作组](docs/assets/readme-structure.webp)

![佩丽卡：静息时轻轻呼吸，被摸头会眯眼回应；开始干活时翻牌到工作中，干完再翻回静息](docs/assets/readme-pet-motion.webp)

## 每个角色都活灵活现！
每个桌宠可以定制上下文与自己的角色知识，让你喜欢的角色仿佛真的和你对话！

![桌宠在聊天里用自己的语气回话](docs/assets/readme-chat.webp)

## 轻量的桌面装饰+助理
陪伴在桌面的角落，不打扰你的工作～

使用快捷回复，让桌宠处理些小事情！按 `⌘⇧Space`（Windows 是 `Ctrl+Shift+Space`）说一句：

![Command+Shift+Space 唤起的快捷输入浮层](docs/assets/readme-quick-input.webp)

桌宠直接回快捷回复或者快捷工作，不会打扰到你～

![桌宠站在桌面壁纸上，回答时在脸侧浮出气泡](docs/assets/readme-desktop.webp)

## 交流QQ群
任何问题，加入Q群戳群主！QQ群 534600883

![Z-Pet 桌宠交流群二维码，群号 534600883](docs/assets/readme-qq-group.webp)

## 下载地址

安装包在 **Gitea Releases**：<https://qzq.zone/gitea/QZQ/z-pet-releases/releases>

- **macOS**：下载 `.dmg`（仅 Apple Silicon，macOS 13.5 及以上；Intel Mac 不支持）
- **Windows**：下载 `setup.exe`

重要提示：首次打开可能被系统拦一下，这不是安装包坏了：macOS 版本是 ad-hoc 签名，Windows 版本没有 Authenticode 签名，所以会出现"无法验证开发者"或 SmartScreen 提示，按系统提示放行即可。

## 创造桌宠的Skill

为了让你更方便的制作自己的桌宠，我准备了 skill：它随应用一起装着，控制台技能列表里叫「制作桌宠」，聊天里写 `$zpet-character-production` 可以点名要它；仓库里放的是同一份原文，想拿给别的 Agent 用直接从这里取：[zpet-character-production](.agents/skills/zpet-character-production/SKILL.md)。

格式心智见 [开放桌宠包格式](docs/product/开放桌宠包格式.md)。

## 许可证

- 代码与文档：[MIT](LICENSE)
- 角色美术素材：[CC BY-NC-SA 4.0](src/assets/LICENSE.md)

角色美术素材与仓库内素材同属 **CC BY-NC-SA 4.0**（署名—非商业性使用—相同方式共享）：可以自由转载、二次创作，但请保留署名、不要用于商业用途。
