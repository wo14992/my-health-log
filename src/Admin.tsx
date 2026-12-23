import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Profile } from './types'
import Export from './Export'

type Member = { id: string; nickname: string; shared: number }
const FLAG_KEYS = ['weight', 'body_comp', 'diet_detail', 'diet_stats', 'workout_detail', 'workout_stats', 'profile_info']

export default function Admin({ me }: { me: Profile }) {
  const [family, setFamily] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [code, setCode] = useState(''); const [msg, setMsg] = useState('')

  useEffect(() => {
    (async () => {
      const [h, p, s] = await Promise.all([
        supabase.from('households').select('name').maybeSingle(),
        supabase.from('profiles').select('id,nickname').order('nickname'),
        supabase.from('sharing_settings').select('*'),
      ])
      setFamily(h.data?.name ?? '')
      setMembers((p.data ?? []).map(m => {
        const row = (s.data ?? []).find(x => x.user_id === m.id) as Record<string, unknown> | undefined
        return { ...m, shared: FLAG_KEYS.filter(k => row?.[k] === true).length }
      }))
    })()
  }, [me.id])

  async function invite() {
    const { data, error } = await supabase.rpc('create_invite')
    if (error) setMsg(error.message); else { setCode(data as string); setMsg('') }
  }
  async function backup() {
    setMsg('내려받는 중…')
    const q = (t: string, sel = '*') => supabase.from(t).select(sel).eq('user_id', me.id)
    const [w, c, m, f, e] = await Promise.all([
      q('body_weights'), q('body_compositions'), q('meals', '*, meal_items(*)'),
      supabase.from('foods').select('*'), supabase.from('exercises').select('*'),
    ])
    const out = { app: 'MY HEALTH LOG', exportedAt: new Date().toISOString(), user: me.nickname,
      body_weights: w.data, body_compositions: c.data, meals: m.data, foods: f.data, exercises: e.data }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
    a.download = `my-health-log-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click(); setMsg('백업 파일을 내려받았어요. 개인 건강정보가 들어 있으니 잘 보관하세요.')
  }

  return (
    <div className="adminin">
      <h1>관리자 메뉴</h1>
      <div className="card plain">
        <h2>가족 · {family || '…'}</h2>
        {members.map(m => <div className="row" key={m.id}><b>{m.nickname}{m.id === me.id && ' (나)'}</b><span className="note">공개 항목 {m.shared}/7</span></div>)}
      </div>
      <div className="card plain">
        <h2>가족 초대</h2>
        <button className="btn" onClick={invite}>초대코드 만들기 (3일, 1회용)</button>
        {code && <div className="huge">{code}</div>}
      </div>
      <Export me={me} />
      <div className="card plain">
        <h2>백업</h2>
        <div className="note">내 기록과 가족 음식·운동 목록을 JSON 파일로 저장합니다. 가끔 직접 내려받아 보관하세요.</div>
        <button className="btn" onClick={backup}>내 기록 백업 내려받기</button>
      </div>
      <div className="card plain">
        <h2>바로가기</h2>
        <a className="btn lnk" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase 데이터 보기</a>
        <a className="btn lnk" href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Vercel 배포 보기</a>
      </div>
      <div className="note">v0.6</div>
      <div className="msg" style={{ color: '#2457C5' }}>{msg}</div>
    </div>
  )
}
