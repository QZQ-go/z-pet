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

export const externalFileLinks = {
  request: 'external-file-links',
  allowed: '验收外部文件',
  denied: '验收私有文件',
  petPackage: 'deliverables/验收桌宠.zpet',
};
