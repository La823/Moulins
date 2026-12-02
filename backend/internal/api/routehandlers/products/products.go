package products

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cache"
	"github.com/lavanyaarora/server/internal/middleware"
	"github.com/lavanyaarora/server/internal/models"
	"github.com/lavanyaarora/server/internal/utils"
	"github.com/lavanyaarora/server/internal/productrag"
	vectorsearch "github.com/lavanyaarora/server/internal/vectorsearch"
)

// syncVectorAsync re-embeds a product in the background after a
// create/update — uses a fresh context since r.Context() is cancelled the
// moment the handler returns, and never fails the actual API response.
func syncVectorAsync(db *pgxpool.Pool, id uuid.UUID) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := vectorsearch.SyncProductByID(ctx, db, id); err != nil {
			log.Printf("vector sync error for product %s: %v", id, err)
		}
	}()
	productrag.SyncProductAsync(db, id)
}

func deleteVectorAsync(id uuid.UUID) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if err := vectorsearch.DeleteProductVector(ctx, id); err != nil {
			log.Printf("vector delete error for product %s: %v", id, err)
		}
	}()
}

// actorID returns the acting staff user's ID for audit logging, or nil if
// it can't be parsed from the request context.
func actorID(r *http.Request) *uuid.UUID {
	id, err := uuid.Parse(r.Context().Value("user_id").(string))
	if err != nil {
		return nil
	}
	return &id
}

// isProductIDConflict reports whether err is a unique-constraint violation
// on products.product_id — the admin-supplied "actual product id" colliding
// with one already in use.
func isProductIDConflict(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "products_product_id_unique"
}

// isMargCodeConflict reports whether err is a unique-constraint violation
// on products.marg_code — this Marg product already has a linked product.
func isMargCodeConflict(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "products_marg_code_key"
}

// POST /admin/marg-products/{base_code}/create-product — creates a new
// product from a Marg product, auto-linking it via marg_code. name and a
// positive price are required (same rule as CreateProductHandler);
// everything else is optional and typically prefilled from the Marg
// product on the frontend, but still editable there before submit.
func CreateProductFromMargProductHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		baseCode := mux.Vars(r)["base_code"]
		if baseCode == "" {
			http.Error(w, "invalid base_code", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var req models.CreateProductRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if req.Name == "" || req.Price <= 0 {
			http.Error(w, "name and a valid price are required", http.StatusBadRequest)
			return
		}
		if req.Categories == nil {
			req.Categories = []string{}
		}
		req.MargCode = &baseCode
		// The product number is fixed: always the next from the counter, never
		// typed in (a typed number ahead of the counter makes a later "add
		// product" fail as a duplicate once the counter catches up).
		req.ProductID = nil

		id, err := models.CreateProduct(r.Context(), db, req)
		if err != nil {
			if isMargCodeConflict(err) {
				http.Error(w, "this Marg product is already linked to a product", http.StatusConflict)
				return
			}
			if strings.HasPrefix(err.Error(), "unknown categories:") || strings.HasPrefix(err.Error(), "unknown tags:") {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if isProductIDConflict(err) {
				http.Error(w, "that product id is already in use", http.StatusBadRequest)
				return
			}
			log.Printf("create product from marg product error: %v", err)
			http.Error(w, "could not create product", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), "categories")
		rdb.DelPattern(r.Context(), "products:*")
		models.LogAction(r.Context(), db, actorID(r), "product.created", "product", &id, fmt.Sprintf("Created product %q from Marg base code %s", req.Name, baseCode))
		syncVectorAsync(db, id)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]uuid.UUID{"id": id})
	}
}

