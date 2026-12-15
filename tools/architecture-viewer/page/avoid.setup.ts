import { AvoidLib } from 'libavoid-js'

const { window } = globalThis
Reflect.deleteProperty(globalThis, 'window')
try {
  await AvoidLib.load()
} finally {
  Object.assign(globalThis, { window })
}
