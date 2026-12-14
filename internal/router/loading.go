package router

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/mostlygeek/llama-swap/internal/logmon"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

var loadingPaths = []string{
	"/v1/chat/completions",
}

func isLoadingPath(path string) bool {
	for _, p := range loadingPaths {
		if strings.HasPrefix(path, p) {
			return true
		}
	}
	return false
}

type loadingWriter struct {
	hasWritten   bool
	writer       http.ResponseWriter
	req          *http.Request
	ctx          context.Context
	logger       *logmon.Monitor
	modelName    string
	modelProcess process.Process
	startTime    time.Time

	pendingMu     sync.Mutex
	pendingUpdate string

	// writeMu serializes writes to the underlying writer and guards released.
	// Once released is set, the streaming goroutine must not touch the writer
	// again — ServeHTTP has reclaimed it (to run the real handler or to return)
	// and writing/flushing a finalized response panics.
	writeMu  sync.Mutex
	released bool

	// closed by start when the goroutine finishes (after cleanup messages)
	done chan struct{}

	// test-only: closed when start enters its loop
	loopStarted chan struct{}
	// test-only: override the 1s tick interval
	tickDuration time.Duration
	// test-only: override character streaming speed (0 = no delay)
	charPerSecond float64
}

func newLoadingWriter(logger *logmon.Monitor, modelName string, w http.ResponseWriter, req *http.Request, modelProcess process.Process) *loadingWriter {
	s := &loadingWriter{
		writer:        w,
		req:           req,
		ctx:           req.Context(),
		logger:        logger,
		modelName:     modelName,
		modelProcess:  modelProcess,
		startTime:     time.Now(),
		tickDuration:  750 * time.Millisecond,
		charPerSecond: 75,
		done:          make(chan struct{}),
	}

	s.Header().Set("Content-Type", "text/event-stream")
	s.Header().Set("Cache-Control", "no-cache")
	s.Header().Set("Connection", "keep-alive")
	s.WriteHeader(http.StatusOK)
	s.sendLine("━━━━━")
	s.sendLine(fmt.Sprintf("llama-swap 正在加载模型：%s", modelName))
	return s
}

func (s *loadingWriter) setUpdate(msg string) {
	s.pendingMu.Lock()
	s.pendingUpdate = msg
	s.pendingMu.Unlock()
}

// loadingUpdate reads the same upstream progress snapshots used by the model
// status UI. In particular, Message can carry concrete amounts or stages such
// as "loading tensors 12/28", so keep that detail alongside the percentage.
func (s *loadingWriter) loadingUpdate() string {
	if s.modelProcess == nil {
		return ""
	}
	status := s.modelProcess.Status()
	if status.State != process.StateStarting {
		return ""
	}
	return formatLoadingProgress(status.Loading)
}

func formatLoadingProgress(loading *process.LoadingProgress) string {
	if loading == nil {
		return ""
	}

	detail := localizeLoadingMessage(loading.Message)
	if loading.Progress == nil && loading.LoadedGiB == nil && detail == "" {
		return ""
	}

	text := "模型加载中"
	if loading.Progress != nil {
		progress := min(max(*loading.Progress, 0), 1)
		percent := int(math.Round(progress * 100))
		if progress < 1 {
			percent = min(percent, 99)
		}
		const barWidth = 20
		filled := percent * barWidth / 100
		text = fmt.Sprintf("加载进度：[%s%s] %d%%", strings.Repeat("█", filled), strings.Repeat("░", barWidth-filled), percent)
	}
	if loading.LoadedGiB != nil {
		text += fmt.Sprintf("，已加载 %.1f GiB", *loading.LoadedGiB)
	}
	if detail != "" && detail != "正在加载" {
		text += fmt.Sprintf("；上游状态：%s", detail)
	}
	return text
}

// localizeLoadingMessage translates common upstream status prefixes while
// preserving the remainder verbatim, including loaded/total amounts and stages.
func localizeLoadingMessage(message string) string {
	message = strings.TrimSpace(message)
	lower := strings.ToLower(message)
	translations := []struct {
		prefix string
		text   string
	}{
		{"loading tensors", "正在加载张量"},
		{"loading weights", "正在加载权重"},
		{"loading model", "正在加载模型"},
		{"warming up", "正在预热"},
		{"loading", "正在加载"},
	}
	for _, translation := range translations {
		if !strings.HasPrefix(lower, translation.prefix) {
			continue
		}
		remainder := message[len(translation.prefix):]
		if remainder == "" || strings.ContainsRune(" ,:;", rune(remainder[0])) {
			return translation.text + remainder
		}
	}
	return message
}

func (s *loadingWriter) start(ctx context.Context) {
	defer close(s.done)

	defer func() {
		// Skip cleanup writes if the client disconnected — the connection
		// is being torn down and flushing against it will panic.
		if s.ctx.Err() != nil {
			return
		}
		duration := time.Since(s.startTime)
		s.sendData("\n")
		s.sendLine(fmt.Sprintf("加载完成！耗时 %.2f 秒", duration.Seconds()))
		s.sendLine("━━━━━")
		s.sendLine(" ")
	}()

	remarks := make([]string, len(loadingRemarks))
	copy(remarks, loadingRemarks)
	rand.Shuffle(len(remarks), func(i, j int) {
		remarks[i], remarks[j] = remarks[j], remarks[i]
	})
	ri := 0

	nextRemarkIn := time.Duration(2+rand.Intn(4)) * time.Second
	lastRemarkTime := time.Time{}

	ticker := time.NewTicker(s.tickDuration)
	defer ticker.Stop()

	if s.loopStarted != nil {
		close(s.loopStarted)
	}

	lastLoadingUpdate := ""
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.pendingMu.Lock()
			update := s.pendingUpdate
			s.pendingUpdate = ""
			s.pendingMu.Unlock()

			if update == "" {
				loadingUpdate := s.loadingUpdate()
				if loadingUpdate != "" && loadingUpdate != lastLoadingUpdate {
					update = loadingUpdate
					lastLoadingUpdate = loadingUpdate
				}
			}

			if update != "" {
				s.sendData("\n")
				s.sendInline(update)
				s.sendData(" ")
				lastRemarkTime = time.Now()
				nextRemarkIn = time.Duration(5+rand.Intn(5)) * time.Second
			} else if time.Since(lastRemarkTime) >= nextRemarkIn {
				remark := remarks[ri%len(remarks)]
				ri++
				s.sendData("\n")
				s.sendInline(remark)
				s.sendData(" ")
				lastRemarkTime = time.Now()
				nextRemarkIn = time.Duration(5+rand.Intn(5)) * time.Second
			} else {
				s.sendData(".")
			}
		}
	}
}

