package controller

import (
	"bytes"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/stripe/stripe-go/v81"
	"github.com/stripe/stripe-go/v81/webhook"
)

type stripeCheckoutBackend struct {
	stripe.Backend
	t        *testing.T
	sessions map[string]*stripe.CheckoutSession
	created  *stripe.CheckoutSession
}

func (b *stripeCheckoutBackend) Call(method, path, key string, params stripe.ParamsContainer, result stripe.LastResponseSetter) error {
	require.Equal(b.t, setting.StripeApiSecret, key)
	p := params.(*stripe.CheckoutSessionParams)
	switch method {
	case http.MethodPost:
		require.Equal(b.t, "/v1/checkout/sessions", path)
		require.NotEmpty(b.t, p.ClientReferenceID)
		if p.Customer == nil && *p.Mode == string(stripe.CheckoutSessionModePayment) {
			assert.Equal(b.t, stripe.String(string(stripe.CheckoutSessionCustomerCreationAlways)), p.CustomerCreation)
		} else {
			assert.Nil(b.t, p.CustomerCreation)
		}
		b.created = &stripe.CheckoutSession{
			Object: "checkout.session", ID: "cs_test_" + *p.Mode, URL: "https://checkout.example.test/pay",
			Mode: stripe.CheckoutSessionMode(*p.Mode), ClientReferenceID: *p.ClientReferenceID,
		}
		*result.(*stripe.CheckoutSession) = *b.created
	case http.MethodGet:
		require.NotEmpty(b.t, p.Expand)
		require.Equal(b.t, "line_items", *p.Expand[0])
		session := b.sessions[strings.TrimPrefix(path, "/v1/checkout/sessions/")]
		if session == nil {
			return errors.New("checkout temporarily unavailable")
		}
		*result.(*stripe.CheckoutSession) = *session
	default:
		b.t.Fatalf("unexpected Stripe request %s %s", method, path)
	}
	return nil
}

