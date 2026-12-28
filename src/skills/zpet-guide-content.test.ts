import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PET_SKILL_LIMITS } from './pet-skill-contract';
import { ZPET_OFFICIAL_PET_HUB_URL } from '../official-sites';

/**
 * Bundled `zpet-guide` content contract: the official pet hub is app-usage
 * knowledge owned by the guide Skill, not by the persona prompt. The metadata
 * description is the recall key — its hub clause must sit inside the
 * per-description truncation window so the index alone can route
 * "where to get more desktop pets" questions.
 */

const GUIDE_ROOT = resolve('src-tauri/resources/skills/zpet-guide');

describe('zpet-guide bundled content', () => {
  it('routes getting-more-pets questions to the official hub from the metadata description', () => {
    const markdown = readFileSync(resolve(GUIDE_ROOT, 'SKILL.md'), 'utf8');
    const description = markdown.match(/^description: (.+)$/mu)?.[1];

    expect(description).toBeDefined();
    const hubClauseEnd = description!.indexOf(ZPET_OFFICIAL_PET_HUB_URL) + ZPET_OFFICIAL_PET_HUB_URL.length;
    expect(hubClauseEnd).toBeGreaterThan(0);
    // 索引按 metadataDescriptionMaxChars 截断描述；官方站点条款必须在窗口内。
    expect(hubClauseEnd).toBeLessThanOrEqual(PET_SKILL_LIMITS.metadataDescriptionMaxChars);
    expect(description).toContain('getting more desktop pets');
  });

  it('documents the official catalog, download route, and install handoff in app-operations', () => {
    const markdown = readFileSync(resolve(GUIDE_ROOT, 'references/app-operations.md'), 'utf8');

    expect(markdown).toContain('我的桌宠 → 发现桌宠');
    expect(markdown).toContain(`official pet hub at ${ZPET_OFFICIAL_PET_HUB_URL}`);
    expect(markdown).toContain('https://pet.qzq.zone/api/v1/public/zpet/pets');
    expect(markdown).toContain('https://pet.qzq.zone/api/v1/public/zpet/releases/<release-id>/download');
    expect(markdown).toContain('size_bytes');
    expect(markdown).toContain('sha256');
    expect(markdown).toContain('Do not invent other download sources or URLs');
    expect(markdown).toContain('package install flow');
  });
});
