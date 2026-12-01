package models

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Order struct {
	ID            uuid.UUID    `json:"id"`
	UserID        uuid.UUID    `json:"user_id"`
	Status        string       `json:"status"`
	Notes         *string      `json:"notes,omitempty"`
	TransportMode string       `json:"transport_mode"`
	TransportID   *uuid.UUID   `json:"transport_id,omitempty"`
	Items         []OrderItem  `json:"items,omitempty"`
	Events        []OrderEvent `json:"events,omitempty"`
	Photos        []OrderPhoto `json:"photos,omitempty"`
	CreatedAt     time.Time    `json:"created_at"`
	UpdatedAt     time.Time    `json:"updated_at"`
	// Delivery details
	DeliveryPerson   *string `json:"delivery_person,omitempty"`
	TrackingNumber   *string `json:"tracking_number,omitempty"`
	ExpectedDelivery *string `json:"expected_delivery,omitempty"`
	DeliveryNotes    *string `json:"delivery_notes,omitempty"`
	EwayBillNumber   *string `json:"eway_bill_number,omitempty"`
	// Freight charged on the order, entered by staff. Nil until entered.
	Freight *float64 `json:"freight,omitempty"`
	// ItemsTotal is the sum of the priced lines; OrderTotal is that plus
	// freight. Both nil when there is nothing to sum. Internal, like the
	// per-line rates: stripped before an order reaches a customer.
	ItemsTotal *float64 `json:"items_total,omitempty"`
	OrderTotal *float64 `json:"order_total,omitempty"`
	// Joined fields for admin view
	UserName  string `json:"user_name,omitempty"`
	UserPhone string `json:"user_phone,omitempty"`
	ItemCount int    `json:"item_count,omitempty"`
	// PricedCount: how many of the lines have a rate (admin order list)
	PricedCount *int `json:"priced_count,omitempty"`
	// who placed it (admin order list): "self" the customer, "team" one of
	// their team members, "staff" Moulins staff on their behalf; PlacedByName
	// names the staff member or team member
	PlacedBy           string  `json:"placed_by,omitempty"`
	PlacedByName       string  `json:"placed_by_name,omitempty"`
	TransportName      *string `json:"transport_name,omitempty"`
	TransportGstNumber *string `json:"transport_gst_number,omitempty"`
	// Marg ERP push tracking. MargInsertOrderID is Marg's own internal
	// grouping id for this order's lines (distinct from MargOrderNo, the
	// human-facing order number) — persisted so a later resume (only
	// remaining unpushed items) appends to the same Marg-side order
	// instead of starting a new one.
	MargOrderNo       *string    `json:"marg_order_no,omitempty"`
	MargPushedAt      *time.Time `json:"marg_pushed_at,omitempty"`
	MargInsertOrderID *string    `json:"marg_insert_order_id,omitempty"`
	// MargChangedAt: a line was changed after the order was sent to Marg,
	// so Marg no longer matches (migration 191). MargReplacedOrderNos are
	// the Marg orders an earlier send made, to be deleted in Marg.
	MargChangedAt        *time.Time `json:"marg_changed_at,omitempty"`
	MargReplacedOrderNos []string   `json:"marg_replaced_order_nos,omitempty"`
}

type UpdateOrderDetailsRequest struct {
	DeliveryPerson   *string `json:"delivery_person"`
	TrackingNumber   *string `json:"tracking_number"`
	ExpectedDelivery *string `json:"expected_delivery"`
	DeliveryNotes    *string `json:"delivery_notes"`
	EwayBillNumber   *string `json:"eway_bill_number"`
}

type OrderItem struct {
	ID          uuid.UUID `json:"id"`
	OrderID     uuid.UUID `json:"order_id"`
	ProductID   uuid.UUID `json:"product_id"`
	ProductName string    `json:"product_name"`
	Quantity    int       `json:"quantity"`
	CreatedAt   time.Time `json:"created_at"`
	// SelectedBatchCode is a staff-only pick of which Marg batch to fulfil
	// this line from — set via the order's inline batch dropdown, read by
	// PushToMargHandler. Never logged as an order_event, so it never shows
	// up in the partner-visible history.
	SelectedBatchCode *string `json:"selected_batch_code,omitempty"`
	// MargPushedAt marks that this specific line was successfully sent to
	// Marg — set immediately after each individual InsertOrderDetail call
	// succeeds, not batched at the end of the push, so a failure partway
	// through an order leaves an accurate per-line record. A retry only
	// resends items where this is still nil.
	MargPushedAt *time.Time `json:"marg_pushed_at,omitempty"`
	// Rate is what we charge for this line, entered by staff when the order
	// is received. Nil until priced — an unpriced line reads as unpriced
	// rather than as free.
	//
	// Internal: stripped before the order reaches a customer, including the
	// mobile app, which shares this endpoint.
	Rate *float64 `json:"rate,omitempty"`
	// LineTotal is quantity * rate, computed by Postgres rather than here,
	// so it cannot drift from the two values it is derived from.
	LineTotal *float64 `json:"line_total,omitempty"`
	// Remarks is a staff note against this line. Internal.
	Remarks *string `json:"remarks,omitempty"`
	// Moq is the product's minimum order quantity (0: none set), so staff
	// editing the line step its quantity in whole multiples of it.
	Moq int `json:"moq,omitempty"`
	// InventoryCode is the warehouse rack code (products.inventory_code), as
	// printed on the order sheet. Internal: stripped for customers.
	InventoryCode *string `json:"inventory_code,omitempty"`
}

