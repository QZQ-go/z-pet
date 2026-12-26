import type { ViewportPoint, ViewportRect } from './pet-hit-test';

interface LinearTransform {
  a: number;
  b: number;
  c: number;
  d: number;
}

export interface PetHitTestGeometry {
  point: ViewportPoint;
  cardRect: ViewportRect;
  /** Combined CSS opacity, for callers that also account for translucent edge pixels. */
  opacity: number;
}

interface PetHitTestGeometryOptions {
  card: HTMLElement;
  image: HTMLImageElement | HTMLCanvasElement;
  point: ViewportPoint;
  alphaThreshold?: number;
}

const EPSILON = 1e-7;
const IDENTITY: LinearTransform = { a: 1, b: 0, c: 0, d: 1 };

function multiply(parent: LinearTransform, child: LinearTransform): LinearTransform {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
  };
}

function isNone(value: string | undefined): boolean {
  return !value || value === 'none';
}

function parseTransform(value: string): LinearTransform | null {
  if (isNone(value)) return IDENTITY;
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(value);
  if (!match) return null;
  const entries = match[2].split(/\s*,\s*|\s+/).map(Number);
  if (!entries.every(Number.isFinite)) return null;

  if (match[1] === 'matrix' && entries.length === 6) {
    return { a: entries[0], b: entries[1], c: entries[2], d: entries[3] };
  }
  if (match[1] !== 'matrix3d' || entries.length !== 16) return null;

  // Only accept a flat XY plane. In particular, the landed back face and
  // flip layer each have rotateY(180deg); their two planar reflections cancel.
  // A partial flip, perspective, or translateZ needs projective geometry.
  if ([2, 3, 6, 7, 8, 9, 11, 14].some((index) => Math.abs(entries[index]) > EPSILON)
    || Math.abs(entries[15] - 1) > EPSILON) return null;
  return { a: entries[0], b: entries[1], c: entries[4], d: entries[5] };
}

function parseAngle(value: string): number | null {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?$/i.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number) || (!match[2] && number !== 0)) return null;
  const factor = { deg: Math.PI / 180, rad: 1, grad: Math.PI / 200, turn: Math.PI * 2 };
  return number * (factor[(match[2]?.toLowerCase() ?? 'rad') as keyof typeof factor]);
}

function parseIndividualRotate(value: string): LinearTransform | null {
  if (isNone(value)) return IDENTITY;
  const parts = value.trim().split(/\s+/);
  let direction = 1;
  if (parts.length === 2 && parts[0] === 'z') {
    parts.shift();
  } else if (parts.length === 4) {
    const axis = parts.slice(0, 3).map(Number);
    if (!axis.every(Number.isFinite) || axis[0] !== 0 || axis[1] !== 0 || axis[2] === 0) return null;
    direction = Math.sign(axis[2]);
    parts.splice(0, 3);
  }
  if (parts.length !== 1) return null;
  const angle = parseAngle(parts[0]);
  if (angle === null) return null;
  const cosine = Math.cos(angle * direction);
  const sine = Math.sin(angle * direction);
  return { a: cosine, b: sine, c: -sine, d: cosine };
}

function parseIndividualScale(value: string): LinearTransform | null {
  if (isNone(value)) return IDENTITY;
  const parts = value.trim().split(/\s+/).map((part) => part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part));
  if (parts.length > 3 || !parts.every(Number.isFinite) || (parts.length === 3 && parts[2] !== 1)) return null;
  return { a: parts[0], b: 0, c: 0, d: parts[1] ?? parts[0] };
}

function hasUnsupportedTranslate(value: string): boolean {
  if (isNone(value)) return false;
  const parts = value.trim().split(/\s+/);
  // XY translation (including transform origins and layout offsets) is
  // recovered from the final image bounds; depth cannot be recovered that way.
  return parts.length > 3 || (parts.length === 3 && !/^[-+]?0(?:\.0+)?(?:px)?$/.test(parts[2]));
}

