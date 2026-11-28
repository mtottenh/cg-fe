import { test, expect, type Page } from '@playwright/test'
import { getAdminToken } from './fixtures/auth.fixture'
import {
  createStartedTournament,
  getOverrideMatch,
  matchAt,
  recordConfirmedResult,
  type OverridePlayer,
  type OverrideScenario,
} from './fixtures/admin-overrides.fixture'
import { createTestUser, primeAuthStorage } from './fixtures/checkin.fixture'
import { getMatchDispute } from './fixtures/dispute.fixture'

/**
 * Disputing a COMPLETED match from the match page.
 *
 * `CompletedResultDisputeCard` is the only way a team can contest a result
 * that has already been confirmed (by both sides, or auto-confirmed after a
 * server report). `MatchDetailPage` renders it for a participant the server
 * says may act for their registration (`my_registration_can_check_in`) on a
 * completed match with no open dispute. Submitting it calls
 * `POST /v1/tournaments/{tid}/matches/{mid}/dispute`, which opens the dispute
 * and flips the match to `disputed`.
 *
 * The match is seeded through the real claim flow (participant 1 claims 1-0,
 * participant 2 confirms), so participant 2 is the losing side disputing it.
 */

interface CompletedMatch {
  scenario: OverrideScenario
  matchId: string
  winner: OverridePlayer
  loser: OverridePlayer
}

async function seedCompletedMatch(adminToken: string): Promise<CompletedMatch> {
  const scenario = await createStartedTournament(adminToken, {
    format: 'single_elimination',
    playerCount: 2,
  })
  const target = matchAt(scenario.matches, 'R1M1')
  const winner = scenario.players.find(
    (p) => p.registrationId === target.participant1_registration_id,
  )
  const loser = scenario.players.find(
    (p) => p.registrationId === target.participant2_registration_id,
  )
  if (!winner || !loser) {
    throw new Error('Both scenario players must be the R1M1 participants')
  }

  await recordConfirmedResult(adminToken, scenario, target.id, winner, loser)

  const completed = await getOverrideMatch(adminToken, scenario.tournamentId, target.id)
  expect(completed.status, 'confirmation completes the match').toBe('completed')
  expect(completed.winner_registration_id).toBe(winner.registrationId)

  return { scenario, matchId: target.id, winner, loser }
}

async function openMatchPage(page: Page, built: CompletedMatch): Promise<void> {
  await page.goto(`/tournaments/${built.scenario.tournamentSlug}/matches/${built.matchId}`)
  // The page has loaded the match once a participant name is on screen.
  await expect(page.getByText(built.winner.participantName).first()).toBeVisible({
    timeout: 15000,
  })
}

test.describe('Disputing a completed match result', () => {
  test('the losing player disputes a confirmed result from the match page', async ({ page }) => {
    test.setTimeout(120_000)
    const adminToken = await getAdminToken()
    const built = await seedCompletedMatch(adminToken)
    const description = `E2E: the other side did not win this match ${Date.now()}`

    await primeAuthStorage(page, built.loser.token, built.loser.userId)
    await openMatchPage(page, built)

    const card = page.getByTestId('completed-dispute-card')
    await expect(card).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('result-disputed-notice')).toHaveCount(0)

    await card.getByTestId('completed-dispute-open').click()
    const dialog = page.locator('.v-overlay--active', { hasText: 'Dispute this result' })
    await expect(dialog).toBeVisible()

    await dialog.locator('.v-select').filter({ hasText: 'What is wrong?' }).click()
    await page.getByRole('option', { name: 'The wrong team won' }).click()

    const submit = dialog.getByTestId('completed-dispute-submit')
    const textbox = dialog.getByRole('textbox', { name: 'Explain what happened' })

    // The API wants at least 20 characters; the button stays disabled below that.
    await textbox.fill('Too short')
    await expect(submit).toBeDisabled()
    await textbox.fill(description)
    await expect(submit).toBeEnabled()

    const disputeRequest = page.waitForRequest(
      (req) =>
        req.method() === 'POST' &&
        req
          .url()
          .endsWith(
            `/v1/tournaments/${built.scenario.tournamentId}/matches/${built.matchId}/dispute`,
          ),
      { timeout: 15000 },
    )
    const disputeResponse = page.waitForResponse(
      (res) =>
        res.request().method() === 'POST' &&
        res
          .url()
          .endsWith(
            `/v1/tournaments/${built.scenario.tournamentId}/matches/${built.matchId}/dispute`,
          ),
      { timeout: 15000 },
    )
    await submit.click()

    const body = (await disputeRequest).postDataJSON() as Record<string, unknown>
    expect(body.reason).toBe('wrong_winner')
    expect(body.description).toBe(description)
    expect(body.registration_id).toBe(built.loser.registrationId)
    expect((await disputeResponse).ok()).toBe(true)

    // The page shows the dispute and the card is gone.
    await expect(dialog).toBeHidden({ timeout: 10000 })
    await expect(page.getByText('Dispute sent. An organiser will review it.')).toBeVisible({
      timeout: 10000,
    })
    await expect(page.getByTestId('result-disputed-notice')).toBeVisible({ timeout: 10000 })
    await expect(page.getByText('This result is under dispute.')).toBeVisible()
    await expect(page.getByTestId('completed-dispute-card')).toHaveCount(0)

    // Backend cross-check: the match carries an open dispute with our reason.
    const dispute = await getMatchDispute(
      adminToken,
      built.scenario.tournamentId,
      built.matchId,
    )
    expect(dispute, 'the match must have a dispute').not.toBeNull()
    expect(dispute!.reason).toBe('wrong_winner')
    expect(dispute!.description).toBe(description)
    expect(dispute!.disputed_by_registration_id).toBe(built.loser.registrationId)
    expect(dispute!.status, 'a freshly raised dispute is pending').toBe('pending')

    const after = await getOverrideMatch(adminToken, built.scenario.tournamentId, built.matchId)
    expect(after.status).toBe('disputed')
  })

  test('a user who is not in the match does not see the dispute card', async ({ page }) => {
    test.setTimeout(120_000)
    const adminToken = await getAdminToken()
    const built = await seedCompletedMatch(adminToken)
    const outsider = await createTestUser()

    await primeAuthStorage(page, outsider.token, outsider.userId)
    await openMatchPage(page, built)

    await expect(page.getByRole('button', { name: 'Dispute this result' })).toHaveCount(0)
    await expect(page.getByTestId('completed-dispute-card')).toHaveCount(0)
  })
})
