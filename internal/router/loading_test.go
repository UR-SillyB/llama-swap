package router

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/logmon"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

func TestLoadingWriter_SSEHeadersAndInitialMessage(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)

	if ct := lw.Header().Get("Content-Type"); ct != "text/event-stream" {
		t.Errorf("Content-Type: want text/event-stream, got %q", ct)
	}
	if cc := lw.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Errorf("Cache-Control: want no-cache, got %q", cc)
	}
	if conn := lw.Header().Get("Connection"); conn != "keep-alive" {
		t.Errorf("Connection: want keep-alive, got %q", conn)
	}

	body := w.Body.String()
	if !strings.HasPrefix(body, "data: ") {
		t.Errorf("expected SSE data: prefix, got: %s", body)
	}

	content := extractStreamedContent(body)
	if !strings.Contains(content, "━━━━━\n") {
		t.Errorf("missing separator in streamed content: %q", content)
	}
	if !strings.Contains(content, "llama-swap 正在加载模型：test-model\n") {
		t.Errorf("missing initial message in streamed content: %q", content)
	}
}

func TestLoadingWriter_WriteHeaderOnce(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.WriteHeader(http.StatusCreated)

	if w.Code != http.StatusOK {
		t.Errorf("first WriteHeader: want %d, got %d", http.StatusOK, w.Code)
	}
}

func TestLoadingWriter_WritePassthrough(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.Write([]byte("hello"))
	lw.Flush()

	body := w.Body.String()
	if !strings.Contains(body, "hello") {
		t.Errorf("Write passthrough failed, body: %s", body)
	}
}

// TestLoadingWriter_SendError checks that an error arriving after the loading
// stream committed its 200 is delivered as a frame the client can parse, and
// terminates the stream. Writing it as a bare JSON line (what swaputil.SendError
// used to leave behind) is silently dropped by every SSE parser.
func TestLoadingWriter_SendError(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	before := w.Body.Len()
	lw.sendError(fmt.Errorf("upstream command exited prematurely"))
	chunk := w.Body.String()[before:]

	// Every line must be a well-formed SSE field, or an SSE parser drops it.
	for _, line := range strings.Split(strings.TrimRight(chunk, "\n"), "\n") {
		if line == "" {
			continue
		}
		if !strings.HasPrefix(line, "data: ") {
			t.Errorf("line %q is not an SSE field; a parser would ignore it", line)
		}
	}

	// The frame must carry the same envelope as a non-streamed error body, so
	// clients do not need a second shape for streamed failures.
	var msg swaputil.ErrorEnvelope
	first, _, _ := strings.Cut(chunk, "\n")
	if err := json.Unmarshal([]byte(strings.TrimPrefix(first, "data: ")), &msg); err != nil {
		t.Fatalf("error frame is not JSON: %v (%q)", err, first)
	}
	if msg.Error.Message != "upstream command exited prematurely" {
		t.Errorf("message = %q, want the underlying error", msg.Error.Message)
	}
	want := swaputil.NewErrorEnvelope(http.StatusInternalServerError, "upstream command exited prematurely", "")
	if msg.Error.Type != want.Error.Type || msg.Error.Code != want.Error.Code || msg.Src != want.Src {
		t.Errorf("envelope = %+v, want the shared shape %+v", msg, want)
	}
	if !strings.HasSuffix(strings.TrimRight(chunk, "\n"), "data: [DONE]") {
		t.Errorf("stream not terminated with [DONE]: %q", chunk)
	}
}

// Once released, the streaming goroutine must not touch the writer — a write
// against a finalized response panics on the recycled *bufio.Writer.
func TestLoadingWriter_SendErrorAfterReleaseIsDropped(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.release()

	before := w.Body.Len()
	lw.sendError(fmt.Errorf("too late"))
	if w.Body.Len() != before {
		t.Errorf("sendError wrote %d bytes after release", w.Body.Len()-before)
	}
}

func TestLoadingWriter_StartStopsOnCancel(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.tickDuration = 10 * time.Millisecond
	lw.loopStarted = make(chan struct{})

	ctx, cancel := context.WithCancel(context.Background())

	go lw.start(ctx)
	<-lw.loopStarted
	cancel()

	if !lw.waitForCompletion(time.Second) {
		t.Fatal("waitForCompletion timed out")
	}

	body := w.Body.String()
	if !strings.Contains(body, "加载完成！") {
		t.Errorf("expected Chinese completion message, body: %s", body)
	}
}

