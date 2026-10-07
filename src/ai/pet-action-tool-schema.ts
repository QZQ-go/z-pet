import type {
  AiPetEmotion,
  AiPetEmotionIntensity,
  PetActionInterruptPolicy,
} from "./ai-chat-events"
import type { AiTextStreamPetActionSuggestion } from "./ai-gateway"
import { PET_ACTION_CAPABILITY_TOKENS } from "../state/pet-action-capability-registry"

export const SUGGEST_PET_ACTION_TOOL_NAME = "suggest_pet_action"

export const PET_ACTION_TOOL_ACTION_TOKENS = PET_ACTION_CAPABILITY_TOKENS

const PET_ACTION_TOOL_EMOTIONS = ["happy", "sad", "shy", "confused", "sleepy", "neutral"] as const
const PET_ACTION_TOOL_INTENSITIES = ["low", "medium", "high"] as const
const PET_ACTION_TOOL_INTERRUPT_POLICIES = ["never", "if-idle", "if-lower-priority"] as const

const PET_ACTION_TOOL_EMOTION_SET: ReadonlySet<string> = new Set(PET_ACTION_TOOL_EMOTIONS)
const PET_ACTION_TOOL_INTENSITY_SET: ReadonlySet<string> = new Set(PET_ACTION_TOOL_INTENSITIES)
const PET_ACTION_TOOL_INTERRUPT_POLICY_SET: ReadonlySet<string> = new Set(PET_ACTION_TOOL_INTERRUPT_POLICIES)

export type SuggestPetActionToolInput = {
  actionToken: string
  emotion?: AiPetEmotion
  intensity?: AiPetEmotionIntensity
  durationHintMs?: number
  interruptPolicy?: PetActionInterruptPolicy
  fallbackEmotion?: AiPetEmotion
  confidence?: number
}

export function createSuggestPetActionToolJsonSchema(): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["actionToken"],
    properties: {
      actionToken: {
        type: "string",
        enum: PET_ACTION_TOOL_ACTION_TOKENS,
        description: "Controlled semantic pet action token for a safe, visible desktop pet expression or action group.",
      },
      emotion: {
        type: "string",
        enum: PET_ACTION_TOOL_EMOTIONS,
      },
      intensity: {
        type: "string",
        enum: PET_ACTION_TOOL_INTENSITIES,
      },
      durationHintMs: {
        type: "integer",
        minimum: 1,
        maximum: 30000,
      },
      interruptPolicy: {
        type: "string",
        enum: PET_ACTION_TOOL_INTERRUPT_POLICIES,
      },
      fallbackEmotion: {
        type: "string",
        enum: PET_ACTION_TOOL_EMOTIONS,
      },
      confidence: {
        type: "number",
        minimum: 0,
        maximum: 1,
      },
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isPetEmotion(value: unknown): value is AiPetEmotion {
  return typeof value === "string" && PET_ACTION_TOOL_EMOTION_SET.has(value)
}

function isPetIntensity(value: unknown): value is AiPetEmotionIntensity {
  return typeof value === "string" && PET_ACTION_TOOL_INTENSITY_SET.has(value)
}

function isPetInterruptPolicy(value: unknown): value is PetActionInterruptPolicy {
  return typeof value === "string" && PET_ACTION_TOOL_INTERRUPT_POLICY_SET.has(value)
}

export function parseSuggestPetActionToolInput(value: unknown): AiTextStreamPetActionSuggestion | undefined {
  if (!isRecord(value)) {
    return undefined
  }

  const suggestion: AiTextStreamPetActionSuggestion = {}

  if (typeof value.actionToken === "string") {
    suggestion.actionToken = value.actionToken
  }

  if (isPetEmotion(value.emotion)) {
    suggestion.emotion = value.emotion
  }

  if (isPetIntensity(value.intensity)) {
    suggestion.intensity = value.intensity
  }

  if (typeof value.durationHintMs === "number" && Number.isFinite(value.durationHintMs)) {
    suggestion.durationHintMs = value.durationHintMs
  }

  if (isPetInterruptPolicy(value.interruptPolicy)) {
    suggestion.interruptPolicy = value.interruptPolicy
  }

  if (isPetEmotion(value.fallbackEmotion)) {
    suggestion.fallbackEmotion = value.fallbackEmotion
  }

  if (typeof value.confidence === "number" && Number.isFinite(value.confidence) && value.confidence >= 0 && value.confidence <= 1) {
    suggestion.confidence = value.confidence
  }

  return Object.keys(suggestion).length > 0 ? suggestion : undefined
}
