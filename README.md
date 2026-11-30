# z-pet

## 一款**所有人**，都可以**自由定制**的助理**桌宠**！

![一款所有人都可以自由定制的助理桌宠](docs/assets/readme-slogan.webp)

## 超简易桌宠结构！
组成桌宠动效的就是「图片」+「动作模板」

只要把你创作的桌宠图片安放在给定槽位，锵锵，一只桌宠就会跃然出现在你桌面！换状态的时候，整张卡会真的绕 Y 轴翻过去，露出另一副样子。

![把佩丽卡的原画放进动作槽位，再把「摸头」连到「眯眼回应」动作组](docs/assets/readme-structure.webp)

![佩丽卡的三种姿态：静息时轻轻呼吸，被摸头时眯起眼，工作时垂眼专注](docs/assets/readme-pet-motion.webp)

## 每个角色都活灵活现！
每个桌宠可以定制上下文与自己的角色知识，让你喜欢的角色仿佛真的和你对话！

![问鲸鱼娘：“我想摸鱼🤤…可以摸摸你吗🤔” 她回：“😚好哦～不过只许摸头，不能摸尾巴！”](docs/assets/readme-chat.webp)

## 轻量的桌面装饰+助理
陪伴在桌面的角落，不打扰你的工作～

用快捷回复问个问题，也可以把一件小事交给桌宠做快捷工作。按 `⌘⇧Space`（Windows 用 `Ctrl+Shift+Space`）唤起快捷输入。比如冲咖啡时问一句：“15 克粉，粉水比 1:16，要多少水？”

![手冲笔记上方弹出快捷输入，里面填着咖啡粉用量和粉水比，按回车即可发送](docs/assets/readme-quick-input.webp)

小 Z 在桌角的气泡里回你：“用 240 克水。” 想换个分量？点气泡就能回到这次对话，接着问。

![小 Z 在手冲笔记旁笑着回答，脸侧气泡里写着「用 240 克水，15 × 16，刚刚好。」](docs/assets/readme-desktop.webp)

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

- z-pet 自有代码与文档采用 [MIT](LICENSE)，使用或分发时请保留版权和许可声明。
- 项目授权的小Z、Q小舞和风铃镇故事插画采用 [CC BY-NC-SA 4.0](src/assets/LICENSE.md)。分享时请署名、注明修改，限非商业使用，改编后按相同许可分享。
- 第三方软件、图标和文档图片中的第三方角色适用各自的上游条款。详见 [第三方声明](NOTICE.md)。
