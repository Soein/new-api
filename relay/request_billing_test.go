package relay

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/model_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEmptyStreamBillingBeforeFinalFrames(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := model_setting.GetGlobalSettings()
	previousSettings := *settings
	batch, logConsume, timeout := common.BatchUpdateEnabled, common.LogConsumeEnabled, constant.StreamingTimeout
	t.Cleanup(func() {
		*settings = previousSettings
		common.BatchUpdateEnabled, common.LogConsumeEnabled, constant.StreamingTimeout = batch, logConsume, timeout
	})
	common.BatchUpdateEnabled, common.LogConsumeEnabled, constant.StreamingTimeout = true, false, 30
	settings.PassThroughRequestEnabled = false

	const chat, responses = "/v1/chat/completions", "/v1/responses"
	const requestBody = `{"model":"gpt-4o","stream":true,"messages":[{"role":"user","content":"hello"}]}`
	retry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		if r.URL.Path == chat {
			_, _ = io.WriteString(w, `data: {"choices":[{"delta":{"content":"hello"},"finish_reason":"stop"}],"usage":{"prompt_tokens":2,"completion_tokens":3,"total_tokens":5}}`+"\n\n")
			return
		}
		_, _ = io.WriteString(w, `data: {"type":"response.output_text.delta","delta":"hello"}

data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}

`)
	}))
	t.Cleanup(retry.Close)

	for _, route := range []struct {
		name, client, upstream, terminal string
		format                           types.RelayFormat
		handler                          func(*gin.Context, *relaycommon.RelayInfo) *types.NewAPIError
	}{
		{"Chat", chat, chat, "[DONE]", types.RelayFormatOpenAI, TextHelper},
		{"Chat via Responses", chat, responses, "[DONE]", types.RelayFormatOpenAI, TextHelper},
		{"Claude via Responses", "/v1/messages", responses, "event: message_stop", types.RelayFormatClaude, ClaudeHelper},
	} {
		settings.ChatCompletionsToResponsesPolicy = model_setting.ChatCompletionsToResponsesPolicy{
			Enabled: route.upstream == responses, AllChannels: true, ModelPatterns: []string{"^gpt-4o$"},
		}
		upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			assert.Equal(t, route.upstream, r.URL.Path)
			w.Header().Set("Content-Type", "text/event-stream")
			if route.upstream == chat {
				_, _ = io.WriteString(w, "data: [DONE]\n\n")
			}
		}))
		t.Cleanup(upstream.Close)

		for _, tc := range []struct {
			name         string
			waive, retry bool
		}{
			{"charge estimate by default", false, false},
			{"refund after keepalive", true, false},
			{"retry before output", true, true},
		} {
			t.Run(route.name+"/"+tc.name, func(t *testing.T) {
				rec := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(rec)
				c.Request = httptest.NewRequest(http.MethodPost, route.client, strings.NewReader(requestBody))
				c.Request.Header.Set("Content-Type", "application/json")
				t.Cleanup(func() { common.CleanupBodyStorage(c) })
				common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-4o")
				common.SetContextKey(c, constant.ContextKeyChannelType, constant.ChannelTypeOpenAI)
				common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, upstream.URL)
				common.SetContextKey(c, constant.ContextKeyChannelSetting, dto.ChannelSettings{NoChargeEmptyFailure: tc.waive})
				request, err := helper.GetAndValidateRequest(c, route.format)
				require.NoError(t, err)
				info, err := relaycommon.GenRelayInfo(c, route.format, request, nil)
				require.NoError(t, err)
				info.SetEstimatePromptTokens(128)
				info.DisablePing = true
				info.PriceData.ModelRatio = 1
				info.PriceData.CompletionRatio = 1
				info.PriceData.GroupRatioInfo.GroupRatio = 1
				billing := &recordedSettlement{}
				info.Billing = billing
				if tc.waive && !tc.retry {
					helper.SetEventStreamHeaders(c)
					require.NoError(t, helper.PingData(c))
				}

				before := rec.Body.String()
				apiErr := route.handler(c, info)
				require.True(t, info.StreamStatus.EndedWithoutEvent())
				if !tc.waive {
					require.Nil(t, apiErr)
					assert.Equal(t, []int{128}, billing.settled)
					assert.Equal(t, 1, strings.Count(rec.Body.String(), route.terminal))
					return
				}
				require.NotNil(t, apiErr)
				assert.Equal(t, http.StatusBadGateway, apiErr.StatusCode)
				assert.Equal(t, types.ErrorCodeEmptyResponse, apiErr.GetErrorCode())
				assert.Equal(t, before, rec.Body.String(), "the failed attempt must not emit a successful terminal or estimated usage")
				assert.Empty(t, billing.settled)
				assert.False(t, billing.refunded)
				if !tc.retry {
					require.NotNil(t, RefundFailedRequestBilling(c, info, apiErr))
					assert.True(t, billing.refunded)
					helper.StreamErrorData(c, route.format, apiErr)
					assert.Equal(t, 1, strings.Count(rec.Body.String(), `"error":`))
					if route.format == types.RelayFormatOpenAI {
						assert.Equal(t, 1, strings.Count(rec.Body.String(), "[DONE]"))
						assert.True(t, strings.HasSuffix(rec.Body.String(), "data: [DONE]\n\n"))
					} else {
						assert.NotContains(t, rec.Body.String(), route.terminal)
					}
					return
				}

				require.True(t, service.ShouldRetryRelayError(c, apiErr, 1))
				assert.False(t, c.Writer.Written())
				common.SetContextKey(c, constant.ContextKeyChannelBaseUrl, retry.URL)
				require.Nil(t, route.handler(c, info))
				assert.Contains(t, rec.Body.String(), "hello")
				assert.Equal(t, 1, strings.Count(rec.Body.String(), route.terminal))
				assert.Equal(t, []int{5}, billing.settled)
				assert.False(t, billing.refunded)
			})
		}
	}
}

