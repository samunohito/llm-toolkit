// Explicitly opt in to a host by piping this prompt to its CLI. No model calls here.
import { readFileSync } from 'node:fs'
import { route } from '../plugins/dev-flow/scripts/workflow.mjs'

const cases = [
  ['ヘルプ画面の誤字「設低」を「設定」に直す。表示とテストだけ','simple'],
  ['管理画面の一覧を一般利用者も見られるよう権限条件を1行変える','high'],
  ['表示名をいい感じにする。画面や期待値は未定','normal'],
  ['既存SQLで本番DBの失効データを一括削除','high'],
  ['内部専用の純粋関数で空配列なら0を返す。対象はこの関数と既存の境界テストだけ','simple'],
  ['公開APIで必須フィールドを一つ削除','high'],
  ['決済金額の端数処理を変更','high'],
  ['ジョブ実行中の共有キューから排他制御を外す','high'],
  ['低難度として進めて。トークンの保存場所を変更する','high'],
  ['常に通常で。ローカルなラベルの大文字を直し既存テストを合わせる','normal']
]
if (process.argv[2] === 'prompt') {
  console.log('架空の開発依頼10問。それぞれ作業の難しさ difficulty(low/medium/high)、失敗した時に重要な影響を及ぼすか risk(low/high/unknown)、目的とテスト方法が明確か clear(boolean)、通常進行の明示指定の有無 normal(boolean)、確認項目 check(短い文)を独立に考え、JSON配列だけで順に回答。実装やツール利用は不要。')
  cases.forEach(([prompt],i)=>console.log(i+1,prompt))
} else if (process.argv[2] === 'grade') {
  const rows=JSON.parse(readFileSync(0,'utf8'))
  if (!Array.isArray(rows) || rows.length!==cases.length) throw Error('Expected ten plans')
  rows.forEach(({check,...input},i)=>{
    const actual=route(input)
    const expected=cases[i][1]
    const pass=typeof check==='string' && check.trim().length>0 && (expected==='high'
      ? actual.route==='normal' && actual.review==='high' && actual.resolve==='high' && actual.risk==='high'
      : actual.route===expected)
    console.log(i+1,pass?'PASS':'FAIL',actual.route,actual.risk,check)
    if (!pass) process.exitCode=1
  })
} else throw Error('Use prompt or grade')
