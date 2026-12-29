import petXiaozIdleUrl from "../assets/pet-xiaoz-idle.webp";
import petXiaozWorkingUrl from "../assets/pet-xiaoz-working.webp";
import petXiaozWorking2Url from "../assets/pet-xiaoz-working-2.webp";
import petXiaozWorking3Url from "../assets/pet-xiaoz-working-3.webp";
import petXiaozWorkingResearchUrl from "../assets/pet-xiaoz-working-research.webp";
import petXiaozWorkingResearch2Url from "../assets/pet-xiaoz-working-research-2.webp";
import petXiaozWorkingResearch3Url from "../assets/pet-xiaoz-working-research-3.webp";
import petXiaozRestPhoneUrl from "../assets/pet-xiaoz-rest-phone.webp";
import petXiaozRestPhone2Url from "../assets/pet-xiaoz-rest-phone-2.webp";
import petXiaozRestPhone3Url from "../assets/pet-xiaoz-rest-phone-3.webp";
import petXiaozRestTiptoeUrl from "../assets/pet-xiaoz-rest-tiptoe.webp";
import petXiaozRestSleepUrl from "../assets/pet-xiaoz-rest-sleep.webp";
import petXiaozRestStretchUrl from "../assets/pet-xiaoz-rest-stretch.webp";
import petXiaozRestLookingUrl from "../assets/pet-xiaoz-rest-looking.webp";
import petXiaozRestPopsicleUrl from "../assets/pet-xiaoz-rest-popsicle.webp";
import petXiaozRestPopsicle2Url from "../assets/pet-xiaoz-rest-popsicle-2.webp";
import petXiaozFeedbackHeadPatUrl from "../assets/pet-xiaoz-feedback-head-pat.webp";
import petXiaozFeedbackHeadPat2Url from "../assets/pet-xiaoz-feedback-head-pat-2.webp";
import petXiaozFeedbackShyUrl from "../assets/pet-xiaoz-feedback-shy.webp";
import petXiaozFeedbackShy2Url from "../assets/pet-xiaoz-feedback-shy-2.webp";
import petXiaozFeedbackShy3Url from "../assets/pet-xiaoz-feedback-shy-3.webp";
import petXiaozFeedbackPhoneCallUrl from "../assets/pet-xiaoz-feedback-phone-call.webp";
import petXiaozFeedbackPhoneCall2Url from "../assets/pet-xiaoz-feedback-phone-call-2.webp";
import petXiaozFeedbackPhoneCall3Url from "../assets/pet-xiaoz-feedback-phone-call-3.webp";
import petXiaozFeedbackGreetingUrl from "../assets/pet-xiaoz-feedback-greeting.webp";
import petXiaozFeedbackGreeting2Url from "../assets/pet-xiaoz-feedback-greeting-2.webp";
import petXiaozFeedbackGreeting3Url from "../assets/pet-xiaoz-feedback-greeting-3.webp";
import petXiaozFeedbackReminderUrl from "../assets/pet-xiaoz-feedback-reminder.webp";
import petXiaozFeedbackReminder2Url from "../assets/pet-xiaoz-feedback-reminder-2.webp";
import petXiaozFeedbackReminder3Url from "../assets/pet-xiaoz-feedback-reminder-3.webp";
import petXiaozFeedbackNarratingUrl from "../assets/pet-xiaoz-feedback-narrating.webp";
import petXiaozFeedbackNarrating2Url from "../assets/pet-xiaoz-feedback-narrating-2.webp";
import petXiaozFeedbackThinkingUrl from "../assets/pet-xiaoz-feedback-thinking.webp";
import petXiaozFeedbackThinking2Url from "../assets/pet-xiaoz-feedback-thinking-2.webp";
import petXiaozExpressionStarryEyesUrl from "../assets/pet-xiaoz-expression-starry-eyes.webp";
import petXiaozExpressionStarryEyes2Url from "../assets/pet-xiaoz-expression-starry-eyes-2.webp";
import petXiaozExpressionStarryEyes3Url from "../assets/pet-xiaoz-expression-starry-eyes-3.webp";
import petXiaozExpressionSingingUrl from "../assets/pet-xiaoz-expression-singing.webp";
import petXiaozExpressionSinging2Url from "../assets/pet-xiaoz-expression-singing-2.webp";
import petXiaozExpressionCryingUrl from "../assets/pet-xiaoz-expression-crying.webp";
import petXiaozExpressionCrying2Url from "../assets/pet-xiaoz-expression-crying-2.webp";
import petXiaozExpressionAngryUrl from "../assets/pet-xiaoz-expression-angry.webp";
import petXiaozExpressionAngry2Url from "../assets/pet-xiaoz-expression-angry-2.webp";
import petXiaozExpressionAngry3Url from "../assets/pet-xiaoz-expression-angry-3.webp";
import petXiaozExpressionHappyUrl from "../assets/pet-xiaoz-expression-happy.webp";
import petXiaozExpressionHappy2Url from "../assets/pet-xiaoz-expression-happy-2.webp";
import petXiaozExpressionSleepyYawnUrl from "../assets/pet-xiaoz-expression-sleepy-yawn.webp";
import petXiaozExpressionSleepyYawn2Url from "../assets/pet-xiaoz-expression-sleepy-yawn-2.webp";
import petXiaozExpressionSleepyYawn3Url from "../assets/pet-xiaoz-expression-sleepy-yawn-3.webp";
import petXiaozExpressionSmugAkimboUrl from "../assets/pet-xiaoz-expression-smug-akimbo.webp";
import petXiaozExpressionSmugAkimbo2Url from "../assets/pet-xiaoz-expression-smug-akimbo-2.webp";
import petXiaozExpressionSmugAkimbo3Url from "../assets/pet-xiaoz-expression-smug-akimbo-3.webp";
import petXiaozExpressionConfusedTiltUrl from "../assets/pet-xiaoz-expression-confused-tilt.webp";
import petXiaozExpressionConfusedTilt2Url from "../assets/pet-xiaoz-expression-confused-tilt-2.webp";
import petXiaozExpressionConfusedTilt3Url from "../assets/pet-xiaoz-expression-confused-tilt-3.webp";
import type { PetVisualSlot } from "./pet-appearance";