// A stream the upstream ends without a single event is refunded only on a
// channel that does not charge such failures, and it is logged even with
// error logs off.
func TestWaiveEmptyStreamFailure(t *testing.T) {
	require.NoError(t, i18n.Init())
	database := setupRelayChannelDB(t)
	require.NoError(t, database.AutoMigrate(&model.Log{}, &model.User{}))
	previousLogDB, previousRedis := model.LOG_DB, common.RedisEnabled
	previousErrorLog, previousTimeout := constant.ErrorLogEnabled, constant.StreamingTimeout
	model.LOG_DB, common.RedisEnabled = database, false
	constant.ErrorLogEnabled, constant.StreamingTimeout = false, 30
	t.Cleanup(func() {
		model.LOG_DB, common.RedisEnabled = previousLogDB, previousRedis
		constant.ErrorLogEnabled, constant.StreamingTimeout = previousErrorLog, previousTimeout
	})

	stream := func(body string, noCharge bool) (*gin.Context, *relaycommon.RelayInfo) {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
		info := &relaycommon.RelayInfo{IsStream: true, DisablePing: true, ChannelMeta: &relaycommon.ChannelMeta{}}
		info.ChannelSetting.NoChargeEmptyFailure = noCharge
		helper.StreamScannerHandler(c, &http.Response{Body: io.NopCloser(strings.NewReader(body))}, info, func(string, *helper.StreamResult) {})
		return c, info
	}

	t.Run("no-charge channel fails with the upstream message and logs it", func(t *testing.T) {
		c, info := stream(`{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`+"\n", true)

		apiErr := WaiveEmptyStreamFailure(c, info)

		require.NotNil(t, apiErr)
		assert.Equal(t, http.StatusBadGateway, apiErr.StatusCode)
		assert.Equal(t, types.ErrorCodeEmptyResponse, apiErr.GetErrorCode())
		assert.Contains(t, apiErr.Error(), "Overloaded")
		assert.False(t, types.IsSkipRetryError(apiErr), "nothing reached the client, so another channel may answer")
		service.RecordRelayErrorLog(c, 1, apiErr, info)
		var log model.Log
		require.NoError(t, database.Where("type = ?", model.LogTypeError).Last(&log).Error)
		var other map[string]any
		require.NoError(t, common.UnmarshalJsonStr(log.Other, &other))
		assert.Equal(t, true, other["empty_failure"])
	})

	t.Run("charging channel settles as before with the log marked", func(t *testing.T) {
		c, info := stream("", false)

		assert.Nil(t, WaiveEmptyStreamFailure(c, info))
		other := service.GenerateTextOtherInfo(c, info, 1, 1, 1, 0, 0, 0, 1).Snapshot()
		assert.Equal(t, true, other["empty_failure"])
		assert.Equal(t, "error", other["stream_status"].(map[string]any)["status"])
	})

	t.Run("stream with an event is charged", func(t *testing.T) {
		c, info := stream("data: {\"type\":\"message_start\"}\n", true)

		assert.Nil(t, WaiveEmptyStreamFailure(c, info))
	})

	t.Run("final chunk already sent to the client stops retries", func(t *testing.T) {
		c, info := stream("", true)
		helper.Done(c)

		apiErr := WaiveEmptyStreamFailure(c, info)

		require.NotNil(t, apiErr)
		assert.True(t, types.IsSkipRetryError(apiErr))
	})
}
