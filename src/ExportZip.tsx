import { useEffect, useState } from 'react'
import { zipSync, strToU8 } from 'fflate'
import { supabase, fmtDate, addDays, readCache, writeCache } from './supabase'
import { collect, toCsv, toJson, NOTES, MEAL_KO, type Data } from './Export'
import type { Profile } from './types'

const PER: [string, string][] = [['7d', '최근 7일'], ['1m', '1개월'], ['3m', '3개월'], ['6m', '6개월'], ['1y', '1년']]
const ALL = { workout: true, diet: true, comp: true, weight: true, monthly: true, wstats: true, dstats: true, memo: true }

// 기간: 7일은 오늘 포함 최근 7일, 1개월 이상은 ‘이번 달을 포함한 달력 기준’ (이번 달은 월말까지)
export function range(k: string) {
  const t = new Date(); const today = fmtDate(t)
  if (k === '7d') return { from: addDays(today, -6), to: today }
  const n = ({ '1m': 1, '3m': 3, '6m': 6, '1y': 12 } as Record<string, number>)[k]
  return { from: fmtDate(new Date(t.getFullYear(), t.getMonth() - (n - 1), 1)), to: fmtDate(new Date(t.getFullYear(), t.getMonth() + 1, 0)) }
}

export function summaryMd(d: Data) {
  const S = d.summary; const L: string[] = []
  L.push(`# 건강 기록 요약 (AI 분석용)`, '', `- 사용자: ${d.user}`, `- 분석 기간: ${d.from} ~ ${d.to} (한국 시간, 기록한 기기의 날짜 기준)`, `- 관리 시작일(가입일): ${d.joinedAt ? d.joinedAt.slice(0, 10) : '알 수 없음'}`, '')
  L.push('## 읽는 방법', ...NOTES.map(n => `- ${n}`), '')
  L.push('## 체중', S.weight ? `- 기록 ${S.weight.count}회 · 첫 기록 ${S.weight.first}kg → 마지막 ${S.weight.last}kg (변화 ${S.weight.change > 0 ? '+' : ''}${S.weight.change}kg) · 최저 ${S.weight.min}kg · 최고 ${S.weight.max}kg (입력값)` : '- 이 기간의 체중 기록이 없어요.', '')
  if (d.comps.length) { L.push('## 체성분 (입력값)', '| 날짜 | 체지방률(%) | 근육량(kg) |', '| --- | --- | --- |', ...d.comps.map(c => `| ${c.date} | ${c.body_fat_pct ?? '-'} | ${c.muscle_kg ?? '-'} |`), '') }
  L.push('## 식단', `- 기록한 날 ${S.diet.recordedDays}일 · 기록한 날 평균 섭취 ${S.diet.avgKcalOnRecordedDays ?? '-'} kcal · 안 먹은 끼니 ${S.diet.skippedMeals}끼`, '- 칼로리는 등록된 음식의 기준 칼로리 × 섭취량이라 실제와 다를 수 있어요.', '')
  L.push('## 운동', `- 운동한 날 ${S.workout.workoutDays}일 · 쉬는 날 ${S.workout.restDays}일 · 총 운동 시간 ${S.workout.totalMinutes}분 · 소모 칼로리 합계 약 ${S.workout.estimatedKcalTotal} kcal (추정)`)
  if (S.byExercise.length) L.push('', '| 운동 | 횟수 | 총 시간(분) |', '| --- | --- | --- |', ...S.byExercise.map(e => `| ${e.name} | ${e.count} | ${e.totalMinutes || '-'} |`))
  L.push('')
  if (S.byMonth.length) L.push('## 월별 패턴', '| 월 | 운동한 날 | 운동 시간(분) | 식단 기록일 | 평균 섭취(kcal) | 평균 체중(kg) |', '| --- | --- | --- | --- | --- | --- |', ...S.byMonth.map(m => `| ${m.month} | ${m.workoutDays} | ${m.workoutMinutes} | ${m.dietDays} | ${m.avgKcal ?? '-'} | ${m.avgWeight ?? '-'} |`), '')
  L.push('## 기록 누락 (오늘까지)', `- 식단 미기록 ${S.missing.dietNotRecordedDays}일 · 체중 미기록 ${S.missing.weightNotRecordedDays}일 · 운동 미기록 ${S.missing.workoutNotRecordedDays}일 (쉬는 날은 제외)`, '- 기록이 없는 날은 0이 아니라 ‘기록 없음’으로 보세요.', '')
  if (d.notes.length) L.push('## 메모 (본인이 적은 내용)', ...d.notes.map(n => `- ${n.date}: ${n.note.replace(/\n/g, ' ')}`), '')
  L.push('## 일별 기록 (요약)', '| 날짜 | 체중(kg) | 섭취(kcal) | 운동(분) | 소모(kcal) 추정 | 운동/식단 상태 |', '| --- | --- | --- | --- | --- | --- |')
  for (const x of d.days) { if (x.weight == null && !x.diet_n && !x.workout_n && !x.workout_status) continue
    L.push(`| ${x.day} | ${x.weight ?? '-'} | ${x.diet_n && x.diet_kcal != null ? Math.round(Number(x.diet_kcal)) : '-'} | ${x.workout_min ?? '-'} | ${x.workout_kcal ?? '-'} | ${x.workout_status === 'rest' ? '쉬는 날' : x.workout_n ? '운동함' : ''} |`) }
  return L.join('\n')
}

