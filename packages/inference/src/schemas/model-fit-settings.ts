import { z } from 'zod'
import type { ModelFitVerdict } from '@/schemas/assess-model-fit'

export const modelFitPolicySchema = z.enum(['log', 'refuse', 'off']).meta({
  title: 'ModelFitPolicy',
  description:
    'What happens to a load that does not fit: `log` loads it anyway and logs the answer, `refuse` stops it, `off` skips the check.'
})

export const modelFitStrategySchema = z.enum(['use-free-memory', 'use-total-memory']).meta({
  title: 'ModelFitStrategy',
  description:
    'The memory models are measured against: what is free right now, or all the memory the device has.'
})

export const modelFitMemoryPercentSchema = z
  .number()
  .int()
  .min(1)
  .max(100)
  .describe('The share of the memory `strategy` picks that models may use, as a whole percent.')

const modelFitCheckFields = {
  strategy: modelFitStrategySchema.optional(),
  memoryPercent: modelFitMemoryPercentSchema.optional()
}

export const modelFitCheckInputSchema = z.strictObject(modelFitCheckFields)

export const loadModelFitSchema = z
  .strictObject({ policy: modelFitPolicySchema.optional(), ...modelFitCheckFields })
  .meta({
    title: 'LoadModelFit',
    description:
      "The fit check before this load: what a load that does not fit does, and how fit is judged. Each key set here replaces the config's `modelFit` value for this call."
  })

export const modelFitConfigSchema = z
  .strictObject({
    policy: modelFitPolicySchema.optional(),
    ...modelFitCheckFields,
    stubBudgetMs: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "How long `assessModelFit` waits for a model's registry description, in milliseconds. Past it, that model's answer is `unknown`."
      )
  })
  .meta({ title: 'ModelFitConfig' })

export const modelFitSettingsSchema = z
  .strictObject({
    strategy: modelFitStrategySchema,
    memoryPercent: modelFitMemoryPercentSchema
  })
  .meta({ title: 'ModelFitSettings' })

export type ModelFitPolicy = z.infer<typeof modelFitPolicySchema>
export type ModelFitStrategy = z.infer<typeof modelFitStrategySchema>
export type ModelFitCheckInput = z.infer<typeof modelFitCheckInputSchema>
export type LoadModelFit = z.infer<typeof loadModelFitSchema>
export type ModelFitConfig = z.infer<typeof modelFitConfigSchema>
export type ModelFitSettings = z.infer<typeof modelFitSettingsSchema>

export const DEFAULT_MODEL_FIT_POLICY: ModelFitPolicy = 'log'

export const DEFAULT_MODEL_FIT_SETTINGS: ModelFitSettings = {
  strategy: 'use-free-memory',
  memoryPercent: 90
}

export const DEFAULT_FIT_STUB_BUDGET_MS = 40_000

export function resolveModelFitSettings(
  perCall: ModelFitCheckInput | undefined,
  configured: ModelFitCheckInput | undefined
): ModelFitSettings {
  return {
    strategy: perCall?.strategy ?? configured?.strategy ?? DEFAULT_MODEL_FIT_SETTINGS.strategy,
    memoryPercent:
      perCall?.memoryPercent ??
      configured?.memoryPercent ??
      DEFAULT_MODEL_FIT_SETTINGS.memoryPercent
  }
}

export function resolveModelFitPolicy(
  perCall: ModelFitPolicy | undefined,
  configured: ModelFitPolicy | undefined
): ModelFitPolicy {
  return perCall ?? configured ?? DEFAULT_MODEL_FIT_POLICY
}

export function runsProbe(policy: ModelFitPolicy): boolean {
  return policy !== 'off'
}

export function refusesLoad(policy: ModelFitPolicy, verdict: ModelFitVerdict | undefined): boolean {
  return policy === 'refuse' && verdict === 'does-not-fit'
}

const MOVED_CONFIG_KEYS: Record<string, string> = {
  modelFitPolicy: 'modelFit.policy',
  fitStubBudgetMs: 'modelFit.stubBudgetMs'
}

export function movedModelFitConfigKey(config: unknown): string | undefined {
  if (typeof config !== 'object' || config === null) return undefined
  const key = Object.keys(MOVED_CONFIG_KEYS).find((name) => name in config)
  return key === undefined ? undefined : `"${key}" is now "${MOVED_CONFIG_KEYS[key]}"`
}
