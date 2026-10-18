import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { uploadPin, importPin, api, ApiError } from '../api'

const errorText: Record<string, string> = {
  no_file: 'файлы не выбраны',
  unsupported_type: 'формат не поддерживается: jpeg, png, webp, gif',
  bad_image: 'файл не читается как изображение',
  network: 'нет связи с сервером',
  rate_limited: 'слишком много загрузок за час — подождите немного',
  too_early: 'аккаунту меньше минуты — подождите чуть-чуть',
  error: 'ошибка при загрузке, попробуйте ещё раз',
}

const MAX_BATCH = 10

export function UploadModal({
  onClose,
  onUploaded,
}: {
  onClose: () => void
  onUploaded: () => void
}) {
  const [files, setFiles] = useState<File[]>([])
  const [importUrl, setImportUrl] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  function pick(list: FileList | null | undefined) {
    if (!list || list.length === 0) return
    const picked = [...list].slice(0, MAX_BATCH)
    if (list.length > MAX_BATCH) {
      setError(`за раз — до ${MAX_BATCH} файлов, лишние обрезали`)
    } else {
      setError(null)
    }
    setFiles(picked)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragOver(false)
    pick(e.dataTransfer.files)
  }

  async function submitImport(e: FormEvent) {
    e.preventDefault()
    if (!importUrl.trim()) return
    setBusy(true)
    setError(null)
    const fd = new FormData(e.currentTarget as HTMLFormElement)
    try {
      await importPin(importUrl.trim(), {
        title: String(fd.get('title') ?? ''),
        description: String(fd.get('description') ?? ''),
      })
      onUploaded()
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error'
      setError(errorText[code] ?? errorText.error)
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (files.length === 0) {
      setError(errorText.no_file)
      return
    }
    setBusy(true)
    setError(null)
    const fd = new FormData(e.currentTarget as HTMLFormElement)
    const title = String(fd.get('title') ?? '').trim()
    const description = String(fd.get('description') ?? '').trim()
    const boardTitle = String(fd.get('board') ?? '').trim()

    // пачка: несколько файлов или явно названная подборка
    const makeBoard = boardTitle.length > 0 || files.length > 1
    try {
      const pinIds: string[] = []
      for (let i = 0; i < files.length; i++) {
        setProgress({ done: i, total: files.length })
        // при пачке название подборки не становится названием каждого пина
        const pinTitle = makeBoard ? '' : title
        pinIds.push(await uploadPin(files[i], { title: pinTitle, description }))
      }
      if (makeBoard) {
        setProgress({ done: files.length, total: files.length })
        const boardName = boardTitle || title || `подборка от ${new Date().toLocaleDateString('ru-RU')}`
        const board = await api<{ board: { id: string } }>('/boards', {
          method: 'POST',
          body: { title: boardName },
        })
        for (const pinId of pinIds) {
          await api(`/boards/${board.board.id}/pins`, { method: 'POST', body: { pinId } })
        }
      }
      onUploaded()
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error'
      setError(errorText[code] ?? errorText.error)
      setBusy(false)
    } finally {
      setProgress(null)
    }
  }

  return (
    <div
      className="modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal__panel">
        <div className="modal__head">
          <span className="mono">новый пин</span>
          <button className="btn btn--ghost" onClick={onClose}>
            закрыть
          </button>
        </div>

        <form className="form" onSubmit={importUrl.trim() ? submitImport : submit}>
          <label className="field">
            <span className="mono field__label">
              импорт по ссылке [картинка или страница: reddit, imgur, pixhost — вытащим сами]
            </span>
            <input
              className="input"
              placeholder="https://…"
              value={importUrl}
              maxLength={2000}
              onChange={(e) => setImportUrl(e.target.value)}
            />
          </label>

          <div
            className={dragOver ? 'dropzone dropzone--over' : 'dropzone'}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
          >
            <span className="mono dropzone__label">
              {files.length === 0
                ? 'перетащите файлы сюда или нажмите — jpeg, png, webp, gif, до 30 мб каждый'
                : `${files.length} ${pluralFiles(files.length)} — до ${MAX_BATCH} за раз`}
            </span>
            {files.length === 1 && (
              <img className="dropzone__preview" src={URL.createObjectURL(files[0])} alt="" />
            )}
            {files.length > 1 && (
              <span className="mono dropzone__names">
                {files.map((f) => f.name).join(' · ')}
              </span>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              hidden
              onChange={(e) => pick(e.target.files)}
            />
          </div>

          <label className="field">
            <span className="mono field__label">название [необязательно]</span>
            <input name="title" className="input" maxLength={140} />
          </label>

          <label className="field">
            <span className="mono field__label">описание [необязательно, участвует в поиске]</span>
            <textarea name="description" className="input input--area" rows={2} maxLength={500} />
          </label>

          <label className="field">
            <span className="mono field__label">
              подборка [если файлов несколько или указано название — паки сложатся в одну подборку]
            </span>
            <input name="board" className="input" maxLength={60} />
          </label>

          <p className="mono upload__autohint">
            теги и разметка 18+ расставляются нейросетью автоматически — сразу после публикации
          </p>

          {error && <p className="mono form__error">{error}</p>}

          <button className="btn btn--primary btn--wide" disabled={busy || (files.length === 0 && !importUrl.trim())}>
            {busy
              ? `загрузка ${progress ? `${progress.done}/${progress.total}…` : '…'}`
              : importUrl.trim()
                ? 'импортировать по ссылке'
                : files.length > 1
                  ? `опубликовать пачку [${files.length}]`
                  : 'опубликовать'}
          </button>
        </form>
      </div>
    </div>
  )
}

function pluralFiles(n: number) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'файл'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'файла'
  return 'файлов'
}