// AI 프롬프트(고정 초안) + 사용자가 쓴 질문
export function promptTxt(d: Data, question: string) {
  return `[역할]
당신은 운동과 영양 지식을 갖춘 개인 건강관리 코치입니다. 의사가 아니므로 진단이나 치료를 지시하지 말고 생활 습관 관점에서 조언해 주세요. 건강 이상이 의심되는 내용이 있으면 전문가 상담을 권해 주세요.

[첨부 파일 설명]
- 02_AI_summary.md : 분석 기간 요약 (먼저 읽어 주세요)
- 03_records.json, 04_records.csv : 같은 내용의 상세 기록 (JSON은 구조화된 형태, CSV는 표 형태)

[데이터 읽는 법]
- ‘입력’은 사용자가 직접 기록한 값, ‘추정’은 계산한 값입니다. 운동 소모 칼로리는 MET × 체중 × 시간으로 계산한 추정치입니다.
- 기록이 없는 날은 0이 아니라 ‘기록 없음’입니다. 평균은 기록한 날 기준입니다.
- 식단 칼로리는 등록된 음식의 기준 칼로리 × 섭취량이라 실제와 다를 수 있습니다.
- 날짜는 한국 시간(기록한 기기의 날짜) 기준입니다.

[요청]
1. 분석 기간 전체 요약 (체중 변화, 식단, 운동 패턴)
2. 잘하고 있는 점 3가지
3. 개선하면 좋은 점 3가지와 구체적인 실천 방법
4. 기록 누락·특이사항
5. 앞으로 4주 실천 계획 (운동·식단)
6. 아래 [내 질문]에 대한 답변
7. 마지막에 핵심 내용을 5줄로 요약
답변은 한국어로, 부담을 주지 않는 격려하는 말투로 제목과 목록을 써서 정리해 주세요. 답변 첫머리에 분석한 기간을 적어 주세요.

[내 정보]
- 닉네임: ${d.user}
- 분석 기간: ${d.from} ~ ${d.to}

[내 질문]
${question.trim() || '(작성한 질문이 없어요. 위 [요청] 1~5번을 중심으로 답해 주세요.)'}
`
}

export const readme = (d: Data, q: string) => `MY HEALTH LOG 기록 내보내기
=================================
사용자: ${d.user}
기간: ${d.from} ~ ${d.to}
만든 시각: ${new Date().toLocaleString('ko-KR')}

[이 ZIP에 들어 있는 파일]
01_AI_prompt.txt   AI에게 그대로 붙여넣을 프롬프트${q.trim() ? ' (내 질문 포함)' : ''}
02_AI_summary.md   AI 분석용 요약
03_records.json    상세 기록 (식단·운동·체중·체성분·메모·통계)
04_records.csv     상세 기록 표 (엑셀에서 열 수 있어요)

[AI에게 분석 맡기는 방법]
1. GPT·Gemini 등 AI 서비스를 PC에서 엽니다.
2. 02, 03, 04 파일을 첨부합니다.
3. 01_AI_prompt.txt 내용을 복사해 붙여넣고 보냅니다.
4. 받은 분석 결과는 마이헬스로그에 붙여넣어 저장할 수 있어요.

[주의]
${NOTES.map(n => '- ' + n).join('\n')}
`