function cssSize(value: string, fallback: number): number {
  const parsed = /^\d*\.?\d+px$/.test(value) ? Number.parseFloat(value) : fallback;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function hasBoxInsets(style: CSSStyleDeclaration): boolean {
  return ['padding-left', 'padding-right', 'padding-top', 'padding-bottom',
    'border-left-width', 'border-right-width', 'border-top-width', 'border-bottom-width']
    .some((property) => Number.parseFloat(style.getPropertyValue(property)) > 0);
}

function expandQuad(values: number[]): [number, number, number, number] {
  return [values[0], values[1] ?? values[0], values[2] ?? values[0], values[3] ?? values[1] ?? values[0]];
}

function parseLengths(value: string, bases: number[]): number[] | null {
  const tokens = value.trim().split(/\s+/);
  if (tokens.length < 1 || tokens.length > 4) return null;
  const values = tokens.map((token, index) => {
    const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|%)?$/.exec(token);
    if (!match || (!match[2] && Number(match[1]) !== 0)) return Number.NaN;
    return Number(match[1]) * (match[2] === '%' ? bases[index] / 100 : 1);
  });
  return values.every(Number.isFinite) ? values : null;
}

/** Computed inset clips used by peek/head-pat actions, including rounded corners. */
function isInsideInsetClip(value: string, point: ViewportPoint, width: number, height: number): boolean {
  const match = /^inset\(([^()]+)\)$/.exec(value);
  if (!match) return false;
  const parts = match[1].trim().split(/\s+round\s+/);
  if (parts.length > 2) return false;
  // Expand before resolving percentages: e.g. inset(10%) uses height on the
  // top/bottom and width on the left/right, including the repeated values.
  const insetTokens = parts[0].trim().split(/\s+/);
  if (!insetTokens.length || insetTokens.length > 4) return false;
  const expanded = [insetTokens[0], insetTokens[1] ?? insetTokens[0],
    insetTokens[2] ?? insetTokens[0], insetTokens[3] ?? insetTokens[1] ?? insetTokens[0]];
  const insets = parseLengths(expanded.join(' '), [height, width, height, width]);
  if (!insets) return false;
  const [top, rightInset, bottomInset, left] = insets;
  const right = width - rightInset;
  const bottom = height - bottomInset;
  const clipWidth = right - left;
  const clipHeight = bottom - top;
  if (clipWidth <= 0 || clipHeight <= 0 || point.x < left || point.x > right || point.y < top || point.y > bottom) return false;
  if (!parts[1]) return true;

  const radiusParts = parts[1].split(/\s*\/\s*/);
  if (radiusParts.length > 2) return false;
  // Border-radius percentages refer to the reference box, before insetting.
  const horizontal = parseLengths(radiusParts[0], [width, width, width, width]);
  const vertical = parseLengths(radiusParts[1] ?? radiusParts[0], [height, height, height, height]);
  if (!horizontal || !vertical || [...horizontal, ...vertical].some((radius) => radius < 0)) return false;
  const rx = expandQuad(horizontal);
  const ry = expandQuad(vertical);
  const factor = Math.min(1, clipWidth / (rx[0] + rx[1]), clipWidth / (rx[3] + rx[2]),
    clipHeight / (ry[0] + ry[3]), clipHeight / (ry[1] + ry[2]));
  for (let corner = 0; corner < 4; corner += 1) {
    const radiusX = rx[corner] * factor;
    const radiusY = ry[corner] * factor;
    if (radiusX === 0 || radiusY === 0) continue;
    const fromLeft = corner === 0 || corner === 3;
    const fromTop = corner < 2;
    const centerX = fromLeft ? left + radiusX : right - radiusX;
    const centerY = fromTop ? top + radiusY : bottom - radiusY;
    if ((fromLeft ? point.x < centerX : point.x > centerX)
      && (fromTop ? point.y < centerY : point.y > centerY)
      && ((point.x - centerX) / radiusX) ** 2 + ((point.y - centerY) / radiusY) ** 2 > 1) return false;
  }
  return true;
}