// The four lookups below are independent, so they run at the same time: the
// database is a long round trip away (Sydney, from a Mumbai server), and one
// after another they cost four of those instead of one.
func loadProductRelations(r *http.Request, db *pgxpool.Pool, p *models.Product) {
	ctx := r.Context()
	var (
		images     []models.ProductImage
		docs       []models.ProductDocument
		cats, tags []string
		wg         sync.WaitGroup
	)
	wg.Add(4)
	go func() { defer wg.Done(); images, _ = models.GetProductImages(ctx, db, p.ID) }()
	go func() { defer wg.Done(); docs, _ = models.GetProductDocuments(ctx, db, p.ID) }()
	go func() { defer wg.Done(); cats, _ = models.GetProductCategories(ctx, db, p.ID) }()
	go func() { defer wg.Done(); tags, _ = models.GetProductTags(ctx, db, p.ID) }()
	wg.Wait()

	if images == nil {
		images = []models.ProductImage{}
	}
	for i := range images {
		images[i].ImageURL = utils.GetPublicURL(images[i].ImageKey)
	}
	p.Images = images

	if docs == nil {
		docs = []models.ProductDocument{}
	}
	for i := range docs {
		docs[i].FileURL = utils.GetPublicURL(docs[i].FileKey)
	}
	p.Documents = docs

	if p.AudioKey != nil {
		p.AudioURL = utils.GetPublicURL(*p.AudioKey)
	}
	if p.ThumbKey != nil {
		p.ThumbURL = utils.GetPublicURL(*p.ThumbKey)
	}

	if cats == nil {
		cats = []string{}
	}
	p.Categories = cats

	if tags == nil {
		tags = []string{}
	}
	p.Tags = tags
}

func loadProductRelationsBatch(r *http.Request, db *pgxpool.Pool, products []models.Product) {
	if len(products) == 0 {
		return
	}

	ids := make([]uuid.UUID, len(products))
	for i := range products {
		ids[i] = products[i].ID
	}

	// independent lookups, run at the same time — see loadProductRelations
	ctx := r.Context()
	var (
		imagesMap        map[uuid.UUID][]models.ProductImage
		docsMap          map[uuid.UUID][]models.ProductDocument
		catsMap, tagsMap map[uuid.UUID][]string
		wg               sync.WaitGroup
	)
	wg.Add(4)
	go func() { defer wg.Done(); imagesMap, _ = models.GetProductImagesBatch(ctx, db, ids) }()
	go func() { defer wg.Done(); docsMap, _ = models.GetProductDocumentsBatch(ctx, db, ids) }()
	go func() { defer wg.Done(); catsMap, _ = models.GetProductCategoriesBatch(ctx, db, ids) }()
	go func() { defer wg.Done(); tagsMap, _ = models.GetProductTagsBatch(ctx, db, ids) }()
	wg.Wait()

	for i := range products {
		images := imagesMap[products[i].ID]
		if images == nil {
			images = []models.ProductImage{}
		}
		for j := range images {
			images[j].ImageURL = utils.GetPublicURL(images[j].ImageKey)
		}
		products[i].Images = images

		docs := docsMap[products[i].ID]
		if docs == nil {
			docs = []models.ProductDocument{}
		}
		for j := range docs {
			docs[j].FileURL = utils.GetPublicURL(docs[j].FileKey)
		}
		products[i].Documents = docs

		if products[i].AudioKey != nil {
			products[i].AudioURL = utils.GetPublicURL(*products[i].AudioKey)
		}
		if products[i].ThumbKey != nil {
			products[i].ThumbURL = utils.GetPublicURL(*products[i].ThumbKey)
		}

		cats := catsMap[products[i].ID]
		if cats == nil {
			cats = []string{}
		}
		products[i].Categories = cats

		tags := tagsMap[products[i].ID]
		if tags == nil {
			tags = []string{}
		}
		products[i].Tags = tags
	}
}

func invalidateProduct(rdb *cache.Client, r *http.Request, id uuid.UUID) {
	rdb.Del(r.Context(), fmt.Sprintf("product:%s", id), "categories")
	rdb.DelPattern(r.Context(), "products:*")
}