export function AdminMailCard({ me }: { me: Profile }) {
  const [email, setEmail] = useState(''); const [mine, setMine] = useState(false); const [msg, setMsg] = useState('')
  useEffect(() => { supabase.from('households').select('admin_email,created_by').maybeSingle().then(({ data }) => { setEmail((data?.admin_email as string) ?? ''); setMine(data?.created_by === me.id) }) }, [me.id])
  async function save() {
    const { error } = await supabase.from('households').update({ admin_email: email.trim() || null }).eq('created_by', me.id)
    setMsg(error ? '저장하지 못했어요: 메일 주소 형식을 확인해 주세요' : '저장했어요')
  }
  return (
    <div className="card plain">
      <h2>관리자 메일 주소</h2>
      <div className="note">기록 파일을 보낼 때 받는 사람으로 쓰여요.{mine ? '' : ' (가족을 만든 사람만 바꿀 수 있어요)'}</div>
      <div className="row"><input className="inp" inputMode="email" autoCapitalize="none" aria-label="관리자 메일 주소" value={email} readOnly={!mine} onChange={e => setEmail(e.target.value)} />
        {mine && <button className="btn sm" onClick={save}>저장</button>}</div>
      {msg && <div className="msg" style={{ color: '#2457C5' }}>{msg}</div>}
    </div>
  )
}

