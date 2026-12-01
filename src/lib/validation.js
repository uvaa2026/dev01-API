import { z } from 'zod'

// Shared by every endpoint that sets a password (register, org register,
// reset-password) — minimum 8 characters, at least one capital letter, at
// least one number. Mirrors the frontend's `pattern` attribute
// ((?=.*[A-Z])(?=.*[0-9]).{8,}) on every password input in Register.jsx,
// OrgRegister.jsx and ResetPassword.jsx; this is the enforcement that
// actually matters since the frontend check can always be bypassed.
const passwordSchema = z.string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[A-Z]/, 'Password must include at least one capital letter')
  .regex(/[0-9]/, 'Password must include at least one number')

// Mirrors the fields collected by the React app's Register.jsx / Login.jsx
// (see uvaa-webapp/src/pages/Register.jsx and src/data/leadershipScope.js).
// Keeping the enum values identical between frontend and backend matters —
// if you add a vertical or leadership scope option, update both.
//
// Participant registration is now code-first: there is no more free-text
// `organisation` field. `vertical` here is the RESPONDENT's own
// professional context, deliberately decoupled from the organisation's own
// `organisationType` collected at org registration — the two share the
// IT_TECH/EDUCATION/OTHERS values, but organisationType (below) also
// accepts a much broader set of India-wide categories that `vertical` does
// not — they are conceptually different fields (see build assumption 2).
//
// The consent block matches the 3-consent model exactly: `processing` is
// mandatory with no default (z.literal(true) forces an explicit true, same
// mechanism as the old `assessment` field it replaces); `facilitator`
// defaults to true (opt-out); `orgAdmin` defaults to false (opt-in).
// Declining `orgAdmin` must never change anything else about what the
// respondent receives — enforced in auth.js, not here.
export const registerSchema = z.object({
  cohortCode: z.string().trim().min(1, "Enter your organisation's cohort code"),
  fullName: z.string().trim().min(1, 'Full name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: passwordSchema,
  vertical: z.enum(['IT_TECH', 'EDUCATION', 'OTHERS'], {
    errorMap: () => ({ message: 'Select your industry' }),
  }),
  // Replaced the old 4-option "career stage" dropdown (EC/MC/SP/LS) as of
  // migration 024 — also selects which of the three Construct/ECM
  // 32-scenario content sets this respondent is served and scored against
  // (see data/constructScenarioVariants.js).
  leadershipScope: z.enum(['TEAM', 'FUNCTION', 'BUSINESS_UNIT'], {
    errorMap: () => ({ message: 'Select what best describes what you lead' }),
  }),
  // Was a dropdown of range codes (lt1/1-3/3-5/5-8/8-12/12plus); Register.jsx
  // now collects this as a plain number input, so coerce the numeric string
  // the frontend sends into a number here. experience_range (the DB column
  // this lands in) stays TEXT — see migration 022 — so routes/auth.js still
  // writes it as a string.
  //
  // z.coerce.number() alone treats "" as 0 (Number("") === 0 in JS), which
  // would silently accept a left-blank field — the preprocess step rejects
  // "" (and null/undefined) before coercion so it fails as missing instead.
  experience: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : val),
    z.coerce.number({
      errorMap: () => ({ message: 'Enter your years of experience' }),
    })
      .int('Years of experience must be a whole number')
      .min(0, 'Years of experience cannot be negative')
      .max(60, 'Enter a realistic number of years'),
  ),
  department: z.string().trim().max(200).optional().or(z.literal('')),
  consent: z.object({
    processing: z.literal(true, {
      errorMap: () => ({ message: 'Consent to processing your assessment data is required' }),
    }),
    facilitator: z.boolean().optional().default(true),
    orgAdmin: z.boolean().optional().default(false),
  }),
})

// A bare domain like "acme.com" — no scheme, no "@", no path. Deliberately
// loose (this only guards against obviously wrong input like a full email
// address or a URL; it is not a DNS/MX validity check).
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i

const orgContactSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  wantsToParticipate: z.boolean().optional().default(false),
})

