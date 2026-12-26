import type { ReactNode } from 'react'
import { fmtDate, fmtLabel } from './supabase'
export function TopBar({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <div className="topbar">
      <button className="back" onClick={onBack} aria-label="이전 화면">‹ 이전</button>
      <h1>{title}</h1>
      <span className="tbr">{right}</span>
    </div>
  )
}

// 지금 기록하는 날짜를 눈에 띄게 보여줍니다 (과거 날짜를 기록 중인지 한눈에)
export function DateBanner({ date }: { date: string }) {
  const today = fmtDate(new Date())
  return <div className={'dbanner' + (date === today ? '' : ' off')}>📅 <b>{fmtLabel(date)}</b> <span>{date === today ? '오늘 기록' : date < today ? '지난 날짜를 기록하는 중이에요' : '오늘 이후 날짜예요'}</span></div>
}
