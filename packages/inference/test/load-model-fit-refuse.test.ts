import test from 'brittle'
import env from 'bare-env'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import { z } from 'zod'

import { ModelFitRefusedError } from '@/errors/index'
import { handleLoadModel } from '@/handlers/load-model/handler'
import { registerPlugin, unregisterPlugin } from '@/plugins/registry'
import { ERROR_CODES, ModelType } from '@/schemas/index'
import type { QvacPlugin } from '@/schemas/plugin'

env['HOME'] = path.join(os.tmpdir(), `qvac-load-model-fit-refuse-${os.pid()}`)

const GIB = 1024 ** 3

test('loadModel: a load the fit check refuses rejects with MODEL_FIT_REFUSED and never reaches the addon', async (t) => {
  let created = 0
  const plugin = {
    modelType: ModelType.llamacppCompletion,
    displayName: 'Refused fit',
    addonPackage: '@qvac/llm-llamacpp',
    loadConfigSchema: z.looseObject({}),
    createModel: () => {
      created += 1
      return { model: { load: async () => {}, unload: async () => {} } }
    },
    fitRequest: (load: { modelPath: string }) => ({ request: { modelPath: load.modelPath } }),
    assessFit: async () => ({
      status: 'fits',
      devices: [{ id: 'CPU', name: 'CPU', unified: true, usedBytes: 2 * GIB, freeBytes: 16 * GIB }],
      stats: {}
    }),
    handlers: {}
  } as unknown as QvacPlugin
  registerPlugin(plugin)
  t.teardown(() => unregisterPlugin(plugin.modelType))

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qvac-load-model-fit-refuse-'))
  const modelPath = path.join(dir, 'model.gguf')
  fs.writeFileSync(modelPath, '')

  let thrown: unknown
  try {
    await handleLoadModel({
      type: 'loadModel',
      modelSrc: modelPath,
      modelType: ModelType.llamacppCompletion,
      modelConfig: {},
      modelFit: { policy: 'refuse', memoryPercent: 1 }
    } as never)
  } catch (error) {
    thrown = error
  }

  t.ok(thrown instanceof ModelFitRefusedError, 'the refusal keeps its type')
  t.is((thrown as ModelFitRefusedError).code, ERROR_CODES.MODEL_FIT_REFUSED)
  t.ok(
    (thrown as Error).message.includes('host needs 2048 MiB'),
    'it names the memory that is short'
  )
  t.is(created, 0, 'the addon never loads')
})
