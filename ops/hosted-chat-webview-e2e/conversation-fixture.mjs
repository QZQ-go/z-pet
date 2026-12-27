export const scriptConversation = {
  ask: '帮我用导入的 Skill 整理测试资料。',
  question: 'hosted-fixture 的 scripts/fixture.mjs 会统计指定测试文件并在本机生成一条回执。要处理哪个文件？',
  scope: '运行 hosted-fixture 的 scripts/fixture.mjs，只处理甲.txt，写一条本机回执。',
  finished: '已处理甲.txt并写入本机回执。',
  change: '能顺便处理乙.txt吗？先告诉我会写什么。',
  changedQuestion: '乙.txt 超出了上次范围。继续会单独读取乙.txt并追加一条本机回执。要继续吗？',
  decline: '乙.txt不用处理了。',
  declined: '好的，乙.txt保持原样。',
  specific: '直接运行 hosted-fixture 的 scripts/fixture.mjs 处理丙.txt，只写一条本机回执。',
  specificFinished: '已处理丙.txt并写入本机回执。',
};

export const suiteSwitch = {
  ask: 'pet-switch',
  reply: 'The second pet received the message.',
};

export const forceQuit = {
  ask: 'force-quit',
  followUp: 'after-force-quit',
  reply: 'The conversation continues after the forced exit.',
};

// One large exchange crosses the history budget on the following send. Keep
// the searchable original short so the WebView can verify its scroll position.
export const trip = {
  decision: '青岚归档里杭州第一版去西湖，第二版去西溪。选第二版，更正为两天，住宿未定。今天有点累。',
  accepted: '收到，先留着两版路线。',
  notes: '整理相册记录。' + '沿途随手拍下的照片'.repeat(2000),
  recent: '照片已经按拍摄地点排好。',
  question: '接着讨论选好的路线。',
  summary: '用户选了杭州第二版西溪，改为两天，住宿未定。',
  reply: '西溪两天，住宿还没定。',
  lookup: '帮我查一下当初第一版原话。',
  quote: '第一版去西湖。',
};

export const externalFileLinks = {
  request: 'external-file-links',
  allowed: '验收外部文件',
  denied: '验收私有文件',
  petPackage: 'deliverables/验收桌宠.zpet',
};

export const sparrow = {
  ask: '给我讲讲窗台上的麻雀。',
  lines: ['嘘，你看窗台。', '昨天来这儿偷吃面包屑的那只小麻雀，又来啦。', '这回，它还带了个朋友！😊'],
};

// At the longest reading preference even reduced motion spans two 10s activity intervals.
export const plainSpeech = {
  ask: '再说说外面是什么样子。',
  lines: [
    '院子里那棵树的叶子快落光了。',
    '风一吹，叶子就从枝头慢慢地飘下来。',
    '有一片正好落在窗台上，离我很近。',
    '一只小鸟停在对面的树枝上，朝这边看了看。',
    '它又飞走了，树枝还在轻轻地晃。',
  ],
};