type OrderEvent struct {
	ID          uuid.UUID  `json:"id"`
	OrderID     uuid.UUID  `json:"order_id"`
	EventType   string     `json:"event_type"`
	Description string     `json:"description"`
	ActorID     *uuid.UUID `json:"actor_id,omitempty"`
	ActorName   string     `json:"actor_name,omitempty"`
	ActorRole   string     `json:"actor_role,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

type CreateOrderRequest struct {
	Items         []CreateOrderItemRequest `json:"items"`
	Notes         *string                  `json:"notes,omitempty"`
	TransportMode *string                  `json:"transport_mode,omitempty"`
	TransportID   *uuid.UUID               `json:"transport_id,omitempty"`
}

type CreateOrderItemRequest struct {
	ProductID   uuid.UUID `json:"product_id"`
	ProductName string    `json:"product_name"`
	Quantity    int       `json:"quantity"`
	// Rate is what to charge for the line, set by staff placing the order
	// for a customer. Ignored on a customer's own order (they never set
	// prices); nil leaves the line unpriced, as before.
	Rate *float64 `json:"rate,omitempty"`
	// BatchCode is the Marg batch to fulfil the line from (the same
	// staff-only pick as OrderItem.SelectedBatchCode). Staff orders only.
	BatchCode *string `json:"batch_code,omitempty"`
}

// CreateOrder places an order for userID as the customer's own action —
// actor_id on the order.created event is the same userID, and the
// customer's cart (whatever it happened to contain) is cleared on commit,
// matching the checkout flow's assumption that req.Items came from it.
func CreateOrder(ctx context.Context, db *pgxpool.Pool, userID uuid.UUID, req CreateOrderRequest) (uuid.UUID, error) {
	return createOrder(ctx, db, userID, userID, "Order was placed", req, false, false)
}

// CreateOrderForCustomer lets a staff member place an order on behalf of a
// customer (userID) — order_events.actor_id records the staff member
// (staffID) rather than the customer, for the "placed by staff" audit
// trail, and the customer's cart is left untouched since these items didn't
// come from it.
func CreateOrderForCustomer(ctx context.Context, db *pgxpool.Pool, userID, staffID uuid.UUID, req CreateOrderRequest) (uuid.UUID, error) {
	return createOrder(ctx, db, userID, staffID, "Order was placed by staff on behalf of the customer", req, true, false)
}

// createOrderKeepingCart places a partner's own order whose items didn't
// come from their cart (a retailer order forwarded to Moulins), so the cart
// is left as it is.
func createOrderKeepingCart(ctx context.Context, db *pgxpool.Pool, userID uuid.UUID, eventDescription string, req CreateOrderRequest) (uuid.UUID, error) {
	return createOrder(ctx, db, userID, userID, eventDescription, req, false, true)
}

// withRates keeps each line's Rate and BatchCode (staff orders); otherwise
// they are dropped. keepCart leaves the customer's cart alone on their own order.
func createOrder(ctx context.Context, db *pgxpool.Pool, userID, actorID uuid.UUID, eventDescription string, req CreateOrderRequest, withRates, keepCart bool) (uuid.UUID, error) {
	transportMode := ""
	if req.TransportMode != nil {
		transportMode = *req.TransportMode
	}
	valid, err := IsValidTransportMode(ctx, db, transportMode)
	if err != nil {
		return uuid.Nil, err
	}
	if !valid {
		// No (valid) mode supplied on the order — fall back to the
		// partner's saved default rather than rejecting the order.
		var def string
		if err := db.QueryRow(ctx, `SELECT default_transport_mode FROM users WHERE id = $1`, userID).Scan(&def); err != nil {
			return uuid.Nil, err
		}
		transportMode = def
	}

	tx, err := db.Begin(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer tx.Rollback(ctx)

	var orderID uuid.UUID
	err = tx.QueryRow(ctx,
		`INSERT INTO orders (user_id, notes, transport_mode, transport_id) VALUES ($1, $2, $3, $4) RETURNING id`,
		userID, req.Notes, transportMode, req.TransportID,
	).Scan(&orderID)
	if err != nil {
		return uuid.Nil, err
	}

	for _, item := range req.Items {
		rate, batch := item.Rate, item.BatchCode
		if !withRates {
			rate, batch = nil, nil
		}
		_, err = tx.Exec(ctx,
			`INSERT INTO order_items (order_id, product_id, product_name, quantity, rate, selected_batch_code) VALUES ($1, $2, $3, $4, $5, $6)`,
			orderID, item.ProductID, item.ProductName, item.Quantity, rate, batch,
		)
		if err != nil {
			return uuid.Nil, err
		}
	}

	// Log order.created event
	_, err = tx.Exec(ctx,
		`INSERT INTO order_events (order_id, event_type, description, actor_id) VALUES ($1, $2, $3, $4)`,
		orderID, "order.created", eventDescription, actorID,
	)
	if err != nil {
		return uuid.Nil, err
	}

	// Cart clears only when the order actually commits — if anything above
	// fails, the rollback restores the cart along with everything else.
	// Only clear it for the customer's own checkout flow (actorID ==
	// userID) — a staff-placed order's items didn't come from the
	// customer's cart, so their cart shouldn't be touched.
	if actorID == userID && !keepCart {
		if err = ClearCart(ctx, tx, userID); err != nil {
			return uuid.Nil, err
		}
	}

	if err = tx.Commit(ctx); err != nil {
		return uuid.Nil, err
	}

	return orderID, nil
}

// GetOrdersByUser returns every order placed by ownerID or by any
// team_member owned by ownerID — so a partner sees orders their team placed
// on their behalf, and a team member (already resolved to their owning
// partner's id by the caller) sees the whole team's orders too. Mirrors how
// doctors/meetings are pooled at the partner level via ResolveOwnerID.
func GetOrdersByUser(ctx context.Context, db *pgxpool.Pool, ownerID uuid.UUID) ([]Order, error) {
	query := `
		SELECT o.id, o.user_id, o.status, o.notes, o.transport_mode, o.created_at, o.updated_at,
			COUNT(oi.id) AS item_count
		FROM orders o
		LEFT JOIN order_items oi ON oi.order_id = o.id
		WHERE o.user_id = $1
			OR o.user_id IN (SELECT id FROM users WHERE team_owner_id = $1)
		GROUP BY o.id
		ORDER BY o.created_at DESC
	`
	rows, err := db.Query(ctx, query, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	orders := []Order{}
	for rows.Next() {
		var o Order
		if err := rows.Scan(&o.ID, &o.UserID, &o.Status, &o.Notes, &o.TransportMode, &o.CreatedAt, &o.UpdatedAt, &o.ItemCount); err != nil {
			return nil, err
		}
		orders = append(orders, o)
	}
	return orders, rows.Err()
}

type OrderFilters struct {
	Status string
	Search string // partner name or phone, Marg order no., or the start of the order id
	Sort   string // "newest" or "oldest"
	From   string // YYYY-MM-DD: placed on or after (India time)
	To     string // YYYY-MM-DD: placed on or before (India time)
	Flag   string // "rates_missing": an open order with a line without a rate; "not_in_marg": confirmed…packed, not sent to Marg
}

// notInMargSQL: an order Marg should have (the server sends confirmed, sent
// to packing and packed orders) but doesn't yet.
const notInMargSQL = `o.marg_order_no IS NULL AND o.status IN ('confirmed', 'packing', 'packed')`

// openOrderSQL: an order still being worked on.
const openOrderSQL = `o.status NOT IN ('delivered', 'cancelled', 'refunded')`

// ratesMissingSQL: an order with a line still without a rate.
const ratesMissingSQL = `EXISTS (SELECT 1 FROM order_items x WHERE x.order_id = o.id AND x.rate IS NULL)`

func GetAllOrders(ctx context.Context, db *pgxpool.Pool, limit, offset int, filters OrderFilters) ([]Order, int, error) {
	where := ""
	args := []interface{}{}
	argIdx := 1

	if filters.Status != "" {
		where += fmt.Sprintf(" AND o.status = $%d", argIdx)
		args = append(args, filters.Status)
		argIdx++
	}
	if filters.Search != "" {
		where += fmt.Sprintf(" AND (u.username ILIKE $%d OR u.phone_number ILIKE $%d OR o.marg_order_no ILIKE $%d OR o.id::text ILIKE $%d)", argIdx, argIdx, argIdx, argIdx+1)
		args = append(args, "%"+filters.Search+"%", strings.ToLower(strings.TrimSpace(filters.Search))+"%")
		argIdx += 2
	}
	if filters.From != "" {
		where += fmt.Sprintf(" AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= $%d::date", argIdx)
		args = append(args, filters.From)
		argIdx++
	}
	if filters.To != "" {
		where += fmt.Sprintf(" AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= $%d::date", argIdx)
		args = append(args, filters.To)
		argIdx++
	}
	switch filters.Flag {
	case "rates_missing":
		where += " AND " + openOrderSQL + " AND " + ratesMissingSQL
	case "not_in_marg":
		where += " AND " + notInMargSQL
	}

	// Count query
	countQuery := fmt.Sprintf(`SELECT COUNT(*) FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE 1=1%s`, where)
	var total int
	if err := db.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	sortDir := "DESC"
	if filters.Sort == "oldest" {
		sortDir = "ASC"
	}

	query := fmt.Sprintf(`
		SELECT o.id, o.user_id, o.status, o.notes, o.transport_mode, o.created_at, o.updated_at,
			COALESCE(u.username, '') AS user_name,
			COALESCE(u.phone_number, '') AS user_phone,
			COUNT(oi.id) AS item_count,
			COUNT(oi.rate) AS priced_count,
			SUM(oi.line_total)::float8 AS items_total,
			o.freight::float8, o.marg_order_no, o.marg_changed_at,
			CASE WHEN ce.actor_id IS NOT NULL AND ce.actor_id <> o.user_id THEN 'staff'
			     WHEN u.role = 'team_member' THEN 'team'
			     ELSE 'self' END AS placed_by,
			CASE WHEN ce.actor_id IS NOT NULL AND ce.actor_id <> o.user_id THEN COALESCE(a.username, '')
			     WHEN u.role = 'team_member' THEN COALESCE(u.username, '')
			     ELSE '' END AS placed_by_name
		FROM orders o
		LEFT JOIN users u ON u.id = o.user_id
		LEFT JOIN order_items oi ON oi.order_id = o.id
		-- who placed it: the actor on the order's "created" history entry
		LEFT JOIN LATERAL (
			SELECT e.actor_id FROM order_events e
			WHERE e.order_id = o.id AND e.event_type = 'order.created'
			ORDER BY e.created_at LIMIT 1
		) ce ON TRUE
		LEFT JOIN users a ON a.id = ce.actor_id
		WHERE 1=1%s
		GROUP BY o.id, u.username, u.phone_number, u.role, ce.actor_id, a.username, o.freight
		ORDER BY o.created_at %s
		LIMIT $%d OFFSET $%d
	`, where, sortDir, argIdx, argIdx+1)

	args = append(args, limit, offset)
	rows, err := db.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	orders := []Order{}
	for rows.Next() {
		var o Order
		var priced int
		if err := rows.Scan(&o.ID, &o.UserID, &o.Status, &o.Notes, &o.TransportMode, &o.CreatedAt, &o.UpdatedAt,
			&o.UserName, &o.UserPhone, &o.ItemCount, &priced, &o.ItemsTotal, &o.Freight, &o.MargOrderNo, &o.MargChangedAt, &o.PlacedBy, &o.PlacedByName); err != nil {
			return nil, 0, err
		}
		o.PricedCount = &priced
		// what the order page shows as the order total: priced lines + freight
		if o.ItemsTotal != nil || o.Freight != nil {
			t := 0.0
			if o.ItemsTotal != nil {
				t += *o.ItemsTotal
			}
			if o.Freight != nil {
				t += *o.Freight
			}
			o.OrderTotal = &t
		}
		orders = append(orders, o)
	}
	return orders, total, rows.Err()
}

// OrdersSummary is the admin order list's header: how many orders are in
// each status, and the ones needing attention.
type OrdersSummary struct {
	StatusCounts map[string]int `json:"status_counts"`
	Total        int            `json:"total"`
	RatesMissing int            `json:"rates_missing"` // open orders (not delivered, cancelled or refunded) with a line without a rate
	NotInMarg    int            `json:"not_in_marg"`
	TodayCount   int            `json:"today_count"` // placed today (India time)
	TodayTotal   float64        `json:"today_total"` // their priced lines + freight
}

func GetOrdersSummary(ctx context.Context, db *pgxpool.Pool) (OrdersSummary, error) {
	s := OrdersSummary{StatusCounts: map[string]int{}}
	rows, err := db.Query(ctx, `SELECT status, COUNT(*) FROM orders GROUP BY status`)
	if err != nil {
		return s, err
	}
	for rows.Next() {
		var st string
		var n int
		if err := rows.Scan(&st, &n); err != nil {
			rows.Close()
			return s, err
		}
		s.StatusCounts[st] = n
		s.Total += n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return s, err
	}
	err = db.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE `+openOrderSQL+` AND `+ratesMissingSQL+`),
			COUNT(*) FILTER (WHERE `+notInMargSQL+`),
			COUNT(*) FILTER (WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date),
			COALESCE(SUM(CASE WHEN (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
			    THEN COALESCE((SELECT SUM(line_total) FROM order_items i WHERE i.order_id = o.id), 0) + COALESCE(o.freight, 0) END), 0)::float8
		FROM orders o`).Scan(&s.RatesMissing, &s.NotInMarg, &s.TodayCount, &s.TodayTotal)
	return s, err
}

