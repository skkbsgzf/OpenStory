import { listPlans, writePlanBatch } from './planStore.mjs'

export function createHandlers({ host, prose }) {
  const { apiErrors, sendError, sendJson, authorizeRoot } = host

  async function planList(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const bookId = String(request?.bookId ?? '').trim()
    const listed = await listPlans(authorized.root)
    const plans = bookId ? listed.plans.filter((plan) => String(plan?.bookId) === bookId) : listed.plans
    return sendJson(res, 200, { ok: true, plans })
  }

  async function planWrite(ctx) {
    const { res, request, allowlist } = ctx
    const authorized = authorizeRoot(allowlist, request.root)
    if (!authorized.ok) return sendError(res, authorized.code, authorized.message, authorized.details)
    const out = await writePlanBatch(authorized.root, request, prose)
    if (!out.ok) return sendError(res, out.code || apiErrors.INVALID_ENTRY, out.message || '方案写入失败', out.details)
    return sendJson(res, 200, {
      ok: true,
      batchId: out.batchId,
      file: out.file || '',
      changed: [...out.added, ...out.revised].sort((a, b) => a - b),
      added: out.added,
      revised: out.revised,
      unchanged: out.unchanged,
      noChange: out.noChange === true,
      runFile: out.runFile || '',
      deliverable: out.deliverable || ''
    })
  }

  return { planList, planWrite }
}
