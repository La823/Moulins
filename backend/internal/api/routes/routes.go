package routes

import (
	"context"

	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/api/handlers"
	"github.com/lavanyaarora/server/internal/api/routehandlers/accountdeletion"
	aiUsageHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/aiusage"
	"github.com/lavanyaarora/server/internal/api/routehandlers/assignments"
	"github.com/lavanyaarora/server/internal/api/routehandlers/attendance"
	"github.com/lavanyaarora/server/internal/api/routehandlers/auth"
	bankStatementHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/bankstatements"
	dispatchHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/dispatch"
	"github.com/lavanyaarora/server/internal/api/routehandlers/broadcastlists"
	"github.com/lavanyaarora/server/internal/api/routehandlers/cart"
	"github.com/lavanyaarora/server/internal/api/routehandlers/categories"
	chequeHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/cheques"
	"github.com/lavanyaarora/server/internal/api/routehandlers/dailylogs"
	"github.com/lavanyaarora/server/internal/api/routehandlers/designfiles"
	"github.com/lavanyaarora/server/internal/api/routehandlers/dllookup"
	"github.com/lavanyaarora/server/internal/api/routehandlers/doctors"
	"github.com/lavanyaarora/server/internal/api/routehandlers/emailtemplates"
	etimeHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/etimeoffice"
	"github.com/lavanyaarora/server/internal/api/routehandlers/gstlookup"
	"github.com/lavanyaarora/server/internal/api/routehandlers/health"
	"github.com/lavanyaarora/server/internal/api/routehandlers/homecarousel"
	"github.com/lavanyaarora/server/internal/api/routehandlers/homefocus"
	"github.com/lavanyaarora/server/internal/api/routehandlers/homehighlights"
	"github.com/lavanyaarora/server/internal/api/routehandlers/hsncodes"
	"github.com/lavanyaarora/server/internal/api/routehandlers/jobs"
	"github.com/lavanyaarora/server/internal/api/routehandlers/learning"
	"github.com/lavanyaarora/server/internal/api/routehandlers/ledger"
	"github.com/lavanyaarora/server/internal/api/routehandlers/licencetypes"
	"github.com/lavanyaarora/server/internal/api/routehandlers/manufacturers"
	margedeHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/margede"
	"github.com/lavanyaarora/server/internal/api/routehandlers/margmaster"
	margsyncHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/margsync"
	"github.com/lavanyaarora/server/internal/api/routehandlers/meetings"
	"github.com/lavanyaarora/server/internal/api/routehandlers/messages"
	"github.com/lavanyaarora/server/internal/api/routehandlers/notifications"
	officialupdatesHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/officialupdates"
	retailersHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/retailers"
	"github.com/lavanyaarora/server/internal/api/routehandlers/orders"
	packingHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/packing"
	appVersionHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/appversion"
	"github.com/lavanyaarora/server/internal/api/routehandlers/payments"
	"github.com/lavanyaarora/server/internal/api/routehandlers/presentations"
	productragHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/productrag"
	"github.com/lavanyaarora/server/internal/api/routehandlers/products"
	"github.com/lavanyaarora/server/internal/api/routehandlers/productspec"
	"github.com/lavanyaarora/server/internal/api/routehandlers/purchaseordermaster"
	quotationHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/quotations"
	"github.com/lavanyaarora/server/internal/api/routehandlers/purchaseorders"
	"github.com/lavanyaarora/server/internal/api/routehandlers/requests"
	"github.com/lavanyaarora/server/internal/api/routehandlers/specialproducts"
	stockagentHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/stockagent"
	"github.com/lavanyaarora/server/internal/api/routehandlers/tags"
	"github.com/lavanyaarora/server/internal/api/routehandlers/team"
	"github.com/lavanyaarora/server/internal/api/routehandlers/transportmodes"
	"github.com/lavanyaarora/server/internal/api/routehandlers/transports"
	"github.com/lavanyaarora/server/internal/api/routehandlers/units"
	userauth "github.com/lavanyaarora/server/internal/api/routehandlers/userAuth"
	vectorsearchHandlers "github.com/lavanyaarora/server/internal/api/routehandlers/vectorsearch"
	"github.com/lavanyaarora/server/internal/api/routehandlers/visitors"
	"github.com/lavanyaarora/server/internal/api/routehandlers/warehouse"
	"github.com/lavanyaarora/server/internal/api/routehandlers/warehousezones"
	"github.com/lavanyaarora/server/internal/cache"
	"github.com/lavanyaarora/server/internal/middleware"
	"github.com/lavanyaarora/server/internal/services"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func RegisterRoutes(router *mux.Router, db *pgxpool.Pool, rdb *cache.Client, chatHub *services.ChatHub) {
	// removed team members' logins stop working (see middleware.RevokeUser)
	middleware.LoadRevokedUsers(context.Background(), db)

	// records request count/latency for every route matched below —
	// registered first so it wraps the whole router via mux's own
	// middleware chain (needs a matched route to read the path template)
	router.Use(middleware.Metrics)

	prometheus.MustRegister(middleware.NewDBPoolCollector(db))

	// health check
	router.HandleFunc("/health", health.Health).Methods("GET")

	// Prometheus scrape target — not proxied through the public nginx
	// vhost (see nginx.conf), only reachable inside the docker network.
	router.Handle("/metrics", promhttp.Handler()).Methods("GET")

	// chat websocket (authenticates itself via ?token= query param, since
	// browsers can't set an Authorization header on a WebSocket handshake)
	router.HandleFunc("/ws", messages.WebSocketHandler(db, chatHub)).Methods("GET")

	// public: the apps check for an update on open, before signing in
	router.HandleFunc("/app-version", appVersionHandlers.CheckHandler(db)).Methods("GET")

	// public auth routes
	router.HandleFunc("/auth/login", auth.LoginHandler(db)).Methods("POST")
	router.HandleFunc("/auth/google", auth.GoogleSignInHandler(db)).Methods("POST") // visitors sign up
	router.HandleFunc("/auth/forgot-password", auth.ForgotPasswordHandler(db)).Methods("POST")
	router.HandleFunc("/auth/reset-password", auth.ResetPasswordHandler(db)).Methods("POST")
	// a customer's order PDF, from the link in the WhatsApp message (token only)
	router.HandleFunc("/order-pdf/{token}", orders.PublicOrderPDFHandler(db)).Methods("GET")

	// public product routes
	router.HandleFunc("/products", products.ListProductsHandler(db, true, rdb)).Methods("GET")
	router.HandleFunc("/products/categories", categories.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/products/tags", tags.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/products/units", units.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/transports", transports.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/transport-modes", transportmodes.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/products/forms", products.ProductFormsHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/products/{id}", products.GetProductHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/home-highlights", homehighlights.GetHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/home-carousel", homecarousel.ListHandler(db, rdb)).Methods("GET")
	router.HandleFunc("/home-focus", homefocus.GetHandler(db, rdb)).Methods("GET")

	// careers — public (active postings, applying, resume upload)
	router.HandleFunc("/careers", jobs.ListHandler(db)).Methods("GET")
	router.HandleFunc("/careers/upload-url", jobs.UploadURLHandler()).Methods("POST")
	router.HandleFunc("/careers/{id}/apply", jobs.ApplyHandler(db)).Methods("POST")

	// protected routes (require valid JWT)
	protected := router.PathPrefix("").Subrouter()
	protected.Use(middleware.Auth)
	// visitors reach only /auth/me and their partnership request — see
	// middleware/visitor.go before adding a route they should have
	protected.Use(middleware.VisitorLimits)
	// retailers likewise reach only the routes in middleware/retailer.go
	protected.Use(middleware.RetailerLimits)

	protected.HandleFunc("/auth/me", auth.MeHandler(db, rdb)).Methods("GET")
	protected.HandleFunc("/visitor/partnership-request", visitors.MyRequestHandler(db)).Methods("GET")
	protected.HandleFunc("/visitor/partnership-request", visitors.CreateRequestHandler(db)).Methods("POST")
	protected.HandleFunc("/visitor/events", visitors.EventsHandler(db)).Methods("POST")
	protected.HandleFunc("/profile/transport-mode", userauth.UpdateMyTransportModeHandler(db, rdb)).Methods("PUT")
	protected.HandleFunc("/profile/address", userauth.UpdateMyAddressHandler(db, rdb)).Methods("PUT")
	protected.HandleFunc("/profile/address/billing-from-gst", userauth.SetBillingAddressFromGSTHandler(db, rdb)).Methods("POST")
	protected.HandleFunc("/profile/email", userauth.UpdateMyEmailHandler(db, rdb)).Methods("PUT")
	protected.HandleFunc("/profile/password", userauth.UpdateMyPasswordHandler(db, rdb)).Methods("PUT")
	protected.HandleFunc("/profile/balance", userauth.GetMyBalanceHandler(db)).Methods("GET")
	protected.HandleFunc("/profile/expected-payment", userauth.GetMyExpectedPaymentHandler(db)).Methods("GET")

	// order routes (any authenticated user, except doctors — catalog
	// browsing only, no ordering)
	protected.Handle("/orders", middleware.DenyRole("doctor")(orders.CreateOrderHandler(db))).Methods("POST")
	protected.HandleFunc("/orders", orders.ListMyOrdersHandler(db)).Methods("GET")
	protected.HandleFunc("/orders/{id}", orders.GetOrderHandler(db)).Methods("GET")

	// Retailers: shops a partner onboards, who order from the partner (role
	// checks inside each handler). Literal paths before /retailer-orders/{id}.
	protected.HandleFunc("/retailers", retailersHandlers.ListHandler(db)).Methods("GET")
	protected.HandleFunc("/retailers", retailersHandlers.CreateHandler(db)).Methods("POST")
	protected.HandleFunc("/retailers/{id}", retailersHandlers.UpdateHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailers/{id}", retailersHandlers.DeleteHandler(db)).Methods("DELETE")
	protected.HandleFunc("/retailers/{id}/reset-password", retailersHandlers.ResetPasswordHandler(db)).Methods("POST")
	protected.HandleFunc("/retailers/{id}/documents", retailersHandlers.ListDocumentsHandler(db)).Methods("GET")
	protected.HandleFunc("/retailers/{id}/documents", retailersHandlers.SaveDocumentHandler(db)).Methods("POST")
	protected.HandleFunc("/retailers/{id}/documents/{docId}", retailersHandlers.DeleteDocumentHandler(db)).Methods("DELETE")
	protected.HandleFunc("/retailer-orders", retailersHandlers.PlaceOrderHandler(db)).Methods("POST")
	protected.HandleFunc("/retailer-orders", retailersHandlers.ListMineHandler(db)).Methods("GET")
	protected.HandleFunc("/retailer-orders/incoming", retailersHandlers.ListIncomingHandler(db)).Methods("GET")
	protected.HandleFunc("/retailer-orders/{id}", retailersHandlers.GetOrderHandler(db)).Methods("GET")
	protected.HandleFunc("/retailer-orders/{id}/cancel", retailersHandlers.CancelHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailer-orders/{id}/accept", retailersHandlers.AcceptHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailer-orders/{id}/reject", retailersHandlers.RejectHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailer-orders/{id}/dispatch", retailersHandlers.DispatchHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailer-orders/{id}/deliver", retailersHandlers.DeliverHandler(db)).Methods("PUT")
	protected.HandleFunc("/retailer-orders/{id}/forward", retailersHandlers.ForwardHandler(db, orders.NotifyNewPartnerOrder)).Methods("POST")

	// employee: view own attendance
	protected.HandleFunc("/my-attendance", attendance.GetMyAttendanceHandler(db, rdb)).Methods("GET")
	protected.HandleFunc("/attendance-visibility", attendance.GetAttendanceVisibilityHandler(db, rdb)).Methods("GET")

	// Partner teams — sub-accounts, attendance, and daily logs. Role checks
	// (requester must be "partner" to manage a team, "team_member" for the
	// self-scoped daily-log endpoints) happen inside each handler rather
	// than via a permission subrouter, since this is partner-self-service,
	// not an admin/staff permission.
	// Literal /team/... routes must be registered before the wildcard
	// /team/{id} route below — gorilla/mux matches in registration order,
	// so /team/{id} would otherwise swallow GET /team/attendance and
	// GET /team/daily-logs (id="attendance"/"daily-logs") before they
	// ever reach their real handlers.
	protected.HandleFunc("/team", team.CreateTeamMemberHandler(db)).Methods("POST")
	protected.HandleFunc("/team", team.ListTeamMembersHandler(db)).Methods("GET")
	protected.HandleFunc("/team/attendance", attendance.PartnerMarkAttendanceHandler(db)).Methods("POST")
	protected.HandleFunc("/team/attendance", attendance.PartnerAttendanceByDateHandler(db)).Methods("GET")
	protected.HandleFunc("/team/attendance/{id}", attendance.PartnerDeleteAttendanceHandler(db)).Methods("DELETE")
	protected.HandleFunc("/team/daily-logs", dailylogs.GetTeamDailyLogsHandler(db)).Methods("GET")
	protected.HandleFunc("/team/visit-logs", dailylogs.GetTeamVisitLogsHandler(db)).Methods("GET")
	protected.HandleFunc("/team/{id}/attendance/month", attendance.PartnerAttendanceByMonthHandler(db)).Methods("GET")
	protected.HandleFunc("/team/{id}/daily-logs", dailylogs.GetTeamMemberDailyLogsHandler(db)).Methods("GET")
	protected.HandleFunc("/team/{id}/settings", team.GetSettingsHandler(db)).Methods("GET")
	protected.HandleFunc("/team/{id}/settings", team.SaveSettingsHandler(db)).Methods("PUT")
	protected.HandleFunc("/team/{id}", team.GetTeamMemberHandler(db)).Methods("GET")
	protected.HandleFunc("/team/{id}", team.UpdateTeamMemberHandler(db)).Methods("PUT")
	protected.HandleFunc("/team/{id}", team.DeleteTeamMemberHandler(db)).Methods("DELETE")
	protected.HandleFunc("/my-daily-log", dailylogs.SubmitMyDailyLogHandler(db)).Methods("POST")
	protected.HandleFunc("/my-daily-log", dailylogs.GetMyDailyLogsHandler(db)).Methods("GET")

	// notification inbox routes (any authenticated user)
	protected.HandleFunc("/notifications", notifications.ListMyNotificationsHandler(db)).Methods("GET")
	protected.HandleFunc("/notifications/{id}/read", notifications.MarkReadHandler(db)).Methods("PUT")
	protected.HandleFunc("/device-tokens", notifications.RegisterDeviceTokenHandler(db)).Methods("POST")

	// account deletion request routes (any authenticated user manages their own)
	protected.HandleFunc("/account/deletion-request", accountdeletion.CreateHandler(db)).Methods("POST")
	protected.HandleFunc("/account/deletion-request", accountdeletion.GetMyHandler(db)).Methods("GET")
	protected.HandleFunc("/account/deletion-request", accountdeletion.CancelHandler(db)).Methods("DELETE")

	// doctor routes (any authenticated user)
	protected.HandleFunc("/doctors", doctors.ListDoctorsHandler(db)).Methods("GET")
	protected.HandleFunc("/doctors", doctors.CreateDoctorHandler(db)).Methods("POST")
	protected.HandleFunc("/doctors/{id}", doctors.GetDoctorHandler(db)).Methods("GET")
	protected.HandleFunc("/doctors/{id}", doctors.UpdateDoctorHandler(db)).Methods("PUT")
	protected.HandleFunc("/doctors/{id}", doctors.DeleteDoctorHandler(db)).Methods("DELETE")
	protected.HandleFunc("/doctors/{id}/products", doctors.ListDoctorProductsHandler(db)).Methods("GET")
	protected.HandleFunc("/doctors/{id}/products", doctors.AddDoctorProductHandler(db)).Methods("POST")
	protected.HandleFunc("/doctors/{id}/products/{productId}", doctors.RemoveDoctorProductHandler(db)).Methods("DELETE")
	protected.HandleFunc("/doctors/{id}/last-meeting", doctors.UpdateDoctorLastMeetingHandler(db)).Methods("PUT")

	// doctor's own profile (doctor-role login only, but open to any
	// authenticated user — the handler scopes by user_id)
	protected.HandleFunc("/doctor/me", doctors.GetMyDoctorProfileHandler(db)).Methods("GET")
	protected.HandleFunc("/doctor/me", doctors.UpdateMyDoctorProfileHandler(db)).Methods("PUT")

	// cart routes (personal, not pooled across a team — scoped by the raw logged-in user id)
	protected.HandleFunc("/cart", cart.ListHandler(db)).Methods("GET")
	protected.HandleFunc("/cart", cart.ClearHandler(db)).Methods("DELETE")
	protected.HandleFunc("/cart/items", cart.AddHandler(db)).Methods("POST")
	protected.HandleFunc("/cart/items/{productId}", cart.UpdateHandler(db)).Methods("PATCH")
	protected.HandleFunc("/cart/items/{productId}", cart.DeleteHandler(db)).Methods("DELETE")

	// meeting routes (any authenticated user — partners and employees both own doctors/meetings)
	protected.HandleFunc("/meetings", meetings.CreateHandler(db)).Methods("POST")
	protected.HandleFunc("/meetings", meetings.ListHandler(db)).Methods("GET")
	protected.HandleFunc("/meetings/{id}", meetings.GetHandler(db)).Methods("GET")
	protected.HandleFunc("/meetings/{id}", meetings.UpdateHandler(db)).Methods("PUT")
	protected.HandleFunc("/meetings/{id}/status", meetings.UpdateStatusHandler(db)).Methods("PUT")
	protected.HandleFunc("/meetings/{id}/mom", meetings.UpdateMomHandler(db)).Methods("PUT")
	protected.HandleFunc("/meetings/{id}/assignee", meetings.UpdateAssigneeHandler(db)).Methods("PUT")
	protected.HandleFunc("/meetings/{id}/visit-log", meetings.CreateVisitLogHandler(db)).Methods("POST")
	protected.HandleFunc("/meetings/{id}/visit-log", meetings.ListVisitLogsHandler(db)).Methods("GET")
	protected.HandleFunc("/meetings/{id}", meetings.DeleteHandler(db)).Methods("DELETE")

	// request routes (any authenticated user)
	protected.HandleFunc("/requests", requests.CreateHandler(db)).Methods("POST")
	protected.HandleFunc("/requests", requests.ListHandler(db)).Methods("GET")

	// self-service assignment lookup (any authenticated user — clients see
	// their employees, employees see their clients; used for chat contacts)
	protected.HandleFunc("/my-assignments", assignments.MyAssignmentsHandler(db)).Methods("GET")
	protected.HandleFunc("/chat-contacts", assignments.ChatContactsHandler(db)).Methods("GET")

	// self-service ledger lookup (partner's own current ledger)
	protected.HandleFunc("/ledger", ledger.GetMyLedgerHandler(db)).Methods("GET")
	protected.HandleFunc("/my/marg-bills", margedeHandlers.MyBillsHandler(db)).Methods("GET")
	protected.HandleFunc("/my/marg-bills/{voucher}", margedeHandlers.MyBillHandler(db)).Methods("GET")

	// self-service payments (any authenticated user submits/views their own)
	protected.HandleFunc("/payments/upload-url", payments.UploadURLHandler()).Methods("POST")
	protected.HandleFunc("/payments", payments.CreateHandler(db)).Methods("POST")
	protected.HandleFunc("/payments", payments.ListMineHandler(db)).Methods("GET")

	// learning platform — browsing (any authenticated user)
	protected.HandleFunc("/learning/videos", learning.ListVideosHandler(db)).Methods("GET")
	protected.HandleFunc("/learning/playlists", learning.ListPlaylistsHandler(db)).Methods("GET")

	// product image downloads — gated behind login (any authenticated user)
	protected.HandleFunc("/products/images/{imgId}/download-url", products.DownloadImageHandler(db)).Methods("GET")

	// special products — a special-type customer's own private catalog
	// (auth-gated on the requester's own id inside the handlers)
	protected.HandleFunc("/special-products", specialproducts.ListMySpecialProductsHandler(db)).Methods("GET")
	protected.HandleFunc("/special-products/{id}", specialproducts.GetMySpecialProductHandler(db)).Methods("GET")

	// recently viewed products (any authenticated user)
	protected.HandleFunc("/products/{id}/view", products.RecordProductViewHandler(db)).Methods("POST")
	protected.HandleFunc("/recently-viewed", products.ListRecentlyViewedHandler(db)).Methods("GET")

	// favorite products (any authenticated user)
	protected.HandleFunc("/favorites", products.ListFavoritesHandler(db)).Methods("GET")
	protected.HandleFunc("/favorites/ids", products.ListFavoriteIDsHandler(db)).Methods("GET")
	protected.HandleFunc("/favorites/{id}", products.AddFavoriteHandler(db)).Methods("POST")
	protected.HandleFunc("/favorites/{id}", products.RemoveFavoriteHandler(db)).Methods("DELETE")

	// partner presentation decks (any authenticated user — team members
	// share their partner's decks via getUserID/ResolveOwnerID)
	protected.HandleFunc("/presentations", presentations.ListPresentationsHandler(db)).Methods("GET")
	protected.HandleFunc("/presentations", presentations.CreatePresentationHandler(db)).Methods("POST")
	protected.HandleFunc("/presentations/{id}", presentations.GetPresentationHandler(db)).Methods("GET")
	protected.HandleFunc("/presentations/{id}", presentations.UpdatePresentationHandler(db)).Methods("PUT")
	protected.HandleFunc("/presentations/{id}/slides", presentations.ReplaceSlidesHandler(db)).Methods("PUT")
	protected.HandleFunc("/presentations/{id}", presentations.DeletePresentationHandler(db)).Methods("DELETE")
	protected.HandleFunc("/doctors/{id}/generate-presentation", presentations.GenerateDefaultPresentationHandler(db)).Methods("POST")

	// chat routes (any authenticated user)
	protected.HandleFunc("/messages/upload-url", messages.UploadURLHandler()).Methods("POST")
	protected.HandleFunc("/messages/conversations", messages.ListConversationsHandler(db)).Methods("GET")
	protected.HandleFunc("/messages/thread/{conversationId}", messages.ThreadHistoryHandler(db)).Methods("GET")
	protected.HandleFunc("/messages/thread/{conversationId}/read", messages.MarkThreadReadHandler(db)).Methods("PUT")
	protected.HandleFunc("/messages/{userId}", messages.HistoryHandler(db)).Methods("GET")
	protected.HandleFunc("/messages/{userId}/read", messages.MarkReadHandler(db)).Methods("PUT")

	// onboarding routes (any authenticated user)
	onboardingHandler := handlers.NewOnboardingHandler(db)
	protected.HandleFunc("/onboarding/documents", onboardingHandler.UploadDocument).Methods("POST")
	protected.HandleFunc("/onboarding/licenses", onboardingHandler.CreateLicense).Methods("POST")
	protected.HandleFunc("/onboarding/licenses/{id}", onboardingHandler.UpdateLicense).Methods("PUT")
	protected.HandleFunc("/onboarding/licenses/{id}", onboardingHandler.DeleteLicense).Methods("DELETE")
	protected.HandleFunc("/onboarding/upload-url", onboardingHandler.GetUploadURL).Methods("POST")
	protected.HandleFunc("/onboarding/status", onboardingHandler.GetStatus).Methods("GET")

	// GST lookup — proxies the internal gst-scraper microservice so a
	// partner can verify their business details before submitting their
	// GST document.
	protected.HandleFunc("/gst-lookup/captcha", gstlookup.GetCaptchaHandler).Methods("GET")
	protected.HandleFunc("/gst-lookup/details", gstlookup.GetDetailsHandler).Methods("POST")

	// Drug license lookup — proxies the internal dl-scraper microservice.
	// No captcha step needed here, unlike GST.
	protected.HandleFunc("/dl-lookup/details", dllookup.GetDetailsHandler).Methods("GET")

	// Official updates from government websites (CDSCO, CBIC GST, GST
	// Council, DoP), read daily by the scheduler. Every admin and staff
	// member sees them and is notified of new ones.
	officialUpdatesStaff := protected.PathPrefix("/official-updates").Subrouter()
	officialUpdatesStaff.Use(middleware.StaffOnly)
	officialUpdatesStaff.HandleFunc("", officialupdatesHandlers.ListHandler(db)).Methods("GET")
	officialUpdatesStaff.HandleFunc("/check", officialupdatesHandlers.CheckHandler(db)).Methods("POST")

	// admin-only routes — nothing permission-gated lives here anymore
	// except things too sensitive to delegate (creating admin/staff logins
	// via /createuser is intentionally not exposed to permission-holders).
	// cheques (cheque writer, register, to pay, book, ledger): seeing them needs
	// cheques_view, making or changing them cheques_edit; admins always can.
	// Was admin-only. The routes are defined below, among the admin ones.
	chequesView := protected.PathPrefix("/admin").Subrouter()
	chequesView.Use(middleware.StaffOnly)
	chequesView.Use(middleware.RequirePermission(db, "cheques_view", rdb))
	chequesEdit := protected.PathPrefix("/admin").Subrouter()
	chequesEdit.Use(middleware.StaffOnly)
	chequesEdit.Use(middleware.RequirePermission(db, "cheques_edit", rdb))

	admin := protected.PathPrefix("/admin").Subrouter()
	admin.Use(middleware.AdminOnly)

	admin.HandleFunc("/users", userauth.GetLastUsersHandler(db)).Methods("GET")
	admin.HandleFunc("/vector-search/backfill", vectorsearchHandlers.BackfillHandler(db)).Methods("POST")
	admin.HandleFunc("/vector-search/ask", vectorsearchHandlers.AskHandler(db)).Methods("POST")
	admin.HandleFunc("/product-assistant/ask", productragHandlers.AdminAskHandler(db, rdb)).Methods("POST")
	admin.HandleFunc("/product-assistant/reindex", productragHandlers.ReindexHandler(db)).Methods("POST")
	admin.HandleFunc("/stock-agent/ask", stockagentHandlers.AskHandler(db)).Methods("POST")
	admin.HandleFunc("/stock-agent/history", stockagentHandlers.HistoryHandler(db)).Methods("GET")
	admin.HandleFunc("/stock-agent/usage", stockagentHandlers.UsageHandler(db)).Methods("GET")
	// cheque writer: bank layouts and payees from the Marg ledger
	chequesView.HandleFunc("/cheques/profiles", chequeHandlers.ListProfilesHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/profiles", chequeHandlers.CreateProfilesHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/profiles/{id:[0-9]+}", chequeHandlers.UpdateProfileHandler(db)).Methods("PUT")
	chequesEdit.HandleFunc("/cheques/profiles/{id:[0-9]+}", chequeHandlers.DeleteProfileHandler(db)).Methods("DELETE")
	chequesView.HandleFunc("/cheques/payees", chequeHandlers.PayeesHandler(db)).Methods("GET")
	// cheque register: payments to suppliers, the POs they pay, POs still to pay
	chequesView.HandleFunc("/cheques/register", chequeHandlers.ListPaymentsHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/register", chequeHandlers.CreatePaymentHandler(db)).Methods("POST")
	chequesView.HandleFunc("/cheques/register/{id:[0-9]+}", chequeHandlers.GetPaymentHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/register/{id:[0-9]+}", chequeHandlers.UpdatePaymentHandler(db)).Methods("PUT")
	chequesEdit.HandleFunc("/cheques/register/{id:[0-9]+}/status", chequeHandlers.SetStatusHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/register/{id:[0-9]+}/remarks", chequeHandlers.AddRemarkHandler(db)).Methods("POST")
	chequesView.HandleFunc("/cheques/queue", chequeHandlers.QueueHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/queue/printed", chequeHandlers.PrintedHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/queue/number", chequeHandlers.NumberQueueHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/queue/order", chequeHandlers.ReorderQueueHandler(db)).Methods("PUT")
	chequesEdit.HandleFunc("/cheques/queue/{id:[0-9]+}", chequeHandlers.RemoveFromQueueHandler(db)).Methods("DELETE")
	chequesView.HandleFunc("/cheques/bills", chequeHandlers.BillsHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/bills/month-totals", chequeHandlers.MonthBillTotalsHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/activity", chequeHandlers.ActivityHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/bills/settings", chequeHandlers.BillChequeSettingsHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/bills/settings", chequeHandlers.SetBillChequeSettingsHandler(db)).Methods("PUT")
	chequesEdit.HandleFunc("/cheques/bills/cheque", chequeHandlers.MakeBillChequeHandler(db)).Methods("POST")
	// remarks on bills, debit notes made here, one supplier's side panel
	chequesEdit.HandleFunc("/cheques/bills/remarks", chequeHandlers.AddBillRemarkHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/bills/remarks/{id:[0-9]+}", chequeHandlers.DeleteBillRemarkHandler(db)).Methods("DELETE")
	chequesEdit.HandleFunc("/cheques/debit-notes", chequeHandlers.CreateDebitNoteHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/debit-notes/{id:[0-9]+}/cancel", chequeHandlers.CancelDebitNoteHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/debit-notes/{id:[0-9]+}/link", chequeHandlers.LinkDebitNoteHandler(db)).Methods("POST")
	chequesView.HandleFunc("/cheques/supplier", chequeHandlers.SupplierPanelHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/owed", chequeHandlers.OwedHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/debit-notes", chequeHandlers.ListDebitNotesHandler(db)).Methods("GET")
	// every cheque of a bank in number order, gaps filled from here
	chequesView.HandleFunc("/cheques/book", chequeHandlers.ChequeBookHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/book/cancelled", chequeHandlers.AddCancelledLeafHandler(db)).Methods("POST")
	chequesView.HandleFunc("/cheques/summary", chequeHandlers.SummaryHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/months", chequeHandlers.MonthsHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/accounts", chequeHandlers.AccountsHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/account", chequeHandlers.AccountHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/ledger", chequeHandlers.ManufacturerLedgerHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/ledger/balances", chequeHandlers.LedgerBalancesHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/dues", chequeHandlers.DuesHandler(db)).Methods("GET")
	// bank statements read each day from HDFC's statement emails
	// AI calls: tokens, photo sizes, estimated cost (ai_usage)
	admin.HandleFunc("/ai-usage", aiUsageHandlers.ReportHandler(db)).Methods("GET")
	// app update prompts (migration 192)
	admin.HandleFunc("/app-versions", appVersionHandlers.ListHandler(db)).Methods("GET")
	admin.HandleFunc("/app-versions/remind-old", appVersionHandlers.RemindOldHandler(db)).Methods("POST")
	admin.HandleFunc("/app-versions/{app}/{platform}", appVersionHandlers.UpdateHandler(db)).Methods("PUT")
	// viewing is also open to employees with bank_statements_view (see bankStatementsStaff); "check now" stays admin-only
	admin.HandleFunc("/bank-statements/check", bankStatementHandlers.CheckHandler(db)).Methods("POST")
	chequesEdit.HandleFunc("/cheques/dues/from", chequeHandlers.SetDuesFromHandler(db)).Methods("PUT")
	chequesView.HandleFunc("/cheques/invoices", chequeHandlers.FindInvoicesHandler(db)).Methods("GET")
	chequesView.HandleFunc("/cheques/suppliers", chequeHandlers.SuppliersHandler(db)).Methods("GET")
	chequesEdit.HandleFunc("/cheques/suppliers/{id}/credit-days", chequeHandlers.SetCreditDaysHandler(db)).Methods("PUT")
	chequesEdit.HandleFunc("/cheques/suppliers/{id}/marg", chequeHandlers.LinkMargHandler(db)).Methods("PUT")
	chequesView.HandleFunc("/cheques/marg-parties", chequeHandlers.MargPartiesHandler(db)).Methods("GET")

	// staff routes — employee management
	employeesViewStaff := protected.PathPrefix("/admin").Subrouter()
	employeesViewStaff.Use(middleware.StaffOnly)
	employeesViewStaff.Use(middleware.RequirePermission(db, "employees_view", rdb))
	employeesViewStaff.HandleFunc("/employees", userauth.GetEmployeesHandler(db)).Methods("GET")
	employeesViewStaff.HandleFunc("/employees/{id}", userauth.GetEmployeeDetailHandler(db)).Methods("GET")
	employeesViewStaff.HandleFunc("/employees/{id}/permissions", userauth.GetPermissionsHandler(db)).Methods("GET")
	employeesViewStaff.HandleFunc("/employees/{id}/audit-log", userauth.GetEmployeeAuditLogHandler(db)).Methods("GET")
	employeesViewStaff.HandleFunc("/staff-roles", userauth.ListStaffRolesHandler(db)).Methods("GET")
	// the permission names, for the permission editors (was admin-only)
	employeesViewStaff.HandleFunc("/permissions", userauth.ListAvailablePermissionsHandler()).Methods("GET")

	employeesEditStaff := protected.PathPrefix("/admin").Subrouter()
	employeesEditStaff.Use(middleware.StaffOnly)
	employeesEditStaff.Use(middleware.RequirePermission(db, "employees_edit", rdb))
	employeesEditStaff.HandleFunc("/employees/{id}/password", userauth.UpdateEmployeePasswordHandler(db, rdb)).Methods("PUT")
	employeesEditStaff.HandleFunc("/employees/{id}/email", userauth.UpdateEmployeeEmailHandler(db, rdb)).Methods("PUT")
	employeesEditStaff.HandleFunc("/employees/{id}/permissions", userauth.SetPermissionsHandler(db, rdb)).Methods("PUT")
	employeesEditStaff.HandleFunc("/employees/{id}/role", userauth.UpdateEmployeeRoleHandler(db, rdb)).Methods("PUT")
	// staff roles (migration 205): named sets of permissions given to employees
	employeesEditStaff.HandleFunc("/employees/{id}/staff-role", userauth.SetEmployeeStaffRoleHandler(db, rdb)).Methods("PUT")
	employeesEditStaff.HandleFunc("/staff-roles", userauth.SaveStaffRoleHandler(db, rdb)).Methods("POST")
	employeesEditStaff.HandleFunc("/staff-roles/{id:[0-9]+}", userauth.SaveStaffRoleHandler(db, rdb)).Methods("PUT")
	employeesEditStaff.HandleFunc("/staff-roles/{id:[0-9]+}", userauth.DeleteStaffRoleHandler(db, rdb)).Methods("DELETE")

	employeesDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	employeesDeleteStaff.Use(middleware.StaffOnly)
	employeesDeleteStaff.Use(middleware.RequirePermission(db, "employees_delete", rdb))
	employeesDeleteStaff.HandleFunc("/employees/{id}", userauth.DeleteEmployeeHandler(db, rdb)).Methods("DELETE")

	// staff routes — admin account list (view only, no separate admin
	// management surface exists beyond the employees/{id}/role promotion)
	adminsViewStaff := protected.PathPrefix("/admin").Subrouter()
	adminsViewStaff.Use(middleware.StaffOnly)
	adminsViewStaff.Use(middleware.RequirePermission(db, "admins_view", rdb))
	adminsViewStaff.HandleFunc("/admins", userauth.GetAdminsHandler(db)).Methods("GET")

	// staff routes — Marg ERP master-data sync (products + party ledgers)
	margMasterEditStaff := protected.PathPrefix("/admin").Subrouter()
	margMasterEditStaff.Use(middleware.StaffOnly)
	margMasterEditStaff.Use(middleware.RequirePermission(db, "marg_master_edit", rdb))
	margMasterEditStaff.HandleFunc("/marg-sync/trigger", margsyncHandlers.TriggerHandler(db)).Methods("POST")

	// staff routes — Marg master data viewer (synced products/party ledgers)
	margMasterStaff := protected.PathPrefix("/admin").Subrouter()
	margMasterStaff.Use(middleware.StaffOnly)
	margMasterStaff.Use(middleware.RequirePermission(db, "marg_master_view", rdb))
	margMasterStaff.HandleFunc("/marg-products", margmaster.ListProductsHandler(db)).Methods("GET")
	margMasterStaff.HandleFunc("/marg-parties", margmaster.ListPartiesHandler(db)).Methods("GET")
	margMasterStaff.HandleFunc("/marg-sync/status", margsyncHandlers.StatusHandler(db)).Methods("GET")
	margMasterStaff.HandleFunc("/marg-sync/runs/{id}", margsyncHandlers.RunHandler(db)).Methods("GET")

	// staff routes — Marg bills, accounts, stock and analysis (Corporate EDE
	// data). Each area has its own permission, none granted to employees by
	// default: admins see everything, employees only what's switched on for
	// them on the Employees page.
	margBillsSyncStaff := protected.PathPrefix("/admin").Subrouter()
	margBillsSyncStaff.Use(middleware.StaffOnly)
	margBillsSyncStaff.Use(middleware.RequirePermission(db, "marg_bills_sync", rdb))
	margBillsSyncStaff.HandleFunc("/marg-bills-sync/trigger", margedeHandlers.TriggerHandler(db)).Methods("POST")

	// Bill lists and bill details are also how the account, stock and
	// partner pages show their bills, so any of those permissions reads them.
	margBillsReadStaff := protected.PathPrefix("/admin").Subrouter()
	margBillsReadStaff.Use(middleware.StaffOnly)
	margBillsReadStaff.Use(middleware.RequireAnyPermission(db, []string{
		"marg_bills_view", "marg_accounts_view", "marg_stock_view", "partner_bills_view",
	}, rdb))
	margBillsReadStaff.HandleFunc("/marg-bills", margedeHandlers.ListBillsHandler(db)).Methods("GET")
	margBillsReadStaff.HandleFunc("/marg-bills/{voucher}", margedeHandlers.GetBillHandler(db)).Methods("GET")
	margBillsReadStaff.HandleFunc("/marg-bills/{voucher}/pdf", margedeHandlers.BillPDFHandler(db)).Methods("GET")

	margBillsStaff := protected.PathPrefix("/admin").Subrouter()
	margBillsStaff.Use(middleware.StaffOnly)
	margBillsStaff.Use(middleware.RequirePermission(db, "marg_bills_view", rdb))
	margBillsStaff.HandleFunc("/marg-bills-sync/status", margedeHandlers.StatusHandler(db)).Methods("GET")
	margBillsStaff.HandleFunc("/marg-bills-sync/runs/{id}", margedeHandlers.RunHandler(db)).Methods("GET")

	margAccountsStaff := protected.PathPrefix("/admin").Subrouter()
	margAccountsStaff.Use(middleware.StaffOnly)
	margAccountsStaff.Use(middleware.RequirePermission(db, "marg_accounts_view", rdb))
	margAccountsStaff.HandleFunc("/marg-ledger", margedeHandlers.ListLedgerHandler(db)).Methods("GET")
	margAccountsStaff.HandleFunc("/marg-ledger/{code}", margedeHandlers.GetPartyHandler(db)).Methods("GET")
	// past years from Marg's Day Book export, kept apart from the live sync
	margAccountsStaff.HandleFunc("/marg-daybook", margedeHandlers.ListDaybookHandler(db)).Methods("GET")
	margAccountsStaff.HandleFunc("/marg-daybook/parties", margedeHandlers.ListDaybookPartiesHandler(db)).Methods("GET")
	margAccountsStaff.HandleFunc("/marg-daybook/parties/{code}", margedeHandlers.GetDaybookPartyHandler(db)).Methods("GET")
	margAccountsStaff.HandleFunc("/marg-ledger/{code}/products", margedeHandlers.PartyProductsHandler(db)).Methods("GET")

	margStockStaff := protected.PathPrefix("/admin").Subrouter()
	margStockStaff.Use(middleware.StaffOnly)
	margStockStaff.Use(middleware.RequirePermission(db, "marg_stock_view", rdb))
	margStockStaff.HandleFunc("/marg-stock", margedeHandlers.ListStockHandler(db)).Methods("GET")
	margStockStaff.HandleFunc("/marg-stock/batches/{id}", margedeHandlers.BatchHistoryHandler(db)).Methods("GET")

	margAnalysisStaff := protected.PathPrefix("/admin").Subrouter()
	margAnalysisStaff.Use(middleware.StaffOnly)
	margAnalysisStaff.Use(middleware.RequirePermission(db, "marg_analysis_view", rdb))
	margAnalysisStaff.HandleFunc("/marg-analysis/parties", margedeHandlers.AnalysisPartiesHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/daily", margedeHandlers.DailyHandler(db, rdb)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/products", margedeHandlers.AnalysisProductsHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/products/{pid}", margedeHandlers.AnalysisProductHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/products/{pid:[0-9]+}/expiry", margedeHandlers.ProductExpiryHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/monthly", margedeHandlers.AnalysisMonthlyHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/monthly-companies", margedeHandlers.CompanyMonthlyHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/forms", margedeHandlers.FormSalesHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/customer-ratings", margedeHandlers.CustomerRatingsHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/years/monthly", margedeHandlers.AnalysisYearsMonthlyHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/years/customers", margedeHandlers.AnalysisYearsCustomersHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/best-months", margedeHandlers.AnalysisBestMonthsHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/slipping", margedeHandlers.AnalysisSlippingHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/cities", margedeHandlers.AnalysisCitiesHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/not-selling", margedeHandlers.AnalysisNotSellingHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/demand", margedeHandlers.AnalysisDemandHandler(db)).Methods("GET")
	margAnalysisStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/history", margedeHandlers.DemandHistoryHandler(db)).Methods("GET")

	// Working through the demand list: link POs, snooze, remarks.
	margDemandStaff := protected.PathPrefix("/admin").Subrouter()
	margDemandStaff.Use(middleware.StaffOnly)
	margDemandStaff.Use(middleware.RequirePermission(db, "marg_demand_edit", rdb))
	margDemandStaff.HandleFunc("/marg-analysis/demand/po-search", margedeHandlers.DemandPOSearchHandler(db)).Methods("GET")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/pos", margedeHandlers.DemandLinkPOHandler(db)).Methods("POST")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/pos/{linkId:[0-9]+}", margedeHandlers.DemandUnlinkPOHandler(db)).Methods("DELETE")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/remarks", margedeHandlers.DemandAddRemarkHandler(db)).Methods("POST")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/remarks/{id:[0-9]+}", margedeHandlers.DemandDeleteRemarkHandler(db)).Methods("DELETE")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/snooze", margedeHandlers.DemandSnoozeHandler(db)).Methods("POST")
	margDemandStaff.HandleFunc("/marg-analysis/demand/{pid:[0-9]+}/unsnooze", margedeHandlers.DemandUnsnoozeHandler(db)).Methods("POST")

	partnerBillsStaff := protected.PathPrefix("/admin").Subrouter()
	partnerBillsStaff.Use(middleware.StaffOnly)
	partnerBillsStaff.Use(middleware.RequirePermission(db, "partner_bills_view", rdb))
	partnerBillsStaff.HandleFunc("/partners/{id}/marg-bills", margedeHandlers.PartnerBillsHandler(db)).Methods("GET")
	partnerBillsStaff.HandleFunc("/partners/{id}/product-trend", margedeHandlers.PartnerProductTrendHandler(db)).Methods("GET")
	partnerBillsStaff.HandleFunc("/partners/{id}/products", margedeHandlers.PartnerProductsHandler(db)).Methods("GET")

	// staff routes — warehouse layout editor (ported from the standalone
	// editor's Python persistence layer; see backend/warehouse_layout_editor)
	warehouseViewStaff := protected.PathPrefix("/admin").Subrouter()
	warehouseViewStaff.Use(middleware.StaffOnly)
	warehouseViewStaff.Use(middleware.RequirePermission(db, "warehouse_view", rdb))
	warehouseViewStaff.HandleFunc("/warehouse/layouts", warehouse.ListLayoutsHandler(db)).Methods("GET")
	warehouseViewStaff.HandleFunc("/warehouse/layouts/{name}", warehouse.GetLayoutHandler(db)).Methods("GET")
	warehouseViewStaff.HandleFunc("/warehouse/bin-types", warehouse.ListBinTypesHandler(db)).Methods("GET")
	warehouseViewStaff.HandleFunc("/warehouse/layouts/{name}/assignments", warehouse.ListAssignmentsHandler(db)).Methods("GET")
	warehouseViewStaff.HandleFunc("/warehouse/layouts/{name}/qrcode/{locationType}/{locationKey}", warehouse.QRCodeHandler(db)).Methods("GET")

	warehouseEditStaff := protected.PathPrefix("/admin").Subrouter()
	warehouseEditStaff.Use(middleware.StaffOnly)
	warehouseEditStaff.Use(middleware.RequirePermission(db, "warehouse_edit", rdb))
	warehouseEditStaff.HandleFunc("/warehouse/layouts/{name}", warehouse.SaveLayoutHandler(db)).Methods("PUT")
	warehouseEditStaff.HandleFunc("/warehouse/layouts/{name}", warehouse.DeleteLayoutHandler(db)).Methods("DELETE")
	warehouseEditStaff.HandleFunc("/warehouse/bin-types/{name}", warehouse.SaveBinTypeHandler(db)).Methods("PUT")
	warehouseEditStaff.HandleFunc("/warehouse/bin-types/{name}", warehouse.DeleteBinTypeHandler(db)).Methods("DELETE")
	warehouseEditStaff.HandleFunc("/warehouse/layouts/{name}/assignments/{locationType}/{locationKey}/{slot}", warehouse.SaveAssignmentHandler(db)).Methods("PUT")
	warehouseEditStaff.HandleFunc("/warehouse/layouts/{name}/assignments/{locationType}/{locationKey}/{slot}", warehouse.DeleteAssignmentHandler(db)).Methods("DELETE")

	// staff routes — client-employee assignments
	assignmentsViewStaff := protected.PathPrefix("/admin").Subrouter()
	assignmentsViewStaff.Use(middleware.StaffOnly)
	assignmentsViewStaff.Use(middleware.RequirePermission(db, "assignments_view", rdb))
	assignmentsViewStaff.HandleFunc("/assignments", assignments.ListAllHandler(db)).Methods("GET")
	assignmentsViewStaff.HandleFunc("/clients/{id}/employees", assignments.ListForClientHandler(db)).Methods("GET")
	assignmentsViewStaff.HandleFunc("/employees/{id}/clients", assignments.ListForEmployeeHandler(db)).Methods("GET")

	assignmentsEditStaff := protected.PathPrefix("/admin").Subrouter()
	assignmentsEditStaff.Use(middleware.StaffOnly)
	assignmentsEditStaff.Use(middleware.RequirePermission(db, "assignments_edit", rdb))
	assignmentsEditStaff.HandleFunc("/clients/{id}/employees", assignments.AssignHandler(db)).Methods("POST")

	assignmentsDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	assignmentsDeleteStaff.Use(middleware.StaffOnly)
	assignmentsDeleteStaff.Use(middleware.RequirePermission(db, "assignments_delete", rdb))
	assignmentsDeleteStaff.HandleFunc("/clients/{id}/employees/{employeeId}", assignments.RemoveHandler(db)).Methods("DELETE")

	// staff routes — attendance
	attendanceViewStaff := protected.PathPrefix("/admin").Subrouter()
	attendanceViewStaff.Use(middleware.StaffOnly)
	attendanceViewStaff.Use(middleware.RequirePermission(db, "attendance_view", rdb))
	attendanceViewStaff.HandleFunc("/attendance", attendance.GetAttendanceByDateHandler(db)).Methods("GET")
	attendanceViewStaff.HandleFunc("/attendance/month", attendance.GetAttendanceByMonthHandler(db)).Methods("GET")

	attendanceEditStaff := protected.PathPrefix("/admin").Subrouter()
	attendanceEditStaff.Use(middleware.StaffOnly)
	attendanceEditStaff.Use(middleware.RequirePermission(db, "attendance_edit", rdb))
	attendanceEditStaff.HandleFunc("/attendance", attendance.MarkAttendanceHandler(db)).Methods("POST")

	attendanceDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	attendanceDeleteStaff.Use(middleware.StaffOnly)
	attendanceDeleteStaff.Use(middleware.RequirePermission(db, "attendance_delete", rdb))
	attendanceDeleteStaff.HandleFunc("/attendance/{id}", attendance.DeleteAttendanceHandler(db)).Methods("DELETE")

	// staff routes — biometric attendance pulled from eTimeOffice (separate
	// from the manual attendance above)
	etimeViewStaff := protected.PathPrefix("/admin/etime").Subrouter()
	etimeViewStaff.Use(middleware.StaffOnly)
	etimeViewStaff.Use(middleware.RequirePermission(db, "etime_view", rdb))
	etimeViewStaff.HandleFunc("/status", etimeHandlers.StatusHandler(db)).Methods("GET")
	etimeViewStaff.HandleFunc("/day", etimeHandlers.DayHandler(db)).Methods("GET")
	etimeViewStaff.HandleFunc("/month", etimeHandlers.MonthHandler(db)).Methods("GET")
	etimeViewStaff.HandleFunc("/punches", etimeHandlers.PunchesHandler(db)).Methods("GET")
	etimeViewStaff.HandleFunc("/employees", etimeHandlers.EmployeesHandler(db)).Methods("GET")
	etimeViewStaff.HandleFunc("/employees/{code}/month", etimeHandlers.EmployeeMonthHandler(db)).Methods("GET")

	etimeEditStaff := protected.PathPrefix("/admin/etime").Subrouter()
	etimeEditStaff.Use(middleware.StaffOnly)
	etimeEditStaff.Use(middleware.RequirePermission(db, "etime_edit", rdb))
	etimeEditStaff.HandleFunc("/sync", etimeHandlers.SyncHandler(db)).Methods("POST")
	etimeEditStaff.HandleFunc("/employees/{code}", etimeHandlers.UpdateEmployeeHandler(db)).Methods("PUT")
	etimeEditStaff.HandleFunc("/staff-logins", etimeHandlers.StaffLoginsHandler(db)).Methods("GET")
	etimeEditStaff.HandleFunc("/leaves-per-month", etimeHandlers.SetAllAllowanceHandler(db)).Methods("PUT")

	// Leave on top of the biometric attendance: admins see and decide
	// requests, and can record leave for staff who have no login.
	leavesViewStaff := protected.PathPrefix("/admin/etime").Subrouter()
	leavesViewStaff.Use(middleware.StaffOnly)
	leavesViewStaff.Use(middleware.RequirePermission(db, "leaves_view", rdb))
	leavesViewStaff.HandleFunc("/leaves", etimeHandlers.ListLeavesHandler(db)).Methods("GET")
	leavesViewStaff.HandleFunc("/missed-punches", etimeHandlers.ListMissedPunchesHandler(db)).Methods("GET")
	leavesViewStaff.HandleFunc("/employees/{code}/balance", etimeHandlers.BalanceHandler(db)).Methods("GET")

	leavesEditStaff := protected.PathPrefix("/admin/etime").Subrouter()
	leavesEditStaff.Use(middleware.StaffOnly)
	leavesEditStaff.Use(middleware.RequirePermission(db, "leaves_edit", rdb))
	leavesEditStaff.HandleFunc("/leaves", etimeHandlers.AdminAddLeaveHandler(db)).Methods("POST")
	leavesEditStaff.HandleFunc("/leaves/{id}/approve", etimeHandlers.ApproveLeaveHandler(db)).Methods("POST")
	leavesEditStaff.HandleFunc("/leaves/{id}/reject", etimeHandlers.RejectLeaveHandler(db)).Methods("POST")
	leavesEditStaff.HandleFunc("/leaves/{id}/cancel", etimeHandlers.AdminCancelLeaveHandler(db)).Methods("POST")
	leavesEditStaff.HandleFunc("/missed-punches/{id}/approve", etimeHandlers.DecideMissedPunchHandler(db, true)).Methods("POST")
	leavesEditStaff.HandleFunc("/missed-punches/{id}/reject", etimeHandlers.DecideMissedPunchHandler(db, false)).Methods("POST")

	// Staff self-service: their own leave and scanner attendance, for any
	// staff login linked to a scanner employee.
	etimeMe := protected.PathPrefix("/etime/me").Subrouter()
	etimeMe.Use(middleware.StaffOnly)
	etimeMe.HandleFunc("", etimeHandlers.MeHandler(db)).Methods("GET")
	etimeMe.HandleFunc("/month", etimeHandlers.MyMonthHandler(db)).Methods("GET")
	etimeMe.HandleFunc("/leaves", etimeHandlers.ApplyLeaveHandler(db)).Methods("POST")
	etimeMe.HandleFunc("/leaves/{id}/cancel", etimeHandlers.CancelMyLeaveHandler(db)).Methods("POST")
	etimeMe.HandleFunc("/missed-punches", etimeHandlers.MyMissedPunchesHandler(db)).Methods("GET")
	etimeMe.HandleFunc("/missed-punches", etimeHandlers.LogMissedPunchHandler(db)).Methods("POST")
	etimeMe.HandleFunc("/missed-punches/{id}/cancel", etimeHandlers.CancelMyMissedPunchHandler(db)).Methods("POST")

	// staff routes — settings
	settingsViewStaff := protected.PathPrefix("/admin").Subrouter()
	settingsViewStaff.Use(middleware.StaffOnly)
	settingsViewStaff.Use(middleware.RequirePermission(db, "settings_view", rdb))
	settingsViewStaff.HandleFunc("/settings", attendance.GetSettingsHandler(db, rdb)).Methods("GET")

	settingsEditStaff := protected.PathPrefix("/admin").Subrouter()
	settingsEditStaff.Use(middleware.StaffOnly)
	settingsEditStaff.Use(middleware.RequirePermission(db, "settings_edit", rdb))
	settingsEditStaff.HandleFunc("/settings", attendance.UpdateSettingsHandler(db, rdb)).Methods("PUT")

	// staff routes — email/whatsapp templates
	emailTemplatesViewStaff := protected.PathPrefix("/admin").Subrouter()
	emailTemplatesViewStaff.Use(middleware.StaffOnly)
	emailTemplatesViewStaff.Use(middleware.RequirePermission(db, "email_templates_view", rdb))
	emailTemplatesViewStaff.HandleFunc("/email-templates", emailtemplates.ListHandler(db)).Methods("GET")
	emailTemplatesViewStaff.HandleFunc("/email-templates/{key}", emailtemplates.GetHandler(db)).Methods("GET")

	emailTemplatesEditStaff := protected.PathPrefix("/admin").Subrouter()
	emailTemplatesEditStaff.Use(middleware.StaffOnly)
	emailTemplatesEditStaff.Use(middleware.RequirePermission(db, "email_templates_edit", rdb))
	emailTemplatesEditStaff.HandleFunc("/email-templates/{key}", emailtemplates.UpdateHandler(db)).Methods("PUT")

	// staff routes — manufacturers
	manufacturersViewStaff := protected.PathPrefix("/admin").Subrouter()
	manufacturersViewStaff.Use(middleware.StaffOnly)
	manufacturersViewStaff.Use(middleware.RequirePermission(db, "manufacturers_view", rdb))
	manufacturersViewStaff.HandleFunc("/manufacturers", manufacturers.ListHandler(db, rdb)).Methods("GET")
	manufacturersViewStaff.HandleFunc("/manufacturers/{id}", manufacturers.GetHandler(db)).Methods("GET")

	manufacturersEditStaff := protected.PathPrefix("/admin").Subrouter()
	manufacturersEditStaff.Use(middleware.StaffOnly)
	manufacturersEditStaff.Use(middleware.RequirePermission(db, "manufacturers_edit", rdb))
	manufacturersEditStaff.HandleFunc("/manufacturers", manufacturers.CreateHandler(db, rdb)).Methods("POST")
	manufacturersEditStaff.HandleFunc("/manufacturers/{id}", manufacturers.UpdateHandler(db, rdb)).Methods("PUT")

	manufacturersDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	manufacturersDeleteStaff.Use(middleware.StaffOnly)
	manufacturersDeleteStaff.Use(middleware.RequirePermission(db, "manufacturers_delete", rdb))
	manufacturersDeleteStaff.HandleFunc("/manufacturers/{id}", manufacturers.DeleteHandler(db, rdb)).Methods("DELETE")

	// staff routes — "last PO for this product" lookup, used by the
	// new-PO form's preview/prefill. purchase_orders (the table this
	// package used to CRUD against) has been dropped — see migration 114
	// and purchase order master below, which is where POs actually live.
	purchaseOrdersViewStaff := protected.PathPrefix("/admin").Subrouter()
	purchaseOrdersViewStaff.Use(middleware.StaffOnly)
	purchaseOrdersViewStaff.Use(middleware.RequirePermission(db, "purchase_orders_view", rdb))
	purchaseOrdersViewStaff.HandleFunc("/purchase-orders/last-by-product", purchaseorders.LastByProductHandler(db)).Methods("GET")

	// staff routes — purchase order master. Originally a read-only import
	// of the old spreadsheet (migration 108); this is now the single
	// table new POs are created into (see CreateHandler) — the separate
	// purchase_orders table has been dropped (migration 114).
	purchaseOrderMasterViewStaff := protected.PathPrefix("/admin").Subrouter()
	purchaseOrderMasterViewStaff.Use(middleware.StaffOnly)
	purchaseOrderMasterViewStaff.Use(middleware.RequirePermission(db, "purchase_orders_view", rdb))
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master", purchaseordermaster.ListHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/catalog-products", purchaseordermaster.CatalogProductsHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/catalog-products/{productId}", purchaseordermaster.CatalogProductHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/product-names", purchaseordermaster.SearchProductNamesHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/active", purchaseordermaster.ListActiveHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/specifications", purchaseordermaster.ListSpecificationsHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/{id}/emails", purchaseordermaster.GetEmailsHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/{id}/logs", purchaseordermaster.LogsHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/{id}/pdf", purchaseordermaster.PDFHandler(db)).Methods("GET")
	purchaseOrderMasterViewStaff.HandleFunc("/purchase-order-master/{id}/revisions", purchaseordermaster.RevisionsHandler(db)).Methods("GET")

	purchaseOrderMasterEditStaff := protected.PathPrefix("/admin").Subrouter()
	purchaseOrderMasterEditStaff.Use(middleware.StaffOnly)
	purchaseOrderMasterEditStaff.Use(middleware.RequirePermission(db, "purchase_orders_edit", rdb))
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master", purchaseordermaster.CreateHandler(db)).Methods("POST")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/catalog-products/{productId}/specifications", purchaseordermaster.SaveCatalogProductSpecsHandler(db)).Methods("PUT")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/mrp-unit", purchaseordermaster.UpdateMrpUnitHandler(db)).Methods("PATCH")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/product-code", purchaseordermaster.UpdateProductCodeHandler(db)).Methods("PATCH")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/product-name", purchaseordermaster.UpdateProductNameHandler(db)).Methods("PATCH")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/composition", purchaseordermaster.UpdateCompositionHandler(db)).Methods("PATCH")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/specifications", purchaseordermaster.UpdateSpecificationsHandler(db)).Methods("PATCH")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/send-mail", purchaseordermaster.SendMailHandler(db)).Methods("POST")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/emails/reply", purchaseordermaster.ReplyToEmailHandler(db)).Methods("POST")
	purchaseOrderMasterEditStaff.HandleFunc("/purchase-order-master/{id}/revise", purchaseordermaster.ReviseHandler(db)).Methods("POST")

	// staff routes — Product Manufacturer Specification (PMS) config: define
	// product types, their specification fields, and dropdown field options.
	// Reuses the purchase_orders permissions since this configures a
	// PO-page feature, rather than introducing new permission codes.
	productSpecViewStaff := protected.PathPrefix("/admin").Subrouter()
	productSpecViewStaff.Use(middleware.StaffOnly)
	productSpecViewStaff.Use(middleware.RequirePermission(db, "purchase_orders_view", rdb))
	productSpecViewStaff.HandleFunc("/product-specs/types", productspec.ListTypesHandler(db)).Methods("GET")
	productSpecViewStaff.HandleFunc("/product-specs/products", productspec.ListProductSpecificationsHandler(db)).Methods("GET")
	productSpecViewStaff.HandleFunc("/product-specs/products/by-name", productspec.GetProductSpecByNameHandler(db)).Methods("GET")

	productSpecEditStaff := protected.PathPrefix("/admin").Subrouter()
	productSpecEditStaff.Use(middleware.StaffOnly)
	productSpecEditStaff.Use(middleware.RequirePermission(db, "purchase_orders_edit", rdb))
	productSpecEditStaff.HandleFunc("/product-specs/types/{id}/fields", productspec.CreateFieldHandler(db)).Methods("POST")
	productSpecEditStaff.HandleFunc("/product-specs/types/{id}/field-order", productspec.ReorderFieldsHandler(db)).Methods("PUT")
	productSpecEditStaff.HandleFunc("/product-specs/fields/{id}", productspec.DeleteFieldHandler(db)).Methods("DELETE")
	productSpecEditStaff.HandleFunc("/product-specs/fields/{id}", productspec.UpdateFieldHandler(db)).Methods("PATCH")
	productSpecEditStaff.HandleFunc("/product-specs/fields/{id}/options", productspec.CreateFieldOptionHandler(db)).Methods("POST")
	productSpecEditStaff.HandleFunc("/product-specs/products/{id}", productspec.UpdateProductSpecificationsHandler(db)).Methods("PATCH")
	productSpecEditStaff.HandleFunc("/product-specs/options/{id}", productspec.DeleteFieldOptionHandler(db)).Methods("DELETE")
	productSpecEditStaff.HandleFunc("/product-specs/options/{id}", productspec.UpdateFieldOptionHandler(db)).Methods("PATCH")
	productSpecEditStaff.HandleFunc("/product-specs/upload-url", productspec.UploadURLHandler()).Methods("POST")

	// staff routes — partnership requests from visitors (partners view/edit)
	partnershipViewStaff := protected.PathPrefix("/admin").Subrouter()
	partnershipViewStaff.Use(middleware.StaffOnly)
	partnershipViewStaff.Use(middleware.RequirePermission(db, "partners_view", rdb))
	partnershipViewStaff.HandleFunc("/partnership-requests", visitors.AdminListHandler(db)).Methods("GET")
	partnershipViewStaff.HandleFunc("/visitors", visitors.AdminVisitorsHandler(db)).Methods("GET")
	partnershipViewStaff.HandleFunc("/visitors/insights", visitors.AdminInsightsHandler(db)).Methods("GET")
	partnershipViewStaff.HandleFunc("/visitors/{id}", visitors.AdminVisitorHandler(db)).Methods("GET")
	partnershipEditStaff := protected.PathPrefix("/admin").Subrouter()
	partnershipEditStaff.Use(middleware.StaffOnly)
	partnershipEditStaff.Use(middleware.RequirePermission(db, "partners_edit", rdb))
	partnershipEditStaff.HandleFunc("/partnership-requests/{id}", visitors.AdminUpdateHandler(db)).Methods("PATCH")

	// staff routes — onboarding review (folded into partners view/edit,
	// since it's reviewing partner documents)
	onboardingViewStaff := protected.PathPrefix("/admin").Subrouter()
	onboardingViewStaff.Use(middleware.StaffOnly)
	onboardingViewStaff.Use(middleware.RequirePermission(db, "partners_view", rdb))
	onboardingViewStaff.HandleFunc("/onboarding", onboardingHandler.GetPendingPartners).Methods("GET")
	onboardingViewStaff.HandleFunc("/onboarding/partner/{userID}", onboardingHandler.GetPartnerOnboarding).Methods("GET")

	onboardingEditStaff := protected.PathPrefix("/admin").Subrouter()
	onboardingEditStaff.Use(middleware.StaffOnly)
	onboardingEditStaff.Use(middleware.RequirePermission(db, "partners_edit", rdb))
	onboardingEditStaff.HandleFunc("/onboarding/verify", onboardingHandler.VerifyDocument).Methods("PATCH")
	// Staff adding a partner's drug licence or GST on their behalf. Same
	// handlers as the partner's own upload routes; {userID} names the partner.
	onboardingEditStaff.HandleFunc("/partners/{userID}/documents", onboardingHandler.UploadDocument).Methods("POST")
	onboardingEditStaff.HandleFunc("/partners/{userID}/licenses", onboardingHandler.CreateLicense).Methods("POST")
	onboardingEditStaff.HandleFunc("/partners/{userID}/licenses/{id}", onboardingHandler.UpdateLicense).Methods("PUT")
	onboardingEditStaff.HandleFunc("/partners/{userID}/licenses/{id}", onboardingHandler.DeleteLicense).Methods("DELETE")

	// staff routes — homepage (highlights, carousel, areas of focus)
	homepageEditStaff := protected.PathPrefix("/admin").Subrouter()
	homepageEditStaff.Use(middleware.StaffOnly)
	homepageEditStaff.Use(middleware.RequirePermission(db, "homepage_edit", rdb))
	homepageEditStaff.HandleFunc("/home-highlights", homehighlights.UpdateHandler(db, rdb)).Methods("PUT")
	homepageEditStaff.HandleFunc("/home-highlights/upload-url", homehighlights.UploadURLHandler()).Methods("POST")
	homepageEditStaff.HandleFunc("/home-carousel", homecarousel.CreateHandler(db, rdb)).Methods("POST")
	homepageEditStaff.HandleFunc("/home-carousel/{position}", homecarousel.UpdateHandler(db, rdb)).Methods("PUT")
	homepageEditStaff.HandleFunc("/home-carousel/upload-url", homecarousel.UploadURLHandler()).Methods("POST")
	homepageEditStaff.HandleFunc("/home-focus", homefocus.UpdateSectionHandler(db, rdb)).Methods("PUT")
	homepageEditStaff.HandleFunc("/home-focus/cards/{position}", homefocus.UpdateCardHandler(db, rdb)).Methods("PUT")
	homepageEditStaff.HandleFunc("/home-focus/upload-url", homefocus.UploadURLHandler()).Methods("POST")

	homepageDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	homepageDeleteStaff.Use(middleware.StaffOnly)
	homepageDeleteStaff.Use(middleware.RequirePermission(db, "homepage_delete", rdb))
	homepageDeleteStaff.HandleFunc("/home-carousel/{position}", homecarousel.DeleteHandler(db, rdb)).Methods("DELETE")

	// staff routes — careers (job openings management)
	careersViewStaff := protected.PathPrefix("/admin").Subrouter()
	careersViewStaff.Use(middleware.StaffOnly)
	careersViewStaff.Use(middleware.RequirePermission(db, "careers_view", rdb))
	careersViewStaff.HandleFunc("/careers", jobs.AdminListHandler(db)).Methods("GET")
	careersViewStaff.HandleFunc("/careers/{id}/applications", jobs.ListApplicationsHandler(db)).Methods("GET")

	careersEditStaff := protected.PathPrefix("/admin").Subrouter()
	careersEditStaff.Use(middleware.StaffOnly)
	careersEditStaff.Use(middleware.RequirePermission(db, "careers_edit", rdb))
	careersEditStaff.HandleFunc("/careers", jobs.CreateHandler(db)).Methods("POST")
	careersEditStaff.HandleFunc("/careers/{id}", jobs.UpdateHandler(db)).Methods("PUT")

	careersDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	careersDeleteStaff.Use(middleware.StaffOnly)
	careersDeleteStaff.Use(middleware.RequirePermission(db, "careers_delete", rdb))
	careersDeleteStaff.HandleFunc("/careers/{id}", jobs.DeleteHandler(db)).Methods("DELETE")

	// staff routes — partner management
	partnerStaff := protected.PathPrefix("/admin").Subrouter()
	partnerStaff.Use(middleware.StaffOnly)
	partnerStaff.Use(middleware.RequirePermission(db, "partners_view", rdb))

	partnerStaff.HandleFunc("/geocode/pincode", userauth.GeocodePincodeHandler()).Methods("GET")
	partnerStaff.HandleFunc("/partners", userauth.GetPartnersHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/doctors", doctors.AdminListDoctorsHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/partners/{id}", userauth.GetPartnerDetailHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/partners/{id}/send-log", userauth.PartnerSendLogHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/partners/{id}/cart", userauth.GetPartnerCartHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/partners/{id}/product-access", products.PartnerProductAccessHandler(db)).Methods("GET")
	partnerStaff.HandleFunc("/product-access/partners", products.PartnerAccessSummariesHandler(db)).Methods("GET")

	// staff routes — partner management (edit)
	partnerEditStaff := protected.PathPrefix("/admin").Subrouter()
	partnerEditStaff.Use(middleware.StaffOnly)
	partnerEditStaff.Use(middleware.RequirePermission(db, "partners_edit", rdb))

	partnerEditStaff.HandleFunc("/createuser", userauth.CreateUserHandler(db)).Methods("POST")
	partnerEditStaff.HandleFunc("/doctors/{id}/contact-name", doctors.UpdateDoctorContactNameHandler(db)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/verify-document", userauth.VerifyPartnerDocumentHandler(db)).Methods("POST")
	partnerEditStaff.HandleFunc("/partners/{id}/customer-type", userauth.UpdatePartnerCustomerTypeHandler(db, rdb)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/{id}/rid", userauth.UpdatePartnerRidHandler(db, rdb)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/{id}/address", userauth.UpdatePartnerAddressHandler(db, rdb)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/{id}/pincode", userauth.UpdatePartnerPincodeHandler(db, rdb)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/{id}/send-email/{key}", userauth.SendPartnerEmailHandler(db)).Methods("POST")
	partnerEditStaff.HandleFunc("/marg-parties/{rid}/create-partner", userauth.CreatePartnerFromMargPartyHandler(db)).Methods("POST")
	// Marking a party duplicate is an edit to partner data, so it sits behind
	// partners_edit rather than the marg_master_view that gates the listing.
	partnerEditStaff.HandleFunc("/marg-parties/{id}/status", margmaster.UpdatePartyStatusHandler(db)).Methods("PUT")
	partnerEditStaff.HandleFunc("/partners/special-tile-upload-url", userauth.SpecialTileUploadURLHandler()).Methods("POST")
	partnerEditStaff.HandleFunc("/partners/{id}/special-tile-image", userauth.UpdatePartnerSpecialTileImageHandler(db, rdb)).Methods("PUT")

	// staff routes — partner management (delete)
	partnerDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	partnerDeleteStaff.Use(middleware.StaffOnly)
	partnerDeleteStaff.Use(middleware.RequirePermission(db, "partners_delete", rdb))
	partnerDeleteStaff.HandleFunc("/partners/{id}", userauth.DeletePartnerHandler(db, rdb)).Methods("DELETE")

	// staff routes — changing a partner's login phone/email/password is
	// gated behind its own permission on top of "partners_edit", since
	// it's a more sensitive action (can lock the partner out or hijack
	// their login) than editing the rest of their profile.
	partnerCredentialsStaff := protected.PathPrefix("/admin").Subrouter()
	partnerCredentialsStaff.Use(middleware.StaffOnly)
	partnerCredentialsStaff.Use(middleware.RequirePermission(db, "partners_edit", rdb))
	partnerCredentialsStaff.Use(middleware.RequirePermission(db, "partners_credentials", rdb))
	partnerCredentialsStaff.HandleFunc("/partners/{id}/password", userauth.UpdatePartnerPasswordHandler(db, rdb)).Methods("PUT")
	partnerCredentialsStaff.HandleFunc("/partners/{id}/email", userauth.UpdatePartnerEmailHandler(db, rdb)).Methods("PUT")
	partnerCredentialsStaff.HandleFunc("/partners/{id}/phone", userauth.UpdatePartnerPhoneHandler(db, rdb)).Methods("PUT")

	// account deletion request review queue
	deletionRequestsViewStaff := protected.PathPrefix("/admin").Subrouter()
	deletionRequestsViewStaff.Use(middleware.StaffOnly)
	deletionRequestsViewStaff.Use(middleware.RequirePermission(db, "deletion_requests_view", rdb))
	deletionRequestsViewStaff.HandleFunc("/deletion-requests", accountdeletion.ListPendingHandler(db)).Methods("GET")

	deletionRequestsEditStaff := protected.PathPrefix("/admin").Subrouter()
	deletionRequestsEditStaff.Use(middleware.StaffOnly)
	deletionRequestsEditStaff.Use(middleware.RequirePermission(db, "deletion_requests_edit", rdb))
	deletionRequestsEditStaff.HandleFunc("/deletion-requests/{id}/approve", accountdeletion.ApproveHandler(db)).Methods("PUT")
	deletionRequestsEditStaff.HandleFunc("/deletion-requests/{id}/reject", accountdeletion.RejectHandler(db)).Methods("PUT")

	// staff routes — order management (view-only: seeing the all-orders list)
	orderStaff := protected.PathPrefix("/admin").Subrouter()
	orderStaff.Use(middleware.StaffOnly)
	orderStaff.Use(middleware.RequirePermission(db, "orders_view", rdb))

	orderStaff.HandleFunc("/orders", orders.ListAllOrdersHandler(db)).Methods("GET")
	orderStaff.HandleFunc("/orders/summary", orders.OrdersSummaryHandler(db)).Methods("GET")
	orderStaff.HandleFunc("/orders/{id}/whatsapp-message", orders.OrderWhatsAppMessageHandler(db)).Methods("GET")
	orderStaff.HandleFunc("/orders/{id}/whatsapp-sent", orders.MarkOrderWhatsAppSentHandler(db)).Methods("POST")
	orderStaff.HandleFunc("/orders/{id}/send-log", orders.OrderSendLogHandler(db)).Methods("GET")
	orderStaff.HandleFunc("/orders/customers/search", orders.SearchCustomersHandler(db)).Methods("GET")
	orderStaff.HandleFunc("/orders/{id}/pdf", orders.OrderPDFHandler(db)).Methods("GET")
	// the order's packing (batch photos, who packed it, every step)
	orderStaff.HandleFunc("/orders/{id}/packing", packingHandlers.GetHandler(db)).Methods("GET")

	// staff routes — packing (migration 187): the dispatch team packs
	// confirmed orders line by line with a batch photo each; override and
	// reopen check for admin inside the handler
	packingStaff := protected.PathPrefix("/admin").Subrouter()
	packingStaff.Use(middleware.StaffOnly)
	packingStaff.Use(middleware.RequirePermission(db, "packing_edit", rdb))
	packingStaff.HandleFunc("/packing/orders", packingHandlers.ListHandler(db)).Methods("GET")
	packingStaff.HandleFunc("/packing/orders/{id}", packingHandlers.GetHandler(db)).Methods("GET")
	packingStaff.HandleFunc("/packing/orders/{id}/items/{itemId}/photo", packingHandlers.PhotoHandler(db)).Methods("POST")
	packingStaff.HandleFunc("/packing/orders/{id}/items/{itemId}/typed", packingHandlers.TypedHandler(db)).Methods("POST")
	packingStaff.HandleFunc("/packing/orders/{id}/items/{itemId}/packed", packingHandlers.PackedHandler(db)).Methods("PUT")
	packingStaff.HandleFunc("/packing/orders/{id}/items/{itemId}/override", packingHandlers.OverrideHandler(db)).Methods("POST")
	packingStaff.HandleFunc("/packing/orders/{id}/finish", packingHandlers.FinishHandler(db)).Methods("POST")
	packingStaff.HandleFunc("/packing/orders/{id}/reopen", packingHandlers.ReopenHandler(db)).Methods("POST")

	// staff routes: quotations register (quotations_view / quotations_edit,
	// checked inside the handlers)
	quotationStaff := protected.PathPrefix("/admin").Subrouter()
	quotationStaff.Use(middleware.StaffOnly)
	quotationStaff.HandleFunc("/quotations", quotationHandlers.ListHandler(db)).Methods("GET")
	quotationStaff.HandleFunc("/quotations", quotationHandlers.CreateHandler(db)).Methods("POST")
	quotationStaff.HandleFunc("/quotations/options", quotationHandlers.OptionsHandler(db)).Methods("GET")
	quotationStaff.HandleFunc("/quotations/{id}", quotationHandlers.UpdateHandler(db)).Methods("PUT")
	quotationStaff.HandleFunc("/quotations/{id}", quotationHandlers.DeleteHandler(db)).Methods("DELETE")

	// staff routes — dispatch team, part 2 (migration 190): the packing
	// rotation and freight bills. Freight routes check freight_bills_edit /
	// freight_bills_view inside the handlers (own bills vs every bill).
	dispatchStaff := protected.PathPrefix("/admin").Subrouter()
	dispatchStaff.Use(middleware.StaffOnly)
	dispatchStaff.HandleFunc("/dispatch/packers", dispatchHandlers.PackersHandler(db)).Methods("GET")
	dispatchStaff.HandleFunc("/freight-bills", dispatchHandlers.ListFreightHandler(db)).Methods("GET")
	dispatchStaff.HandleFunc("/freight-bills", dispatchHandlers.CreateFreightHandler(db)).Methods("POST")
	dispatchStaff.HandleFunc("/freight-bills/upload-url", dispatchHandlers.FreightUploadURLHandler(db)).Methods("POST")
	dispatchStaff.HandleFunc("/freight-bills/{id}", dispatchHandlers.UpdateFreightHandler(db)).Methods("PUT")
	dispatchStaff.HandleFunc("/freight-bills/{id}", dispatchHandlers.DeleteFreightHandler(db)).Methods("DELETE")

	dispatchRotationStaff := protected.PathPrefix("/admin").Subrouter()
	dispatchRotationStaff.Use(middleware.StaffOnly)
	dispatchRotationStaff.Use(middleware.RequirePermission(db, "employees_edit", rdb))
	dispatchRotationStaff.HandleFunc("/dispatch/packers/{id}/rotation", dispatchHandlers.SetRotationHandler(db)).Methods("PUT")

	dispatchAssignStaff := protected.PathPrefix("/admin").Subrouter()
	dispatchAssignStaff.Use(middleware.StaffOnly)
	dispatchAssignStaff.Use(middleware.RequirePermission(db, "orders_edit", rdb))
	dispatchAssignStaff.HandleFunc("/orders/{id}/packing-assignee", dispatchHandlers.AssignHandler(db)).Methods("PUT")

	// staff routes — order management (edit: status, quantities, delivery
	// details, photos, and pushing to Marg), gated separately so "view
	// only" staff can't mutate anything
	orderEditStaff := protected.PathPrefix("/admin").Subrouter()
	orderEditStaff.Use(middleware.StaffOnly)
	orderEditStaff.Use(middleware.RequirePermission(db, "orders_edit", rdb))

	orderEditStaff.HandleFunc("/orders", orders.CreateOrderForCustomerHandler(db, rdb)).Methods("POST")
	// the staff order page: whole catalogue + batches, and a partner's last rates (Redis)
	orderEditStaff.HandleFunc("/orders/quick-catalogue", orders.QuickCatalogueHandler(db, rdb)).Methods("GET")
	orderEditStaff.HandleFunc("/partners/{id}/last-rates", orders.LastRatesHandler(db, rdb)).Methods("GET")
	orderEditStaff.HandleFunc("/orders/product-rates/{productId}", orders.ProductRatesHandler(db, rdb)).Methods("GET")
	// unfinished staff orders, saved as they are built
	orderEditStaff.HandleFunc("/order-drafts", orders.ListOrderDraftsHandler(db)).Methods("GET")
	orderEditStaff.HandleFunc("/order-drafts", orders.CreateOrderDraftHandler(db)).Methods("POST")
	orderEditStaff.HandleFunc("/order-drafts/{id}", orders.GetOrderDraftHandler(db)).Methods("GET")
	orderEditStaff.HandleFunc("/order-drafts/{id}", orders.UpdateOrderDraftHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/order-drafts/{id}", orders.DeleteOrderDraftHandler(db)).Methods("DELETE")
	orderEditStaff.HandleFunc("/orders/{id}/details", orders.UpdateOrderDetailsHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/transport", orders.UpdateOrderTransportHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/status", orders.UpdateOrderStatusHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/items", orders.AddOrderItemHandler(db)).Methods("POST")
	orderEditStaff.HandleFunc("/orders/{id}/items/{itemId}", orders.UpdateOrderItemHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/items/{itemId}/batch", orders.UpdateOrderItemBatchHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/rates", orders.UpdateOrderItemRatesHandler(db)).Methods("PUT")
	orderEditStaff.HandleFunc("/orders/{id}/items/{itemId}", orders.DeleteOrderItemHandler(db)).Methods("DELETE")
	orderEditStaff.HandleFunc("/orders/upload-url", orders.UploadURLHandler()).Methods("POST")
	orderEditStaff.HandleFunc("/orders/{id}/tracking-upload-url", orders.TrackingUploadURLHandler()).Methods("POST")
	orderEditStaff.HandleFunc("/orders/{id}/photos", orders.AddPhotoHandler(db)).Methods("POST")
	orderEditStaff.HandleFunc("/orders/photos/{photoId}", orders.DeletePhotoHandler(db)).Methods("DELETE")
	orderEditStaff.HandleFunc("/orders/{id}/marg-batch-options", orders.MargBatchOptionsHandler(db)).Methods("GET")
	// What the partner was charged before for each product (Marg bills and
	// earlier orders) — shown beside the rate column while pricing an order.
	orderEditStaff.HandleFunc("/partners/{id}/rate-history", margedeHandlers.RateHistoryHandler(db)).Methods("GET")
	orderEditStaff.HandleFunc("/orders/{id}/push-to-marg", orders.PushToMargHandler(db)).Methods("POST")

	// staff routes — transports / transport modes (their own edit/delete
	// permissions, shown alongside Orders in the panel)
	transportsEditStaff := protected.PathPrefix("/admin").Subrouter()
	transportsEditStaff.Use(middleware.StaffOnly)
	transportsEditStaff.Use(middleware.RequirePermission(db, "transports_edit", rdb))
	transportsEditStaff.HandleFunc("/transports", transports.CreateHandler(db, rdb)).Methods("POST")
	transportsEditStaff.HandleFunc("/transports/{id}", transports.UpdateHandler(db, rdb)).Methods("PUT")
	transportsEditStaff.HandleFunc("/transport-modes", transportmodes.CreateHandler(db, rdb)).Methods("POST")

	transportsDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	transportsDeleteStaff.Use(middleware.StaffOnly)
	transportsDeleteStaff.Use(middleware.RequirePermission(db, "transports_delete", rdb))
	transportsDeleteStaff.HandleFunc("/transports/{id}", transports.DeleteHandler(db, rdb)).Methods("DELETE")
	transportsDeleteStaff.HandleFunc("/transport-modes/{id}", transportmodes.DeleteHandler(db, rdb)).Methods("DELETE")

	// staff routes — product management (view)
	productViewStaff := protected.PathPrefix("/admin").Subrouter()
	productViewStaff.Use(middleware.StaffOnly)
	productViewStaff.Use(middleware.RequirePermission(db, "products_view", rdb))
	productViewStaff.HandleFunc("/products/{id}/specifications", productspec.GetProductDefaultSpecsHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/products", products.ListProductsHandler(db, false, rdb)).Methods("GET")
	// the redesigned admin list: every product in one lean row (search,
	// filters and counts run in the page)
	productViewStaff.HandleFunc("/products/table", products.ProductTableHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/products/forms", products.AdminListProductFormsHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/products/{id}/inventory-code", products.GetProductInventoryCodeHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/product-licence-types", licencetypes.ListHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/product-licence-types/breakdown", licencetypes.BreakdownHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/warehouse-zones", warehousezones.ListHandler(db)).Methods("GET")
	// Batches for the product page's MRP picker — staff pick one and its
	// MRP is written into products.mrp.
	productViewStaff.HandleFunc("/products/{id}/batches", margmaster.ProductBatchesHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/hsn-codes/browse", hsncodes.BrowseHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/hsn-codes", hsncodes.LookupHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/hsn-codes/{code}", hsncodes.LookupHandler(db)).Methods("GET")
	productViewStaff.HandleFunc("/special-products", specialproducts.AdminListSpecialProductsHandler(db)).Methods("GET")
	// who can see a product — hidden from, or exclusive to, chosen partners
	productViewStaff.HandleFunc("/products/{id}/access", products.GetProductAccessHandler(db)).Methods("GET")

	// staff routes — product management (edit)
	productStaff := protected.PathPrefix("/admin").Subrouter()
	productStaff.Use(middleware.StaffOnly)
	productStaff.Use(middleware.RequirePermission(db, "products_edit", rdb))
	productStaff.HandleFunc("/products/{id}/batches/{batchId}/current", margmaster.SetCurrentBatchHandler(db)).Methods("PUT")

	productStaff.HandleFunc("/products", products.CreateProductHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/{id}/access", products.SetProductAccessHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/products/{id}/thumbnail", products.RegenerateThumbnailHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/{id}/google-indexed", products.SetGoogleIndexedHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/partners/{id}/product-access/{productId}", products.SetPartnerProductAccessHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/partners/{id}/product-access/{productId}", products.RemovePartnerProductAccessHandler(db, rdb)).Methods("DELETE")
	productStaff.HandleFunc("/product-licence-types", licencetypes.CreateHandler(db)).Methods("POST")
	productStaff.HandleFunc("/product-licence-types/{id}", licencetypes.UpdateHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/product-licence-types/{id}", licencetypes.DeleteHandler(db)).Methods("DELETE")
	productStaff.HandleFunc("/products/{id}/licence-type", licencetypes.SetForProductHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/warehouse-zones", warehousezones.CreateHandler(db)).Methods("POST")
	productStaff.HandleFunc("/warehouse-zones/{id}", warehousezones.UpdateHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/warehouse-zones/{id}", warehousezones.DeleteHandler(db)).Methods("DELETE")
	productStaff.HandleFunc("/product-forms/{id}/zone", warehousezones.SetFormZoneHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/marg-products/{base_code}/create-product", products.CreateProductFromMargProductHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/upload-url", products.UploadURLHandler()).Methods("POST")
	productStaff.HandleFunc("/products/document-upload-url", products.DocumentUploadURLHandler()).Methods("POST")
	productStaff.HandleFunc("/products/{id}", products.UpdateProductHandler(db, rdb)).Methods("PUT")
	// default product specifications, edited on the product page
	productStaff.HandleFunc("/products/{id}/specifications", productspec.SaveProductDefaultSpecsHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/products/{id}/specifications/upload-url", productspec.UploadURLHandler()).Methods("POST")
	productStaff.HandleFunc("/products/{id}/images", products.AddImageHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/{id}/documents", products.AddDocumentHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/{id}/audio", products.SetProductAudioHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/products/images/{imgId}/visual-aid", presentations.SetImageVisualAidHandler(db)).Methods("PATCH")
	productStaff.HandleFunc("/products/images/{imgId}/hidden", products.SetImageHiddenHandler(db, rdb)).Methods("PATCH")
	productStaff.HandleFunc("/special-products", specialproducts.AdminCreateSpecialProductHandler(db)).Methods("POST")
	productStaff.HandleFunc("/special-products/upload-url", specialproducts.AdminUploadURLHandler(db)).Methods("POST")
	productStaff.HandleFunc("/special-products/document-upload-url", specialproducts.AdminDocUploadURLHandler(db)).Methods("POST")
	productStaff.HandleFunc("/special-products/{id}", specialproducts.AdminUpdateSpecialProductHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/special-products/{id}/audio", specialproducts.AdminSetSpecialProductAudioHandler(db)).Methods("PUT")
	productStaff.HandleFunc("/special-products/{id}/images", specialproducts.AdminAddImageHandler(db)).Methods("POST")
	productStaff.HandleFunc("/special-products/{id}/documents", specialproducts.AdminAddDocumentHandler(db)).Methods("POST")
	productStaff.HandleFunc("/categories", categories.CreateHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/categories/{id}", categories.UpdateHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/tags", tags.CreateHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/tags/{id}", tags.UpdateHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/units", units.CreateHandler(db, rdb)).Methods("POST")
	productStaff.HandleFunc("/products/forms/{name}", products.AdminRenameProductFormHandler(db, rdb)).Methods("PUT")
	productStaff.HandleFunc("/products/forms/{name}/prefix", products.AdminChangeProductFormPrefixHandler(db, rdb)).Methods("PATCH")

	// staff routes — product management (delete)
	productDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	productDeleteStaff.Use(middleware.StaffOnly)
	productDeleteStaff.Use(middleware.RequirePermission(db, "products_delete", rdb))
	productDeleteStaff.HandleFunc("/products/{id}", products.DeleteProductHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/products/images/{imgId}", products.DeleteImageHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/products/documents/{docId}", products.DeleteDocumentHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/special-products/{id}", specialproducts.AdminDeleteSpecialProductHandler(db)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/special-products/images/{imgId}", specialproducts.AdminDeleteImageHandler(db)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/special-products/documents/{docId}", specialproducts.AdminDeleteDocumentHandler(db)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/categories/{id}", categories.DeleteHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/tags/{id}", tags.DeleteHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/units/{id}", units.DeleteHandler(db, rdb)).Methods("DELETE")
	productDeleteStaff.HandleFunc("/products/forms/{name}", products.AdminClearProductFormHandler(db, rdb)).Methods("DELETE")

	// staff routes — graphics design files (split from product management
	// so it can be granted to employees independently)
	graphicsDesignViewStaff := protected.PathPrefix("/admin").Subrouter()
	graphicsDesignViewStaff.Use(middleware.StaffOnly)
	graphicsDesignViewStaff.Use(middleware.RequirePermission(db, "graphics_design_view", rdb))
	graphicsDesignViewStaff.HandleFunc("/design-files/counts", designfiles.CountsHandler(db)).Methods("GET")
	graphicsDesignViewStaff.HandleFunc("/products/{id}/design-files", designfiles.ListHandler(db)).Methods("GET")

	graphicsDesignEditStaff := protected.PathPrefix("/admin").Subrouter()
	graphicsDesignEditStaff.Use(middleware.StaffOnly)
	graphicsDesignEditStaff.Use(middleware.RequirePermission(db, "graphics_design_edit", rdb))
	graphicsDesignEditStaff.HandleFunc("/design-files/upload-url", designfiles.UploadURLHandler()).Methods("POST")
	graphicsDesignEditStaff.HandleFunc("/products/{id}/design-files", designfiles.AddHandler(db)).Methods("POST")

	graphicsDesignDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	graphicsDesignDeleteStaff.Use(middleware.StaffOnly)
	graphicsDesignDeleteStaff.Use(middleware.RequirePermission(db, "graphics_design_delete", rdb))
	graphicsDesignDeleteStaff.HandleFunc("/products/design-files/{fileId}", designfiles.DeleteHandler(db)).Methods("DELETE")

	// staff routes — meeting oversight (view only, no admin edit exists)
	meetingsStaff := protected.PathPrefix("/admin").Subrouter()
	meetingsStaff.Use(middleware.StaffOnly)
	meetingsStaff.Use(middleware.RequirePermission(db, "meetings_view", rdb))
	meetingsStaff.HandleFunc("/meetings", meetings.AdminListHandler(db)).Methods("GET")

	// staff routes — request inbox
	requestsStaff := protected.PathPrefix("/admin").Subrouter()
	requestsStaff.Use(middleware.StaffOnly)
	requestsStaff.Use(middleware.RequirePermission(db, "requests_view", rdb))
	requestsStaff.HandleFunc("/requests", requests.AdminListHandler(db)).Methods("GET")

	requestsEditStaff := protected.PathPrefix("/admin").Subrouter()
	requestsEditStaff.Use(middleware.StaffOnly)
	requestsEditStaff.Use(middleware.RequirePermission(db, "requests_edit", rdb))
	requestsEditStaff.HandleFunc("/requests/{id}/status", requests.AdminUpdateStatusHandler(db)).Methods("PUT")

	// staff routes — partner ledger management
	ledgerStaff := protected.PathPrefix("/admin").Subrouter()
	ledgerStaff.Use(middleware.StaffOnly)
	ledgerStaff.Use(middleware.RequirePermission(db, "ledger_view", rdb))
	ledgerStaff.HandleFunc("/partners/{id}/ledger", ledger.GetLedgerHandler(db)).Methods("GET")

	ledgerEditStaff := protected.PathPrefix("/admin").Subrouter()
	ledgerEditStaff.Use(middleware.StaffOnly)
	ledgerEditStaff.Use(middleware.RequirePermission(db, "ledger_edit", rdb))
	ledgerEditStaff.HandleFunc("/ledger/upload-url", ledger.UploadURLHandler()).Methods("POST")
	ledgerEditStaff.HandleFunc("/partners/{id}/ledger", ledger.UpsertLedgerHandler(db)).Methods("PUT")

	// staff routes — payment verification
	paymentsStaff := protected.PathPrefix("/admin").Subrouter()
	paymentsStaff.Use(middleware.StaffOnly)
	paymentsStaff.Use(middleware.RequirePermission(db, "payments_view", rdb))
	paymentsStaff.HandleFunc("/payments", payments.ListAllHandler(db)).Methods("GET")
	paymentsStaff.HandleFunc("/payments/{id}", payments.GetHandler(db)).Methods("GET")

	paymentsEditStaff := protected.PathPrefix("/admin").Subrouter()
	paymentsEditStaff.Use(middleware.StaffOnly)
	paymentsEditStaff.Use(middleware.RequirePermission(db, "payments_edit", rdb))
	paymentsEditStaff.HandleFunc("/payments/{id}/verify", payments.VerifyHandler(db)).Methods("PUT")

	// staff routes — daily HDFC bank statements (view only)
	bankStatementsStaff := protected.PathPrefix("/admin").Subrouter()
	bankStatementsStaff.Use(middleware.StaffOnly)
	bankStatementsStaff.Use(middleware.RequirePermission(db, "bank_statements_view", rdb))
	bankStatementsStaff.HandleFunc("/bank-statements", bankStatementHandlers.ListHandler(db)).Methods("GET")
	bankStatementsStaff.HandleFunc("/bank-statements/{id}/html", bankStatementHandlers.HTMLHandler(db)).Methods("GET")

	// staff routes — learning platform management
	learningEditStaff := protected.PathPrefix("/admin").Subrouter()
	learningEditStaff.Use(middleware.StaffOnly)
	learningEditStaff.Use(middleware.RequirePermission(db, "learning_edit", rdb))
	learningEditStaff.HandleFunc("/learning/videos", learning.CreateVideoHandler(db)).Methods("POST")
	learningEditStaff.HandleFunc("/learning/playlists", learning.CreatePlaylistHandler(db)).Methods("POST")
	learningEditStaff.HandleFunc("/learning/playlists/{id}/videos", learning.AddVideoToPlaylistHandler(db)).Methods("POST")

	learningDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	learningDeleteStaff.Use(middleware.StaffOnly)
	learningDeleteStaff.Use(middleware.RequirePermission(db, "learning_delete", rdb))
	learningDeleteStaff.HandleFunc("/learning/videos/{id}", learning.DeleteVideoHandler(db)).Methods("DELETE")
	learningDeleteStaff.HandleFunc("/learning/playlists/{id}", learning.DeletePlaylistHandler(db)).Methods("DELETE")
	learningDeleteStaff.HandleFunc("/learning/playlists/{id}/videos/{videoId}", learning.RemoveVideoFromPlaylistHandler(db)).Methods("DELETE")

	// staff routes — broadcast notifications
	notificationsStaff := protected.PathPrefix("/admin").Subrouter()
	notificationsStaff.Use(middleware.StaffOnly)
	notificationsStaff.Use(middleware.RequirePermission(db, "notifications_view", rdb))
	notificationsStaff.HandleFunc("/notifications", notifications.ListHandler(db)).Methods("GET")
	notificationsStaff.HandleFunc("/notifications/auto", notifications.AutoGroupsHandler(db)).Methods("GET")
	notificationsStaff.HandleFunc("/notifications/{id}/recipients", notifications.RecipientsHandler(db)).Methods("GET")

	notificationsEditStaff := protected.PathPrefix("/admin").Subrouter()
	notificationsEditStaff.Use(middleware.StaffOnly)
	notificationsEditStaff.Use(middleware.RequirePermission(db, "notifications_edit", rdb))
	notificationsEditStaff.HandleFunc("/notifications", notifications.CreateHandler(db)).Methods("POST")
	notificationsEditStaff.HandleFunc("/notifications/upload-url", notifications.UploadURLHandler()).Methods("POST")

	// staff routes — per-employee broadcast lists (independent from the
	// "notifications" permissions, so they can be granted separately)
	broadcastListsStaff := protected.PathPrefix("/admin").Subrouter()
	broadcastListsStaff.Use(middleware.StaffOnly)
	broadcastListsStaff.Use(middleware.RequirePermission(db, "broadcast_lists_view", rdb))
	broadcastListsStaff.HandleFunc("/broadcast-lists", broadcastlists.ListHandler(db)).Methods("GET")
	broadcastListsStaff.HandleFunc("/broadcast-lists/{id}", broadcastlists.GetHandler(db)).Methods("GET")

	broadcastListsEditStaff := protected.PathPrefix("/admin").Subrouter()
	broadcastListsEditStaff.Use(middleware.StaffOnly)
	broadcastListsEditStaff.Use(middleware.RequirePermission(db, "broadcast_lists_edit", rdb))
	broadcastListsEditStaff.HandleFunc("/broadcast-lists", broadcastlists.CreateHandler(db)).Methods("POST")
	broadcastListsEditStaff.HandleFunc("/broadcast-lists/{id}", broadcastlists.UpdateHandler(db)).Methods("PUT")

	broadcastListsDeleteStaff := protected.PathPrefix("/admin").Subrouter()
	broadcastListsDeleteStaff.Use(middleware.StaffOnly)
	broadcastListsDeleteStaff.Use(middleware.RequirePermission(db, "broadcast_lists_delete", rdb))
	broadcastListsDeleteStaff.HandleFunc("/broadcast-lists/{id}", broadcastlists.DeleteHandler(db)).Methods("DELETE")

	// shared partner search picker — used by both the notification composer
	// and the broadcast-list editor, reachable with either view permission
	partnerSearchStaff := protected.PathPrefix("/admin").Subrouter()
	partnerSearchStaff.Use(middleware.StaffOnly)
	partnerSearchStaff.Use(middleware.RequireAnyPermission(db, []string{"notifications_view", "notifications_edit", "broadcast_lists_view", "broadcast_lists_edit"}, rdb))

	partnerSearchStaff.HandleFunc("/users/search", notifications.SearchUsersHandler(db)).Methods("GET")
}
