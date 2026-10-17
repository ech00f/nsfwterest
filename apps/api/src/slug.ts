export function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9а-я-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}
