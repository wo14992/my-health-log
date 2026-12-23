import { useState } from 'react'
import { usePwa, platform } from './pwa'

// 설치 카드: 설치할 수 있는 환경에서만 ‘설치’ 버튼을 보이고, 그렇지 않으면 기기에 맞는 안내를 보여줍니다.
export default function InstallCard() {
  const { canPrompt, standalone, install } = usePwa()
  const [copied, setCopied] = useState(false)
  const p = platform()
  const copy = async () => { try { await navigator.clipboard.writeText(location.origin); setCopied(true) } catch { /* 무시 */ } }

  let body
  if (standalone) body = <div className="note">✓ 설치된 앱으로 실행 중이에요.</div>
  else if (canPrompt) body = <>
    <div className="note">홈 화면에 아이콘을 추가하면 앱처럼 바로 열 수 있어요.</div>
    <button className="btn dark" onClick={install}>앱 설치</button></>
  else if (p.inApp) body = <>
    <div className="note">지금은 카카오톡 등 앱 안의 브라우저라 설치할 수 없어요. 주소를 복사해서 {p.ios ? '사파리' : '크롬'}에서 열어 주세요.</div>
    <button className="btn out" onClick={copy}>{copied ? '주소를 복사했어요' : '주소 복사'}</button></>
  else if (p.ios) body = <div className="note">아이폰은 설치 버튼을 만들 수 없는 환경이에요. <b>사파리</b>에서 열고 아래 순서로 추가해 주세요.<br />① 화면 아래 공유 버튼(□에 ↑) → ② ‘홈 화면에 추가’ → ③ ‘추가’</div>
  else if (p.android) body = <div className="note">{p.samsung ? '삼성 인터넷: 메뉴(≡) → ‘현재 페이지 추가’ → ‘홈 화면’' : '크롬: 오른쪽 위 메뉴(⋮) → ‘앱 설치’ 또는 ‘홈 화면에 추가’'}를 눌러 주세요.</div>
  else if (p.firefox) body = <div className="note">파이어폭스는 앱 설치를 지원하지 않아요. <b>크롬</b> 또는 <b>엣지</b>에서 열어 주세요.</div>
  else body = <div className="note">주소창 오른쪽의 설치 아이콘(⊕) 또는 브라우저 메뉴의 ‘앱 설치’를 눌러 주세요. 보이지 않으면 크롬·엣지에서 열어 주세요.</div>

  return (
    <div className="card plain">
      <h2>앱으로 설치</h2>
      {body}
    </div>
  )
}
