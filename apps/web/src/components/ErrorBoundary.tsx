import { Component, type ReactNode } from 'react'

interface State {
  error: Error | null
}

// краш компоненты больше не даёт белый экран — даёт кнопку перезапуска
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('ui crash:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="empty">
        <h2 className="empty__title">
          ЧТО-ТО
          <br />СЛОМАЛОСЬ
        </h2>
        <p className="mono empty__note">{this.state.error.message}</p>
        <button className="btn" onClick={() => window.location.reload()}>
          перезагрузить
        </button>
      </div>
    )
  }
}
