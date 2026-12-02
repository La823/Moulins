package services

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/bankstatements"
	"github.com/lavanyaarora/server/internal/margsync"
	"github.com/lavanyaarora/server/internal/models"
	"github.com/lavanyaarora/server/internal/officialupdates"
	"github.com/lavanyaarora/server/internal/utils"
)

// StartScheduler runs a lightweight background ticker for time-based jobs.
// Meeting reminders need minute-level precision (the "1 hour before" alert
// has to fire close to the actual hour mark), so the ticker itself stays at
// 1 minute — but the birthday checks don't need that granularity at all, so
// they're gated to actually run once per calendar day instead of on every
// tick, tracked via lastBirthdayRunDate below.
func StartScheduler(db *pgxpool.Pool) {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	var lastBirthdayRunDate string
	var lastOfficialUpdatesDate string
	var lastBankStatementsHour string
	var margSlot time.Time
	var lastMargFullDate string

	for range ticker.C {
		dispatchMeetingReminders(db)

		// Marg product/party quick sync on every quarter hour, plus one full
		// pull a night (see dispatchMargSync).
		if slot := time.Now().Truncate(15 * time.Minute); !slot.Equal(margSlot) {
			margSlot = slot
			ist := time.Now().In(margsyncIST)
			window := "last"
			if day := ist.Format("2006-01-02"); ist.Hour() == margFullSyncHourIST && day != lastMargFullDate {
				window = "full"
				lastMargFullDate = day
			}
			dispatchMargSync(db, window)
		}

		// Government websites' notices, once a day from 9 AM India time
		// (again after a restart that day; already-seen items are skipped).
		if ist := time.Now().In(margsyncIST); ist.Hour() >= officialUpdatesHourIST && ist.Format("2006-01-02") != lastOfficialUpdatesDate {
			lastOfficialUpdatesDate = ist.Format("2006-01-02")
			go officialupdates.Run(context.Background(), db, SendDirectNotification)
		}

		// HDFC statement emails, once an hour, day and night (see
		// dispatchBankStatements). They usually come 7–10 AM, but some arrive
		// late at night (30 Nov 2026's ***2260 statement at 10:42 PM) and an
		// 8 AM–8 PM window left those a day behind.
		if hour := time.Now().In(margsyncIST).Format("2006-01-02 15"); hour != lastBankStatementsHour {
			lastBankStatementsHour = hour
			dispatchBankStatements(db)
		}

		today := time.Now().Format("2006-01-02")
		if today != lastBirthdayRunDate {
			dispatchBirthdayReminders(db)
			dispatchBirthdayMeetingSync(db)
			dispatchAnniversaryReminders(db)
			dispatchAnniversaryMeetingSync(db)
			dispatchCartPurge(db)
			dispatchVisitorEventPurge(db)
			dispatchMissingCoordinates(db)
			lastBirthdayRunDate = today
		}
	}
}

var margsyncIST = time.FixedZone("IST", 5*3600+1800)

// dispatchBankStatements reads new HDFC statement emails from the
// arora.pardeep1973 mailbox and saves each statement (internal/bankstatements).
// An email already saved is not read again, so the hourly check is just one
// Gmail search when nothing is new. Off when BANK_STATEMENTS_SCHEDULE=off
// (local development, so a laptop and the server don't both run it) or when
// CREDENTIALS_KEY / the Gmail client aren't configured.
func dispatchBankStatements(db *pgxpool.Pool) {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("BANK_STATEMENTS_SCHEDULE")), "off") ||
		os.Getenv("CREDENTIALS_KEY") == "" || os.Getenv("GMAIL_READER_CLIENT_ID") == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
		defer cancel()
		r := bankstatements.Run(ctx, db, 3, SendDirectNotification)
		if len(r.Saved) > 0 || len(r.Errors) > 0 {
			log.Printf("scheduler: bank statements saved %v, errors %v", r.Saved, r.Errors)
		}
	}()
}

// officialUpdatesHourIST is when the daily read of government websites runs.
const officialUpdatesHourIST = 9

// margFullSyncHourIST: the first slot in this hour each day runs a full
// pull instead of a delta (only in this hour, so a restart later in the day
// doesn't spend Marg's full-pull allowance). Deltas never carry deletions or Marg's HSN
// list, so without a regular full pull the mirror drifts (19 Oct 2026: two
// deleted products still live, 42 products with no HSN). Full pulls are
// rate-limited by Marg, hence once a night.
const margFullSyncHourIST = 3

