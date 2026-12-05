// Public generation intent. Credentials remain a native connection reference.
const fail = () => { throw new Error('invalid-arguments'); };
const object = (value, keys) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length
    || Object.keys(value).some((key) => !keys.includes(key))) fail();
};
const text = (value, max) => typeof value === 'string' && value.trim() && Buffer.byteLength(value) <= max && !/[\u0000-\u001f\u007f]/u.test(value);

export function validateHatchGenerationPlan(value, actionPlan) {
  object(value, ['format', 'version', 'packageVersion', 'provider', 'parameters', 'references', 'outputs', 'budget']);
  if (value.format !== 'z-pet-generation-plan' || value.version !== 1 || !actionPlan
    || Buffer.byteLength(JSON.stringify(value)) > 96 * 1024 || !/^[A-Za-z0-9][A-Za-z0-9._+\-]{0,63}$/.test(value.packageVersion)) fail();
  object(value.provider, ['id', 'model', 'endpoint', 'credentialRef']);
  if (value.provider.id !== 'grsai' || value.provider.model !== 'gpt-image-2.5-sunburst'
    || !['https://grsai.dakka.com.cn', 'https://grsaiapi.com'].includes(value.provider.endpoint)
    || !/^ai-connection:[A-Za-z0-9._:-]{1,128}$/.test(value.provider.credentialRef)) fail();
  object(value.parameters, ['quality', 'dimensions', 'background', 'outputFormat']);
  if (!['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value.parameters.quality)
    || value.parameters.background !== 'transparent' || value.parameters.outputFormat !== 'png'
    || !/^\d{3,4}x\d{3,4}$/.test(value.parameters.dimensions)) fail();
  const [width, height] = value.parameters.dimensions.split('x').map(Number);
  if (Math.max(width, height) > 3840 || width % 16 || height % 16 || width * height < 655360 || width * height > 8294400 || Math.max(width, height) > 3 * Math.min(width, height)) fail();
  if (!Array.isArray(value.references) || value.references.length > 4) fail();
  for (const reference of value.references) {
    object(reference, ['role', 'sourcePath']);
    if (!['identity', 'style', 'pose', 'composition', 'detail'].includes(reference.role) || !text(reference.sourcePath, 4096)
      || !/^(?:\/|[A-Za-z]:[\\/])/.test(reference.sourcePath)) fail();
  }
  const expected = new Map(actionPlan.groups.flatMap((group) => group.visual.materials.map((material) => [`${group.id}:${material.id}`, material.prompt])));
  if (!Array.isArray(value.outputs) || value.outputs.length !== expected.size || value.outputs.length > 128) fail();
  for (const output of value.outputs) {
    object(output, ['groupId', 'materialId', 'prompt']);
    const key = `${output.groupId}:${output.materialId}`;
    if (!expected.has(key) || expected.get(key) !== output.prompt) fail();
    expected.delete(key);
  }
  object(value.budget, ['maxRequests', 'maxAttemptsPerOutput']);
  const { maxRequests, maxAttemptsPerOutput } = value.budget;
  if (!Number.isSafeInteger(maxRequests) || maxRequests < value.outputs.length || maxRequests > 256
    || !Number.isSafeInteger(maxAttemptsPerOutput) || maxAttemptsPerOutput < 1 || maxAttemptsPerOutput > 4
    || maxRequests > value.outputs.length * maxAttemptsPerOutput) fail();
  return value;
}

export const HATCH_GENERATION_PLAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  description: 'Reviewed z-pet-generation-plan v1: exact prompts, ordered role references, Grsai native credential connection, explicit image parameters and total request cap. Requires matching actionPlan. If the scope is unclear, describe it in an ordinary reply and await the next user message before calling the tool.',
  properties: {
    format: { const: 'z-pet-generation-plan', type: 'string' }, version: { const: 1, type: 'integer' }, packageVersion: { type: 'string', maxLength: 64 },
    provider: { type: 'object', additionalProperties: false, properties: { id: { type: 'string', enum: ['grsai'] }, model: { type: 'string', enum: ['gpt-image-2.5-sunburst'] }, endpoint: { type: 'string', enum: ['https://grsai.dakka.com.cn', 'https://grsaiapi.com'] }, credentialRef: { type: 'string', maxLength: 142 } }, required: ['id', 'model', 'endpoint', 'credentialRef'] },
    parameters: { type: 'object', additionalProperties: false, properties: { quality: { type: 'string', enum: ['auto','low','medium','high','xhigh','max'] }, dimensions: { type: 'string', description: 'WIDTHxHEIGHT; max3840, multiples of16, 655360–8294400 pixels.' }, background: { type: 'string', enum: ['transparent'] }, outputFormat: { type: 'string', enum: ['png'] } }, required: ['quality','dimensions','background','outputFormat'] },
    references: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, properties: { role: { type: 'string', enum: ['identity','style','pose','composition','detail'] }, sourcePath: { type: 'string', maxLength: 4096 } }, required: ['role','sourcePath'] } },
    outputs: { type: 'array', minItems: 1, maxItems: 128, items: { type: 'object', additionalProperties: false, properties: { groupId: { type: 'string', maxLength: 80 }, materialId: { type: 'string', maxLength: 80 }, prompt: { type: 'string', maxLength: 4000 } }, required: ['groupId','materialId','prompt'] } },
    budget: { type: 'object', additionalProperties: false, properties: { maxRequests: { type: 'integer', minimum: 1, maximum: 256 }, maxAttemptsPerOutput: { type: 'integer', minimum: 1, maximum: 4 } }, required: ['maxRequests','maxAttemptsPerOutput'] },
  }, required: ['format','version','packageVersion','provider','parameters','references','outputs','budget'],
};