func GetOrderByID(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID) (*Order, error) {
	query := `
		SELECT o.id, o.user_id, o.status, o.notes, o.transport_mode, o.transport_id, o.created_at, o.updated_at,
			o.delivery_person, o.tracking_number,
			CAST(o.expected_delivery AS TEXT), o.delivery_notes, o.eway_bill_number,
			COALESCE(u.username, '') AS user_name,
			COALESCE(u.phone_number, '') AS user_phone,
			t.name, t.gst_number,
			o.marg_order_no, o.marg_pushed_at, o.marg_insert_order_id,
			o.freight, o.marg_changed_at, o.marg_replaced_order_nos
		FROM orders o
		LEFT JOIN users u ON u.id = o.user_id
		LEFT JOIN transports t ON t.id = o.transport_id
		WHERE o.id = $1
	`
	var o Order
	err := db.QueryRow(ctx, query, orderID).Scan(
		&o.ID, &o.UserID, &o.Status, &o.Notes, &o.TransportMode, &o.TransportID, &o.CreatedAt, &o.UpdatedAt,
		&o.DeliveryPerson, &o.TrackingNumber,
		&o.ExpectedDelivery, &o.DeliveryNotes, &o.EwayBillNumber,
		&o.UserName, &o.UserPhone,
		&o.TransportName, &o.TransportGstNumber,
		&o.MargOrderNo, &o.MargPushedAt, &o.MargInsertOrderID,
		&o.Freight, &o.MargChangedAt, &o.MargReplacedOrderNos,
	)
	if err != nil {
		return nil, err
	}

	// Fetch items — fall back to products table name if product_name was not stored
	itemRows, err := db.Query(ctx,
		`SELECT oi.id, oi.order_id, oi.product_id,
		        CASE WHEN oi.product_name != '' THEN oi.product_name ELSE COALESCE(p.name, '') END AS product_name,
		        oi.quantity, oi.created_at, oi.selected_batch_code, oi.marg_pushed_at,
		        oi.rate, oi.line_total, oi.remarks, COALESCE(p.moq, 0), p.inventory_code
		 FROM order_items oi
		 LEFT JOIN products p ON p.id = oi.product_id
		 WHERE oi.order_id = $1
		 ORDER BY oi.created_at, oi.product_name, oi.id`, // a batch split's lines share created_at and name, so they sit together
		orderID,
	)
	if err != nil {
		return nil, err
	}
	defer itemRows.Close()

	o.Items = []OrderItem{}
	for itemRows.Next() {
		var item OrderItem
		if err := itemRows.Scan(&item.ID, &item.OrderID, &item.ProductID, &item.ProductName, &item.Quantity, &item.CreatedAt, &item.SelectedBatchCode, &item.MargPushedAt, &item.Rate, &item.LineTotal, &item.Remarks, &item.Moq, &item.InventoryCode); err != nil {
			return nil, err
		}
		o.Items = append(o.Items, item)
	}

	if err := itemRows.Err(); err != nil {
		return nil, err
	}

	// Summed here rather than stored, so neither can go stale when a line is
	// added, removed or re-rated. ItemsTotal is nil when no line is priced:
	// a zero would read as "worth nothing" rather than "not priced yet".
	// OrderTotal adds freight, and exists whenever either part does.
	for _, it := range o.Items {
		if it.LineTotal != nil {
			sum := *it.LineTotal
			if o.ItemsTotal != nil {
				sum += *o.ItemsTotal
			}
			o.ItemsTotal = &sum
		}
	}
	if o.ItemsTotal != nil || o.Freight != nil {
		total := 0.0
		if o.ItemsTotal != nil {
			total += *o.ItemsTotal
		}
		if o.Freight != nil {
			total += *o.Freight
		}
		o.OrderTotal = &total
	}

	// Fetch events
	o.Events, err = GetOrderEvents(ctx, db, orderID)
	if err != nil {
		return nil, err
	}

	o.Photos, err = GetOrderPhotos(ctx, db, orderID)
	if err != nil {
		return nil, err
	}

	return &o, nil
}

