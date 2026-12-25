export const capabilityFixture = {
  skillName: 'hosted-device-inventory',
  skillId: 'global:agents/hosted-device-inventory',
  installed: '测试设备部署了 Lantern Index。',
  location: '装在备用盘 Quartz 上。',
  historyFact: '青岚归档的测试校验码是 ORBIT-731。',
  stored: '已记录测试校验码。',
  handoff: '请列出这只桌宠当前可用的 AI 连接。',
  handoffReply: '找到了隔离测试连接。',
  directions: [
    { first: '这台设备上部署了什么？', next: '装在哪个盘？' },
    { first: '查一下测试设备部署了什么。', next: '它装在哪个盘？' },
  ],
  discovery: [
    { request: '关闭来源后检查外部 Skill（聊天）。', enabled: false, reply: '聊天目录已隐藏外部 Skill。' },
    { request: '关闭来源后检查外部 Skill（快捷）。', enabled: false, reply: '快捷目录已隐藏外部 Skill。' },
    { request: '开启来源后检查外部 Skill（聊天）。', enabled: true, reply: '聊天目录已恢复外部 Skill。' },
    { request: '开启来源后检查外部 Skill（快捷）。', enabled: true, reply: '快捷目录已恢复外部 Skill。' },
  ],
  history: [
    { request: '只读查找另一段对话关于青岚归档的记录。', reply: '快捷查得校验码 ORBIT-731。' },
    { request: '在聊天窗口只读查找另一段对话关于青岚归档的记录。', reply: '聊天查得校验码 ORBIT-731。' },
  ],
};

export function createCapabilityScenario(expectedRequests) {
  const fixture = capabilityFixture;
  const guideId = 'builtin/zpet-guide';
  const reference = 'references/chat-history.md';
  const discovered = new Map(fixture.discovery.map(item => [item.request, item]));
  const history = new Map(fixture.history.map((item, index) => [item.request, { ...item, index }]));
  const continuations = new Map(fixture.directions.map(({ first, next }) => [next, first]));
  const firstTurns = new Set(fixture.directions.map(({ first }) => first));
  const historyEvidence = [];
  expectedRequests.set(fixture.historyFact, 1);
  expectedRequests.set(fixture.handoff, 2);
  for (const first of firstTurns) expectedRequests.set(first, 2);
  for (const next of continuations.keys()) expectedRequests.set(next, 1);
  for (const request of discovered.keys()) expectedRequests.set(request, 3);
  for (const request of history.keys()) expectedRequests.set(request, 5);
  const require = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  return {
    historyMatches: () => {
      const [quick, chat] = historyEvidence;
      return Boolean(quick && chat && JSON.stringify(quick) === JSON.stringify(chat)
        && quick.tools.includes('exec_start') && quick.tools.includes('ai_connection_list'));
    },
    handle({ turn, body, toolResults, tools, result, tool, reply }) {
      const count = toolResults.length;
      const system = body.messages.filter(message => message.role === 'system')
        .map(message => typeof message.content === 'string' ? message.content : message.content.map(part => part.text).join(''))
        .join('\n');
      // These two exchanges alternate windows within one main chat, in
      // opposite orders. Verify the provider sees the hint on quick turns
      // (including tool follow-ups) and it never sticks to the Pi history.
      if (firstTurns.has(turn) || continuations.has(turn) || turn === fixture.historyFact) {
        const quick = turn === fixture.directions[0].first || turn === fixture.directions[1].next;
        require(system.includes('想停一停再补一句时，空一行') === quick, 'Wrong speech guidance for the sending window');
      }
      if (turn === fixture.historyFact) {
        reply(fixture.stored);
      } else if (firstTurns.has(turn)) {
        require(system.includes(fixture.skillId), 'The global inventory Skill is missing from the turn catalog');
        if (!count) tool('skills_load', { skillId: fixture.skillId });
        else {
          require(result(0).ok && result(0).body.includes('Lantern Index') && result(0).body.includes('Quartz'),
            'The global inventory Skill did not load');
          reply(fixture.installed);
        }
      } else if (continuations.has(turn)) {
        require(body.messages.some(message => message.role === 'user' && message.content === continuations.get(turn))
          && body.messages.some(message => message.role === 'assistant' && message.content === fixture.installed)
          && body.messages.some(message => message.role === 'tool' && message.content.includes('Quartz')),
        'Continuation lost the prior turn or its Skill result');
        reply(fixture.location);
      } else if (discovered.has(turn)) {
        const { enabled, reply: answer } = discovered.get(turn);
        require(system.includes(fixture.skillId) === enabled && system.includes(guideId), 'Wrong per-turn Skill catalog');
        if (!count) tool('skills_list', {});
        else if (count === 1) {
          const listed = result(0);
          require(listed.ok && listed.externalDiscovery === enabled
            && listed.skills.some(skill => skill.skillId === fixture.skillId) === enabled,
          'The Skill list did not reflect the changed setting');
          tool('skills_load', { skillId: enabled ? fixture.skillId : guideId });
        } else {
          require(result(1).ok, 'The available Skill could not be loaded');
          reply(answer);
        }
      } else if (history.has(turn)) {
        require(!body.messages.some(message => message.role === 'user' && message.content === fixture.historyFact),
          'The seeded fact must come from a different conversation');
        const { index, reply: answer } = history.get(turn);
        switch (count) {
          case 0: tool('skills_load', { skillId: guideId }); break;
          case 1:
            require(result(0).ok && result(0).body.includes(reference), 'The bundled history guide did not load');
            tool('skills_read_reference', { skillId: guideId, path: reference });
            break;
          case 2:
            require(result(1).ok && JSON.stringify(result(1)).includes('zpet-history:/'), 'The history reference did not load');
            tool('grep', { path: 'zpet-history:/sessions', pattern: '青岚归档的测试校验码', literal: true });
            break;
          case 3: {
            const match = result(2).matches?.find(({ content }) => content?.includes(fixture.historyFact));
            require(result(2).ok && match?.path, 'The scoped history query did not find the seeded conversation');
            tool('read', { path: match.path, offset: match.line, limit: 1 });
            break;
          }
          case 4: {
            const read = result(3);
            require(read.ok && read.content.includes(fixture.historyFact), 'The saved history excerpt could not be read');
            historyEvidence[index] = { tools: [...tools].sort(), result: read.content };
            reply(answer);
            break;
          }
        }
      } else if (turn === fixture.handoff) {
        if (!count) tool('ai_connection_list', {});
        else {
          const receipt = result(0);
          require(count === 1 && receipt.ok && receipt.connections?.length === 1
            && receipt.connections[0].name === 'Hosted QA', 'The original turn did not receive one successful window tool result');
          reply(fixture.handoffReply);
        }
      } else return false;
      return true;
    },
  };
}