// dispatchMargSync runs the Marg ERP master-data sync: a delta since the
// last sync every 15 minutes, and a full pull once a night. It used to run
// once a day, so stock, rates and party balances in the mirror were up to a
// day behind Marg. Admins can still trigger one via POST
// /admin/marg-sync/trigger. A no-op if MARG_* env vars aren't set, or if
// MARG_SYNC_SCHEDULE=off (local development, so a laptop and the server
// don't both call Marg every 15 minutes).
func dispatchMargSync(db *pgxpool.Pool, window string) {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("MARG_SYNC_SCHEDULE")), "off") {
		return
	}
	creds, err := margsync.CredentialsFromEnv()
	if err != nil {
		return // Marg integration not configured — nothing to do
	}

	// Goes through the same tracked, validated, background-run path as a
	// manual trigger, so a scheduled sync is visible in the admin panel's
	// run history and can't race a manual one (a single-active unique index
	// on margmaster_sync_runs enforces that).
	//
	// "last" resumes from the stored cursor, falling back to a one-month
	// window when there is none. "full" is only passed for the nightly slot,
	// since Marg rate-limits full pulls.
	runID, err := margsync.Launch(db, creds, "scheduled", window)
	if err != nil {
		// An already-running sync is the normal case when a long run
		// overlaps the next tick, not something to alarm about.
		log.Printf("scheduler: marg sync not started: %v", err)
		return
	}
	log.Printf("scheduler: marg sync (%s) started (run #%d)", window, runID)
}

// dispatchMissingCoordinates retries the map lookup for partners whose
// pincode couldn't be located when they were saved, so a failed lookup
// fixes itself instead of keeping them off the partner map for good.
func dispatchMissingCoordinates(db *pgxpool.Pool) {
	n, err := models.FillMissingCoordinates(context.Background(), db, 50)
	if err != nil {
		log.Printf("scheduler: fill missing coordinates failed: %v", err)
		return
	}
	if n > 0 {
		log.Printf("scheduler: located %d partner(s) that were missing map coordinates", n)
	}
}

// dispatchCartPurge removes abandoned cart_items rows older than 2 months
// (the threshold lives in the SQL itself — models.PurgeOldCartItems), so
// this only needs to run roughly daily, which the shared gate already
// provides.
func dispatchCartPurge(db *pgxpool.Pool) {
	ctx := context.Background()

	purged, err := models.PurgeOldCartItems(ctx, db)
	if err != nil {
		log.Printf("scheduler: cart purge failed: %v", err)
		return
	}
	if purged > 0 {
		log.Printf("scheduler: purged %d abandoned cart item(s)", purged)
	}
}

// dispatchVisitorEventPurge keeps the visitors activity log to its last
// 6 months, as the privacy policy says.
func dispatchVisitorEventPurge(db *pgxpool.Pool) {
	purged, err := models.PurgeOldVisitorEvents(context.Background(), db)
	if err != nil {
		log.Printf("scheduler: visitor activity purge failed: %v", err)
		return
	}
	if purged > 0 {
		log.Printf("scheduler: purged %d visitor activity event(s) older than 6 months", purged)
	}
}

// dispatchBirthdayMeetingSync keeps the "Birthday" calendar entry perpetual:
// once a doctor's upcoming Birthday meeting has passed (or was never
// created), it creates the next occurrence — mirroring what
// syncDoctorBirthdayMeeting does on doctor create/edit, but without needing
// a human to touch the record again. Safe to call every tick:
// HasUpcomingBirthdayMeeting makes this a no-op once next year's entry
// already exists.
func dispatchBirthdayMeetingSync(db *pgxpool.Pool) {
	ctx := context.Background()

	doctors, err := models.GetDoctorsWithDOB(ctx, db)
	if err != nil {
		log.Printf("scheduler: failed to fetch doctors with dob: %v", err)
		return
	}

	for _, d := range doctors {
		has, err := models.HasUpcomingBirthdayMeeting(ctx, db, d.ID)
		if err != nil {
			log.Printf("scheduler: failed to check birthday meeting for doctor %s: %v", d.ID, err)
			continue
		}
		if has {
			continue
		}

		next := nextBirthdayOccurrence(*d.DOB, time.Now())
		title := "Birthday"
		notes := "Doctor's birthday"
		req := models.CreateMeetingRequest{DoctorID: &d.ID, Title: &title, ScheduledAt: next, Notes: &notes}
		if _, err := models.CreateMeeting(ctx, db, d.PartnerID, d.PartnerID, nil, req); err != nil {
			log.Printf("scheduler: failed to create birthday meeting for doctor %s: %v", d.ID, err)
		}
	}
}

