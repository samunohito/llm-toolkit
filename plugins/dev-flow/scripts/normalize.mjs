import { readFileSync } from 'node:fs'

const schema = JSON.parse(readFileSync(new URL('../references/review.schema.json',import.meta.url)))
const legacySchema = {...schema,required:schema.required.filter(key => key !== 'risks')}

// The provider schema uses only strings, arrays and closed objects with all keys required.
function matches(value, rule) {
  if (rule.type === 'string')
    return typeof value === 'string' && (!rule.enum || rule.enum.includes(value.trim()))
  if (rule.type === 'array') return Array.isArray(value) && value.every(item => matches(item,rule.items))
  return rule.type === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === rule.required.length &&
    rule.required.every(key => Object.hasOwn(value,key) && matches(value[key],rule.properties[key]))
}

export function normalizeReport(value, ids, {legacy=false}={}) {
  const omitRisks = legacy === true && value != null && !Object.hasOwn(value,'risks')
  if (!matches(value,omitRisks ? legacySchema : schema)) throw Error('Invalid review result')

  const byId = new Map(value.coverage.map(row => [row.id.trim(),row]))
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      value.coverage.length !== ids.length || ids.some(id => !id || !byId.has(id)))
    throw Error('Coverage IDs do not match the plan')

  const corrections = []
  function record(type,count,ids=[]) {
    if (count) corrections.push({type,count,ids})
  }

  let trimmed = 0
  function trim(text) {
    const result = text.trim()
    if (result !== text) trimmed++
    return result
  }
  function trimFields(row) {
    return Object.fromEntries(Object.entries(row).map(([key,text]) => [key,trim(text)]))
  }

  const reordered = ids.filter((id,i) => value.coverage[i].id.trim() !== id)
  const trimmedIds = [], missing = []
  const coverage = ids.map(id => {
    const before = trimmed
    const row = trimFields(byId.get(id))
    if (trimmed !== before) trimmedIds.push(id)
    if (!row.evidence) {
      row.status = 'missing'
      missing.push(id)
    }
    return row
  })
  const findings = value.findings.map(trimFields)
  let incomplete = 0
  for (const finding of findings) {
    if (Object.values(finding).includes('')) {
      finding.incomplete = true
      incomplete++
    }
  }
  const questions = value.questions.map(trim).filter(Boolean)
  const report = {coverage,findings,questions}
  if (!omitRisks) {
    report.risks = value.risks.map(trimFields)
    if (report.risks.some(row => Object.values(row).includes(''))) throw Error('Invalid review risk')
  }

  record('reordered',reordered.length,reordered)
  record('trimmed',trimmed,trimmedIds)
  record('missingEvidence',missing.length,missing)
  record('incompleteFindings',incomplete)
  record('emptyQuestions',value.questions.length - questions.length)
  return {report,corrections}
}