function mapPointToBox(element: HTMLElement, style: CSSStyleDeclaration, transform: LinearTransform, point: ViewportPoint) {
  if (hasBoxInsets(style)) return null;
  const width = cssSize(style.width, element.offsetWidth);
  const height = cssSize(style.height, element.offsetHeight);
  const rect = element.getBoundingClientRect();
  if (width <= 0 || height <= 0 || ![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)) return null;
  const { a, b, c, d } = transform;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < EPSILON) return null;
  const expectedWidth = Math.abs(a) * width + Math.abs(c) * height;
  const expectedHeight = Math.abs(b) * width + Math.abs(d) * height;
  const tolerance = Math.max(1, Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(d));
  if (rect.width <= 0 || rect.height <= 0 || Math.abs(rect.width - expectedWidth) > tolerance
    || Math.abs(rect.height - expectedHeight) > tolerance) return null;
  const translateX = rect.left - Math.min(0, a * width, c * height, a * width + c * height);
  const translateY = rect.top - Math.min(0, b * width, d * height, b * width + d * height);
  const x = point.x - translateX;
  const y = point.y - translateY;
  const localPoint = { x: (d * x - c * y) / determinant, y: (a * y - b * x) / determinant };
  if (!Number.isFinite(localPoint.x) || !Number.isFinite(localPoint.y)) return null;
  return { point: localPoint, width, height };
}

/**
 * Map a viewport point into the current image's untransformed CSS content box.
 * This is the same centered `object-fit: contain` box used by the alpha mapper.
 * Unknown geometry returns null so the transparent desktop window stays porous.
 */
export function resolvePetHitTestGeometry({
  card,
  image,
  point,
  alphaThreshold = 128,
}: PetHitTestGeometryOptions): PetHitTestGeometry | null {
  if (!card.contains(image) || card.classList.contains('pet-card--flipping')
    || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const view = image.ownerDocument.defaultView;
  if (!view) return null;

  const ancestors: { element: HTMLElement; style: CSSStyleDeclaration; transform: LinearTransform }[] = [];
  let opacity = 1;
  let imageStyle: CSSStyleDeclaration | null = null;
  for (let element: HTMLElement | null = image; element; element = element.parentElement) {
    const style = view.getComputedStyle(element);
    if (element === image) imageStyle = style;
    const elementOpacity = style.opacity === '' ? 1 : Number(style.opacity);
    if (element.hidden || element.dataset.petFaceVisibility === 'hidden'
      || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse'
      || !Number.isFinite(elementOpacity) || elementOpacity <= 0
      || !isNone(style.perspective)
      || !isNone(style.getPropertyValue('mask-image')) || !isNone(style.getPropertyValue('-webkit-mask-image'))
      || (style.clip && style.clip !== 'auto' && style.clip !== 'none')
      || !isNone(style.getPropertyValue('offset-path'))) return null;
    opacity *= elementOpacity;

    const matrix = parseTransform(style.transform);
    const rotate = parseIndividualRotate(style.getPropertyValue('rotate'));
    const scale = parseIndividualScale(style.getPropertyValue('scale'));
    if (!matrix || !rotate || !scale || hasUnsupportedTranslate(style.getPropertyValue('translate'))) return null;
    // CSS applies individual translate, rotate, scale before transform.
    ancestors.push({ element, style, transform: multiply(rotate, multiply(scale, matrix)) });
  }

  if (!imageStyle || opacity * 255 < alphaThreshold || hasBoxInsets(imageStyle)
    || (imageStyle.objectFit && imageStyle.objectFit !== 'contain')
    || (imageStyle.objectPosition && imageStyle.objectPosition !== '50% 50%' && imageStyle.objectPosition !== 'center' && imageStyle.objectPosition !== 'center center')) return null;

  let transform = IDENTITY;
  // Each clip belongs to its own box, not the potentially translated/scaled
  // image underneath it. Compose from the root so both use the right inverse.
  for (const ancestor of ancestors.reverse()) {
    transform = multiply(transform, ancestor.transform);
    if (!isNone(ancestor.style.clipPath)) {
      const box = mapPointToBox(ancestor.element, ancestor.style, transform, point);
      if (!box || !isInsideInsetClip(ancestor.style.clipPath, box.point, box.width, box.height)) return null;
    }
  }
  const box = mapPointToBox(image, imageStyle, transform, point);
  if (!box) return null;
  const { point: localPoint, width, height } = box;
  if (localPoint.x < 0 || localPoint.x > width || localPoint.y < 0 || localPoint.y > height) return null;

  return {
    point: localPoint,
    cardRect: { left: 0, top: 0, right: width, bottom: height, width, height },
    opacity,
  };
}