func (s *loadingWriter) waitForCompletion(timeout time.Duration) bool {
	if s.done == nil {
		return true
	}
	select {
	case <-s.done:
		return true
	case <-time.After(timeout):
		return false
	}
}

func (s *loadingWriter) sendInline(text string) {
	chunkSize := 10
	if s.charPerSecond > 0 {
		chunkSize = max(3, int(s.charPerSecond)/15)
	}

	runes := []rune(text)
	for i := 0; i < len(runes); {
		select {
		case <-s.ctx.Done():
			return
		default:
		}

		end := i + chunkSize
		if end > len(runes) {
			end = len(runes)
		}
		chunk := string(runes[i:end])
		chunkLen := end - i
		s.sendData(chunk)
		i = end

		if i < len(runes) && s.charPerSecond > 0 {
			time.Sleep(time.Duration(float64(time.Second) * float64(chunkLen) / s.charPerSecond))
		}
	}
}

func (s *loadingWriter) sendLine(line string) {
	if line == "" {
		s.sendData("\n")
		return
	}
	s.sendInline(line)
	s.sendData("\n")
}

func (s *loadingWriter) sendData(data string) {
	type Delta struct {
		ReasoningContent string `json:"reasoning_content"`
	}
	type Choice struct {
		Index        int     `json:"index"`
		Delta        Delta   `json:"delta"`
		FinishReason *string `json:"finish_reason"`
	}
	type SSEMessage struct {
		Object  string   `json:"object"`
		Choices []Choice `json:"choices"`
	}

	msg := SSEMessage{
		Object: "chat.completion.chunk",
		Choices: []Choice{
			{
				Delta: Delta{
					ReasoningContent: data,
				},
			},
		},
	}

	jsonData, err := json.Marshal(msg)
	if err != nil {
		s.logger.Errorf("<%s> Failed to marshal SSE message: %v", s.modelName, err)
		return
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	// Once ServeHTTP has reclaimed the writer (release), writing/flushing it
	// races the real handler or panics on a finalized response. Stop here.
	if s.released {
		return
	}

	if _, err = fmt.Fprintf(s.writer, "data: %s\n\n", jsonData); err != nil {
		s.logger.Debugf("<%s> Failed to write SSE data (client likely disconnected): %v", s.modelName, err)
		return
	}
	if flusher, ok := s.writer.(http.Flusher); ok {
		flusher.Flush()
	}
}

// sendError streams err to the client as a terminating SSE error frame
// followed by [DONE].
//
// Once the loading stream has committed its 200, a real status can no longer be
// sent: swaputil.SendError's WriteHeader is dropped and its JSON body lands in
// the stream as a bare line, which every SSE parser discards silently (the text
// before the first colon is read as an unknown field name). The client is left
// with a truncated stream, no [DONE], and no reason — the same
// failure-reported-as-success shape as #1029. Framing the error keeps it
// visible.
//
// The frame carries the same envelope as a non-streamed error body (#1038), so
// a client sees one error shape either way. The status only selects the
// envelope's type/code — 500 matches what this error would have been answered
// with had the stream not already committed a 200.
//
// Must be called before release, while writes still reach the client.
func (s *loadingWriter) sendError(err error) {
	jsonData := swaputil.NewErrorEnvelope(http.StatusInternalServerError, err.Error(), "").JSON()

	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if s.released {
		return
	}

	if _, werr := fmt.Fprintf(s.writer, "data: %s\n\ndata: [DONE]\n\n", jsonData); werr != nil {
		s.logger.Debugf("<%s> Failed to write SSE error (client likely disconnected): %v", s.modelName, werr)
		return
	}
	if flusher, ok := s.writer.(http.Flusher); ok {
		flusher.Flush()
	}
}

// release fences the loadingWriter off from the underlying ResponseWriter.
// After it returns, the streaming goroutine will not write to or flush the
// writer again: any in-flight write completes under writeMu first, and later
// writes short-circuit on released. The caller can then safely hand the writer
// to the real handler or let ServeHTTP return without racing a finalized
// response (a use-after-return Flush panics on the recycled *bufio.Writer).
func (s *loadingWriter) release() {
	s.writeMu.Lock()
	s.released = true
	s.writeMu.Unlock()
}

func (s *loadingWriter) Header() http.Header {
	return s.writer.Header()
}

func (s *loadingWriter) Write(data []byte) (int, error) {
	return s.writer.Write(data)
}

func (s *loadingWriter) WriteHeader(statusCode int) {
	if s.hasWritten {
		return
	}
	s.hasWritten = true
	s.writer.WriteHeader(statusCode)
	s.Flush()
}

func (s *loadingWriter) Flush() {
	if flusher, ok := s.writer.(http.Flusher); ok {
		flusher.Flush()
	}
}