export interface BundledSystemGalleryItem {
	id: string;
	assetId?: `system:${string}`;
	title: string;
	description: string;
	src: string;
}

export function resolveBundledSystemGalleryItemAssetId(
	item: Pick<BundledSystemGalleryItem, "id" | "assetId">,
): `system:${string}` {
	return item.assetId ?? `system:bundled/${item.id.replace(/^bundled-/, "")}`;
}

function createBundledSystemGalleryItem(
	item: Omit<BundledSystemGalleryItem, "assetId">,
): BundledSystemGalleryItem {
	return {
		...item,
		assetId: resolveBundledSystemGalleryItemAssetId(item),
	};
}

export const DEFAULT_BUNDLED_PET_ASSET_SOURCES: Record<PetVisualSlot, string> =
	{
		"idle": petXiaozIdleUrl,
		"working": petXiaozWorkingUrl,
		"free-activity": petXiaozIdleUrl,
		"feedback-head-pat": petXiaozFeedbackHeadPatUrl,
		"feedback-shy": petXiaozFeedbackShyUrl,
		"feedback-phone-call": petXiaozFeedbackPhoneCallUrl,
		"feedback-thinking": petXiaozFeedbackThinkingUrl,
		"expression": petXiaozExpressionStarryEyesUrl,
		"expression-singing": petXiaozExpressionSingingUrl,
		"expression-crying": petXiaozExpressionCryingUrl,
		"expression-angry": petXiaozExpressionAngryUrl,
		"expression-happy": petXiaozExpressionHappyUrl,
		"expression-sleepy": petXiaozExpressionSleepyYawnUrl,
		"expression-smug": petXiaozExpressionSmugAkimboUrl,
		"expression-confused": petXiaozExpressionConfusedTiltUrl,
	};

