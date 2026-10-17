import 'dotenv/config'
import ort from 'onnxruntime-node'
import sharp from 'sharp'
const s = await ort.InferenceSession.create('storage/models/model.onnx', { executionProviders: ['cpu'] })
console.log('inputNames:', s.inputNames, 'outputNames:', s.outputNames)
const { data } = await sharp('/tmp/tagtest.jpg').flatten({ background: '#ffffff' }).removeAlpha().resize(448, 448, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
const px = new Float32Array(448 * 448 * 3)
for (let i = 0; i < px.length; i++) px[i] = data[i]
const feeds: Record<string, ort.Tensor> = {}
feeds[s.inputNames[0]] = new ort.Tensor('float32', px, [1, 448, 448, 3])
const out = await s.run(feeds)
const t = out[s.outputNames[0]]
console.log('dims:', t.dims, 'type:', t.type, 'len:', (t.data as Float32Array).length)
const d = t.data as Float32Array
let best = 0
for (let i = 0; i < d.length; i++) if (d[i] > best) best = d[i]
console.log('max prob:', best.toFixed(4), 'первые 4:', [...d.slice(0, 4)].map((v) => v.toFixed(4)).join(', '))