// The Org Admin also needs their own login (independent of whether they
// ever opt in to take the assessment as a respondent — see
// organisation_contact_credentials) — so, unlike the Facilitator contact,
// they set a password at org registration time.
const orgAdminContactSchema = orgContactSchema.extend({
  password: passwordSchema,
})

// Mirrors the org registration form (OrgRegister.jsx): organisation
// details, a mandatory Org Admin contact, and an optional Facilitator
// contact gated by a yes/no toggle rather than just an optional object —
// this keeps "the org said no to a facilitator" and "the facilitator
// fields were left blank" from being indistinguishable at the API layer.
export const orgRegisterSchema = z.object({
  organisationName: z.string().trim().min(1, 'Organisation name is required').max(200),
  // Broad, India-wide categories — see uvaa-webapp/src/data/
  // organisationTypes.js, which this list mirrors. Deliberately a wider set
  // than respondents.vertical above (registerSchema): "Type of organisation"
  // and a respondent's own "Industry" are different fields that happen to
  // have shared two values historically (see the module comment above).
  organisationType: z.enum([
    'OTHERS',
    'IT_TECH',
    'EDUCATION',
    'BFSI',
    'HEALTHCARE',
    'MANUFACTURING',
    'GOVERNMENT',
    'NONPROFIT',
    'RETAIL_ECOMMERCE',
    'CONSULTING',
    'MEDIA',
    'REAL_ESTATE',
    'LOGISTICS',
    'HOSPITALITY',
    'ENERGY',
    'AGRICULTURE',
    'STARTUP',
  ], {
    errorMap: () => ({ message: 'Select the type of organisation' }),
  }),
  // Free text the org typed into the searchable picklist when it didn't
  // match a listed category (organisationType resolves to OTHERS in that
  // case) — see OrgRegister.jsx's handleOrganisationTypeChange.
  organisationTypeOther: z.string().trim().max(200).optional().or(z.literal('')),
  emailDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(DOMAIN_PATTERN, 'Enter a domain like acme.com, without "@" or "https://"')
    .optional()
    .or(z.literal('')),
  seatCount: z.number().int('Seats must be a whole number').min(1, 'Purchase at least 1 seat'),
  approvalMode: z.enum(['AUTO', 'MANUAL'], {
    errorMap: () => ({ message: 'Choose how new participants get approved' }),
  }),
  provisioningModel: z.enum(['ANONYMOUS', 'NAMED_ROSTER'], {
    errorMap: () => ({ message: 'Choose whether you will supply a named roster' }),
  }),
  orgAdmin: orgAdminContactSchema,
  facilitator: z
    .discriminatedUnion('enabled', [
      z.object({ enabled: z.literal(true) }).merge(orgContactSchema),
      z.object({ enabled: z.literal(false) }),
    ])
    .optional()
    .default({ enabled: false }),
}).superRefine((data, ctx) => {
  if (data.facilitator.enabled && data.facilitator.email === data.orgAdmin.email) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['facilitator', 'email'],
      message: 'The facilitator must use a different email address than the Admin',
    })
  }
})

export const orgLookupSchema = z.object({
  code: z.string().trim().min(1, 'Enter a cohort code'),
})

// One roster_entries row, added by the org admin one at a time
// (POST /org-admin/roster). Bulk CSV upload parses rows into this same
// shape before validating each one, so a bad row in a large file fails
// individually rather than rejecting the whole batch.
export const rosterEntrySchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
})

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
})

export const verifySchema = z.object({
  token: z.string().min(1, 'Missing verification token'),
})

// POST /auth/forgot-password — deliberately accepts any syntactically valid
// email; the route itself decides whether an account exists and always
// returns the same generic response either way (see auth.js).
export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
})

// POST /auth/reset-password — same 8-char minimum as registerSchema.password.
export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Missing reset token'),
  password: passwordSchema,
})