// nextBirthdayOccurrence returns the next upcoming date (this year, or next
// year if this year's has already passed) that shares dob's month/day, at
// noon local time to stay clear of any midnight DST edge cases.
func nextBirthdayOccurrence(dob time.Time, now time.Time) time.Time {
	next := time.Date(now.Year(), dob.Month(), dob.Day(), 12, 0, 0, 0, now.Location())
	if next.Before(now) {
		next = next.AddDate(1, 0, 0)
	}
	return next
}

// dispatchBirthdayReminders sends one notification per doctor per day
// during the 10 days leading up to (and including) their birthday. It's
// safe to call every tick — MarkBirthdayReminderSent is keyed on
// (doctor_id, calendar date) so a doctor never gets duplicate reminders
// on the same day even though this runs every minute.
func dispatchBirthdayReminders(db *pgxpool.Pool) {
	ctx := context.Background()
	now := time.Now()

	doctors, err := models.GetDoctorsWithDOB(ctx, db)
	if err != nil {
		log.Printf("scheduler: failed to fetch doctors with dob: %v", err)
		return
	}

	for _, d := range doctors {
		next := time.Date(now.Year(), d.DOB.Month(), d.DOB.Day(), 0, 0, 0, 0, now.Location())
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		if next.Before(today) {
			next = next.AddDate(1, 0, 0)
		}
		daysUntil := int(next.Sub(today).Hours() / 24)
		if daysUntil < 0 || daysUntil > 9 {
			continue
		}

		sent, err := models.MarkBirthdayReminderSent(ctx, db, d.ID, today)
		if err != nil {
			log.Printf("scheduler: failed to record birthday reminder for doctor %s: %v", d.ID, err)
			continue
		}
		if !sent {
			continue // already sent today
		}

		title := "🎂 Upcoming doctor birthday"
		body := fmt.Sprintf("Dr. %s's birthday is today!", d.Name)
		if daysUntil > 0 {
			body = fmt.Sprintf("Dr. %s's birthday is in %d day%s (%s).", d.Name, daysUntil, plural(daysUntil), next.Format("Jan 2"))
		}
		deepLink := fmt.Sprintf("/doctors/%s", d.ID)

		if err := SendDirectNotification(ctx, db, d.PartnerID, title, body, &deepLink); err != nil {
			log.Printf("scheduler: failed to send birthday reminder for doctor %s: %v", d.ID, err)
		}
	}
}

// dispatchAnniversaryMeetingSync mirrors dispatchBirthdayMeetingSync for the
// doctor's anniversary date.
func dispatchAnniversaryMeetingSync(db *pgxpool.Pool) {
	ctx := context.Background()

	doctors, err := models.GetDoctorsWithAnniversary(ctx, db)
	if err != nil {
		log.Printf("scheduler: failed to fetch doctors with anniversary: %v", err)
		return
	}

	for _, d := range doctors {
		has, err := models.HasUpcomingAnniversaryMeeting(ctx, db, d.ID)
		if err != nil {
			log.Printf("scheduler: failed to check anniversary meeting for doctor %s: %v", d.ID, err)
			continue
		}
		if has {
			continue
		}

		next := nextBirthdayOccurrence(*d.Anniversary, time.Now())
		title := "Anniversary"
		notes := "Doctor's anniversary"
		req := models.CreateMeetingRequest{DoctorID: &d.ID, Title: &title, ScheduledAt: next, Notes: &notes}
		if _, err := models.CreateMeeting(ctx, db, d.PartnerID, d.PartnerID, nil, req); err != nil {
			log.Printf("scheduler: failed to create anniversary meeting for doctor %s: %v", d.ID, err)
		}
	}
}