// POST /admin/products
func CreateProductHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

		var req models.CreateProductRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		if req.Name == "" || req.Price <= 0 {
			http.Error(w, "name and a valid price are required", http.StatusBadRequest)
			return
		}

		if req.Categories == nil {
			req.Categories = []string{}
		}
		// The product number is fixed: always the next from the counter, never
		// typed in (a typed number ahead of the counter makes a later "add
		// product" fail as a duplicate once the counter catches up).
		req.ProductID = nil

		id, err := models.CreateProduct(r.Context(), db, req)
		if err != nil {
			if strings.HasPrefix(err.Error(), "unknown categories:") || strings.HasPrefix(err.Error(), "unknown tags:") {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if isProductIDConflict(err) {
				http.Error(w, "that product id is already in use", http.StatusBadRequest)
				return
			}
			log.Printf("create product error: %v", err)
			http.Error(w, "could not create product", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), "categories")
		rdb.DelPattern(r.Context(), "products:*")
		models.LogAction(r.Context(), db, actorID(r), "product.created", "product", &id, fmt.Sprintf("Created product %q", req.Name))
		syncVectorAsync(db, id)

		if req.ProductForm != nil {
			// Best-effort: links the new product to its product_forms row and
			// assigns its warehouse inventory code. Never fails the create —
			// the product itself is already saved successfully above.
			if err := models.AssignProductForm(r.Context(), db, id, *req.ProductForm); err != nil {
				log.Printf("assign product form error: %v", err)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]uuid.UUID{"id": id})
	}
}

type productListResult struct {
	Products    []models.Product `json:"products"`
	Total       int              `json:"total"`
	Page        int              `json:"page"`
	Limit       int              `json:"limit"`
	TotalPages  int              `json:"total_pages"`
	Suggestions []string         `json:"suggestions,omitempty"`
	// InventoryCodes is only populated for the admin (activeOnly=false)
	// listing — keyed by product id (as a string, since JSON object keys
	// must be strings) — so the public storefront/mobile response shape is
	// completely unaffected.
	InventoryCodes map[string]string `json:"inventory_codes,omitempty"`
}

// GET /products and GET /admin/products
// GET /products/forms — every distinct product_form in use, for the
// "Type" filter on the product listing.
func ProductFormsHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		const cacheKey = "products:forms"
		var cached []string
		if rdb.GetJSON(r.Context(), cacheKey, &cached) {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(cached)
			return
		}

		forms, err := models.GetDistinctProductForms(r.Context(), db)
		if err != nil {
			log.Printf("list product forms error: %v", err)
			http.Error(w, "could not fetch product forms", http.StatusInternalServerError)
			return
		}

		rdb.SetJSON(r.Context(), cacheKey, forms, 30*time.Minute)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(forms)
	}
}

// invalidateProductFormCaches drops both the public /products/forms cache
// (normalized labels) and the storefront product-list cache — a form rename
// or clear changes what those endpoints return, and the list cache key is
// keyed by filter params so a blanket flush is simplest.
func invalidateProductFormCaches(ctx context.Context, rdb *cache.Client) {
	rdb.Del(ctx, "products:forms")
}

// GET /admin/products/forms — every distinct product_form value in use
// (exact string, not normalized), with a per-value product count, for the
// "Product Forms" manager in the admin panel.
func AdminListProductFormsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		forms, err := models.ListProductFormsWithCounts(r.Context(), db)
		if err != nil {
			log.Printf("list product forms with counts error: %v", err)
			http.Error(w, "could not fetch product forms", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(forms)
	}
}

// PUT /admin/products/forms/{name} — body {"name": "New Label"}
// Renames a product_form value on every product that has it.
func AdminRenameProductFormHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		oldName := mux.Vars(r)["name"]
		var req struct {
			Name string `json:"name"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		newName := strings.TrimSpace(req.Name)
		if newName == "" {
			http.Error(w, "name is required", http.StatusBadRequest)
			return
		}

		count, err := models.RenameProductForm(r.Context(), db, oldName, newName)
		if err != nil {
			log.Printf("rename product form error: %v", err)
			http.Error(w, "could not rename product form", http.StatusInternalServerError)
			return
		}

		invalidateProductFormCaches(r.Context(), rdb)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"status": "renamed", "products_updated": count})
	}
}

// PATCH /admin/products/forms/{name}/prefix — body {"prefix": "TB"}
// Changes the prefix used for this form's future inventory codes. Refused
// if the form already has codes assigned (see RenameProductFormPrefix).
func AdminChangeProductFormPrefixHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := mux.Vars(r)["name"]
		var req struct {
			Prefix string `json:"prefix"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		if err := models.RenameProductFormPrefix(r.Context(), db, name, req.Prefix); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		invalidateProductFormCaches(r.Context(), rdb)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "updated"})
	}
}

