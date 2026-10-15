import { randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dataPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'bip39-english.txt',
)

const WORDS: string[] = readFileSync(dataPath, 'utf8')
  .split('\n')
  .map((w) => w.trim())
  .filter(Boolean)

// 12 слов × 11 бит = 132 бита энтропии, без checksum — для этого проекта достаточно
export function generateMnemonic(words = 12): string {
  const picked: string[] = []
  for (let i = 0; i < words; i++) picked.push(WORDS[randomInt(0, WORDS.length)])
  return picked.join(' ')
}

export function normalizeMnemonic(m: string): string {
  return m.toLowerCase().trim().split(/\s+/).join(' ')
}
