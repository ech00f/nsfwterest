import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { uploadPin, ApiError } from '../api'

const errorText: Record<string, string> = {
  no_file: 'файл не выбран',
  unsupported_type: 'формат не поддерживается: jpeg, png, webp, gif',
  bad_image: 'файл не читается как изображение',
  network: 'нет связи с сервером',
  error: 'ошибка при загрузке, попробуйте ещё раз',
}

export function UploadModal({
  onClose,
  onUploaded,
}: {
  onClose: () => void
  onUploaded: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  function pick(f: File | null | undefined) {
    if (!f) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setError(null)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragOver(false)
    pick(e.dataTransfer.files?.[0])
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file) {
      setError(errorText.no_file)
      return
    }
    setBusy(true)
    setError(null)
    const fd = new FormData(e.currentTarget as HTMLFormElement)
    try {
      await uploadPin(file, {
        title: String(fd.get('title') ?? ''),
        description: String(fd.get('description') ?? ''),
        tags: String(fd.get('tags') ?? ''),
        isSensitive: fd.get('isSensitive') === 'on',
      })
      onUploaded()
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error'
      setError(errorText[code] ?? errorText.error)
      setBusy(false)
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

        <form className="form" onSubmit={submit}>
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
            {preview ? (
              <img className="dropzone__preview" src={preview} alt="" />
            ) : (
              <span className="mono">
                перетащите файл сюда или нажмите — jpeg, png, webp, gif, до 30 мб
              </span>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              hidden
              onChange={(e) => pick(e.target.files?.[0])}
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
            <span className="mono field__label">теги [через запятую]</span>
            <input name="tags" className="input" placeholder="арт, аниме, киберпанк" />
          </label>

          <label className="mono topbar__safe field">
            <input type="checkbox" name="isSensitive" defaultChecked /> sensitive — скрывать в safe
            mode
          </label>

          {error && <p className="mono form__error">{error}</p>}

          <button className="btn btn--primary btn--wide" disabled={busy || !file}>
            {busy ? 'загрузка…' : 'опубликовать'}
          </button>
        </form>
      </div>
    </div>
  )
}