// The 15 Guna Profiler vignette ids (UVAA_TPE_ScoringMaster_V6). Duplicated
// from uvaa-webapp/src/data/gunaVignettes.js rather than shared — keep both
// lists identical if a vignette is ever added, removed, or renamed.
export const GUNA_VIGNETTE_IDS = [
  'before-you-commit',
  'now-or-later',
  'when-the-motivation-goes',
  'not-urgent-today',
  'about-to-respond',
  'you-have-it-now',
  'harder-than-expected',
  'it-went-wrong',
  'something-disrupts-it',
  'unexpected-time',
  'it-may-not-work',
  'two-things-in-one-day',
  'you-reached-it',
  'it-turned',
  'it-rises',
]

// A submission must answer every vignette exactly once, each with a valid
// option key — no partial submissions, no unknown vignette ids, no
// duplicates. Order doesn't matter; the set has to match exactly.
export const gunaSubmissionSchema = z.object({
  answers: z
    .array(
      z.object({
        vignetteId: z.enum(GUNA_VIGNETTE_IDS),
        optionKey: z.enum(['A', 'B', 'C']),
      }),
    )
    .length(GUNA_VIGNETTE_IDS.length, `All ${GUNA_VIGNETTE_IDS.length} questions must be answered`)
    .superRefine((answers, ctx) => {
      const seen = new Set()
      for (const a of answers) {
        if (seen.has(a.vignetteId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate answer for ${a.vignetteId}` })
        }
        seen.add(a.vignetteId)
      }
      for (const id of GUNA_VIGNETTE_IDS) {
        if (!seen.has(id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Missing answer for ${id}` })
        }
      }
    }),
})

// A partial, in-progress Guna submission — used by the save-draft endpoint
// (PATCH /assessment/guna/draft) so a respondent can leave mid-quiz and
// resume later (FR-17). Deliberately loose compared to gunaSubmissionSchema:
// any subset of the 15 ids, in any order, no duplicates — a draft is
// allowed to be incomplete by definition.
export const gunaDraftSchema = z.object({
  answers: z
    .array(
      z.object({
        vignetteId: z.enum(GUNA_VIGNETTE_IDS),
        optionKey: z.enum(['A', 'B', 'C']),
      }),
    )
    .max(GUNA_VIGNETTE_IDS.length)
    .superRefine((answers, ctx) => {
      const seen = new Set()
      for (const a of answers) {
        if (seen.has(a.vignetteId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate answer for ${a.vignetteId}` })
        }
        seen.add(a.vignetteId)
      }
    }),
  currentIndex: z.number().int().min(0).max(GUNA_VIGNETTE_IDS.length - 1).optional().default(0),
})

// The 32 Construct/ECM scenario ids ("TCM" in product shorthand). Duplicated
// from uvaa-webapp/src/data/constructScenarios.js rather than shared — keep
// both lists identical if a scenario is ever added, removed, or renamed
// (same convention as GUNA_VIGNETTE_IDS above).
export const CONSTRUCT_SCENARIO_IDS = [
  'up-01', 'up-02', 'up-03', 'up-04', 'up-05', 'up-06', 'up-07', 'up-08',
  'an-01', 'an-02', 'an-03', 'an-04', 'an-05', 'an-06', 'an-07', 'an-08',
  'ak-01', 'ak-02', 'ak-03', 'ak-04', 'ak-05', 'ak-06', 'ak-07', 'ak-08',
  'vk-01', 'vk-02', 'vk-03', 'vk-04', 'vk-05', 'vk-06', 'vk-07', 'vk-08',
]

// A submission must answer every scenario exactly once, each with a valid
// option key — no partial submissions, no unknown scenario ids, no
// duplicates. Order doesn't matter; the set has to match exactly. Mirrors
// gunaSubmissionSchema, four options (A-D) instead of three.
export const constructSubmissionSchema = z.object({
  answers: z
    .array(
      z.object({
        scenarioId: z.enum(CONSTRUCT_SCENARIO_IDS),
        optionKey: z.enum(['A', 'B', 'C', 'D']),
      }),
    )
    .length(CONSTRUCT_SCENARIO_IDS.length, `All ${CONSTRUCT_SCENARIO_IDS.length} questions must be answered`)
    .superRefine((answers, ctx) => {
      const seen = new Set()
      for (const a of answers) {
        if (seen.has(a.scenarioId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate answer for ${a.scenarioId}` })
        }
        seen.add(a.scenarioId)
      }
      for (const id of CONSTRUCT_SCENARIO_IDS) {
        if (!seen.has(id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Missing answer for ${id}` })
        }
      }
    }),
})

// Partial, in-progress Construct submission — same relationship to
// constructSubmissionSchema as gunaDraftSchema has to gunaSubmissionSchema.
export const constructDraftSchema = z.object({
  answers: z
    .array(
      z.object({
        scenarioId: z.enum(CONSTRUCT_SCENARIO_IDS),
        optionKey: z.enum(['A', 'B', 'C', 'D']),
      }),
    )
    .max(CONSTRUCT_SCENARIO_IDS.length)
    .superRefine((answers, ctx) => {
      const seen = new Set()
      for (const a of answers) {
        if (seen.has(a.scenarioId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate answer for ${a.scenarioId}` })
        }
        seen.add(a.scenarioId)
      }
    }),
  currentIndex: z.number().int().min(0).max(CONSTRUCT_SCENARIO_IDS.length - 1).optional().default(0),
})

