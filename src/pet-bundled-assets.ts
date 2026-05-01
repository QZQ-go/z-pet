import petFeedbackGreetingUrl from "./assets/pet-feedback-greeting.webp";
import petFeedbackHeadPatUrl from "./assets/pet-feedback-head-pat.webp";
import petFeedbackShyUrl from "./assets/pet-feedback-shy.webp";
import petGalleryQxiaowuExpressionAngryUrl from "./assets/pet-gallery-qxiaowu-expression-angry.webp";
import petGalleryQxiaowuExpressionAngry2Url from "./assets/pet-gallery-qxiaowu-expression-angry-2.webp";
import petGalleryQxiaowuExpressionCryingUrl from "./assets/pet-gallery-qxiaowu-expression-crying.webp";
import petGalleryQxiaowuExpressionSingingUrl from "./assets/pet-gallery-qxiaowu-expression-singing.webp";
import petGalleryQxiaowuExpressionStarryEyesUrl from "./assets/pet-gallery-qxiaowu-expression-starry-eyes.webp";
import petGalleryQxiaowuFeedbackHeadPatUrl from "./assets/pet-gallery-qxiaowu-feedback-head-pat.webp";
import petGalleryQxiaowuFeedbackPhoneCallUrl from "./assets/pet-gallery-qxiaowu-feedback-phone-call.webp";
import petGalleryQxiaowuFeedbackShyUrl from "./assets/pet-gallery-qxiaowu-feedback-shy.webp";
import petGalleryQxiaowuIdleUrl from "./assets/pet-gallery-qxiaowu-idle.webp";
import petGalleryQxiaowuRestLookingUrl from "./assets/pet-gallery-qxiaowu-rest-looking.webp";
import petGalleryQxiaowuRestPhoneUrl from "./assets/pet-gallery-qxiaowu-rest-phone.webp";
import petGalleryQxiaowuRestPopsicleUrl from "./assets/pet-gallery-qxiaowu-rest-popsicle.webp";
import petGalleryQxiaowuRestTiptoeUrl from "./assets/pet-gallery-qxiaowu-rest-tiptoe.webp";
import petGalleryQxiaowuWorkingUrl from "./assets/pet-gallery-qxiaowu-working.webp";
import petIdleUrl from "./assets/pet-idle.webp";
import petRestLookingUrl from "./assets/pet-rest-looking.webp";
import petRestPhoneUrl from "./assets/pet-rest-phone.webp";
import petRestPopsicleUrl from "./assets/pet-rest-popsicle.webp";
import petRestTiptoeUrl from "./assets/pet-rest-tiptoe.webp";
import petWorkingUrl from "./assets/pet-working.webp";
import type { PetVisualSlot } from "./pet-appearance";

export interface BundledSystemGalleryItem {
	id: string;
	title: string;
	description: string;
	src: string;
}

export const DEFAULT_BUNDLED_PET_ASSET_SOURCES: Record<PetVisualSlot, string> =
	{
		idle: petIdleUrl,
		working: petWorkingUrl,
		"rest-phone": petRestPhoneUrl,
		"rest-tiptoe": petRestTiptoeUrl,
		"rest-popsicle": petRestPopsicleUrl,
		"rest-looking": petRestLookingUrl,
		"feedback-head-pat": petFeedbackHeadPatUrl,
		"feedback-shy": petFeedbackShyUrl,
		"feedback-phone-call": petFeedbackGreetingUrl,
		expression: petGalleryQxiaowuExpressionStarryEyesUrl,
		"expression-singing": petGalleryQxiaowuExpressionSingingUrl,
		"expression-crying": petGalleryQxiaowuExpressionCryingUrl,
		"expression-angry": petGalleryQxiaowuExpressionAngryUrl,
	};

export const BUNDLED_SYSTEM_GALLERY_ITEMS: BundledSystemGalleryItem[] = [
	{
		id: "bundled-qxiaowu-idle",
		title: "Q版小舞",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuIdleUrl,
	},
	{
		id: "bundled-qxiaowu-working",
		title: "Q版小舞（工作态）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuWorkingUrl,
	},
	{
		id: "bundled-qxiaowu-rest-phone",
		title: "Q版小舞（休息态-玩手机）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuRestPhoneUrl,
	},
	{
		id: "bundled-qxiaowu-rest-tiptoe",
		title: "Q版小舞（休息态-踮脚）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuRestTiptoeUrl,
	},
	{
		id: "bundled-qxiaowu-rest-popsicle",
		title: "Q版小舞（休息态-吃冰棍）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuRestPopsicleUrl,
	},
	{
		id: "bundled-qxiaowu-rest-looking",
		title: "Q版小舞（休息态-张望）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuRestLookingUrl,
	},
	{
		id: "bundled-qxiaowu-feedback-head-pat",
		title: "Q版小舞（触发态-摸头）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuFeedbackHeadPatUrl,
	},
	{
		id: "bundled-qxiaowu-feedback-shy",
		title: "Q版小舞（触发态-害羞）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuFeedbackShyUrl,
	},
	{
		id: "bundled-qxiaowu-feedback-phone-call",
		title: "Q版小舞（触发态-打电话）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuFeedbackPhoneCallUrl,
	},
	{
		id: "bundled-qxiaowu-expression-singing",
		title: "Q版小舞（表情-唱歌）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuExpressionSingingUrl,
	},
	{
		id: "bundled-qxiaowu-expression-crying",
		title: "Q版小舞（表情-大哭）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuExpressionCryingUrl,
	},
	{
		id: "bundled-qxiaowu-expression-starry-eyes",
		title: "Q版小舞（表情-星星眼）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuExpressionStarryEyesUrl,
	},
	{
		id: "bundled-qxiaowu-expression-angry",
		title: "Q版小舞（表情-生气）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuExpressionAngryUrl,
	},
	{
		id: "bundled-qxiaowu-expression-angry-2",
		title: "Q版小舞（表情-生气-2）",
		description: "导入到系统图库，暂不接入运行时。",
		src: petGalleryQxiaowuExpressionAngry2Url,
	},
];
