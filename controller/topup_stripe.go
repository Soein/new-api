package controller

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/checkout/session"
	"github.com/stripe/stripe-go/v81/webhook"
)

var stripeAdaptor = &StripeAdaptor{}

// StripePayRequest represents a payment request for Stripe checkout.
type StripePayRequest struct {
	// Amount is the quantity of units to purchase.
	Amount int64 `json:"amount"`
	// PaymentMethod specifies the payment method (e.g., "stripe").
	PaymentMethod string `json:"payment_method"`
	// SuccessURL is the optional custom URL to redirect after successful payment.
	// If empty, defaults to the server's console log page.
	SuccessURL string `json:"success_url,omitempty"`
	// CancelURL is the optional custom URL to redirect when payment is canceled.
	// If empty, defaults to the server's console topup page.
	CancelURL string `json:"cancel_url,omitempty"`
}

type StripeAdaptor struct {
}

func (*StripeAdaptor) RequestAmount(c *gin.Context, req *StripePayRequest) {
	if req.Amount < getStripeMinTopup() {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getStripeMinTopup()}))
		return
	}
	if req.Amount > 10000 {
		paymentError(c, common.NewMessage("Top-up amount cannot exceed {{max}}", map[string]any{"max": 10000}))
		return
	}
	id := c.GetInt("id")
	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return
	}
	if rejectInvalidCreditedQuota(c, id, getStripeCreditedQuota(req.Amount, group)) {
		return
	}
	payMoney := getStripePayMoney(float64(req.Amount), group)
	if payMoney <= 0.01 {
		paymentError(c, common.NewMessage("Payment amount is too low"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": strconv.FormatFloat(payMoney, 'f', 2, 64)})
}

func (*StripeAdaptor) RequestPay(c *gin.Context, req *StripePayRequest) {
	if req.PaymentMethod != model.PaymentMethodStripe {
		paymentError(c, common.NewMessage("Unsupported payment channel"))
		return
	}
	if req.Amount < getStripeMinTopup() {
		common.ApiErrorStatus(c, http.StatusOK, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getStripeMinTopup()}), gin.H{"data": 10})
		return
	}
	if req.Amount > 10000 {
		common.ApiErrorStatus(c, http.StatusOK, common.NewMessage("Top-up amount cannot exceed {{max}}", map[string]any{"max": 10000}), gin.H{"data": 10})
		return
	}

	if req.SuccessURL != "" && common.ValidateRedirectURL(req.SuccessURL) != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Payment success redirect URL is not in the trusted domain list"), gin.H{"data": ""})
		return
	}

	if req.CancelURL != "" && common.ValidateRedirectURL(req.CancelURL) != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Payment cancel redirect URL is not in the trusted domain list"), gin.H{"data": ""})
		return
	}

	id := c.GetInt("id")
	user, err := model.GetUserById(id, false)
	if err != nil || user == nil {
		paymentError(c, common.NewMessage("User does not exist"))
		return
	}
	chargedMoney := GetChargedAmount(float64(req.Amount), *user)
	if rejectInvalidCreditedQuota(c, id,
		decimal.NewFromFloat(chargedMoney).Mul(decimal.NewFromFloat(common.QuotaPerUnit)),
	) {
		return
	}

	checkout, err := createStripeTopUpSession(user.StripeCustomer, user.Email, req.Amount, req.SuccessURL, req.CancelURL)
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Stripe failed to create Checkout Session user_id=%d amount=%d error=%q", id, req.Amount, err.Error()))
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}

	referenceId := checkout.ClientReferenceID
	topUp := &model.TopUp{
		UserId:            id,
		Amount:            req.Amount,
		Money:             chargedMoney,
		TradeNo:           referenceId,
		StripeSessionHash: stripeTradeNo(checkout.ID),
		PaymentMethod:     model.PaymentMethodStripe,
		PaymentProvider:   model.PaymentProviderStripe,
		CreateTime:        time.Now().Unix(),
		Status:            common.TopUpStatusPending,
	}
	err = topUp.Insert()
	if err != nil {
		logger.LogError(c.Request.Context(), common.LogText("Stripe failed to create top-up order user_id=%d trade_no=%s amount=%d error=%q", id, referenceId, req.Amount, err.Error()))
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	logger.LogInfo(c.Request.Context(), common.LogText("Stripe top-up order created user_id=%d trade_no=%s amount=%d money=%.2f", id, referenceId, req.Amount, chargedMoney))
	c.JSON(http.StatusOK, gin.H{
		"message": "success",
		"data": gin.H{
			"pay_link": checkout.URL,
		},
	})
}

