import {
	ArrowUpFromLine,
	Brain,
	Cloud,
	Eye,
	EyeOff,
	Hand,
	LoaderCircle,
	MessageCircle,
	Minus,
	MoveHorizontal,
	RotateCw,
	Sparkles,
	Waves,
	Zap,
} from "lucide";
import { escapeHtml } from "./rendering";

const ACTION_TEMPLATE_ICONS = {
	"idle-baseline": Minus,
	"soft-breath": Waves,
	"slow-blink": Eye,
	"sleepy-float": Cloud,
	"happy-sway": MoveHorizontal,
	"expression-pop": ArrowUpFromLine,
	"expression-singing-pop": Eye,
	"expression-angry-pop": Zap,
	"smug-tilt": RotateCw,
	"notice-loop": MessageCircle,
	"shy-hide": EyeOff,
	"tiny-wave": Hand,
	"thinking-tilt": Brain,
	"loading-sway": LoaderCircle,
} as const;

export function renderActionTemplateIcon(templateId: string): string {
	const nodes = ACTION_TEMPLATE_ICONS[templateId as keyof typeof ACTION_TEMPLATE_ICONS] ?? Sparkles;
	const children = nodes.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(" ")} />`).join("");
	return `<svg class="console-action-templates__item-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
}
