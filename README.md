# Hematology Triage Copilot — POC app

Implementation of the **Triage copilot final** design, restyled to the Figma design system guide.
Plain HTML/CSS/JS with no build step and no dependencies. Open `index.html` in a browser.
Live at https://katiloza.github.io/Triage-co-pilot/ (GitHub Pages, from `main`). The earlier single-file version is in the git history, up to commit 41bd77a.

## Screens
- **New consults**: list of referrals, urgent first. Filter by triage stage (one dropdown, with counts), received date (today, last 7 or 30 days, or a specific day picked from a calendar) and urgency; choose which table columns to show (Patient is always shown; name and MRN are separate columns); set the triage status; select rows and export to CSV (export actions appear once rows are selected; same columns as the Excel Active tab). Established patients are listed separately and go straight to scheduling.
- **Patient**: back and forward chevrons in the header step through the referrals in the current list. A left card with the name, MRN and triage status. Below that, "Referral info" (referral basics, indication and the highlighted referral passage) can be collapsed; it's open by default. Then four tabs:
  - **Referral details**: referral fields with the diagnosis, the pathway picked from the referral and pre-checks.
  - **AI decision**: the suggestion, then the decision tree (referral → pathway → branches, in priority order). Click any node to see its evidence and highlighted note passages.
  - **Supporting documents**: one card, filtered by All, Labs, Referral notes and Provider notes. A labs table (component, reference range, sparkline and one column per result date, with low/high values flagged) where selecting a row expands its trend chart and a one-line summary. Below it, documents as collapsed rows; selecting one expands it to show the note, with the passage the AI used highlighted.
  - **Communications**: pick a draft (triage note, info request 1 to the referring office, info request 2 to the patient or scheduling) and address it to a routed provider. Review, edit, then **Copy for Epic** (keeps formatting). The "Built from the decision" tooltip shows what the draft is based on.

Links can be deep: `index.html#/patient/ramirez/outputs`. `triage-copilot.html` redirects here for old links.

## Files
| File | What it holds |
|---|---|
| `data.js` | Mock referrals and documents (in production: the backend, read-only from Epic) |
| `rules.js` | Pathway choice, decision trees from the PDF, chart facts, branch evaluation, provider routing |
| `drafts.js` | Triage note and info-request drafting, plain-text/HTML copy formats, CSV |
| `app.js` | State, view rendering, events, URL routing |
| `styles.css` | Styling from the Figma design system guide (tokens in `:root`) |

## Design system
Styled from the Figma guide (Triage co-pilot, node 92:315). All values are CSS custom properties at the top of `styles.css`.
- **Shell**: dark navy rail (#303260), light workspace (#F4F6F8), white cards with a #E1E3E8 hairline border.
- **Color**: primary #4C22BF for actions, links and the selected state. Text #29293A, muted text #626779. Inputs use a #858A99 border, which meets the 3:1 contrast needed for controls.
- **States** (text on tint): success #176B52, warning #745300, error #B42345, info #15566B. Urgent uses the error palette, AI suggestions use info (✦), missing prerequisites use warning.
- **Buttons**: primary, secondary, tertiary and danger, at 32 px (compact) or 36 px (standard). Disabled is #F0F1F4 with #737786 text.
- **Type**: 20 / 16 / 14 / 12 px, plus 11 px uppercase labels. Spacing is on a 4 px grid.
- **Focus**: a 2 px #4C22BF ring with a 2 px offset (#D8C9FF on the rail).

## POC limits
- Work (status, decisions, edits) lives in memory and resets on reload. Nothing is written to Epic or the tracker.
- "Dashboard" (rail, coming soon) and "Ask the copilot" are placeholders that show a notice.
- The date is fixed to the mock data (Thu, Dec 3, 2026).