// DELETE /admin/products/forms/{name} — clears this form (sets product_form
// to NULL) on every product that has it.
func AdminClearProductFormHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := mux.Vars(r)["name"]

		count, err := models.ClearProductForm(r.Context(), db, name)
		if err != nil {
			log.Printf("clear product form error: %v", err)
			http.Error(w, "could not clear product form", http.StatusInternalServerError)
			return
		}

		invalidateProductFormCaches(r.Context(), rdb)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"status": "cleared", "products_updated": count})
	}
}

// GET /admin/products/{id}/inventory-code — the warehouse inventory code
// assigned to this product (e.g. "T-14"), plus its form name/prefix. Kept as
// its own small endpoint rather than added to the main product GET/list
// response, so the widely-used Product JSON shape (storefront, mobile app,
// etc.) doesn't change.
func GetProductInventoryCodeHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		info, err := models.GetProductInventoryInfo(r.Context(), db, id)
		if err != nil {
			log.Printf("get product inventory info error: %v", err)
			http.Error(w, "could not fetch inventory code", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(info)
	}
}

func ListProductsHandler(db *pgxpool.Pool, activeOnly bool, rdb ...*cache.Client) http.HandlerFunc {
	var c *cache.Client
	if len(rdb) > 0 {
		c = rdb[0]
	}
	return func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if page < 1 {
			page = 1
		}
		if limit < 0 {
			limit = 20
		} else if limit > 100 {
			limit = 0 // treat "more than 100" as "no limit" rather than silently shrinking to 20
		}
		search := r.URL.Query().Get("search")
		category := r.URL.Query().Get("category")
		form := r.URL.Query().Get("form")
		tag := r.URL.Query().Get("tag")
		imageCount := r.URL.Query().Get("image_count")   // "", "1", "2", "3plus"
		licenceType := r.URL.Query().Get("licence_type") // "", "<id>", "none"
		zone := r.URL.Query().Get("zone")                // "", "<zone code>", "none"
		// Preferred over category: a uuid survives renaming, a name does not.
		categoryID := r.URL.Query().Get("category_id")
		nameOnly := r.URL.Query().Get("name_only") == "true"
		saltOnly := r.URL.Query().Get("salt_only") == "true"
		sortBy := r.URL.Query().Get("sort_by")
		sortDir := r.URL.Query().Get("sort_dir")
		offset := (page - 1) * limit

		// Who's looking decides which products they get. The staff list
		// (activeOnly false) is the whole catalogue; the public one is
		// filtered, and cached per scope — never shared across partners
		// whose rules differ.
		viewer, scope := models.EveryProduct, middleware.ProductScopeAll
		if activeOnly {
			viewer, scope = middleware.ProductViewerFor(r, db, c)
		}

		cacheKey := fmt.Sprintf("products:scope=%s:active=%v:p=%d:l=%d:s=%s:cat=%s:form=%s:tag=%s:img=%s:lic=%s:zone=%s:cid=%s:no=%v:so=%v:sb=%s:sd=%s", scope, activeOnly, page, limit, search, category, form, tag, imageCount, licenceType, zone, categoryID, nameOnly, saltOnly, sortBy, sortDir)
		var cached productListResult
		if c.GetJSON(r.Context(), cacheKey, &cached) {
			if activeOnly && middleware.IsVisitor(r) {
				forVisitors(cached.Products)
			}
			if activeOnly && middleware.BuysFromPartner(r) {
				forRetailers(cached.Products)
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(cached)
			return
		}

		products, total, suggestions, err := models.GetAllProductsWithSuggestion(r.Context(), db, viewer, activeOnly, search, category, categoryID, form, tag, imageCount, licenceType, zone, limit, offset, nameOnly, saltOnly, sortBy, sortDir)
		if err != nil {
			log.Printf("list products error: %v", err)
			http.Error(w, "could not fetch products", http.StatusInternalServerError)
			return
		}

		loadProductRelationsBatch(r, db, products)

		totalPages := 1
		if limit > 0 {
			totalPages = int(math.Ceil(float64(total) / float64(limit)))
		}

		result := productListResult{
			Products:    products,
			Total:       total,
			Page:        page,
			Limit:       limit,
			TotalPages:  totalPages,
			Suggestions: suggestions,
		}

		if !activeOnly {
			ids := make([]uuid.UUID, len(products))
			for i, p := range products {
				ids[i] = p.ID
			}
			codes, err := models.GetInventoryCodesForProducts(r.Context(), db, ids)
			if err != nil {
				log.Printf("get inventory codes for product list error: %v", err)
			} else {
				result.InventoryCodes = make(map[string]string, len(codes))
				for id, code := range codes {
					result.InventoryCodes[id.String()] = code
				}
			}
		}

		c.SetJSON(r.Context(), cacheKey, result, 5*time.Minute)
		if activeOnly && middleware.IsVisitor(r) {
			forVisitors(result.Products) // after caching: the cache is shared
		}
		if activeOnly && middleware.BuysFromPartner(r) {
			forRetailers(result.Products) // after caching: shared with their partner
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	}
}

// GET /products/{id}
func GetProductHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		cacheKey := fmt.Sprintf("product:%s", id)
		var product models.Product
		p := &product
		if !rdb.GetJSON(r.Context(), cacheKey, p) {
			p, err = models.GetProductByID(r.Context(), db, id)
			if err != nil {
				http.Error(w, "product not found", http.StatusNotFound)
				return
			}
			loadProductRelations(r, db, p)
			rdb.SetJSON(r.Context(), cacheKey, p, 10*time.Minute)
		}

		// A product kept from this viewer looks like one that doesn't exist,
		// so its page can't be reached by link, favourite or old bookmark.
		// The public scope is decided by the exclusive flag alone; only a
		// partner with rules of their own needs the database.
		viewer, scope := middleware.ProductViewerFor(r, db, rdb)
		visible := !p.Exclusive
		switch {
		case scope == middleware.ProductScopeAll:
			visible = true
		case scope != middleware.ProductScopePublic:
			if visible, err = models.CanSeeProduct(r.Context(), db, viewer, id); err != nil {
				log.Printf("product visibility check error: %v", err)
				http.Error(w, "could not fetch product", http.StatusInternalServerError)
				return
			}
		}
		if !visible {
			http.Error(w, "product not found", http.StatusNotFound)
			return
		}
		if middleware.IsVisitor(r) {
			forVisitor(p) // p is this request's own copy, fresh or decoded from the cache
		}
		if middleware.BuysFromPartner(r) {
			forRetailer(p)
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(p)
	}
}

