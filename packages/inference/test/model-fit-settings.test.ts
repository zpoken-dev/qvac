import test from 'brittle'

import {
  DEFAULT_MODEL_FIT_POLICY,
  DEFAULT_MODEL_FIT_SETTINGS,
  loadModelFitSchema,
  modelFitConfigSchema,
  modelFitPolicySchema,
  movedModelFitConfigKey,
  refusesLoad,
  resolveModelFitPolicy,
  resolveModelFitSettings,
  runsProbe
} from '@/schemas/model-fit-settings'
import { assessModelFitInputSchema } from '@/schemas/assess-model-fit'
import { loadModelOptionsToRequestSchema, loadModelSrcRequestSchema } from '@/schemas/load-model'
import { validateConfig } from '@/config/config-utils'
import { ConfigValidationFailedError } from '@/errors/index'
import { ModelType } from '@/schemas'

test('modelFit.policy: the schema takes the three policies and nothing else', (t) => {
  for (const policy of ['log', 'refuse', 'off']) {
    t.is(modelFitPolicySchema.safeParse(policy).success, true, policy)
  }

  t.is(modelFitPolicySchema.safeParse('none').success, false)
  t.is(modelFitPolicySchema.safeParse(true).success, false)
})

test('modelFit: each setting takes its values and nothing else', (t) => {
  const accepts = (value: object) => modelFitConfigSchema.safeParse(value).success

  t.ok(accepts({ strategy: 'use-free-memory' }))
  t.ok(accepts({ strategy: 'use-total-memory' }))
  t.absent(accepts({ strategy: 'use-all-memory' }))
  t.ok(accepts({ memoryPercent: 1 }))
  t.ok(accepts({ memoryPercent: 100 }))
  t.absent(accepts({ memoryPercent: 0 }))
  t.absent(accepts({ memoryPercent: 101 }))
  t.absent(accepts({ memoryPercent: 90.5 }))
  t.ok(accepts({ stubBudgetMs: 1000 }))
  t.absent(accepts({ stubBudgetMs: 0 }))
  t.absent(accepts({ usableShare: 0.9 }), 'an unknown key')
  t.absent(accepts({ engineVerdict: 'respect' }), 'the engine answer is not a setting')
})

test('modelFit: a load takes every setting but stubBudgetMs', (t) => {
  t.ok(loadModelFitSchema.safeParse({ policy: 'refuse', memoryPercent: 80 }).success)
  t.absent(loadModelFitSchema.safeParse({ stubBudgetMs: 1000 }).success)
})

test('modelFit: a call overrides the config, which overrides the default', (t) => {
  t.alike(DEFAULT_MODEL_FIT_SETTINGS, { strategy: 'use-free-memory', memoryPercent: 90 })
  t.alike(resolveModelFitSettings(undefined, undefined), DEFAULT_MODEL_FIT_SETTINGS)
  t.alike(
    resolveModelFitSettings(
      { memoryPercent: 50 },
      { strategy: 'use-total-memory', memoryPercent: 70 }
    ),
    { strategy: 'use-total-memory', memoryPercent: 50 }
  )

  t.is(DEFAULT_MODEL_FIT_POLICY, 'log')
  t.is(resolveModelFitPolicy(undefined, undefined), 'log')
  t.is(resolveModelFitPolicy(undefined, 'refuse'), 'refuse')
  t.is(resolveModelFitPolicy('off', 'refuse'), 'off')
})

test('modelFit.policy: only off skips the probe', (t) => {
  t.is(runsProbe('log'), true)
  t.is(runsProbe('refuse'), true)
  t.is(runsProbe('off'), false)
})

test('modelFit.policy: only a measured refusal under refuse blocks the load', (t) => {
  t.is(refusesLoad('refuse', 'does-not-fit'), true)
  t.is(refusesLoad('refuse', 'unknown'), false)
  t.is(refusesLoad('refuse', 'fits'), false)
  t.is(refusesLoad('refuse', undefined), false)
  t.is(refusesLoad('log', 'does-not-fit'), false)
  t.is(refusesLoad('off', 'does-not-fit'), false)
})

test('modelFit: a config naming a moved key fails with the key to use', (t) => {
  t.is(movedModelFitConfigKey({ modelFit: { policy: 'log' } }), undefined)
  t.is(
    movedModelFitConfigKey({ modelFitPolicy: 'log' }),
    '"modelFitPolicy" is now "modelFit.policy"'
  )
  t.exception(
    () => validateConfig({ fitStubBudgetMs: 1000 }),
    /"fitStubBudgetMs" is now "modelFit.stubBudgetMs"/
  )
  try {
    validateConfig({ modelFitPolicy: 'refuse' })
  } catch (error) {
    t.ok(error instanceof ConfigValidationFailedError)
  }
  t.alike(validateConfig({ modelFit: { memoryPercent: 80 } }).modelFit, { memoryPercent: 80 })
})

test('assessModelFit input: takes the check settings beside the models', (t) => {
  const models = [{ modelSrc: 'model.gguf', modelType: ModelType.llamacppCompletion }]
  t.ok(
    assessModelFitInputSchema.safeParse({
      models,
      strategy: 'use-total-memory',
      memoryPercent: 75
    }).success
  )
  t.absent(assessModelFitInputSchema.safeParse({ models, memoryPercent: 0 }).success)
  t.absent(assessModelFitInputSchema.safeParse({ models, policy: 'refuse' }).success)
})

test('loadModelSrcRequestSchema: carries modelFit and rejects an unknown value', (t) => {
  const request = {
    type: 'loadModel',
    modelType: ModelType.llamacppCompletion,
    modelSrc: 'model.gguf',
    modelConfig: {},
    modelFit: { policy: 'refuse', memoryPercent: 80 }
  }

  const result = loadModelSrcRequestSchema.safeParse(request)
  t.is(result.success, true)
  if (result.success) t.alike(result.data.modelFit, { policy: 'refuse', memoryPercent: 80 })

  t.absent(
    loadModelSrcRequestSchema.safeParse({ ...request, modelFit: { policy: 'none' } }).success
  )
  t.absent(loadModelSrcRequestSchema.safeParse({ ...request, modelFitPolicy: 'refuse' }).success)
})

test('loadModelOptionsToRequestSchema: carries modelFit from options into the request', (t) => {
  const request = loadModelOptionsToRequestSchema.parse({
    modelType: ModelType.llamacppCompletion,
    modelSrc: 'model.gguf',
    modelFit: { policy: 'off' }
  })

  t.alike(request.modelFit, { policy: 'off' })
})

test('loadModelOptionsToRequestSchema: an unset modelFit stays absent from the request', (t) => {
  const request = loadModelOptionsToRequestSchema.parse({
    modelType: ModelType.llamacppCompletion,
    modelSrc: 'model.gguf'
  })

  t.absent(request.modelFit)
})