export default function ExportZip({ me }: { me: Profile }) {
  const [per, setPer] = useState('1m')
  const [q, setQ] = useState(readCache<string>('exportq') ?? '')
  const [who, setWho] = useState<'admin' | 'me'>('admin')
  const [admin, setAdmin] = useState('')
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('')
  const [res, setRes] = useState<{ name: string; bytes: Uint8Array; from: string; to: string; canShare: boolean } | null>(null)
  const r = range(per)

  useEffect(() => { supabase.from('households').select('admin_email').maybeSingle().then(({ data }) => setAdmin((data?.admin_email as string) ?? '')) }, [])

  async function make() {
    setBusy(true); setMsg(''); setRes(null); writeCache('exportq', q)
    try {
      const d = await collect(me, r.from, r.to)
      const zip = zipSync({
        '00_README.txt': strToU8(readme(d, q)), '01_AI_prompt.txt': strToU8(promptTxt(d, q)), '02_AI_summary.md': strToU8(summaryMd(d)),
        '03_records.json': strToU8(toJson(d, ALL)), '04_records.csv': strToU8(toCsv(d, ALL)),
      }, { level: 6 })
      const name = `my-health-log_${r.from}_${r.to}.zip`
      const file = new File([zip as unknown as BlobPart], name, { type: 'application/zip' })
      const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
      setRes({ name, bytes: zip, from: r.from, to: r.to, canShare })
    } catch (e) { setMsg('만들지 못했어요: ' + (e as Error).message) }
    setBusy(false)
  }
  const blob = () => new Blob([res!.bytes as unknown as BlobPart], { type: 'application/zip' })
  const save = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob()); a.download = res!.name; a.click(); setMsg('파일을 저장했어요. 메일에 첨부해서 보내세요.') }
  async function share() {
    try { await navigator.share({ files: [new File([blob()], res!.name, { type: 'application/zip' })], title: `[마이헬스로그] ${me.nickname} 건강기록`, text: `${me.nickname}님의 건강기록 (${res!.from} ~ ${res!.to})` }); setMsg('') }
    catch (e) { if ((e as Error).name !== 'AbortError') setMsg('공유하지 못했어요. ‘파일로 저장’ 후 메일에 직접 첨부해 주세요.') }
  }
  const to = who === 'admin' ? admin : ''
  const mailto = () => {
    const subj = encodeURIComponent(`[마이헬스로그] ${me.nickname} 건강기록 (${res!.from} ~ ${res!.to})`)
    const body = encodeURIComponent(`${me.nickname}님의 건강기록입니다. (${res!.from} ~ ${res!.to})\n\n※ 저장한 ZIP 파일(${res!.name})을 이 메일에 첨부해 주세요.\n`)
    location.href = `mailto:${to}?subject=${subj}&body=${body}`
  }
  const kb = res ? res.bytes.length / 1024 : 0
  const sizeTxt = kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.round(kb) + ' KB'

  return (
    <>
      <div className="panel">
        <div className="phead"><h2>① 기간 선택</h2><span className="cap">{r.from} ~ {r.to}</span></div>
        <div className="opt3 p">{PER.map(([k, n]) => <button key={k} className={per === k ? 'on' : ''} onClick={() => { setPer(k); setRes(null) }}>{n}</button>)}</div>
        <div className="cap" style={{ padding: '0 16px 12px' }}>1개월 이상은 이번 달을 포함한 달력 기준이고, 이번 달은 월말까지예요.</div>
      </div>
      <div className="panel">
        <div className="phead"><h2>② AI에게 묻고 싶은 질문</h2><span className="cap">선택</span></div>
        <div className="pbody"><textarea className="ta" maxLength={1000} aria-label="AI에게 묻고 싶은 질문" placeholder="예) 체중이 잘 안 빠지는데 식단에서 무엇을 바꾸면 좋을까요? 운동 루틴이 괜찮은지 봐 주세요."
          value={q} onChange={e => setQ(e.target.value)} /><div className="cap">{q.length}/1000 · 질문은 ZIP 안의 프롬프트 파일에 들어가요</div></div>
      </div>
      <div className="panel">
        <div className="phead"><h2>③ 받는 사람</h2></div>
        <div className="pbody">
          <label className="toggle"><span>관리자에게 보내기 <span className="cap">{admin || '(주소가 설정되지 않았어요)'}</span></span><input type="radio" name="who" checked={who === 'admin'} onChange={() => setWho('admin')} /></label>
          <label className="toggle"><span>내 메일로 보내기 <span className="cap">나중에 PC에서 AI에게 물어볼 때</span></span><input type="radio" name="who" checked={who === 'me'} onChange={() => setWho('me')} /></label>
        </div>
      </div>
      <div className="panel">
        <div className="phead"><h2>실행 전 확인</h2><span className="cap">내 기록만 담겨요</span></div>
        <div className="kv"><span className="k">기간</span><span className="v">{r.from} ~ {r.to}</span></div>
        <div className="kv"><span className="k">포함</span><span className="v">식단 · 운동 · 체중·체성분 · 통계 · 메모<br />+ AI 요약 · AI 프롬프트</span></div>
        <div className="kv"><span className="k">내 질문</span><span className="v">{q.trim() ? '포함' : '없음'}</span></div>
        <div className="kv"><span className="k">받는 사람</span><span className="v">{who === 'admin' ? (admin || '주소 미설정') : '내 메일 (직접 입력)'}</span></div>
        <div className="kv"><span className="k">파일</span><span className="v">ZIP 1개 (JSON · CSV · MD · TXT)</span></div>
      </div>
      <button className="btn dark" disabled={busy} onClick={make}>{busy ? '만드는 중…' : 'ZIP 파일 만들기'}</button>
      {msg && <div className="msg" style={{ color: msg.startsWith('파일을') ? '#2457C5' : undefined }}>{msg}</div>}

      {res && (
        <div className="panel">
          <div className="phead"><h2>④ 보내기</h2><span className="cap">{sizeTxt}</span></div>
          <div className="pbody">
            <div className="note">{res.name}</div>
            {kb >= 10 * 1024 && <div className="msg">파일이 커서 메일 첨부 한도(서비스마다 대개 20~25MB)에 걸릴 수 있어요. 기간을 줄여 보세요.</div>}
            {res.canShare && <button className="btn dark" onClick={share}>공유하기 (메일 앱 선택)</button>}
            <button className="btn out" onClick={save}>파일로 저장</button>
            <button className="btn out" onClick={mailto}>메일 작성 열기{to ? ` (${to})` : ''}</button>
            <div className="cap">{res.canShare ? '‘공유하기’에서 메일 앱을 고르면 파일이 자동으로 첨부돼요.' : '이 기기·브라우저는 파일 공유를 지원하지 않아요. ‘파일로 저장’ 후 ‘메일 작성 열기’에서 직접 첨부해 주세요.'}{who === 'me' && ' 받는 사람에는 내 메일 주소를 적어 주세요.'}</div>
          </div>
        </div>
      )}
      <div className="cap">⚠ 파일에는 개인 건강정보가 들어 있어요. 보내는 사람과 받는 사람, 보관 위치에 주의해 주세요.</div>
    </>
  )
}