func TestStripeCheckoutCompatibilityDatabaseMatrix(t *testing.T) {
	apiKey, secret, price := setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId
	setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = "sk_test_fixture", "whsec_fixture", "price_quota"
	t.Cleanup(func() {
		setting.StripeApiSecret, setting.StripeWebhookSecret, setting.StripePriceId = apiKey, secret, price
	})
	for _, dialect := range []struct{ kind, env string }{{"sqlite", ""}, {"mysql", "TEST_MYSQL_DSN"}, {"postgres", "TEST_POSTGRES_DSN"}} {
		t.Run(dialect.kind, func(t *testing.T) {
			if dialect.env != "" && os.Getenv(dialect.env) == "" {
				t.Skip("set " + dialect.env + " to run this database")
			}
			db := modelManagementDB(t, dialect.kind, os.Getenv(dialect.env))
			require.NoError(t, db.AutoMigrate(&model.TopUp{}, &model.SubscriptionOrder{}, &model.SubscriptionPlan{}, &model.UserSubscription{}, &model.UserQuotaDebt{}, &model.Log{}))
			user := model.User{Username: "stripe-test", AffCode: "stripe", Status: common.UserStatusEnabled}
			require.NoError(t, db.Create(&user).Error)
			plan := model.SubscriptionPlan{Title: "Stripe", Enabled: true, PriceAmount: 1, DurationUnit: model.SubscriptionDurationMonth, DurationValue: 1, StripePriceId: "price_plan", TotalAmount: 1000}
			require.NoError(t, db.Create(&plan).Error)
			original := stripe.GetBackend(stripe.APIBackend)
			backend := &stripeCheckoutBackend{t: t, sessions: map[string]*stripe.CheckoutSession{}}
			stripe.SetBackend(stripe.APIBackend, backend)
			t.Cleanup(func() { stripe.SetBackend(stripe.APIBackend, original) })

			deliver := func(eventType stripe.EventType, s stripe.CheckoutSession, signingSecret string) int {
				t.Helper()
				payload, err := common.Marshal(map[string]any{"id": "evt_test", "object": "event", "type": eventType, "data": map[string]any{"object": s}})
				require.NoError(t, err)
				signed := webhook.GenerateTestSignedPayload(&webhook.UnsignedPayload{Payload: payload, Secret: signingSecret})
				w := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(w)
				c.Request = httptest.NewRequest(http.MethodPost, "/api/stripe/webhook", bytes.NewReader(payload))
				c.Request.Header.Set("Stripe-Signature", signed.Header)
				StripeWebhook(c)
				return w.Code
			}

			for _, mode := range []stripe.CheckoutSessionMode{stripe.CheckoutSessionModePayment, stripe.CheckoutSessionModeSubscription} {
				t.Run(string(mode), func(t *testing.T) {
					subscription := mode == stripe.CheckoutSessionModeSubscription
					priceID, quantity, prefix := setting.StripePriceId, int64(2), "ref_"
					if subscription {
						priceID, quantity, prefix = plan.StripePriceId, 1, "sub_ref_"
					}
					ref := prefix + common.Sha1([]byte(string(mode)))
					insert := func(tradeNo string) {
						t.Helper()
						if subscription {
							require.NoError(t, (&model.SubscriptionOrder{UserId: user.Id, PlanId: plan.Id, Money: 1, TradeNo: tradeNo, PaymentMethod: model.PaymentMethodStripe, PaymentProvider: model.PaymentProviderStripe, Status: common.TopUpStatusPending}).Insert())
						} else {
							require.NoError(t, (&model.TopUp{UserId: user.Id, Amount: 2, Money: 2, TradeNo: tradeNo, PaymentMethod: model.PaymentMethodStripe, PaymentProvider: model.PaymentProviderStripe, Status: common.TopUpStatusPending, CreateTime: time.Now().Unix()}).Insert())
						}
					}
					status := func(tradeNo string) string {
						t.Helper()
						order, err := model.FindStripeCheckoutOrder(tradeNo, subscription)
						require.NoError(t, err)
						require.NotNil(t, order)
						return order.Status
					}
					checkout := stripe.CheckoutSession{Object: "checkout.session", ID: "cs_legacy_" + string(mode), Mode: mode, ClientReferenceID: ref, Created: time.Now().Unix(), Status: stripe.CheckoutSessionStatusComplete, PaymentStatus: stripe.CheckoutSessionPaymentStatusPaid, AmountTotal: quantity * 100, Currency: stripe.CurrencyUSD}
					insert(ref)
					const completed = stripe.EventTypeCheckoutSessionCompleted
					hookSecret := setting.StripeWebhookSecret
					require.Equal(t, 400, deliver(completed, checkout, "invalid"))
					// A signed Payment Link may carry any client reference.
					link := checkout
					link.PaymentLink = &stripe.PaymentLink{ID: "plink_fixture"}
					require.Equal(t, 200, deliver(completed, link, hookSecret))
					require.Equal(t, 503, deliver(completed, checkout, hookSecret))
					verified := checkout
					item := &stripe.LineItem{Price: &stripe.Price{ID: priceID}, Quantity: quantity + 1}
					verified.LineItems = &stripe.LineItemList{Data: []*stripe.LineItem{item}}
					backend.sessions[checkout.ID] = &verified
					require.Equal(t, 503, deliver(completed, checkout, hookSecret))
					item.Quantity = quantity
					item.Price.ID = "price_wrong"
					require.Equal(t, 503, deliver(completed, checkout, hookSecret))
					item.Price.ID = priceID
					verified.PaymentLink = link.PaymentLink
					require.Equal(t, 503, deliver(completed, checkout, hookSecret))
					verified.PaymentLink = nil
					verified.ClientReferenceID = "other"
					require.Equal(t, 503, deliver(completed, checkout, hookSecret))
					verified.ClientReferenceID = ref
					stale := checkout
					stale.Created -= 3600
					require.Equal(t, 503, deliver(completed, stale, hookSecret))
					require.Equal(t, common.TopUpStatusPending, status(ref))
					for range 2 {
						require.Equal(t, 200, deliver(completed, checkout, hookSecret))
					}
					require.Equal(t, common.TopUpStatusSuccess, status(ref))

					// Digest-only orders must still be matched by session ID.
					checkout.ID = "cs_digest_" + string(mode)
					digest := stripeTradeNo(checkout.ID)
					insert(digest)
					require.Equal(t, 200, deliver(completed, checkout, hookSecret))
					require.Equal(t, common.TopUpStatusSuccess, status(digest))

					for _, eventType := range []stripe.EventType{stripe.EventTypeCheckoutSessionExpired, stripe.EventTypeCheckoutSessionAsyncPaymentFailed} {
						unpaid := checkout
						unpaid.ID += string(eventType)
						unpaid.PaymentStatus = stripe.CheckoutSessionPaymentStatusUnpaid
						want := common.TopUpStatusFailed
						if eventType == stripe.EventTypeCheckoutSessionExpired {
							unpaid.Status = stripe.CheckoutSessionStatusExpired
						}
						if subscription || eventType == stripe.EventTypeCheckoutSessionExpired {
							want = common.TopUpStatusExpired
						}
						no := stripeTradeNo(unpaid.ID)
						insert(no)
						require.Equal(t, 200, deliver(eventType, unpaid, hookSecret))
						assert.Equal(t, want, status(no))
					}

					// Exercise actual order creation. Legacy nodes need to be able to
					// find the same order by reference during rolling replacement.
					w := httptest.NewRecorder()
					c, _ := gin.CreateTestContext(w)
					c.Set("id", user.Id)
					body, err := common.Marshal(SubscriptionStripePayRequest{PlanId: plan.Id})
					require.NoError(t, err)
					c.Request = httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
					c.Request.Header.Set("Content-Type", "application/json")
					backend.created = nil
					if subscription {
						SubscriptionRequestStripePay(c)
					} else {
						stripeAdaptor.RequestPay(c, &StripePayRequest{Amount: quantity, PaymentMethod: model.PaymentMethodStripe})
					}
					require.Contains(t, w.Body.String(), "https://checkout.example.test/pay")
					require.NotNil(t, backend.created)
					bound := *backend.created
					require.NotEmpty(t, bound.ClientReferenceID)
					require.Equal(t, common.TopUpStatusPending, status(bound.ClientReferenceID))
					bound.Status = stripe.CheckoutSessionStatusComplete
					bound.PaymentStatus = stripe.CheckoutSessionPaymentStatusPaid
					wrong := bound
					wrong.ID = "cs_other"
					require.Equal(t, 200, deliver(completed, wrong, hookSecret))
					wrong.Status = stripe.CheckoutSessionStatusExpired
					require.Equal(t, 200, deliver(stripe.EventTypeCheckoutSessionExpired, wrong, hookSecret))
					delayed := bound
					delayed.PaymentStatus = stripe.CheckoutSessionPaymentStatusUnpaid
					require.Equal(t, 200, deliver(completed, delayed, hookSecret))
					require.Equal(t, common.TopUpStatusPending, status(bound.ClientReferenceID))
					for range 2 {
						require.Equal(t, 200, deliver(stripe.EventTypeCheckoutSessionAsyncPaymentSucceeded, bound, hookSecret))
					}
					assert.Equal(t, common.TopUpStatusSuccess, status(bound.ClientReferenceID))
				})
			}
			var got model.User
			require.NoError(t, db.First(&got, user.Id).Error)
			assert.Equal(t, user.Quota+common.QuotaFromFloat(6*common.QuotaPerUnit), got.Quota)
			var granted int64
			require.NoError(t, db.Model(&model.UserSubscription{}).Where("user_id = ?", user.Id).Count(&granted).Error)
			assert.Equal(t, int64(3), granted)
		})
	}
}
