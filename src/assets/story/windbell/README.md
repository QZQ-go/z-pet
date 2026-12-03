# 风铃镇插画

2026-09-17 为《风铃镇的第一盏灯》制作的 28 张静态 WebP，约 3.39 MiB。这些是随产品交付的插画资产，不是视觉 QA 截图。小Z的身份参考沿用 `src/assets/pet-xiaoz-idle.webp`。

## 视觉方向

雨后石板路、蓝灰屋顶、木梁与奶油色墙面；室内炉火、面包房与灯具使用暖蜂蜜色。精细线稿结合水彩/水粉质感。人设以温暖、朴素、可辨认为主：掌柜为栗色低发髻、鼠尾草绿上衣、米白围裙；面包师为短灰发与胡须、赭色上衣、浅色围裙；河岸年轻人为深蓝短发、灰蓝眼睛、青蓝外套和深色长裤。

人设不在图片中写姓名、身份或动机。基础环境不固定 NPC，也避开可能借走的提灯、烤盘、材料包。牌面与客簿不生成具体文字，文字信息由游戏知识规则控制。

## 文件与条件

| 文件 | 内容与用途 |
| --- | --- |
| `square-dusk/night.webp` | 广场傍晚/夜间；傍晚图同时用于故事书封面 |
| `inn-dusk/night.webp` | 旅店傍晚/夜间，迎客窗灯尚未点亮 |
| `bakery-dusk/night.webp` | 面包房傍晚/夜间，迎客窗灯尚未点亮 |
| `landing-dusk/night.webp` | 渡口傍晚/夜间，旧岸灯熄灭 |
| `inn-relay.webp`、`bakery-relay.webp` | 窗灯接力完成后的室内；旅店一盏、面包房两盏 |
| `landing-repaired.webp` | 修好的旧岸灯发光，值守台没有替代灯 |
| `landing-reflected.webp` | 手提灯加烤盘，旧岸灯仍熄灭 |
| `landing-borrowed.webp` | 直接使用手提灯，无烤盘，旧岸灯仍熄灭 |
| `landing-relay.webp` | 临河窗灯接力，旧岸灯仍熄灭，值守台为空 |
| `innkeeper.webp`、`baker.webp`、`ferrykeeper.webp` | 三位 NPC 人设；到达可见形象，介绍后才显示姓名 |
| `traveler-pouch.webp`、`bread.webp`、`repair-kit.webp`、`hand-lamp.webp`、`tray.webp` | 钱袋/面包/修灯材料/提灯/烤盘；口袋只展示当前持有物 |
| `lantern-damage.webp` | 检查后的岸灯特写，湿灯芯与松脱挡雨片 |
| `arrival.webp` | 最初接通；开场及手记回忆 |
| `inn-work.webp`、`bakery-work.webp` | 实际完成的旅店/面包房帮工 |
| `quiet-night.webp` | 准备睡前的炉边夜话，小Z仍醒着 |
| `guestbook.webp` | 已完成结局的客簿纪念，空白行的含义由文字表达 |

运行时规则见 `src/story/adventure/visuals.ts`。图片不授予事实，不读取聊天正文，不改存档。手记中的历史插画不代表角色现在仍在场或物品现在仍持有。

## 生产与修订

素材经 AI 生成、人工式逐图检查、参考图编辑、裁切与 WebP 导出。请求模型 `gpt-image-2.5`，本批实际响应为 `gpt-image-2.5-flare`；这只是本批路由回执，不是永久别名约定。生产提示词、尺寸和交付图片哈希保存在 [production.json](./production.json)，不包含凭据、账户数据或临时下载 URL。

本目录 28 张插画由 qzq / z-pet 按 CC BY-NC-SA 4.0 授权。署名、修改说明与完整条款见 [`src/assets/LICENSE.md`](../../LICENSE.md)。

先生成四处环境作为风格基底，再生成角色、夜色、物件与事件；事件同时引用环境、人设及原有小Z。结果图经过修订，纠正旅店掌柜、船只靠岸、岸灯外形与面包房窗灯数量。生产原 PNG 和完整响应为本地临时物料，不是仓库依赖；运行时仅使用本目录的独立 WebP。

任务与验收见 `docs/tasks/` 中的 ZP-2026-0043。