func TestLoadingWriter_StartShowsSetUpdate(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.tickDuration = 10 * time.Millisecond
	lw.charPerSecond = 0
	lw.loopStarted = make(chan struct{})

	ctx, cancel := context.WithCancel(context.Background())
	go lw.start(ctx)
	<-lw.loopStarted

	lw.setUpdate("custom status message")
	time.Sleep(50 * time.Millisecond)
	cancel()

	if !lw.waitForCompletion(time.Second) {
		t.Fatal("waitForCompletion timed out")
	}

	body := w.Body.String()
	content := extractStreamedContent(body)
	if !strings.Contains(content, "custom status message") {
		t.Errorf("expected setUpdate message in output, got: %q", content)
	}
}

func TestLoadingWriter_FormatLoadingProgress(t *testing.T) {
	tests := []struct {
		name    string
		loading *process.LoadingProgress
		want    string
	}{
		{
			name: "percentage and concrete amount",
			loading: &process.LoadingProgress{
				Progress: loadingProgressPtr(0.42),
				Message:  "loading tensors 12/28",
			},
			want: "加载进度：[████████░░░░░░░░░░░░] 42%；上游状态：正在加载张量 12/28",
		},
		{
			name: "Basalt percentage and weight size",
			loading: &process.LoadingProgress{
				Progress:  loadingProgressPtr(0.29),
				LoadedGiB: loadingProgressPtr(12.5),
				Message:   "loading",
			},
			want: "加载进度：[█████░░░░░░░░░░░░░░░] 29%，已加载 12.5 GiB",
		},
		{
			name:    "weight size without percentage",
			loading: &process.LoadingProgress{LoadedGiB: loadingProgressPtr(0), Message: "loading"},
			want:    "模型加载中，已加载 0.0 GiB",
		},
		{
			name:    "message without percentage",
			loading: &process.LoadingProgress{Message: "warming up"},
			want:    "模型加载中；上游状态：正在预热",
		},
		{
			name:    "unknown detail is preserved",
			loading: &process.LoadingProgress{Progress: loadingProgressPtr(0.5), Message: "已加载 6 GB / 12 GB"},
			want:    "加载进度：[██████████░░░░░░░░░░] 50%；上游状态：已加载 6 GB / 12 GB",
		},
		{
			name:    "progress is clamped",
			loading: &process.LoadingProgress{Progress: loadingProgressPtr(2)},
			want:    "加载进度：[████████████████████] 100%",
		},
		{
			name:    "empty report",
			loading: &process.LoadingProgress{},
			want:    "",
		},
		{
			name:    "no report",
			loading: nil,
			want:    "",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := formatLoadingProgress(tt.loading); got != tt.want {
				t.Errorf("formatLoadingProgress() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestLoadingWriter_StartShowsLoadingProgress(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
	modelProcess := newFakeProcess("test-model")
	modelProcess.setState(process.StateStarting)
	modelProcess.setLoading(&process.LoadingProgress{
		Progress: loadingProgressPtr(0.42),
		Message:  "loading tensors 12/28",
	})

	lw := newLoadingWriter(logger, "test-model", w, req, modelProcess)
	lw.tickDuration = 10 * time.Millisecond
	lw.charPerSecond = 0
	lw.loopStarted = make(chan struct{})

	ctx, cancel := context.WithCancel(context.Background())
	go lw.start(ctx)
	<-lw.loopStarted
	time.Sleep(50 * time.Millisecond)
	cancel()

	if !lw.waitForCompletion(time.Second) {
		t.Fatal("waitForCompletion timed out")
	}

	content := extractStreamedContent(w.Body.String())
	want := "加载进度：[████████░░░░░░░░░░░░] 42%；上游状态：正在加载张量 12/28"
	if !strings.Contains(content, want) {
		t.Errorf("expected upstream loading progress in output, got: %q", content)
	}
	if count := strings.Count(content, "加载进度："); count != 1 {
		t.Errorf("unchanged progress was streamed %d times, want once; content: %q", count, content)
	}
}

func loadingProgressPtr(value float64) *float64 {
	return &value
}

func TestLoadingWriter_SendDataFormat(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.sendData("hello world")

	body := w.Body.String()
	if !strings.Contains(body, `"reasoning_content":"hello world"`) {
		t.Errorf("expected reasoning_content in SSE data, body: %s", body)
	}
	if !strings.HasPrefix(body, "data: ") {
		t.Errorf("expected data: prefix, got: %s", body)
	}
}

// Clients that validate chat.completion.chunk frames, such as LiteLLM, fail on
// a choice without an index (#1413).
func TestLoadingWriter_SendDataIsChatCompletionChunk(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	before := w.Body.Len()
	lw.sendData("hello world")
	frame := strings.TrimSpace(strings.TrimPrefix(w.Body.String()[before:], "data: "))

	var msg struct {
		Object  string                       `json:"object"`
		Choices []map[string]json.RawMessage `json:"choices"`
	}
	if err := json.Unmarshal([]byte(frame), &msg); err != nil {
		t.Fatalf("frame is not JSON: %v (%q)", err, frame)
	}
	if msg.Object != "chat.completion.chunk" {
		t.Errorf("object = %q, want chat.completion.chunk", msg.Object)
	}
	if len(msg.Choices) != 1 {
		t.Fatalf("want 1 choice, got %d: %s", len(msg.Choices), frame)
	}
	if got := string(msg.Choices[0]["index"]); got != "0" {
		t.Errorf("choices[0].index = %q, want 0: %s", got, frame)
	}
	if got, ok := msg.Choices[0]["finish_reason"]; !ok || string(got) != "null" {
		t.Errorf("choices[0].finish_reason = %q (present: %v), want null: %s", got, ok, frame)
	}
}

func TestLoadingWriter_SendLine(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.charPerSecond = 0

	// Capture only the content from this sendLine call
	before := w.Body.Len()
	lw.sendLine("line content")
	after := w.Body.Len()
	chunkBody := w.Body.String()[before:after]

	content := extractStreamedContent(chunkBody)
	if content != "line content\n" {
		t.Errorf("expected complete streamed line, got: %q", content)
	}
}

func TestLoadingWriter_FlushesPeriodicallyDuringStatusUpdates(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	lw.tickDuration = 10 * time.Millisecond
	lw.charPerSecond = 0
	lw.loopStarted = make(chan struct{})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		lw.start(ctx)
		close(done)
	}()

	<-lw.loopStarted
	time.Sleep(50 * time.Millisecond)
	cancel()
	<-done

	body := w.Body.String()
	lines := countSSEMessages(body)
	if lines < 2 {
		t.Errorf("expected multiple SSE messages from periodic updates, got %d", lines)
	}
}

func TestLoadingWriter_ReqStored(t *testing.T) {
	logger := logmon.NewWriter(io.Discard)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)

	lw := newLoadingWriter(logger, "test-model", w, req, nil)
	if lw.req != req {
		t.Fatal("req not stored")
	}
}

func TestIsLoadingPath(t *testing.T) {
	tests := []struct {
		path string
		want bool
	}{
		{"/v1/chat/completions", true},
		{"/v1/chat/completions/extra", true},
		{"/v1/completions", false},
		{"/v1/embeddings", false},
		{"/health", false},
		{"", false},
	}

	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			if got := isLoadingPath(tt.path); got != tt.want {
				t.Errorf("isLoadingPath(%q) = %v, want %v", tt.path, got, tt.want)
			}
		})
	}
}

func countSSEMessages(s string) int {
	scanner := bufio.NewScanner(strings.NewReader(s))
	count := 0
	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "data: ") {
			count++
		}
	}
	return count
}

func extractStreamedContent(body string) string {
	var result strings.Builder
	scanner := bufio.NewScanner(strings.NewReader(body))
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		jsonData := strings.TrimPrefix(line, "data: ")
		var msg struct {
			Choices []struct {
				Delta struct {
					ReasoningContent string `json:"reasoning_content"`
				} `json:"delta"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(jsonData), &msg); err != nil {
			continue
		}
		if len(msg.Choices) > 0 {
			result.WriteString(msg.Choices[0].Delta.ReasoningContent)
		}
	}
	return result.String()
}