// PUT /admin/products/{id}
func UpdateProductHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var req models.UpdateProductRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		// the product number never changes once given; a sent one is ignored
		// (old pages still send it with every save)
		req.ProductID = nil

		if err := models.UpdateProduct(r.Context(), db, id, req); err != nil {
			if strings.HasPrefix(err.Error(), "unknown categories:") || strings.HasPrefix(err.Error(), "unknown tags:") {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if isProductIDConflict(err) {
				http.Error(w, "that product id is already in use", http.StatusBadRequest)
				return
			}
			if isMargCodeConflict(err) {
				http.Error(w, "that Marg base code is already linked to another product", http.StatusConflict)
				return
			}
			log.Printf("update product error: %v", err)
			http.Error(w, "could not update product", http.StatusInternalServerError)
			return
		}

		invalidateProduct(rdb, r, id)
		models.LogAction(r.Context(), db, actorID(r), "product.updated", "product", &id, "Updated a product")
		syncVectorAsync(db, id)

		if req.ProductForm != nil {
			// Best-effort, same as on create — never fails the update.
			if err := models.AssignProductForm(r.Context(), db, id, *req.ProductForm); err != nil {
				log.Printf("assign product form error: %v", err)
			}
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "updated"})
	}
}

// DELETE /admin/products/{id}
func DeleteProductHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		if err := models.DeleteProduct(r.Context(), db, id); err != nil {
			log.Printf("delete product error: %v", err)
			http.Error(w, "could not delete product", http.StatusInternalServerError)
			return
		}
		models.LogAction(r.Context(), db, actorID(r), "product.deleted", "product", &id, "Deleted a product")
		deleteVectorAsync(id)
		productrag.SyncProductAsync(db, id) // a product that is gone loses its chunks

		invalidateProduct(rdb, r, id)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "deleted"})
	}
}

