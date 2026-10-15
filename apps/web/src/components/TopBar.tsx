import type { PublicUser } from '@nsfwterest/shared'
import { navigate } from '../router'

export function TopBar({
  user,
  safeMode,
  onSafeMode,
  onUpload,
  onLogout,
}: {
  user: PublicUser
  safeMode: boolean
  onSafeMode: (v: boolean) => void
  onUpload: () => void
  onLogout: () => void
}) {
  return (
    <header className="topbar">
      <a className="topbar__logo" href="#/">
        NSFW<span>*</span>TEREST
      </a>
      <button className="btn" onClick={onUpload}>
        + загрузить
      </button>
      <button className="btn btn--ghost" onClick={() => navigate('/boards')}>
        борды
      </button>
      <input className="topbar__search" placeholder="поиск — следующий этап" disabled readOnly />
      <label className="mono topbar__safe">
        <input
          type="checkbox"
          checked={safeMode}
          onChange={(e) => onSafeMode(e.target.checked)}
        />{' '}
        safe mode
      </label>
      <button className="mono topbar__user topbar__user--link" onClick={() => navigate(`/user/${user.username}`)}>
        @{user.username}
      </button>
      <button className="btn btn--ghost" onClick={onLogout}>
        выйти
      </button>
    </header>
  )
}