// POST /contact — the public "Let's start a conversation" form on Home
// (Welcome.jsx #contact). Deliberately separate from registerSchema /
// orgRegisterSchema above: this is a pre-registration inbound inquiry, not
// an account — no password, no cohort code, no consent block.
export const contactSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(200),
  workEmail: z.string().trim().toLowerCase().email('Enter a valid email address'),
  organisation: z.string().trim().min(1, 'Organisation is required').max(200),
  role: z.string().trim().min(1, 'Select your role').max(120),
  interest: z.string().trim().min(1, 'Select what you would like to explore').max(200),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
})

// Backs the in-app "UVAA pilot: Feedback" form (migration
// 028_pilot_feedback.sql) — see routes/feedback.js. Mirrors that table's
// CHECK constraints one-for-one so a bad payload is rejected here with a
// field-level message rather than as an opaque DB constraint error.
// mayQuote/quoteNameRole/changeSuggestion/experienceDescription are the
// form's optional questions (Q8/Q9/Q10/Q11) — everything else is required,
// including reportUsefulness (Q6), which the form asks even though not
// every respondent will have a ready report yet; that's the form's own
// design, not enforced differently here.
export const feedbackSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  lengthFeeling: z.enum(['TOO_LONG', 'A_LITTLE_LONG', 'ABOUT_RIGHT', 'COULD_BE_LONGER'], {
    errorMap: () => ({ message: 'Select how the length felt' }),
  }),
  scenariosClarity: z.number().int().min(1).max(5),
  scenariosRealism: z.number().int().min(1).max(5),
  reportUsefulness: z.number().int().min(1).max(5),
  wouldRecommend: z.enum(['YES', 'MAYBE', 'NO'], {
    errorMap: () => ({ message: 'Select whether you would recommend UVAA' }),
  }),
  changeSuggestion: z.string().trim().max(2000).optional().or(z.literal('')),
  experienceDescription: z.string().trim().max(2000).optional().or(z.literal('')),
  mayQuote: z.enum(['YES_NAMED', 'YES_ANONYMOUS', 'NO']).optional(),
  quoteNameRole: z.string().trim().max(200).optional().or(z.literal('')),
  wantsCoaching: z.enum(['YES', 'NO', 'MAYBE_LATER'], {
    errorMap: () => ({ message: 'Select an option for the development plan / coaching question' }),
  }),
})

// Turns a ZodError into { field: message } the frontend can render next to
// the relevant input, rather than a flat list.
export function formatZodError(error) {
  const fieldErrors = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_'
    if (!fieldErrors[key]) fieldErrors[key] = issue.message
  }
  return fieldErrors
}
