import type { ReactNode } from 'react'
export function TopBar({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <div className="topbar">
      <button className="back" onClick={onBack} aria-label="이전 화면">‹ 이전</button>
      <h1>{title}</h1>
      <span className="tbr">{right}</span>
    </div>
  )
}