func RequestStripeAmount(c *gin.Context) {
	var req StripePayRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}
	stripeAdaptor.RequestAmount(c, &req)
}

func RequestStripePay(c *gin.Context) {
	var req StripePayRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}
	stripeAdaptor.RequestPay(c, &req)
}

func StripeWebhook(c *gin.Context) {
	ctx := c.Request.Context()
	if !isStripeWebhookEnabled() {
		logger.LogWarn(ctx, common.LogText("Stripe webhook rejected reason=webhook_disabled path=%q client_ip=%s", c.Request.RequestURI, c.ClientIP()))
		c.AbortWithStatus(http.StatusForbidden)
		return
	}

	payload, err := io.ReadAll(c.Request.Body)
	if err != nil {
		logger.LogError(ctx, common.LogText("Stripe webhook failed to read request body path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), err.Error()))
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}

	signature := c.GetHeader("Stripe-Signature")
	event, err := webhook.ConstructEventWithOptions(payload, signature, setting.StripeWebhookSecret, webhook.ConstructEventOptions{
		IgnoreAPIVersionMismatch: true,
	})

	if err != nil {
		logger.LogWarn(ctx, common.LogText("Stripe webhook signature verification failed path=%q client_ip=%s error=%q", c.Request.RequestURI, c.ClientIP(), err.Error()))
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}

	callerIp := c.ClientIP()
	logger.LogInfo(ctx, common.LogText("Stripe webhook signature verified event_type=%s client_ip=%s path=%q", string(event.Type), callerIp, c.Request.RequestURI))
	// Only the signed Checkout snapshot can select an order. A Payment Link
	// can carry an arbitrary client_reference_id chosen by its visitor.
	switch event.Type {
	case stripe.EventTypeCheckoutSessionCompleted, stripe.EventTypeCheckoutSessionAsyncPaymentSucceeded,
		stripe.EventTypeCheckoutSessionAsyncPaymentFailed, stripe.EventTypeCheckoutSessionExpired:
	default:
		c.Status(http.StatusOK)
		return
	}
	var checkout stripe.CheckoutSession
	if event.Data == nil || common.Unmarshal(event.Data.Raw, &checkout) != nil ||
		checkout.Object != "checkout.session" || !strings.HasPrefix(checkout.ID, "cs_") {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}
	if checkout.PaymentLink != nil || checkout.Mode == stripe.CheckoutSessionModeSetup {
		c.Status(http.StatusOK)
		return
	}

	switch event.Type {
	case stripe.EventTypeCheckoutSessionCompleted, stripe.EventTypeCheckoutSessionAsyncPaymentSucceeded:
		if checkout.Status != stripe.CheckoutSessionStatusComplete || checkout.PaymentStatus != stripe.CheckoutSessionPaymentStatusPaid {
			// A delayed payment gets a separate async result.
			c.Status(http.StatusOK)
			return
		}
	case stripe.EventTypeCheckoutSessionExpired:
		if checkout.Status != stripe.CheckoutSessionStatusExpired {
			c.Status(http.StatusOK)
			return
		}
	case stripe.EventTypeCheckoutSessionAsyncPaymentFailed:
		if checkout.PaymentStatus == stripe.CheckoutSessionPaymentStatusPaid {
			c.Status(http.StatusOK)
			return
		}
	}

	tradeNo, err := resolveStripeCheckout(ctx, &checkout)
	if err != nil {
		logger.LogError(ctx, common.LogText("Stripe order verification failed, retry delivery event_id=%s", event.ID))
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}
	if tradeNo == "" {
		// Other applications can share this Stripe account.
		c.Status(http.StatusOK)
		return
	}

	LockOrder(tradeNo)
	defer UnlockOrder(tradeNo)
	subscription := checkout.Mode == stripe.CheckoutSessionModeSubscription
	switch event.Type {
	case stripe.EventTypeCheckoutSessionExpired, stripe.EventTypeCheckoutSessionAsyncPaymentFailed:
		if subscription {
			err = model.ExpireSubscriptionOrder(tradeNo, model.PaymentProviderStripe)
		} else {
			status := common.TopUpStatusExpired
			if event.Type == stripe.EventTypeCheckoutSessionAsyncPaymentFailed {
				status = common.TopUpStatusFailed
			}
			err = model.UpdatePendingTopUpStatus(tradeNo, model.PaymentProviderStripe, status)
		}
	default:
		customerID := ""
		if checkout.Customer != nil {
			customerID = checkout.Customer.ID
		}
		if subscription {
			detail := common.GetJsonString(map[string]any{
				"customer":     customerID,
				"amount_total": strconv.FormatInt(checkout.AmountTotal, 10),
				"currency":     strings.ToUpper(string(checkout.Currency)),
				"event_type":   string(event.Type),
			})
			err = model.CompleteSubscriptionOrder(tradeNo, detail, model.PaymentProviderStripe, "")
		} else {
			err = model.Recharge(tradeNo, customerID, callerIp)
		}
	}
	if err != nil {
		logger.LogError(ctx, common.LogText("Stripe order update failed, retry delivery trade_no=%s event_id=%s", tradeNo, event.ID))
		c.AbortWithStatus(http.StatusServiceUnavailable)
		return
	}
	logger.LogInfo(ctx, common.LogText("Stripe order processed trade_no=%s event_type=%s", tradeNo, string(event.Type)))
	c.Status(http.StatusOK)
}

const stripeOrderPrefix = "stripe_order_"

// resolveStripeCheckout accepts three generations of pending orders. The
// digest-only generation never used a client reference. For newer orders the
// reference is a lookup hint, and the immutable local binding must match.
// Empty results acknowledge unrelated or already processed events. Errors
// ask Stripe to retry instead of acknowledging a payment we could not verify.
func resolveStripeCheckout(ctx context.Context, checkout *stripe.CheckoutSession) (string, error) {
	subscription := checkout.Mode == stripe.CheckoutSessionModeSubscription
	digest := stripeTradeNo(checkout.ID)
	ref := checkout.ClientReferenceID
	if suffix, ok := strings.CutPrefix(ref, stripeOrderPrefix); ok {
		if len(suffix) != 32 {
			return "", nil
		}
		if _, err := hex.DecodeString(suffix); err != nil {
			return "", nil
		}
		order, err := model.FindStripeCheckoutOrder(ref, subscription)
		if err != nil {
			return "", err
		}
		if order == nil {
			return "", errors.New("Stripe order not yet available")
		}
		if order.StripeSessionHash != digest || order.Status != common.TopUpStatusPending {
			return "", nil
		}
		return ref, nil
	}

	order, err := model.FindStripeCheckoutOrder(digest, subscription)
	if err != nil {
		return "", err
	}
	if order != nil {
		if order.Status != common.TopUpStatusPending {
			return "", nil
		}
		return digest, nil
	}

	// Pre-migration orders stored no Session ID. Verify their exact legacy
	// reference, mode and purchased items using the merchant API before any
	// change to payment state, including expiration or delayed failure.
	prefix := "ref_"
	if subscription {
		prefix = "sub_ref_"
	}
	suffix, ok := strings.CutPrefix(ref, prefix)
	if !ok || len(suffix) != 40 || (!subscription && checkout.Mode != stripe.CheckoutSessionModePayment) {
		return "", nil
	}
	if _, err := hex.DecodeString(suffix); err != nil {
		return "", nil
	}
	order, err = model.FindStripeCheckoutOrder(ref, subscription)
	if err != nil || order == nil || order.Status != common.TopUpStatusPending || order.StripeSessionHash != "" {
		return "", err
	}

	priceID, quantity := setting.StripePriceId, order.Amount
	if subscription {
		plan, err := model.GetSubscriptionPlanById(order.PlanId)
		if err != nil {
			return "", err
		}
		priceID, quantity = plan.StripePriceId, 1
	}
	// The previous gateway inserted the order immediately after creating
	// Checkout. Compare creation times, not the time of a delayed payment.
	const maxClockSkew = int64(5 * time.Minute / time.Second)
	if checkout.Created < order.CreateTime-maxClockSkew || checkout.Created > order.CreateTime+maxClockSkew {
		return "", errors.New("Stripe legacy checkout creation time mismatch")
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	params := &stripe.CheckoutSessionParams{}
	params.Context = ctx
	params.AddExpand("line_items")
	client := session.Client{B: stripe.GetBackend(stripe.APIBackend), Key: setting.StripeApiSecret}
	verified, err := client.Get(checkout.ID, params)
	if err != nil {
		return "", err
	}
	if verified.ID != checkout.ID || verified.Created != checkout.Created || verified.PaymentLink != nil || verified.ClientReferenceID != ref ||
		verified.Mode != checkout.Mode || verified.Status != checkout.Status || verified.PaymentStatus != checkout.PaymentStatus ||
		verified.Currency != checkout.Currency || verified.AmountTotal != checkout.AmountTotal ||
		verified.LineItems == nil || verified.LineItems.HasMore || len(verified.LineItems.Data) != 1 {
		return "", errors.New("Stripe legacy checkout mismatch")
	}
	item := verified.LineItems.Data[0]
	if priceID == "" || quantity <= 0 || item == nil || item.Price == nil || item.Price.ID != priceID || item.Quantity != quantity {
		return "", errors.New("Stripe legacy purchase mismatch")
	}
	return ref, nil
}

// stripeTradeNo reproduces the digest-only order format. Newer orders keep
// this binding separate from the reference visible in wallet history.
func stripeTradeNo(sessionID string) string {
	if sessionID == "" {
		return ""
	}
	return fmt.Sprintf("stripe_%x", common.Sha256Raw([]byte(sessionID))[:16])
}

func createStripeTopUpSession(customerId, email string, amount int64, successURL, cancelURL string) (*stripe.CheckoutSession, error) {
	if !strings.HasPrefix(setting.StripeApiSecret, "sk_") && !strings.HasPrefix(setting.StripeApiSecret, "rk_") {
		return nil, errors.New("invalid Stripe API key")
	}

	// Use custom URLs if provided, otherwise use defaults
	if successURL == "" {
		successURL = paymentReturnPath("/usage-logs")
	}
	if cancelURL == "" {
		cancelURL = paymentReturnPath("/wallet")
	}

	params := &stripe.CheckoutSessionParams{
		SuccessURL: stripe.String(successURL),
		CancelURL:  stripe.String(cancelURL),
		LineItems: []*stripe.CheckoutSessionLineItemParams{
			{
				Price:    stripe.String(setting.StripePriceId),
				Quantity: stripe.Int64(amount),
			},
		},
		Mode:                stripe.String(string(stripe.CheckoutSessionModePayment)),
		AllowPromotionCodes: stripe.Bool(setting.StripePromotionCodesEnabled),
	}

	return createStripeCheckoutSession(params, customerId, email)
}

func createStripeCheckoutSession(params *stripe.CheckoutSessionParams, customerId, email string) (*stripe.CheckoutSession, error) {
	if customerId == "" {
		if email != "" {
			params.CustomerEmail = stripe.String(email)
		}

		// Subscription Checkout creates a Customer automatically and rejects customer_creation.
		if params.Mode != nil && *params.Mode == string(stripe.CheckoutSessionModePayment) {
			params.CustomerCreation = stripe.String(string(stripe.CheckoutSessionCustomerCreationAlways))
		}
	} else {
		params.Customer = stripe.String(customerId)
	}

	// Old nodes look up the reference. Upgraded nodes also verify the
	// Session ID returned here against the binding saved with the order.
	reference := stripeOrderPrefix + common.GetUUID()
	params.ClientReferenceID = stripe.String(reference)
	client := session.Client{B: stripe.GetBackend(stripe.APIBackend), Key: setting.StripeApiSecret}
	checkout, err := client.New(params)
	if err != nil {
		return nil, err
	}
	if checkout.ID == "" || checkout.URL == "" || checkout.ClientReferenceID != reference {
		return nil, errors.New("Stripe returned an incomplete Checkout Session")
	}
	return checkout, nil
}

func GetChargedAmount(count float64, user model.User) float64 {
	topUpGroupRatio := common.GetTopupGroupRatio(user.Group)
	if topUpGroupRatio == 0 {
		topUpGroupRatio = 1
	}

	return count * topUpGroupRatio
}

func getStripeCreditedQuota(amount int64, group string) decimal.Decimal {
	topUpGroupRatio := common.GetTopupGroupRatio(group)
	if topUpGroupRatio == 0 {
		topUpGroupRatio = 1
	}
	return decimal.NewFromInt(amount).
		Mul(decimal.NewFromFloat(topUpGroupRatio)).
		Mul(decimal.NewFromFloat(common.QuotaPerUnit))
}

func getStripePayMoney(amount float64, group string) float64 {
	originalAmount := amount
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		amount = amount / common.QuotaPerUnit
	}
	// Using float64 for monetary calculations is acceptable here due to the small amounts involved
	topupGroupRatio := common.GetTopupGroupRatio(group)
	if topupGroupRatio == 0 {
		topupGroupRatio = 1
	}
	// apply optional preset discount by the original request amount (if configured), default 1.0
	discount := 1.0
	if ds, ok := operation_setting.GetPaymentSetting().AmountDiscount[int(originalAmount)]; ok {
		if ds > 0 {
			discount = ds
		}
	}
	payMoney := amount * setting.StripeUnitPrice * topupGroupRatio * discount
	return payMoney
}

func getStripeMinTopup() int64 {
	minTopup := setting.StripeMinTopUp
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		minTopup = minTopup * int(common.QuotaPerUnit)
	}
	return int64(minTopup)
}
