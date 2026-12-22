import test from 'brittle'

import {
  combineFits,
  HOST_POOL,
  judgeModel,
  type FitJudging,
  type ModelAnswer
} from '@/model-fit/sum'
import type { AddonFitDevice } from '@/model-fit/run/engine'
import { DEFAULT_MODEL_FIT_SETTINGS, type ModelFitSettings } from '@/schemas/model-fit-settings'

const GIB = 1024 ** 3

function judging(settings: Partial<ModelFitSettings> = {}, appLimited = false): FitJudging {
  return { settings: { ...DEFAULT_MODEL_FIT_SETTINGS, ...settings }, appLimited }
}

const DEFAULTS = judging()

function host(usedGiB: number, freeGiB?: number, totalGiB?: number): AddonFitDevice {
  return {
    id: 'CPU',
    name: 'CPU',
    unified: true,
    usedBytes: usedGiB * GIB,
    ...(freeGiB !== undefined && { freeBytes: freeGiB * GIB }),
    ...(totalGiB !== undefined && { totalBytes: totalGiB * GIB })
  }
}

function gpu(
  id: string,
  usedGiB: number,
  freeGiB?: number,
  unified = false,
  totalGiB?: number
): AddonFitDevice {
  return {
    id,
    name: id,
    unified,
    usedBytes: usedGiB * GIB,
    ...(freeGiB !== undefined && { freeBytes: freeGiB * GIB }),
    ...(totalGiB !== undefined && { totalBytes: totalGiB * GIB })
  }
}

function fits(...devices: AddonFitDevice[]): ModelAnswer {
  return { status: 'fits', devices }
}

const UNKNOWN: ModelAnswer = { status: 'unknown', devices: [] }

test('a Metal and a CPU row that each fit are over the share of the pool they share', (t) => {
  const { status, over } = judgeModel([gpu('MTL0', 16.5, 17.7, true), host(2.7, 19)], DEFAULTS)
  t.is(status, 'does-not-fit', '19.2 GiB is over 90% of 17.7')
  t.is(over[0]?.id, HOST_POOL)
  t.is(over[0]?.usedBytes, 19.2 * GIB)
})

test('the host pool is judged even with one row', (t) => {
  t.is(judgeModel([host(30, 32)], DEFAULTS).status, 'does-not-fit', '30 GiB is over 90% of 32')
  t.is(judgeModel([host(28, 32)], DEFAULTS).status, 'fits')
})

test('a GPU with its own memory is judged by the same share', (t) => {
  const { status, pools } = judgeModel([gpu('0000:01:00.0', 38, 41), host(1, 64)], DEFAULTS)
  t.is(status, 'does-not-fit', '38 GiB is over 90% of 41')
  t.is(pools.find((pool) => pool.id === '0000:01:00.0')?.limitBytes, Math.floor(41 * GIB * 0.9))
})

test('no rows is unknown', (t) => {
  t.is(judgeModel([], DEFAULTS).status, 'unknown')
})

test('a pool with no figure is unknown', (t) => {
  t.is(judgeModel([host(1)], DEFAULTS).status, 'unknown')
})

test('a figure of 0 counts as missing', (t) => {
  const { status, pools } = judgeModel([host(1, 0, 0)], DEFAULTS)
  t.is(status, 'unknown')
  t.is(pools[0]?.freeBytes, undefined)
  t.is(pools[0]?.totalBytes, undefined)
  t.is(pools[0]?.limitBytes, undefined)
})

test('a figure of 0 beside a real one leaves the real one', (t) => {
  const { pools } = judgeModel([gpu('MTL0', 1, 0, true), host(1, 16)], DEFAULTS)
  t.is(pools[0]?.freeBytes, 16 * GIB)
})

test('a pool over its share is short even when another pool has no figure', (t) => {
  t.is(judgeModel([gpu('0000:01:00.0', 1), host(30, 32)], DEFAULTS).status, 'does-not-fit')
})

test('use-total-memory sets the share from the total figure', (t) => {
  const rows = [host(20, 16, 32)]
  const free = judgeModel(rows, DEFAULTS)
  const total = judgeModel(rows, judging({ strategy: 'use-total-memory' }))
  t.is(free.status, 'does-not-fit', '20 GiB is over 90% of 16 free')
  t.is(total.status, 'fits', '20 GiB is within 90% of 32 total')
  t.is(total.pools[0]?.limitBytes, Math.floor(32 * GIB * 0.9))
})

