import { qvacConfigSchema, type QvacConfig } from '@/schemas/index'
import { ConfigValidationFailedError } from '@/errors/index'
import { formatZodError } from '@/utils/zod-error'
import { movedModelFitConfigKey } from '@/schemas/model-fit-settings'

export type { QvacConfig }

export function validateConfig(config: unknown): QvacConfig {
  const moved = movedModelFitConfigKey(config)
  if (moved !== undefined) throw new ConfigValidationFailedError(moved)

  const result = qvacConfigSchema.safeParse(config)

  if (!result.success) {
    throw new ConfigValidationFailedError(formatZodError(result.error))
  }

  return result.data
}

export function parseJsonConfig(content: string, filePath: string): unknown {
  try {
    return JSON.parse(content)
  } catch {
    throw new ConfigValidationFailedError(`Invalid JSON in config file: ${filePath}`)
  }
}
