import { Router } from 'express'
import { pool } from '../db.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { asyncHandler } from '../lib/asyncHandler.js'
import { feedbackSchema, formatZodError } from '../lib/validation.js'

export const feedbackRouter = Router()

const UNIQUE_VIOLATION = '23505'

// Every route here requires a signed-in respondent session — the "UVAA
// pilot: Feedback" form (migration 028_pilot_feedback.sql) replaces the
// standalone Google Form of the same name, and submitting it now needs an
// account rather than being open by link. That's what lets each row carry
// a respondent_id and be limited to one submission per person, and lets
// the frontend prefill Name/Email from the session (see Feedback.jsx).
feedbackRouter.use(requireAuth)

// ---------------------------------------------------------------------------
// GET /feedback/me — whether the signed-in respondent has already
// submitted, so the frontend can show a "thanks, already submitted" state
// instead of the form rather than letting them hit the 409 on POST.
// ---------------------------------------------------------------------------
feedbackRouter.get('/me', asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT created_at FROM pilot_feedback WHERE respondent_id = $1`,
    [req.user.sub],
  )
  if (result.rowCount === 0) {
    return res.status(200).json({ submitted: false, submittedAt: null })
  }
  return res.status(200).json({ submitted: true, submittedAt: result.rows[0].created_at })
}))

// ---------------------------------------------------------------------------
// POST /feedback — records one feedback submission. respondent_id is
// UNIQUE on the table, so a second attempt from the same account is
// rejected with 409 rather than overwriting or duplicating the first one —
// this is a one-off pilot survey, not an editable draft.
// ---------------------------------------------------------------------------
feedbackRouter.post('/', asyncHandler(async (req, res) => {
  const parsed = feedbackSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({
      message: 'Some answers are missing or invalid.',
      errors: formatZodError(parsed.error),
    })
  }
  const data = parsed.data

  try {
    const result = await pool.query(
      `INSERT INTO pilot_feedback
         (respondent_id, full_name, email, length_feeling, scenarios_clarity, scenarios_realism,
          report_usefulness, would_recommend, change_suggestion, experience_description,
          may_quote, quote_name_role, wants_coaching)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING created_at`,
      [
        req.user.sub,
        data.fullName,
        data.email,
        data.lengthFeeling,
        data.scenariosClarity,
        data.scenariosRealism,
        data.reportUsefulness,
        data.wouldRecommend,
        data.changeSuggestion || null,
        data.experienceDescription || null,
        data.mayQuote || null,
        data.quoteNameRole || null,
        data.wantsCoaching,
      ],
    )
    return res.status(201).json({
      message: 'Thank you for your feedback.',
      submittedAt: result.rows[0].created_at,
    })
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) {
      return res.status(409).json({ message: "You've already submitted feedback. Thank you!" })
    }
    throw err
  }
}))