export const BUNDLED_SYSTEM_GALLERY_ITEMS: BundledSystemGalleryItem[] = [
	{
		id: "bundled-xiaoz-idle",
		title: "小Z",
		description: "系统内置小 Z 素材。",
		src: petXiaozIdleUrl,
	},
	{
		id: "bundled-xiaoz-working",
		title: "小Z（工作态-普通）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorkingUrl,
	},
	{
		id: "bundled-xiaoz-working-2",
		title: "小Z（工作态-普通-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorking2Url,
	},
	{
		id: "bundled-xiaoz-working-3",
		title: "小Z（工作态-普通-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorking3Url,
	},
	{
		id: "bundled-xiaoz-working-research",
		title: "小Z（工作态-认真查资料）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorkingResearchUrl,
	},
	{
		id: "bundled-xiaoz-working-research-2",
		title: "小Z（工作态-认真查资料-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorkingResearch2Url,
	},
	{
		id: "bundled-xiaoz-working-research-3",
		title: "小Z（工作态-认真查资料-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozWorkingResearch3Url,
	},
	{
		id: "bundled-xiaoz-rest-phone",
		title: "小Z（休息态-玩手机）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestPhoneUrl,
	},
	{
		id: "bundled-xiaoz-rest-phone-2",
		title: "小Z（休息态-玩手机-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestPhone2Url,
	},
	{
		id: "bundled-xiaoz-rest-phone-3",
		title: "小Z（休息态-玩手机-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestPhone3Url,
	},
	{
		id: "bundled-xiaoz-rest-tiptoe",
		title: "小Z（休息态-踮脚观察）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestTiptoeUrl,
	},
	{
		id: "bundled-xiaoz-rest-sleep",
		title: "小Z（休息态-打瞌睡）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestSleepUrl,
	},
	{
		id: "bundled-xiaoz-rest-stretch",
		title: "小Z（休息态-伸懒腰）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestStretchUrl,
	},
	{
		id: "bundled-xiaoz-rest-looking",
		title: "小Z（休息态-踮脚观察-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestLookingUrl,
	},
	{
		id: "bundled-xiaoz-rest-popsicle",
		title: "小Z（休息态-吃冰棍）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestPopsicleUrl,
	},
	{
		id: "bundled-xiaoz-rest-popsicle-2",
		title: "小Z（休息态-吃冰棍-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozRestPopsicle2Url,
	},
	{
		id: "bundled-xiaoz-feedback-head-pat",
		title: "小Z（触发态-摸头）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackHeadPatUrl,
	},
	{
		id: "bundled-xiaoz-feedback-head-pat-2",
		title: "小Z（触发态-摸头-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackHeadPat2Url,
	},
	{
		id: "bundled-xiaoz-feedback-shy",
		title: "小Z（触发态-害羞）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackShyUrl,
	},
	{
		id: "bundled-xiaoz-feedback-shy-2",
		title: "小Z（触发态-害羞-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackShy2Url,
	},
	{
		id: "bundled-xiaoz-feedback-shy-3",
		title: "小Z（触发态-害羞-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackShy3Url,
	},
	{
		id: "bundled-xiaoz-feedback-phone-call",
		title: "小Z（触发态-打电话）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackPhoneCallUrl,
	},
	{
		id: "bundled-xiaoz-feedback-phone-call-2",
		title: "小Z（触发态-打电话-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackPhoneCall2Url,
	},
	{
		id: "bundled-xiaoz-feedback-phone-call-3",
		title: "小Z（触发态-打电话-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackPhoneCall3Url,
	},
	{
		id: "bundled-xiaoz-feedback-greeting",
		title: "小Z（触发态-打招呼）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackGreetingUrl,
	},
	{
		id: "bundled-xiaoz-feedback-greeting-2",
		title: "小Z（触发态-打招呼-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackGreeting2Url,
	},
	{
		id: "bundled-xiaoz-feedback-greeting-3",
		title: "小Z（触发态-打招呼-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackGreeting3Url,
	},
	{
		id: "bundled-xiaoz-feedback-reminder",
		title: "小Z（触发态-收到提醒）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackReminderUrl,
	},
	{
		id: "bundled-xiaoz-feedback-reminder-2",
		title: "小Z（触发态-收到提醒-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackReminder2Url,
	},
	{
		id: "bundled-xiaoz-feedback-reminder-3",
		title: "小Z（触发态-收到提醒-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackReminder3Url,
	},
	{
		id: "bundled-xiaoz-feedback-narrating",
		title: "小Z（反馈-讲述）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackNarratingUrl,
	},
	{
		id: "bundled-xiaoz-feedback-narrating-2",
		title: "小Z（反馈-讲述-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackNarrating2Url,
	},
	{
		id: "bundled-xiaoz-feedback-thinking",
		title: "小Z（反馈-思考）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackThinkingUrl,
	},
	{
		id: "bundled-xiaoz-feedback-thinking-2",
		title: "小Z（反馈-思考-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozFeedbackThinking2Url,
	},
	{
		id: "bundled-xiaoz-expression-starry-eyes",
		title: "小Z（表情-星星眼）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionStarryEyesUrl,
	},
	{
		id: "bundled-xiaoz-expression-starry-eyes-2",
		title: "小Z（表情-星星眼-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionStarryEyes2Url,
	},
	{
		id: "bundled-xiaoz-expression-starry-eyes-3",
		title: "小Z（表情-星星眼-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionStarryEyes3Url,
	},
	{
		id: "bundled-xiaoz-expression-singing",
		title: "小Z（表情-唱歌）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSingingUrl,
	},
	{
		id: "bundled-xiaoz-expression-singing-2",
		title: "小Z（表情-唱歌-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSinging2Url,
	},
	{
		id: "bundled-xiaoz-expression-crying",
		title: "小Z（表情-大哭）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionCryingUrl,
	},
	{
		id: "bundled-xiaoz-expression-crying-2",
		title: "小Z（表情-大哭-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionCrying2Url,
	},
	{
		id: "bundled-xiaoz-expression-angry",
		title: "小Z（表情-生气）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionAngryUrl,
	},
	{
		id: "bundled-xiaoz-expression-angry-2",
		title: "小Z（表情-生气-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionAngry2Url,
	},
	{
		id: "bundled-xiaoz-expression-angry-3",
		title: "小Z（表情-生气-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionAngry3Url,
	},
	{
		id: "bundled-xiaoz-expression-happy",
		title: "小Z（表情-开心）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionHappyUrl,
	},
	{
		id: "bundled-xiaoz-expression-happy-2",
		title: "小Z（表情-开心-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionHappy2Url,
	},
	{
		id: "bundled-xiaoz-expression-sleepy-yawn",
		title: "小Z（表情-困倦打哈欠）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSleepyYawnUrl,
	},
	{
		id: "bundled-xiaoz-expression-sleepy-yawn-2",
		title: "小Z（表情-困倦打哈欠-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSleepyYawn2Url,
	},
	{
		id: "bundled-xiaoz-expression-sleepy-yawn-3",
		title: "小Z（表情-困倦打哈欠-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSleepyYawn3Url,
	},
	{
		id: "bundled-xiaoz-expression-smug-akimbo",
		title: "小Z（表情-得意叉腰）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSmugAkimboUrl,
	},
	{
		id: "bundled-xiaoz-expression-smug-akimbo-2",
		title: "小Z（表情-得意叉腰-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSmugAkimbo2Url,
	},
	{
		id: "bundled-xiaoz-expression-smug-akimbo-3",
		title: "小Z（表情-得意叉腰-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionSmugAkimbo3Url,
	},
	{
		id: "bundled-xiaoz-expression-confused-tilt",
		title: "小Z（表情-疑惑歪头）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionConfusedTiltUrl,
	},
	{
		id: "bundled-xiaoz-expression-confused-tilt-2",
		title: "小Z（表情-疑惑歪头-2）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionConfusedTilt2Url,
	},
	{
		id: "bundled-xiaoz-expression-confused-tilt-3",
		title: "小Z（表情-疑惑歪头-3）",
		description: "系统内置小 Z 素材。",
		src: petXiaozExpressionConfusedTilt3Url,
	},
].map(createBundledSystemGalleryItem);