// --- Order Photos (bill photos from the client's site) ---

type OrderPhoto struct {
	ID         uuid.UUID  `json:"id"`
	OrderID    uuid.UUID  `json:"order_id"`
	ImageKey   string     `json:"image_key"`
	ImageURL   string     `json:"image_url,omitempty"`
	PhotoType  string     `json:"photo_type"`
	UploadedBy *uuid.UUID `json:"uploaded_by,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

func AddOrderPhoto(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, imageKey string, uploadedBy uuid.UUID, photoType string) (uuid.UUID, error) {
	if photoType == "" {
		photoType = "bill"
	}
	var id uuid.UUID
	err := db.QueryRow(ctx,
		`INSERT INTO order_photos (order_id, image_key, uploaded_by, photo_type) VALUES ($1, $2, $3, $4) RETURNING id`,
		orderID, imageKey, uploadedBy, photoType,
	).Scan(&id)
	return id, err
}

func GetOrderPhotos(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID) ([]OrderPhoto, error) {
	rows, err := db.Query(ctx,
		`SELECT id, order_id, image_key, uploaded_by, photo_type, created_at FROM order_photos WHERE order_id = $1 ORDER BY created_at DESC`,
		orderID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	photos := []OrderPhoto{}
	for rows.Next() {
		var p OrderPhoto
		if err := rows.Scan(&p.ID, &p.OrderID, &p.ImageKey, &p.UploadedBy, &p.PhotoType, &p.CreatedAt); err != nil {
			return nil, err
		}
		photos = append(photos, p)
	}
	return photos, rows.Err()
}

func GetOrderIDByPhotoID(ctx context.Context, db *pgxpool.Pool, photoID uuid.UUID) (uuid.UUID, error) {
	var orderID uuid.UUID
	err := db.QueryRow(ctx, `SELECT order_id FROM order_photos WHERE id = $1`, photoID).Scan(&orderID)
	return orderID, err
}

func DeleteOrderPhoto(ctx context.Context, db *pgxpool.Pool, photoID uuid.UUID) error {
	_, err := db.Exec(ctx, `DELETE FROM order_photos WHERE id = $1`, photoID)
	return err
}

// InsertOrderEvent logs an order history entry. actorID is whoever performed
// the action (nil for system/automated events) — the actor's name and role
// are resolved at read time via a join, so renames stay reflected.
func InsertOrderEvent(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, eventType, description string, actorID *uuid.UUID) error {
	_, err := db.Exec(ctx,
		`INSERT INTO order_events (order_id, event_type, description, actor_id) VALUES ($1, $2, $3, $4)`,
		orderID, eventType, description, actorID,
	)
	return err
}

func GetOrderEvents(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID) ([]OrderEvent, error) {
	rows, err := db.Query(ctx,
		`SELECT e.id, e.order_id, e.event_type, e.description, e.actor_id,
			COALESCE(u.username, ''), COALESCE(u.role, ''), e.created_at
		FROM order_events e
		LEFT JOIN users u ON u.id = e.actor_id
		WHERE e.order_id = $1 ORDER BY e.created_at ASC`,
		orderID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := []OrderEvent{}
	for rows.Next() {
		var e OrderEvent
		if err := rows.Scan(&e.ID, &e.OrderID, &e.EventType, &e.Description, &e.ActorID,
			&e.ActorName, &e.ActorRole, &e.CreatedAt); err != nil {
			return nil, err
		}
		events = append(events, e)
	}
	return events, rows.Err()
}

func UpdateOrderStatus(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, status string) error {
	_, err := db.Exec(ctx, `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2`, status, orderID)
	return err
}

// MarkOrderPushedToMarg records that an order was successfully pushed to
// Marg ERP via InsertOrderDetail — margOrderNo is Marg's own assigned order
// number (echoed back from the first line's response; every subsequent
// line reuses it as that call's OrderID to link the lines together), used
// later to poll LiveOrderDispatchStatus2017. A non-null marg_order_no is
// the idempotency guard against double-submission.
func MarkOrderPushedToMarg(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, margOrderNo string) error {
	_, err := db.Exec(ctx,
		`UPDATE orders SET marg_order_no = $1, marg_pushed_at = NOW(), updated_at = NOW() WHERE id = $2`,
		margOrderNo, orderID,
	)
	return err
}

// MarkOrderItemPushedToMarg records that one specific line was successfully
// sent to Marg — called immediately after each individual InsertOrderDetail
// call succeeds (not batched until the whole order finishes), so a failure
// partway through leaves an accurate per-line record instead of losing
// track of what already went through. A later retry uses this to skip
// already-sent lines rather than resending them.
func MarkOrderItemPushedToMarg(ctx context.Context, db *pgxpool.Pool, itemID uuid.UUID) error {
	_, err := db.Exec(ctx, `UPDATE order_items SET marg_pushed_at = NOW() WHERE id = $1`, itemID)
	return err
}

// SetOrderMargInsertOrderID persists Marg's internal line-grouping OrderID
// the first time it's seen for an order, so a later resume (pushing only
// the items that failed/weren't reached last time) appends to the same
// Marg-side order instead of starting a brand new one. A no-op if already
// set — the first successful line "wins" for the life of the order.
func SetOrderMargInsertOrderID(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, insertOrderID string) error {
	_, err := db.Exec(ctx,
		`UPDATE orders SET marg_insert_order_id = $1 WHERE id = $2 AND marg_insert_order_id IS NULL`,
		insertOrderID, orderID,
	)
	return err
}

// MarkOrderChangedAfterMarg flags an order whose lines changed after it was
// sent to Marg, so the order page offers to send it again. A no-op for an
// order not sent yet.
func MarkOrderChangedAfterMarg(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID) error {
	_, err := db.Exec(ctx,
		`UPDATE orders SET marg_changed_at = NOW() WHERE id = $1 AND marg_order_no IS NOT NULL`, orderID)
	return err
}

// ResetOrderForMargResend makes a changed order sendable to Marg again as a
// new Marg order: its current Marg order number moves to
// marg_replaced_order_nos (to be deleted in Marg by hand) and every line
// goes back to not sent. Returns the replaced number. Refused (ok false)
// unless the order was sent and changed since.
func ResetOrderForMargResend(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID) (replaced string, ok bool, err error) {
	tx, err := db.Begin(ctx)
	if err != nil {
		return "", false, err
	}
	defer tx.Rollback(ctx)
	err = tx.QueryRow(ctx, `
		UPDATE orders o SET
			marg_replaced_order_nos = o.marg_replaced_order_nos || old.no,
			marg_order_no = NULL, marg_pushed_at = NULL, marg_insert_order_id = NULL,
			marg_changed_at = NULL, updated_at = NOW()
		FROM (SELECT id, marg_order_no AS no FROM orders WHERE id = $1 FOR UPDATE) old
		WHERE o.id = old.id AND old.no IS NOT NULL AND o.marg_changed_at IS NOT NULL
		RETURNING old.no`, orderID).Scan(&replaced)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	if _, err := tx.Exec(ctx, `UPDATE order_items SET marg_pushed_at = NULL WHERE order_id = $1`, orderID); err != nil {
		return "", false, err
	}
	return replaced, true, tx.Commit(ctx)
}

func UpdateOrderDetails(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID, req UpdateOrderDetailsRequest) error {
	_, err := db.Exec(ctx,
		`UPDATE orders SET delivery_person = $1, tracking_number = $2, expected_delivery = $3, delivery_notes = $4, eway_bill_number = $5, updated_at = NOW() WHERE id = $6`,
		req.DeliveryPerson, req.TrackingNumber, req.ExpectedDelivery, req.DeliveryNotes, req.EwayBillNumber, orderID,
	)
	return err
}

// UpdateOrderItem sets a line's quantity and returns the product's name and
// the quantity it had, for the order's history.
func UpdateOrderItem(ctx context.Context, db *pgxpool.Pool, itemID uuid.UUID, quantity int) (name string, oldQty int, err error) {
	err = db.QueryRow(ctx, `
		UPDATE order_items oi SET quantity = $1
		FROM (SELECT i.id, i.quantity, COALESCE(NULLIF(i.product_name, ''), p.name, '') AS name
		      FROM order_items i LEFT JOIN products p ON p.id = i.product_id
		      WHERE i.id = $2 FOR UPDATE OF i) old
		WHERE oi.id = old.id
		RETURNING old.name, old.quantity`, quantity, itemID).Scan(&name, &oldQty)
	return name, oldQty, err
}

// UpdateOrderItemBatch sets (or clears, if code is empty) which Marg batch
// staff have picked to fulfil this line from. Deliberately not paired with
// an order_events insert — this is an internal fulfilment detail, not
// something the partner should see in their order history.
func UpdateOrderItemBatch(ctx context.Context, db *pgxpool.Pool, itemID uuid.UUID, batchCode string) error {
	var code *string
	if batchCode != "" {
		code = &batchCode
	}
	_, err := db.Exec(ctx, `UPDATE order_items SET selected_batch_code = $1 WHERE id = $2`, code, itemID)
	return err
}

// OrderItemRate is one line's price in a batch save. A nil Rate clears the
// line back to unpriced rather than pricing it at zero.
type OrderItemRate struct {
	ItemID uuid.UUID `json:"item_id"`
	Rate   *float64  `json:"rate"`
}

// OrderItemRemark is one line's staff remark in a batch save. A nil or empty
// Remarks clears it.
type OrderItemRemark struct {
	ItemID  uuid.UUID `json:"item_id"`
	Remarks *string   `json:"remarks"`
}

// SaveOrderPricing writes an order's changed rates, remarks and freight in one
// transaction — the order page has a single Save, and half of it landing
// would leave the totals describing something nobody saved.
//
// Rates and remarks are each one UPDATE ... FROM unnest(...): the database is
// in ap-southeast-2 at ~400ms a round trip, so line-by-line would crawl.
// Every write is scoped to orderID as well as the item ids, so a caller cannot
// reach another order's lines by guessing ids.
//
// setFreight distinguishes "leave freight alone" from "set it", and a nil
// freight with setFreight clears it back to not-entered.
func SaveOrderPricing(ctx context.Context, db *pgxpool.Pool, orderID uuid.UUID,
	rates []OrderItemRate, remarks []OrderItemRemark, setFreight bool, freight *float64) error {

	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if len(rates) > 0 {
		// pgx has no encode plan for []uuid.UUID against uuid[], so ids go
		// as strings and Postgres casts them.
		ids := make([]string, len(rates))
		vals := make([]*float64, len(rates))
		for i, r := range rates {
			ids[i], vals[i] = r.ItemID.String(), r.Rate
		}
		if _, err := tx.Exec(ctx, `
			UPDATE order_items oi SET rate = v.rate
			FROM unnest($1::uuid[], $2::numeric[]) AS v(id, rate)
			WHERE oi.id = v.id AND oi.order_id = $3`, ids, vals, orderID); err != nil {
			return err
		}
	}

	if len(remarks) > 0 {
		ids := make([]string, len(remarks))
		vals := make([]*string, len(remarks))
		for i, r := range remarks {
			ids[i] = r.ItemID.String()
			if r.Remarks != nil && strings.TrimSpace(*r.Remarks) != "" {
				t := strings.TrimSpace(*r.Remarks)
				vals[i] = &t
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE order_items oi SET remarks = v.remarks
			FROM unnest($1::uuid[], $2::text[]) AS v(id, remarks)
			WHERE oi.id = v.id AND oi.order_id = $3`, ids, vals, orderID); err != nil {
			return err
		}
	}

	if setFreight {
		if _, err := tx.Exec(ctx, `UPDATE orders SET freight = $1 WHERE id = $2`, freight, orderID); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

// DeleteOrderItem removes a line and returns what it was (name and
// quantity), for the order's history; found is false when it was gone already.
func DeleteOrderItem(ctx context.Context, db *pgxpool.Pool, itemID uuid.UUID) (name string, qty int, found bool, err error) {
	err = db.QueryRow(ctx, `
		DELETE FROM order_items oi USING order_items i LEFT JOIN products p ON p.id = i.product_id
		WHERE oi.id = $1 AND i.id = oi.id
		RETURNING COALESCE(NULLIF(i.product_name, ''), p.name, ''), i.quantity`, itemID).Scan(&name, &qty)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", 0, false, nil
	}
	return name, qty, err == nil, err
}

// AddOrderItem adds a new line to an already-placed order — staff adding a
// product the customer didn't originally order, or correcting an omission.
// If the product is already on the order, bumps its quantity instead of
// creating a duplicate line.
func AddOrderItem(ctx context.Context, db *pgxpool.Pool, orderID, productID uuid.UUID, productName string, quantity int) (uuid.UUID, error) {
	var existingID uuid.UUID
	err := db.QueryRow(ctx,
		`SELECT id FROM order_items WHERE order_id = $1 AND product_id = $2`,
		orderID, productID,
	).Scan(&existingID)
	if err == nil {
		if _, err := db.Exec(ctx, `UPDATE order_items SET quantity = quantity + $1 WHERE id = $2`, quantity, existingID); err != nil {
			return uuid.Nil, err
		}
		return existingID, nil
	}
	if err != pgx.ErrNoRows {
		return uuid.Nil, err
	}

	var newID uuid.UUID
	err = db.QueryRow(ctx,
		`INSERT INTO order_items (order_id, product_id, product_name, quantity) VALUES ($1, $2, $3, $4) RETURNING id`,
		orderID, productID, productName, quantity,
	).Scan(&newID)
	return newID, err
}
