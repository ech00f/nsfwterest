import type { PublicUser } from '@nsfwterest/shared'

export function TopBar({ user, onLogout }: { user: PublicUser; onLogout: () => void }) {
  return (
    <header className="topbar">
      <a className="topbar__logo" href="/">
        NSFW<span>*</span>TEREST
      </a>
      <input className="topbar__search" placeholder="ПОИСК // СЛЕДУЮЩИЙ ЭТАП" disabled readOnly />
      <label className="mono topbar__safe">
        <input type="checkbox" defaultChecked /> safe mode
      </label>
      <span className="mono topbar__user">@{user.username}</span>
      <button className="btn btn--ghost" onClick={onLogout}>
        выйти
      </button>
    </header>
  )
}