// POST /admin/products/upload-url
func UploadURLHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

		var req struct {
			Filename string `json:"filename"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Filename == "" {
			http.Error(w, "filename is required", http.StatusBadRequest)
			return
		}

		uploadURL, key, err := utils.GeneratePresignedUploadURL(req.Filename)
		if err != nil {
			log.Printf("presign error: %v", err)
			http.Error(w, "could not generate upload url", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"upload_url": uploadURL,
			"key":        key,
		})
	}
}

// POST /admin/products/{id}/images
func AddImageHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		productID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var req struct {
			ImageKey  string `json:"image_key"`
			SortOrder int    `json:"sort_order"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.ImageKey == "" {
			http.Error(w, "image_key is required", http.StatusBadRequest)
			return
		}

		imgID, err := models.AddProductImage(r.Context(), db, productID, req.ImageKey, req.SortOrder)
		if err != nil {
			log.Printf("add image error: %v", err)
			http.Error(w, "could not add image", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))

		// let browsers and phones keep the picture for a year instead of
		// downloading it again — in the background, since it's an S3 copy
		// and the upload has already worked either way
		go func(key string) {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if err := utils.SetLongCacheControl(ctx, key); err != nil {
				log.Printf("set cache-control on %s: %v", key, err)
			}
		}(req.ImageKey)
		ensureThumbnailAsync(db, rdb, productID)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]uuid.UUID{"id": imgID})
	}
}

// DELETE /admin/products/images/{imgId}
func DeleteImageHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		imgID, err := uuid.Parse(mux.Vars(r)["imgId"])
		if err != nil {
			http.Error(w, "invalid image id", http.StatusBadRequest)
			return
		}

		// Get product ID before deletion for cache invalidation
		productID, _ := models.GetProductIDByImageID(r.Context(), db, imgID)

		if err := models.DeleteProductImage(r.Context(), db, imgID); err != nil {
			log.Printf("delete image error: %v", err)
			http.Error(w, "could not delete image", http.StatusInternalServerError)
			return
		}

		if productID != uuid.Nil {
			rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "deleted"})
	}
}

// PATCH /admin/products/images/{imgId}/hidden — staff-only: hides an image
// from customer-facing views without deleting it. The image stays visible
// in the admin panel (with this toggle) so it can be un-hidden later.
type imageHiddenRequest struct {
	Hidden bool `json:"hidden"`
}

func SetImageHiddenHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		imgID, err := uuid.Parse(mux.Vars(r)["imgId"])
		if err != nil {
			http.Error(w, "invalid image id", http.StatusBadRequest)
			return
		}

		var req imageHiddenRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		if err := models.SetImageHidden(r.Context(), db, imgID, req.Hidden); err != nil {
			log.Printf("set image hidden error: %v", err)
			http.Error(w, "could not update image", http.StatusInternalServerError)
			return
		}

		if productID, err := models.GetProductIDByImageID(r.Context(), db, imgID); err == nil && productID != uuid.Nil {
			rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"message": "updated"})
	}
}