test('an app-limited device sets the share from the free figure under both strategies', (t) => {
  const result = judgeModel([host(20, 16, 32)], judging({ strategy: 'use-total-memory' }, true))
  t.is(result.status, 'does-not-fit')
  t.is(result.pools[0]?.limitBytes, Math.floor(16 * GIB * 0.9))
})

test('memoryPercent sets the share, and 100 allows exactly the figure', (t) => {
  t.is(judgeModel([host(16, 16)], judging({ memoryPercent: 100 })).status, 'fits')
  t.is(judgeModel([host(16.5, 16)], judging({ memoryPercent: 100 })).status, 'does-not-fit')
  t.is(judgeModel([host(1, 16)], judging({ memoryPercent: 1 })).status, 'does-not-fit')
  t.is(judgeModel([host(8, 16)], judging({ memoryPercent: 50 })).pools[0]?.limitBytes, 8 * GIB)
})

test("one model's set answer follows its rows, whatever the model's status says", (t) => {
  t.is(combineFits([fits(host(1, 32))], DEFAULTS).verdict, 'fits')
  t.is(combineFits([{ status: 'does-not-fit', devices: [host(1, 32)] }], DEFAULTS).verdict, 'fits')
  t.is(combineFits([UNKNOWN], DEFAULTS).verdict, 'unknown')
})

test('a set within every share fits', (t) => {
  const result = combineFits(
    [fits(gpu('0000:01:00.0', 4, 16), host(1, 32)), fits(gpu('0000:01:00.0', 4, 16), host(1, 32))],
    DEFAULTS
  )
  t.is(result.verdict, 'fits')
})

test('a set sums what each model needs on a GPU with its own memory', (t) => {
  const alone = fits(gpu('0000:01:00.0', 8, 16), host(1, 32))
  const result = combineFits([alone, alone], DEFAULTS)
  t.is(result.verdict, 'does-not-fit', '16 GiB is over 90% of 16')
  t.is(
    result.pools.find((pool) => pool.id === '0000:01:00.0')?.limitBytes,
    Math.floor(16 * GIB * 0.9)
  )
})

test('a unified GPU and the host CPU share the host pool', (t) => {
  const result = combineFits([fits(gpu('MTL0', 10, 19, true)), fits(host(10, 21))], DEFAULTS)
  const pool = result.pools.find((entry) => entry.id === HOST_POOL)
  t.is(result.pools.length, 1, 'one pool')
  t.is(pool?.usedBytes, 20 * GIB)
  t.is(pool?.freeBytes, 19 * GIB, 'the lowest free figure')
  t.is(result.verdict, 'does-not-fit')
})

test('a pool carries the lowest figures, its share and whether it is the host', (t) => {
  const result = combineFits(
    [
      fits(gpu('0000:01:00.0', 4, 16, false, 24), host(1, 32, 64)),
      fits(gpu('0000:01:00.0', 4, 15, false, 23))
    ],
    judging({ strategy: 'use-total-memory', memoryPercent: 50 })
  )
  t.alike(result.pools, [
    {
      id: '0000:01:00.0',
      unified: false,
      usedBytes: 8 * GIB,
      freeBytes: 15 * GIB,
      totalBytes: 23 * GIB,
      limitBytes: Math.floor(11.5 * GIB)
    },
    {
      id: HOST_POOL,
      unified: true,
      usedBytes: 1 * GIB,
      freeBytes: 32 * GIB,
      totalBytes: 64 * GIB,
      limitBytes: 32 * GIB
    }
  ])
})

test('a set with a pool that has no figure is unknown', (t) => {
  t.is(combineFits([fits(gpu('0000:01:00.0', 1)), fits(host(1, 32))], DEFAULTS).verdict, 'unknown')
})

test('an unknown model makes the set unknown', (t) => {
  t.is(combineFits([fits(host(1, 32)), UNKNOWN], DEFAULTS).verdict, 'unknown')
})

test('a model that is short alone makes the set short', (t) => {
  t.is(combineFits([fits(host(1, 32)), fits(host(30, 32))], DEFAULTS).verdict, 'does-not-fit')
})

test('a pool over its share stands even beside an unknown model', (t) => {
  const result = combineFits([fits(gpu('0000:01:00.0', 15, 16), host(1, 32)), UNKNOWN], DEFAULTS)
  t.is(result.verdict, 'does-not-fit', 'the unknown model only adds to the sum')
})
