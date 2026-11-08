<!-- Generated from .agents/skills/zpet-character-production/references/styles/sticker-emote/route.json; edit the JSON source. -->

# Route metadata

```json
{
  "format": "zpet-style-route",
  "version": 4,
  "id": "sticker-emote",
  "displayName": "粗线贴纸",
  "status": "candidate",
  "updated": "2026-10-31",
  "summary": "官方表情贴纸质感：深褐色粗描边、外侧一圈宽白贴纸留白、低饱和粉彩以平涂为主、简单椭圆瞳加单个小高光；表情包本身多为半身，桌宠需按官方立绘补全腿部与鞋。",
  "master": "prompt-master.md",
  "requiresTwoReferences": true,
  "fingerprint": {
    "headRatio": "2.5 头身；头高约占全身 45%",
    "line": "深褐色粗描边，粗细约为头宽的 3%，外轮廓与内部结构同一体系走线，允许轻微粗细变化与手抖感；不是细线，不是纯黑，不是发光描边",
    "border": "粗描边外侧再一圈不透明白色贴纸留白，宽度约头宽的 6%，边缘轻微不规则，像剪刀剪下来的贴纸；留白外侧无投影、无光晕、无渐变",
    "shading": "以平涂为主，只在头发、裙摆暗部叠一层很淡的喷枪过渡；没有大面积高光渐变，没有果冻质感",
    "eyes": "平涂的椭圆形虹膜，每只眼睛一个偏上的小白点高光；不用多层炫光、不用星空瞳、不用心形或星形瞳",
    "palette": "低饱和粉彩，靠白色留白与粗描边拉层次，不靠高饱和对比",
    "crop": "全身像；官方表情贴纸本身多为半身，腿部与鞋必须按同角色官方立绘补全"
  },
  "execution": {
    "model": "gpt-image-2.5",
    "ratio": "3:4",
    "resolution": "2K",
    "modelAffinity": "2026-10-31 本路线有限样本中，2 张 nano-banana-2.1 候选偏细线、果冻渐变与炫光瞳，3 张 gpt-image-2.5 候选更接近粗褐描边、宽白留白和平涂。推荐只基于这组参考与提示，不是模型普遍能力结论；换模型先验样。",
    "note": "本次曾遇到 generate image failed 后重试成功；不保证任意重试成功，按适配器错误与既有授权范围处理，不无限重试或静默换路线。",
    "measuredOutputSize": "1086x1448",
    "sizeInterpretation": "3:4 与 2K 是该批实验记录，1086x1448 是历史实测输出尺寸，不是可直接提交的请求参数。新请求的尺寸、比例和清晰度字段必须按当前 provider/执行器支持的参数构造，记录实际输出后再验收。"
  },
  "background": {
    "mode": "chroma-key",
    "default": "纯绿色 #00FF00（仅在角色、服装、道具和装饰配色均不冲突时）",
    "rule": "生成前按角色、服装、道具、装饰与白色留白选不冲突的饱和纯色，将母版【背景色】替换为该颜色和色值；与绿色冲突时改用其他经过检查的色键。背景必须单一均匀，无渐变无地面。本批 gpt-image-2.5 输出曾有轻微明暗且仍在色键容差内，新图仍需逐张验证。"
  },
  "keying": {
    "pipeline": "chroma 色键为主，rembg isnet-anime 兜底",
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
      "实心白留白反而让色键更干净：留白是不透明遮罩，把粉彩柔边挡在内侧，实测轮廓内缘零绿边。",
      "q-chibi-cel 依其母版选择深色描边直接收边，不加白贴纸层；本路线则把实心白留白作为外观要求。两者是不同外观约定，均须另行检查柔化光晕与色键混色。",
      "若模型给留白加了投影或渐变光晕，抠图会留下灰绿脏边，必须在 prompt 里显式禁止。"
    ]
  },
  "reference": {
    "allowedInputs": [
      "图1：同角色官方全身立绘，提供腿部、鞋与服装结构（表情包缺失的部分）",
      "图2：同角色官方表情贴纸，只提供画风"
    ],
    "allowedStyleAnchors": [
      "同角色官方表情贴纸",
      "本路线母版自身"
    ],
    "forbidden": [
      "其它角色已生成的 suite 成品",
      "把 3D 渲染图当风格锚",
      "只给表情贴纸（无全身立绘）就要求出全身，腿部会由模型臆造"
    ],
    "styleSource": "route-master-and-declared-style-reference",
    "orderMatters": "两张参考图顺序固定：全身立绘在前，表情贴纸在后，母版按图1/图2 指代。",
    "styleAnchorSelection": "风格锚必须选表情中性、闭口微笑、眉形平放的那一张。带强烈情绪的表情包会把表情一起抄过去：用生气的那张做锚，连出三张 idle 全是压眉；换中性那张后一次性正常。"
  },
  "validatedBy": [],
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
    }
  ],
  "acceptance": [
    "与官方表情贴纸并排看：描边粗度与色温、白留白宽度、上色语言（平涂为主）三项一致。",
    "全身成立：腿、鞋、站姿完整，不出现被裁掉的半身或臆造的腿部结构。",
    "抠图后白留白完整无缺口，轮廓内缘无绿边、无灰绿脏边。",
    "同一套组保持已接受的母版、模型与各参考图用途；更换模型、参考或配方时先验样并记录，确保套组画风一致。"
  ],
  "knownGaps": [
    "细节漂移属正常现象，不作为退回理由：发色分布、服装件数、裙褶走向在多次生成间会有差异。验收看整体是否舒服、是否读得出角色，不逐件对账；只有换掉角色识别点（发色主体、标志配饰、服装主色）才算失败。",
    "服装件数容易增生：gpt-image-2.5 会自行加背带、绑带、挂件；母版已写「不要多余的背带、绑带和挂件」，出现时按第 1 条判断严重程度。",
    "粗描边 + 宽白留白会让同一角色在 256px 缩略下比 q-chibi-cel 更「糊」，需在缩略图上确认表情仍可辨认。",
    "尚无交付套组，状态只能是 candidate；跑通一整套并验收后才能升级 validated。"
  ],
  "corrections": [
    "2026-10-31：初版指纹把官方判成「细线稿、暖灰褐描边」，是低分辨率放大后的误判。同高度并排比对确认官方为深褐色粗描边，母版与指纹已按此改正。",
    "2026-10-31：曾把「脸侧大块粉色」记为挑染错误，复核官方立绘后确认官方发色就是脸侧一大块粉 + 马尾内侧粉，该条批评撤回。"
  ],
  "actionDesign": {
    "source": "reviewed-interaction-plan",
    "optionalToolVocabulary": "z-pet-tool:prompts/z-pet-default/prompt组",
    "note": "动作按角色和互动方案自由设计；词库是可选工具资源，不是此路线的依赖。"
  },
  "evidenceScope": "保留首批5张候选与后续8张idle的模型、样本量、结果与文件名标识；原始素材位置归个人工程记录，不进入可分发方法。模型结论限于对应配方和样本。",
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
