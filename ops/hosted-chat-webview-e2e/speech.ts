import { getCurrentWindow } from '@tauri-apps/api/window';
import { BUILT_IN_ASSET_REGISTRY } from '/src/asset-store/pet-asset-registry';

const file = (url: string) => new URL(url, location.href).pathname.split('/').pop();
export const asset = (id: string) => BUILT_IN_ASSET_REGISTRY[id].src;
const stage = () => document.querySelector<HTMLElement>('.pet-stage')!;
export const freeActivity = () => stage().classList.contains('pet--free-activity');

// Measure actual screen coordinates, including any window-origin change.
// The tail is the curved ::after path. Its tip sits 14px below the path's
// top, at the outside edge (mirrored on the left of the pet).
async function sample(host: HTMLElement, lines: string[], start: number) {
  const origin = await getCurrentWindow().outerPosition();
  const x = origin.x / devicePixelRatio;
  const y = origin.y / devicePixelRatio;
  if (host.hidden || !['speaking', 'reading'].includes(host.dataset.petSpeech ?? '')
    || getComputedStyle(host).visibility !== 'visible') return;
  const text = host.querySelector<HTMLElement>('.pet-reply-bubble__text')!;
  const line = lines.indexOf(host.querySelector('button')!.getAttribute('aria-label')!);
  const frame = document.querySelector('[data-pet-subject-frame]')!.getBoundingClientRect();
  const image = stage().querySelector<HTMLImageElement>('[data-pet-face-visibility="visible"] img');
  const rect = host.getBoundingClientRect();
  const side = host.dataset.petReplyBubbleSide;
  const tail = getComputedStyle(host, '::after');
  return {
    at: Math.round(performance.now() - start), line, full: text.textContent === lines[line],
    width: host.offsetWidth, height: host.offsetHeight, side,
    pose: image?.naturalWidth ? file(image.currentSrc || image.src) : undefined,
    flipping: Boolean(stage().querySelector('.pet-card--flipping')),
    x: x + frame.x, y: y + frame.y,
    settled: getComputedStyle(host).transform === 'none',
    tailX: x + (side === 'right' ? rect.left - 14 : rect.right + 14),
    tailY: y + rect.top + parseFloat(tail.top) - parseFloat(tail.height) / 2 + 14,
    fits: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
      && text.scrollWidth <= text.clientWidth && text.offsetHeight <= parseFloat(getComputedStyle(text).lineHeight) * 3 + 1,
  };
}

type Sample = NonNullable<Awaited<ReturnType<typeof sample>>>;

function drift(samples: Sample[], axis: 'x' | 'y' | 'tailX' | 'tailY') {
  const values = samples.map(s => s[axis]);
  return Math.max(...values) - Math.min(...values);
}

export async function observeSpeech(until, lines: string[], expectedAssets: string[], spoken) {
  const start = performance.now();
  const samples: Sample[] = [];
  const host: HTMLElement = await until(() => {
    const el = document.querySelector<HTMLElement>('[data-pet-reply-bubble-host][data-pet-speech]');
    return el && !el.hidden && ['speaking', 'reading'].includes(el.dataset.petSpeech ?? '') && el;
  }, 'first spoken bubble');
  let activities = Number(freeActivity());
  const observer = new MutationObserver(records => {
    // Count entries, including modes entered and exited in one delivery.
    records.forEach((record, i) => {
      const before = record.oldValue?.split(' ').includes('pet--free-activity');
      const after = records[i + 1]?.oldValue?.split(' ').includes('pet--free-activity') ?? freeActivity();
      if (!before && after) activities++;
    });
  });
  observer.observe(stage(), { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  try {
    await until(async () => {
      if (host.hidden) return true;
      const point = await sample(host, lines, start);
      if (point) samples.push(point);
    }, 'complete speech without any click', 60000);
  } finally {
    observer.disconnect();
  }
  const timeline = lines.map((_, line) => {
    const group = samples.filter(s => s.line === line);
    // Compare all stable samples of the same picture across bubble boundaries too.
    const stable = samples.filter(s => s.settled && expectedAssets[s.line] === expectedAssets[line]);
    const last = group.find(s => s.full);
    if (!last || !group.some(s => s.settled)) throw new Error('Missing full or stable speech sample at line ' + line);
    return {
      line, first: group[0].at, full: last.at, last: group.at(-1)!.at,
      width: last.width, height: last.height, side: last.side, pose: last.pose,
      x: last.x, y: last.y, tailX: last.tailX, tailY: last.tailY,
      tailDrift: [drift(stable, 'tailX'), drift(stable, 'tailY')],
    };
  });
  return {
    viewport: [innerWidth, innerHeight, devicePixelRatio], lines: timeline,
    elapsed: Math.round(performance.now() - start), activities,
    complete: samples.filter((s, i) => samples[i - 1]?.line !== s.line).map(s => s.line).join()
      === timeline.map(s => s.line).join(),
    correctPoses: samples.every(s => s.line >= 0 && !s.flipping && s.pose === file(asset(expectedAssets[s.line]))),
    pinned: drift(samples, 'x') <= 1 && drift(samples, 'y') <= 1,
    fits: samples.every(s => s.fits),
    oneSide: samples.every(s => s.side && s.side === samples[0].side),
    grows: matchMedia('(prefers-reduced-motion: reduce)').matches
      || samples.some(s => s.line === 1 && s.width < timeline[1].width && s.height < timeline[1].height),
    saved: spoken.reply === lines.join('\n\n') && !spoken.replyTruncated,
  };
}
