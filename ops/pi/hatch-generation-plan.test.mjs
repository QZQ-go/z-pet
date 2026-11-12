import { describe, expect, it } from 'vitest';
import { validateHatchGenerationPlan } from './hatch-generation-plan.mjs';

const actionPlan = { groups: [{ id: 'idle', visual: { materials: [{ id: 'main', prompt: '完整角色提示词，透明背景。' }] } }] };
const plan = () => ({
  format: 'z-pet-generation-plan', version: 1, packageVersion: '1.0.0',
  provider: { id: 'grsai', model: 'gpt-image-2.5-sunburst', endpoint: 'https://grsai.dakka.com.cn', credentialRef: 'ai-connection:images' },
  parameters: { quality: 'xhigh', dimensions: '2880x2880', background: 'transparent', outputFormat: 'png' },
  references: [{ role: 'identity', sourcePath: '/tmp/角色.png' }, { role: 'style', sourcePath: '/tmp/style.png' }],
  outputs: [{ groupId: 'idle', materialId: 'main', prompt: actionPlan.groups[0].visual.materials[0].prompt }],
  budget: { maxRequests: 2, maxAttemptsPerOutput: 2 },
});

describe('reviewed image generation boundary', () => {
  it('preserves complete prompts and ordered roles, including text-to-image without references', () => {
    const input = plan();
    expect(validateHatchGenerationPlan(input, actionPlan)).toBe(input);
    expect(input.references.map((reference) => reference.role)).toEqual(['identity', 'style']);
    input.references = [];
    expect(validateHatchGenerationPlan(input, actionPlan)).toBe(input);
  });

  it.each(['prompt', 'model', 'endpoint', 'credential', 'reference-count', 'budget', 'pixel-limit', 'export-version'])('rejects incompatible or changed %s', (kind) => {
    const input = plan();
    if (kind === 'prompt') input.outputs[0].prompt = '只有槽位标题';
    if (kind === 'model') input.provider.model = 'unsupported';
    if (kind === 'endpoint') input.provider.endpoint = 'https://example.invalid';
    if (kind === 'credential') input.provider.credentialRef = 'sk-raw-secret';
    if (kind === 'reference-count') input.references = Array.from({ length: 5 }, () => ({ role: 'style', sourcePath: '/tmp/x.png' }));
    if (kind === 'budget') input.budget.maxRequests = 3;
    if (kind === 'pixel-limit') input.parameters.dimensions = '3840x3840';
    if (kind === 'export-version') input.packageVersion = '../1.0';
    expect(() => validateHatchGenerationPlan(input, actionPlan)).toThrow('invalid-arguments');
  });
});
