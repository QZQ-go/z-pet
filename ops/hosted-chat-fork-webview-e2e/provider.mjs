import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { halfReply, imageBase64, mainModel, replyFor, turns, visionModel } from './fixtures.mjs';

const imageReference = /zpet-attachment:[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+/;
const content = (value) => typeof value === 'string' ? value : (value ?? []).map(part => part.text ?? '').join('');
const dialogue = (messages) => messages
  .filter(row => row.role === 'user' || (row.role === 'assistant' && !row.tool_calls?.length))
  .map(row => [row.role, content(row.content)]);
const toolCall = (name, args) => ({ role: 'assistant', tool_calls: [{
  index: 0, type: 'function', id: 'call_fork_' + name,
  function: { name, arguments: JSON.stringify(args) },
}] });
const textDelta = (value) => ({ role: 'assistant', content: value });

export function createForkProvider({ fixtureFile, fixtureText, state }) {
  const requests = new Map();
  function count(key) { return requests.get(key) ?? 0; }
  function increment(key) { requests.set(key, count(key) + 1); }
  async function handle(req, res, body) {
    const messages = body.messages;
    ok(Array.isArray(messages), 'model request messages');
    const lastUser = messages.findLastIndex(message => message.role === 'user');
    const user = content(messages[lastUser]?.content);
    const send = (delta, finish = null) => res.write('data: ' + JSON.stringify({
      id: 'chatcmpl-fork-fixture', object: 'chat.completion.chunk', created: 1, model: body.model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    }) + '\n\n');
    const stream = (delta, finish = 'stop') => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      send(delta);
      if (finish) {
        send({}, finish);
        res.end('data: [DONE]\n\n');
      }
    };
    const tool = (name, args) => {
      ok(body.tools?.some(entry => entry.function.name === name), 'model is offered ' + name);
      stream(toolCall(name, args), 'tool_calls');
    };
    if (body.model === visionModel) {
      increment('vision');
      const image = messages.flatMap(row => Array.isArray(row.content) ? row.content : [])
        .filter(part => part.type === 'image_url');
      equal(image.length, 1, 'one delegated image');
      equal(image[0].image_url.url, 'data:image/png;base64,' + imageBase64, 'delegated image bytes');
      return stream(textDelta('Fixture image pixels verified.'));
    }
    equal(body.model, mainModel, 'main route selection');
    const resultRows = messages.slice(lastUser + 1).filter(row => row.role === 'tool');
    const countKey = user.startsWith(turns.image + '\n') ? turns.image : user;
    increment(countKey);
    if (countKey === turns.source) {
      if (count(countKey) === 1) return tool('read', { path: fixtureFile });
      if (count(countKey) === 2) {
        equal(JSON.parse(resultRows[0]?.content).content.trim(), fixtureText, 'original tool result');
        return stream(textDelta(turns.a));
      }
      equal(count(countKey), 3);
      equal(resultRows.length, 0, 'regenerated reply starts before A tools');
      return stream(textDelta(turns.b));
    }
    if (countKey === turns.failure) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Synthetic fixture failure' } }));
    }
    if ([turns.stop, turns.interruption].includes(countKey)) {
      stream(textDelta(halfReply(countKey)), null);
      return;
    }
    if ([turns.continueA, turns.continueB].includes(countKey)) {
      const answer = countKey === turns.continueA ? turns.a : turns.b;
      deepStrictEqual(dialogue(messages), [['user', turns.source], ['assistant', answer], ['user', countKey]], 'exact branch model history');
      const inherited = messages.slice(0, lastUser).filter(row => row.role === 'tool');
      equal(inherited.length, countKey === turns.continueA ? 1 : 0, 'selected tool chain only');
      if (inherited.length) {
        const call = messages.flatMap(row => row.tool_calls ?? []).find(entry => entry.id === inherited[0].tool_call_id);
        equal(call?.function.name, 'read', 'original call and result paired');
        equal(JSON.parse(inherited[0].content).content.trim(), fixtureText, 'inherited tool result');
      }
    }
    if ([turns.image, turns.imageFollowUp].includes(countKey)) {
      const refs = messages.filter(row => row.role === 'user').flatMap(row => content(row.content).match(imageReference) ?? []);
      const expected = countKey === turns.image ? null : state.imageForkReference;
      equal(refs.length, 1, 'one controlled image reference');
      if (expected) equal(refs[0], expected, 'image reference belongs to the fork copy');
      if (countKey === turns.image) state.originalImageReference = refs[0];
      if (!resultRows.length) return tool('analyze_image', { path: refs[0], prompt: 'Read the fixture image pixels.' });
      const result = JSON.parse(resultRows[0].content);
      equal(result.ok, true, 'image tool success');
      equal(result.code, 'analyzed');
      ok(result.analysis.includes('Fixture image pixels verified.'), 'vision response reaches original model');
      if (countKey === turns.imageFollowUp) {
        equal(content(messages[lastUser - 1].content), replyFor(turns.image), 'image reply in inherited history');
      }
    }
    if (countKey === turns.legacyFollowUp) {
      deepStrictEqual(dialogue(messages), [['user', turns.legacy], ['assistant', replyFor(turns.legacy)], ['user', countKey]]);
    }
    ok(Object.values(turns).includes(countKey), 'known loopback turn');
    stream(textDelta(replyFor(countKey)));
  }
  return { handle, count, requests };
}