// dispatchAnniversaryReminders mirrors dispatchBirthdayReminders for the
// doctor's anniversary date.
func dispatchAnniversaryReminders(db *pgxpool.Pool) {
	ctx := context.Background()
	now := time.Now()

	doctors, err := models.GetDoctorsWithAnniversary(ctx, db)
	if err != nil {
		log.Printf("scheduler: failed to fetch doctors with anniversary: %v", err)
		return
	}

	for _, d := range doctors {
		next := time.Date(now.Year(), d.Anniversary.Month(), d.Anniversary.Day(), 0, 0, 0, 0, now.Location())
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		if next.Before(today) {
			next = next.AddDate(1, 0, 0)
		}
		daysUntil := int(next.Sub(today).Hours() / 24)
		if daysUntil < 0 || daysUntil > 9 {
			continue
		}

		sent, err := models.MarkAnniversaryReminderSent(ctx, db, d.ID, today)
		if err != nil {
			log.Printf("scheduler: failed to record anniversary reminder for doctor %s: %v", d.ID, err)
			continue
		}
		if !sent {
			continue // already sent today
		}

		title := "🎉 Upcoming doctor anniversary"
		body := fmt.Sprintf("Dr. %s's anniversary is today!", d.Name)
		if daysUntil > 0 {
			body = fmt.Sprintf("Dr. %s's anniversary is in %d day%s (%s).", d.Name, daysUntil, plural(daysUntil), next.Format("Jan 2"))
		}
		deepLink := fmt.Sprintf("/doctors/%s", d.ID)

		if err := SendDirectNotification(ctx, db, d.PartnerID, title, body, &deepLink); err != nil {
			log.Printf("scheduler: failed to send anniversary reminder for doctor %s: %v", d.ID, err)
		}
	}
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func dispatchMeetingReminders(db *pgxpool.Pool) {
	ctx := context.Background()

	for _, kind := range []string{"1day", "1hour"} {
		due, err := models.GetDueReminders(ctx, db, kind)
		if err != nil {
			log.Printf("scheduler: failed to fetch %s-due meetings: %v", kind, err)
			continue
		}

		for _, m := range due {
			left := time.Until(m.ScheduledAt)
			// A meeting booked less than an hour ahead is due for both; the
			// hour reminder covers it, so skip the day one.
			if kind == "1day" && left <= time.Hour {
				if err := models.MarkReminderSent(ctx, db, m.ID, kind); err != nil {
					log.Printf("scheduler: failed to mark %s reminder sent for meeting %s: %v", kind, m.ID, err)
				}
				continue
			}
			title := "Upcoming meeting reminder"
			body := fmt.Sprintf("Your meeting with %s is %s.", m.DisplayName(), meetingWhen(m.ScheduledAt, left, kind))
			deepLink := fmt.Sprintf("/meetings/%s", m.ID)

			// To whoever is going: the assignee, or the partner when the
			// meeting has no active assignee. On its own channel, with the
			// phone's default sound.
			if err := SendDirectNotificationOn(ctx, db, utils.MeetingPush, m.NotifyUserID, title, body, &deepLink); err != nil {
				log.Printf("scheduler: failed to send %s reminder for meeting %s: %v", kind, m.ID, err)
				continue
			}
			if err := models.MarkReminderSent(ctx, db, m.ID, kind); err != nil {
				log.Printf("scheduler: failed to mark %s reminder sent for meeting %s: %v", kind, m.ID, err)
			}
		}
	}
}

// meetingWhen says when a meeting is, in India time: "today at 3:30 PM",
// "tomorrow at 10:00 AM", or for the hour reminder "in 1 hour (3:30 PM)".
func meetingWhen(at time.Time, left time.Duration, kind string) string {
	ist := at.In(margsyncIST)
	clock := ist.Format("3:04 PM")
	if kind == "1hour" {
		if mins := int(left.Round(time.Minute).Minutes()); mins < 55 {
			return fmt.Sprintf("in %d min (%s)", max(mins, 1), clock)
		}
		return "in 1 hour (" + clock + ")"
	}
	now := time.Now().In(margsyncIST)
	switch ist.Format("2006-01-02") {
	case now.Format("2006-01-02"):
		return "today at " + clock
	case now.AddDate(0, 0, 1).Format("2006-01-02"):
		return "tomorrow at " + clock
	}
	return ist.Format("Jan 2") + " at " + clock
}
