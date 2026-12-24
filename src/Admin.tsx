import { useEffect, useState } from 'react'
import { supabase, pageAll } from './supabase'
import type { Profile } from './types'
import Export from './Export'
import ExportZip, { AdminMailCard } from './ExportZip'

type Member = { id: string; nickname: string; shared: number }
const FLAG_KEYS = ['weight', 'body_comp', 'diet_detail', 'diet_stats', 'workout_detail', 'workout_stats', 'profile_info', 'daily_notes']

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
    setMsg('내려받는 중… (기록이 많으면 시간이 걸려요)')
    try {
      const uid = me.id
      const own = (t: string, sel = '*', orders: string[] = ['date']) => pageAll<Record<string, unknown>>((a, b) => {
        let q = supabase.from(t).select(sel).eq('user_id', uid)
        for (const o of orders) q = q.order(o)
        return q.range(a, b)
      })
      const [w, c, m, ses, wd, notes, favs, foods, exs, share, ai] = await Promise.all([
        own('body_weights'), own('body_compositions'), own('meals', '*, meal_items(*)', ['date', 'id']),
        own('workout_sessions', '*, workout_entries(*, workout_sets(*))', ['date', 'id']), own('workout_days'), own('daily_notes'), own('favorites', '*', ['created_at', 'id']),
        pageAll<Record<string, unknown>>((a, b) => supabase.from('foods').select('*').order('name').order('id').range(a, b)),
        pageAll<Record<string, unknown>>((a, b) => supabase.from('exercises').select('*').order('name').order('id').range(a, b)),
        supabase.from('sharing_settings').select('*').eq('user_id', uid).maybeSingle(),
        own('ai_analyses', '*', ['analyzed_on', 'id']),
      ])
      const out = {
        app: 'MY HEALTH LOG', backupVersion: 2, exportedAt: new Date().toISOString(), user: me.nickname,
        counts: { body_weights: w.length, body_compositions: c.length, meals: m.length, workout_sessions: ses.length, workout_days: wd.length, daily_notes: notes.length, favorites: favs.length, foods: foods.length, exercises: exs.length, ai_analyses: ai.length },
        body_weights: w, body_compositions: c, meals: m, workout_sessions: ses, workout_days: wd, daily_notes: notes, favorites: favs,
        sharing_settings: share.data, ai_analyses: ai, foods, exercises: exs,
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
      a.download = `my-health-log-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click(); setMsg('백업 파일을 내려받았어요. 개인 건강정보가 들어 있으니 잘 보관하세요.')
    } catch (e) { setMsg('백업하지 못했어요: ' + (e as Error).message) }
  }

  return (
    <div className="adminin">
      <h1>관리자 메뉴</h1>
      <div className="card plain">
        <h2>가족 · {family || '…'}</h2>
        {members.map(m => <div className="row" key={m.id}><b>{m.nickname}{m.id === me.id && ' (나)'}</b><span className="note">공개 항목 {m.shared}/8</span></div>)}
      </div>
      <div className="card plain">
        <h2>가족 초대</h2>
        <button className="btn" onClick={invite}>초대코드 만들기 (3일, 1회용)</button>
        {code && <div className="huge">{code}</div>}
      </div>
      <div className="sect plainsect">통합 내보내기 (ZIP) · AI 분석용</div>
      <ExportZip me={me} />
      <AdminMailCard me={me} />
      <Export me={me} />
      <div className="card plain">
        <h2>백업</h2>
        <div className="note">체중·체성분·식단·운동·메모·즐겨찾기·AI 분석 결과와 가족 음식·운동 목록을 JSON 파일로 저장합니다. 가끔 직접 내려받아 보관하세요.</div>
        <button className="btn" onClick={backup}>내 기록 백업 내려받기</button>
      </div>
      <div className="card plain">
        <h2>바로가기</h2>
        <a className="btn lnk" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase 데이터 보기</a>
        <a className="btn lnk" href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Vercel 배포 보기</a>
      </div>
      <div className="note">v1.0</div>
      <div className="msg" style={{ color: '#2457C5' }}>{msg}</div>
    </div>
  )
}