// POST /admin/products/{id}/documents
func AddDocumentHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		productID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var req struct {
			Name    string `json:"name"`
			FileKey string `json:"file_key"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		if req.Name == "" || req.FileKey == "" {
			http.Error(w, "name and file_key are required", http.StatusBadRequest)
			return
		}

		docID, err := models.AddProductDocument(r.Context(), db, productID, req.Name, req.FileKey)
		if err != nil {
			log.Printf("add document error: %v", err)
			http.Error(w, "could not add document", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))
		productrag.SyncProductAsync(db, productID) // reads the new PDF into the product assistant

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]uuid.UUID{"id": docID})
	}
}

// PUT /admin/products/{id}/audio — set (or, with an empty file_key, clear)
// the product's single audio clip. Reuses the same generic S3 doc-upload
// presign as documents; audio files are just another key/filename.
func SetProductAudioHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		productID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid product id", http.StatusBadRequest)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		var req struct {
			FileKey string `json:"file_key"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		var audioKey *string
		if req.FileKey != "" {
			audioKey = &req.FileKey
		}

		if err := models.SetProductAudio(r.Context(), db, productID, audioKey); err != nil {
			log.Printf("set product audio error: %v", err)
			http.Error(w, "could not set audio", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "updated"})
	}
}

// DELETE /admin/products/documents/{docId}
func DeleteDocumentHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		docID, err := uuid.Parse(mux.Vars(r)["docId"])
		if err != nil {
			http.Error(w, "invalid document id", http.StatusBadRequest)
			return
		}

		productID, _ := models.GetProductIDByDocumentID(r.Context(), db, docID)

		if err := models.DeleteProductDocument(r.Context(), db, docID); err != nil {
			log.Printf("delete document error: %v", err)
			http.Error(w, "could not delete document", http.StatusInternalServerError)
			return
		}
		productrag.DeleteDocumentAsync(docID)

		if productID != uuid.Nil {
			rdb.Del(r.Context(), fmt.Sprintf("product:%s", productID))
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "deleted"})
	}
}

// POST /admin/products/document-upload-url
func DocumentUploadURLHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

		var req struct {
			Filename string `json:"filename"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Filename == "" {
			http.Error(w, "filename is required", http.StatusBadRequest)
			return
		}

		uploadURL, key, err := utils.GeneratePresignedDocUploadURL(req.Filename)
		if err != nil {
			log.Printf("presign doc error: %v", err)
			http.Error(w, "could not generate upload url", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"upload_url": uploadURL,
			"key":        key,
		})
	}
}

// DownloadImageHandler gates product image downloads behind login: product
// listing/detail is public (so the site is browsable), but a raw S3 image
// URL is otherwise a plain public link with no auth check at all. This
// endpoint requires a valid session to even obtain a (short-lived) download
// URL, and forces a real "Save As" download via Content-Disposition rather
// than just opening the image in a new tab.
func DownloadImageHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		imgID, err := uuid.Parse(mux.Vars(r)["imgId"])
		if err != nil {
			http.Error(w, "invalid image id", http.StatusBadRequest)
			return
		}

		var imageKey, productName string
		err = db.QueryRow(r.Context(),
			`SELECT pi.image_key, p.name FROM product_images pi
			 JOIN products p ON p.id = pi.product_id
			 WHERE pi.id = $1`,
			imgID,
		).Scan(&imageKey, &productName)
		if err != nil {
			http.Error(w, "image not found", http.StatusNotFound)
			return
		}

		ext := "jpg"
		if i := strings.LastIndex(imageKey, "."); i != -1 {
			ext = imageKey[i+1:]
		}
		filename := fmt.Sprintf("%s.%s", strings.ReplaceAll(productName, " ", "_"), ext)

		downloadURL, err := utils.GeneratePresignedDownloadURL(imageKey, filename)
		if err != nil {
			log.Printf("presign download error: %v", err)
			http.Error(w, "could not generate download url", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"download_url": downloadURL})
	}
}
