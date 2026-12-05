export const suite = 'default-suite';
export const mainModel = 'fork-fixture-text';
export const visionModel = 'fork-fixture-vision';
export const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==';
export const checkpointNames = ['attachments', 'pi-staged', 'pi', 'host-transaction', 'host', 'projection-transaction', 'projection', 'before-receipt'];
export const turns = {
  source: 'fork-source-question',
  a: 'fork-source-only-reply-A',
  b: 'fork-source-reply-B',
  oldTail: 'fork-replaced-tail',
  newTail: 'fork-edited-tail',
  stop: 'fork-stopped',
  failure: 'fork-failed',
  interruption: 'fork-interrupted',
  continueA: 'fork-continue-A',
  continueB: 'fork-continue-B',
  image: 'fork-original-image',
  imageFollowUp: 'fork-image-follow-up',
  legacy: 'fork-legacy-source',
  legacyFollowUp: 'fork-legacy-follow-up',
};
export const replyFor = (text) => 'reply: ' + text;
export const halfReply = (text) => 'half-draft: ' + text;
