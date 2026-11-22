<!-- Generated from .agents/skills/zpet-character-production/references/styles/sticker-emote/route.json; edit the JSON source. -->

# Route metadata

```json
{
  "format": "zpet-style-route",
  "version": 5,
  "id": "sticker-emote",
  "displayName": "粗线贴纸",
  "status": "candidate",
  "updated": "2026-11-18",
  "summary": "深褐色手绘粗线、粉彩平涂和简洁的眼部高光。成品外缘可选实心白纸边或深色线直接收边。",
  "master": "prompt-master.md",
  "requiresTwoReferences": false,
  "fingerprint": {
    "headRatio": "先按角色选定的目标确定下巴、肩和裙摆的位置。历史样本尝试约 2 至 2.5 头身。",
    "line": "深褐色外线，沿转折有提按。历史母版试过约头宽 3% 的线宽，内线和高光以缩小后的辨识度判断。",
    "border": "实心白留边可以约头宽 6% 起试，边缘清晰。无白版让深色外线直接接背景，孔洞也透出同色。",
    "shading": "平涂为主，发束与裙摆暗面可加轻微过渡。",
    "eyes": "简化虹膜和高光，瞳形服从角色的识别特征。",
    "palette": "以低饱和粉彩为主，深色轮廓区分相邻色块。",
    "crop": "全身完整，补全腿、鞋与服装结构时以同角色全身参考为准。"
  },
  "execution": {
    "model": "jimeng_smart_image_v1",
    "ratio": "3:4",
    "resolution": "2K",
    "modelAffinity": "晨间同角色多参考对照中，ImageMax 较好保留粗褐线、平涂与动作。历史 GPT 批次也有可用候选。换参考、模型或宿主后重新看图。",
    "note": "models 记录本次试验的模型规格与积分报价。当前准入、批量上限和价格以执行器返回为准。",
    "measuredOutputSize": "1728x2304",
    "sizeInterpretation": "3:4、2K 是 ImageMax 当日请求值，实测输出 1728×2304。历史 GPT 样本输出 1086×1448。提交前按当前执行器规格选参数。",
    "models": [
      {
        "model": "jimeng_smart_image_v1",
        "displayName": "即梦 ImageMax 1.0",
        "channel": "dreamina-canvas",
        "mode": "i2i",
        "referenceLimit": "1–4 张",
        "ratio": "必填，支持 3:4",
        "resolution": "1K / 2K / 4K",
        "measuredOutputSize": "1728x2304",
        "creditsPerImage": 11,
        "verdict": "该批白留边样张接近目标贴纸。"
      },
      {
        "model": "seedream_5.5",
        "displayName": "即梦 Seedream 5.5",
        "channel": "dreamina-canvas",
        "mode": "i2i",
        "referenceLimit": "1–10 张",
        "ratio": "可选，支持 3:4",
        "resolution": "1.5K / 2K",
        "measuredOutputSize": "1728x2304",
        "creditsPerImage": 6,
        "verdict": "同批对照偏暖褐细线、窄白边、较亮的发部高光。"
      }
    ]
  },
  "background": {
    "mode": "chroma-key",
    "default": "纯绿色 #00FF00（仅在角色、服装、道具和装饰配色均不冲突时）",
    "rule": "按前景关键配色选择单一背景色，明确同色覆盖四角、孔洞和脚底。测整片背景的色差，精确色值交付另核对导出文件。"
  },
  "keying": {
    "pipeline": "均匀背景可用色键，有明显渐变、阴影或前景撞色时重新评估背景与分割方法。",
    "compatible": true,
    "measured": {
      "date": "2026-10-31",
      "samples": 5,
      "solidChromaDetected": true,
      "alphaOpaque": "49.1%–52.6%",
      "alphaTransparent": "47.3%–50.8%",
      "alphaPartial": "0.08%–0.19%",
      "greenFringeOnSilhouette": "0.000%（5/5 全为零）"
    },
    "notes": [
      "先确定交付外缘的画法。保留实心白边时检视形状、投影和光晕，深线直接收边时检查白残留和色溢。",
      "抠图结果放在深浅底上比较，尤其查看发丝、腿缝与手指。近白面积会包含白发、袜子与高光。"
    ]
  },
  "reference": {
    "allowedInputs": [
      "经典多参考：图1 是同角色全身立绘，图2 起是同角色表情头部裁图，提供线条、脸和上色。",
      "单全身立绘、单张实机全身裁切，或全身图加身份特写：用实际图片提供身份、服装和配色，文字描述目标比例和画法。各方案单独记录。",
      "纯文字可作单独的画风实验，须核对身份特征。"
    ],
    "allowedStyleAnchors": [
      "同角色官方表情贴纸",
      "本路线母版自身（文字风格段）",
      "扩展同套动作时采用维护者选定的同角色 idle；独立复现旧配方时它仅供生成后对照。"
    ],
    "forbidden": [
      "拿其他角色的成品帧代替本角色的身份或画风参考",
      "把单立绘复现实验的对照成品作为模型输入",
      "将未提供的服装结构标为已由画面参考确认"
    ],
    "styleSource": "route-master-text-or-declared-style-reference",
    "orderMatters": "执行经典母版时按全身图、表情头图的顺序引用。复现既有结果时按原生成节点的实际引用顺序。",
    "styleAnchorSelection": "静息优先选表情平静的头图，留意眉形、睁闭眼、衣领与漂浮装饰的继承。"
  },
  "validatedBy": [
    {
      "suite": "流萤·贴纸版",
      "version": "0.2.0",
      "images": 7,
      "actionGroups": 7,
      "actionRoutes": 6,
      "scope": "带白生成的 D-b 定稿作参考扩六槽，后处理去白。维护者验收成品，canonical 校验通过。",
      "sha256": "0111e22d653e112f1a09261f9c21c99a2b13c04f69c222c78fc78b9c8c43ff0f"
    }
  ],
  "evidence": [
    {
      "date": "2026-10-31",
      "model": "nano-banana-2.1",
      "samples": 2,
      "result": "补腿成功，但画风偏数码萌系：线细且均匀、大面积柔光渐变、炫光瞳，与官方并排看不像。",
      "artifactNames": [
        "cand-A.png",
        "cand-B.png"
      ]
    },
    {
      "date": "2026-10-31",
      "model": "gpt-image-2.5",
      "samples": 3,
      "result": "手绘贴纸感成立：粗褐描边、宽白留白、平涂上色、单点高光瞳。C 角色最稳，D 贴纸感最强但出现爱心瞳与抬腿，E 为两者合并后的最佳候选；三张抠图均零绿边。",
      "artifactNames": [
        "cand-C-gpt.png",
        "cand-D-gpt.png",
        "cand-E-gpt.png",
        "compare-v3-official-A-C-D-E.jpg"
      ]
    },
    {
      "date": "2026-10-31",
      "model": "gpt-image-2.5",
      "samples": 8,
      "result": "idle 批次：先用生气表情 #23 当风格锚出 3 张（表情全部被抄成压眉，判废）；换中性表情 #19 后 2 张立即正常；再按 2.2 头身 + 上衣盖腰修正，出 3 张可用的 idle（垂放 / 交叠 / 重心偏移）。全部通过色键，半透明 ≤0.10%，轮廓内缘零绿边。",
      "artifactNames": [
        "idle1b-small-19",
        "idle1c-fold-19",
        "idle1d-relax-19",
        "compare-idle-final.jpg"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "seedream_5.5",
      "samples": 7,
      "result": "三轮 idle（1 + 3 + 3），描边偏暖褐而细，白留边窄，发部高光偏亮。背景抽样 #3EDA25–#5BAD6A，与 ImageMax 样本的绿色不同，需按各自背景重新验色键。",
      "artifactNames": [
        "idle-55-v1",
        "idle-55-v2-a/b/c",
        "idle-55-v3-a/b/c"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 7,
      "result": "三轮 idle（1 + 3 + 3）。深褐粗线、宽白边、硬边平涂更接近目标，抽样背景 #00EF19–#12FB26。选中的 v3-b 在这套配方下可色键；检查约 1.3 万个轮廓内缘像素未检出偏绿。",
      "artifactNames": [
        "idle-imagemax-v1",
        "idle-imagemax-v2-a/b/c",
        "idle-imagemax-v3-a/b/c"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 6,
      "result": "相邻两轮的候选各 3 张。表情头图、服装文字等输入有调整；短提示批次选中了 v3-b。定稿原图已有束胸、手套和粉飘带，仅凭同时变化的输入无法归因到某一张参考。",
      "artifactNames": [
        "compare-official-imagemax-v1-v2abc",
        "sheet-v3-55-top-imagemax-bottom"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 7,
      "result": "7 槽对照使用已选定的 idle 作为参考，工作、手机等动作较独立生成更接近同一套服装与画风。属于定稿扩动作。",
      "artifactNames": [
        "sheet-7slot-imagemax",
        "sheet-7slot-normalized-light"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "nano-banana-pro",
      "samples": 7,
      "result": "同一批七槽对比中，细线、亮眼高光和偏长的身形较突出，侧躺和摸头的姿态与设计有偏差。同批内部的脸和比例较稳。",
      "artifactNames": [
        "compare-imagemax-vs-banana-7slot"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 5,
      "result": "流萤 A2、B、C-a 与 D-a/b 的复盘。B 已出现粗褐线、宽白边与平涂，比例和深底上的白留边仍影响选图；D-b 后来获选。各轮输入组合有变化。",
      "artifactNames": [
        "idle-A2-q-chibi-cel-v1",
        "idle-B-imagemax-sticker-v1",
        "idle-C-proportion-a",
        "idle-D-sticker-a",
        "idle-D-sticker-b"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 8,
      "result": "流萤全身和脸部取自同一张角色设定板，两张都提供身份。两批各 4 张均出现粗褐线、宽白边、平涂和简洁高光，批内比例集中。仅验证该人物和文字组合。",
      "artifactNames": [
        "nsr-1",
        "nsr-2",
        "nsr-3",
        "nsr-4",
        "nsr2-1",
        "nsr2-2",
        "nsr2-3",
        "nsr2-4"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 4,
      "result": "流萤零图纯文字 4 张均出现本次要求的贴纸特征，提示中另写了角色设定。仅验证该批样张。",
      "artifactNames": [
        "t2i-1",
        "t2i-2",
        "t2i-3",
        "t2i-4"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 12,
      "result": "流萤新增三个无白组，各 4 张，与此前已生成的宽白边 4 张对照。去掉「贴纸」的组无白、比例接近基准但线稍细；换成复古赛璐璐的组高宽比上移到 2.85–2.94；保留贴纸造型并单独改外缘的组为 2.05–2.33，边界贴白占比为 0%。结果支持先只改外缘段。",
      "artifactNames": [
        "nwm-1..4",
        "cel-1..4",
        "stk-1..4"
      ]
    },
    {
      "date": "2026-11-18",
      "model": "jimeng_smart_image_v1",
      "samples": 8,
      "result": "香奈美独立复现：在原画布按原顺序用官方全身立绘与 #13、#18、#19 表情头图。原 v3-b 提示只替换外缘段，两轮各 4 张。维护者选第一轮 C 作无白边 idle，第二轮 B 备选。",
      "artifactNames": [
        "official-only-01/C.png",
        "official-only-02/B.png"
      ]
    }
  ],
  "acceptance": [
    "按同一可见人物高度比对线重、线色与平涂。有同角色表情头图时同时比脸部画法。",
    "腿、鞋、站姿完整。放大核对角色识别点，整套并排检视姿态和尺度。",
    "白边按选定方案检查，深浅底上检视光晕、色溢、发孔和被剥掉的指缝。",
    "扩动作时记录所用定稿和模型。单张 idle 的选定和全套验收分别登记。"
  ],
  "knownGaps": [
    "比例、线宽和颜色度量用于定位差异。局部近白可能来自高光或白衣，轮廓通过仍需看脸、姿态和剪影。",
    "旧稿后处理去白曾留下封闭腿缝，或把手指之间的浅色剥成洞。局部阈值随分辨率与角色变化，复核透明图再修。",
    "增加表情参考可能带入表情、漂浮装饰与服装。身份关键细节应以原尺寸核对。",
    "单立绘与零图配方的跨角色、跨动作稳定性各有边界。香奈美无白 idle C 后续已作首参扩为独立七槽试包并通过格式校验。整套画风验收需单独的采用记录。"
  ],
  "corrections": [
    "2026-10-31 同高度复看原图，将误判的暖灰细线更正为深褐粗线。",
    "2026-11-18 流萤两批八张人设参考与四张零图样张显示，文字画法也能得到贴纸特征；是否复现指定 idle 仍需以它的身份、比例和选图来核对。",
    "2026-11-18 香奈美从原始四图只改外缘段即获选无白 idle，旧定稿扩动作与四图独立复现分别归档。流萤的无白对照保留了定稿 D-b 的既有处理。"
  ],
  "actionDesign": {
    "source": "reviewed-interaction-plan",
    "optionalToolVocabulary": "z-pet-tool:prompts/z-pet-default/prompt组",
    "note": "动作按角色和互动方案自由设计；词库是可选工具资源，不是此路线的依赖。"
  },
  "evidenceScope": "样本数按各项观察口径，有些使用同批原图复盘，不能累加为独立实验数。七槽验证限于 validatedBy 的配方，直接去白、单立绘二维化和零图实验分别记录成果。",
  "idleGuidance": {
    "baseline": "双手在身前轻交叠、双脚并排、闭口微笑、视线看观众；重心平均分配。",
    "alternatives": [
      "双手自然垂在身体两侧（最标准）",
      "重心落一条腿、另一侧膝盖微放松（最有生气，但已接近动作态）"
    ],
    "forbidden": [
      "招手、挥手",
      "抬腿、迈步、跳跃",
      "夸张表情或张嘴大笑",
      "动作线、速度线"
    ],
    "bodyRatio": "本批 idle 将母版体型段的 2.5 头身替换为 2.2 头身（头高约占全身 48%），不能在同一提示叠加两种比例；原 2.5 头身措辞在该批次曾飘到接近 3 头身。其他角色或模型按目标外观与验样结果选择。",
    "costume": "仅针对该角色已确认的服装，在本批提示中补充「衣身平整、下摆盖到腰带、不露腰」，以免被简化为露腰运动内衣造型；其他角色按各自设定，不继承盖腰要求。",
    "scope": "2026-10-31 本角色、gpt-image-2.5 与对应参考图的 idle 配方；按角色和用户接受的静止待机语义使用，不推导为所有角色、所有动作或所有模型的固定姿态。"
  }
}
```
