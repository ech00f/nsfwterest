// wd-swinv2-tagger-v3: нейротегирование и sfw/nsfw-разметка загрузок.
// модель: SmilingWolf/wd-swinv2-tagger-v3 (onnx), вход 448x448 NHWC 0-255.
import ort from 'onnxruntime-node'
import sharp from 'sharp'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { slugify } from './slug'

const MODEL_PATH = process.env.TAGGER_MODEL ?? path.resolve(process.cwd(), 'storage/models/model.onnx')
const TAGS_PATH = process.env.TAGGER_CSV ?? path.resolve(process.cwd(), 'storage/models/selected_tags.csv')
const INPUT_SIZE = 448
const GENERAL_THRESHOLD = 0.35
const CHARACTER_THRESHOLD = 0.85

export interface TaggerResult {
  tags: { slug: string; label: string }[]
  rating: 'general' | 'sensitive' | 'questionable' | 'explicit' | 'unknown'
  sensitive: boolean
  scores: Record<string, number>
}

type TagRow = { name: string; category: number }

let session: ort.InferenceSession | null = null
let tagRows: TagRow[] | null = null

function loadCsv(): TagRow[] {
  if (tagRows) return tagRows
  const raw = readFileSync(TAGS_PATH, 'utf-8')
  const lines = raw.split('\n').slice(1) // без заголовка
  tagRows = lines
    .filter((l) => l.trim())
    .map((l) => {
      const [, name, cat] = l.trim().split(',')
      return { name, category: Number(cat) }
    })
  return tagRows
}

async function getSession(): Promise<ort.InferenceSession> {
  if (session) return session
  if (!existsSync(MODEL_PATH)) throw new Error('tagger model not found: ' + MODEL_PATH)
  session = await ort.InferenceSession.create(MODEL_PATH, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
  })
  return session
}

// препроцессинг как в референсном пайплайне wd: alpha на белый, resize 448 без
// сохранения пропорций, float32 без нормализации (модель обучена на 0-255)
async function preprocess(buffer: Buffer): Promise<ort.Tensor> {
  const { data } = await sharp(buffer, { animated: false })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .resize(INPUT_SIZE, INPUT_SIZE, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const pixels = new Float32Array(INPUT_SIZE * INPUT_SIZE * 3)
  for (let i = 0; i < pixels.length; i++) pixels[i] = data[i]
  return new ort.Tensor('float32', pixels, [1, INPUT_SIZE, INPUT_SIZE, 3])
}

export async function tagImage(buffer: Buffer): Promise<TaggerResult> {
  const [s, rows] = await Promise.all([getSession(), Promise.resolve(loadCsv())])
  const input = await preprocess(buffer)
  const feeds: Record<string, ort.Tensor> = {}
  feeds[s.inputNames[0]] = input
  const out = await s.run(feeds)
  const probs = out[s.outputNames[0]].data as Float32Array

  // порядок rows соответствует порядку выходов модели: rating (9) -> character (4) -> general (0)
  // индексы в общем массиве
  const ratingIdx = rows.map((r, i) => ({ r, i })).filter((x) => x.r.category === 9)
  const charIdx = rows.map((r, i) => ({ r, i })).filter((x) => x.r.category === 4)
  const genIdx = rows.map((r, i) => ({ r, i })).filter((x) => x.r.category === 0)
  // rating: argmax среди четырёх
  let bestRating = 'unknown' as TaggerResult['rating']
  let bestScore = -1
  const scores: Record<string, number> = {}
  for (const { r, i } of ratingIdx) {
    scores[r.name] = probs[i]
    if (probs[i] > bestScore) {
      bestScore = probs[i]
      bestRating = r.name.replace('rating:', '') as TaggerResult['rating']
    }
  }

  // character-теги с высоким порогом
  const charTags = charIdx
    .filter(({ i }) => probs[i] >= CHARACTER_THRESHOLD)
    .sort((a, b) => probs[b.i] - probs[a.i])
    .slice(0, 4)
  // general-теги
  const genTags = genIdx
    .filter(({ i }) => probs[i] >= GENERAL_THRESHOLD)
    .sort((a, b) => probs[b.i] - probs[a.i])
    .slice(0, 10)

  const picked = [...charTags, ...genTags]
  const seen = new Set<string>()
  const tags: { slug: string; label: string }[] = []
  for (const { r } of picked) {
    const label = r.name.replace(/_/g, ' ')
    const slug = slugify(label)
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    tags.push({ slug, label })
    if (tags.length >= 12) break
  }

  return {
    tags,
    rating: bestRating,
    // всё что не general — считаем взрослым контентом
    sensitive: bestRating !== 'general',
    scores,
  }
}
