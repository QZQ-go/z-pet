<!-- Generated from .agents/skills/zpet-character-production/references/styles/q-chibi-cel/route.json; edit the JSON source. -->

# Route metadata

```json
{
  "format": "zpet-style-route",
  "version": 2,
  "id": "q-chibi-cel",
  "displayName": "Q版赛璐璐贴纸风",
  "status": "validated",
  "updated": "2026-10-31",
  "summary": "重描边半赛璐璐 Q 版：2–2.5 头身、统一深色粗描边、柔和喷枪高光叠硬边阴影、中高饱和、全身居中、纯色键背景。",
  "master": "prompt-master.md",
  "fingerprint": {
    "headRatio": "2–2.5 头身；头高约占全身 40%–45%",
    "line": "统一深色重描边，近黑但压入角色主色；外轮廓与内部分件线同一线宽体系，不出现发丝级细线",
    "shading": "半赛璐璐：硬边阴影打底，叠加柔和喷枪高光与过渡；眼睛多层高光、睫毛加厚；腮红柔化",
    "palette": "中高饱和；单套组主色不超过 5 个；复杂纹样按原设保留，不做简化",
    "expressionScale": "中；表情符号（爱心、星星、汗滴、音符）带同一体系描边",
    "crop": "全身像，正面直立或轻微侧身，居中，四周留白，元素不触边",
    "border": "深色描边直接收边，描边外侧为背景，不增加白色贴纸层或柔化白光晕。"
  },
  "background": {
    "mode": "chroma-key",
    "default": "纯绿色 #00FF00",
    "rule": "选角色身上不存在的饱和纯色：角色含绿避绿底，大面积粉紫避洋红；单一均匀，无渐变、无阴影、无纹理、无地面。"
  },
  "keying": {
    "pipeline": "chroma 色键为主，rembg isnet-anime 兜底",
    "compatible": true,
    "notes": [
      "已有交付使用深色重描边与饱和色键；其反差适合本路线的透明化流程。该经验不证明所有角色或模型都具有同样表现。",
      "本路线按母版选择深色描边直接收边，因此不画实心白贴纸层；这是外观约定。柔化白光晕另有色键混色风险。其他路线可以使用实心白包边，不能把本路线的外观要求泛化成抠图禁令。",
      "浅色服装（白裙、白袜）与白色装饰符号是语义抠图的主要误判点，必须靠纯色键而不是白底。"
    ]
  },
  "reference": {
    "allowedInputs": [
      "同角色官方立绘 / 设定图",
      "中性人体比例图"
    ],
    "allowedStyleAnchors": [
      "同角色官方 Q 版",
      "本路线母版自身",
      "扩展同一套动作时可沿用已选定的本角色 idle"
    ],
    "forbidden": [
      "其它角色已生成的 suite 成品（会把上一套画风吸回来）",
      "把 3D 渲染图当风格锚"
    ],
    "styleSource": "route-master"
  },
  "validatedBy": [
    {
      "suite": "Q版流萤",
      "images": 36,
      "actionGroups": 13
    },
    {
      "suite": "Q版甘雨",
      "images": 34,
      "actionGroups": 13
    }
  ],
  "acceptance": [
    "同套组内所有槽位的头身比、描边粗细、上色语言一致，不出现两套线宽。",
    "深色描边直接收边，不新增白色贴纸层或柔化光晕；抠图后无明显色键溢色，缩到 256px 仍可辨认表情。",
    "按角色互动方案安排可辨认的剪影变化；静止 idle 可保留自然站姿，不为填满固定姿态数量而加入不合角色或不合状态的动作。",
    "不同套组之间允许观感不同，不得以「和已有套组不一致」为由退回重做。"
  ],
  "knownGaps": [
    "早期手写 prompt 曾把本路线描述成「阴影简单、不要复杂渐变」的硬边纯平涂，与已验证成品的半赛璐璐观感不符；以成品为准，母版已按成品重写。",
    "已验证两套的 idle 都是正面直立平站，剪影单调，属于待改进项而非路线要求。",
    "已交付套组的执行模型未记录；状态保留交付事实，模型证据明确为 unknown。"
  ],
  "actionDesign": {
    "source": "reviewed-interaction-plan",
    "optionalToolVocabulary": "z-pet-tool:prompts/z-pet-default/prompt组",
    "note": "动作按角色和互动方案自由设计；词库是可选工具资源，不是此路线的依赖。"
  },
  "execution": {
    "model": null,
    "evidenceStatus": "unknown",
    "note": "现有交付记录未记载执行模型；保留未知，不从其他路线或成品推测。新选执行模型先验证样张。"
  }
}
```
