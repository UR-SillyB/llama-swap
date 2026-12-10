package monitor

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/mostlygeek/llama-swap/internal/perf"
)

// nvidiaSmiFields is the --query-gpu list for the polling loop.
// ParseNvidiaSmiLine depends on the order. pci.bus_id is not in it: it never
// changes, and reading it costs nvidia-smi ~10ms of CPU per GPU per poll,
// several times more than all other fields together. readNvidiaBusIDs reads
// it once instead.
var nvidiaSmiFields = []string{
	"index",
	"name",
	"uuid",
	"temperature.gpu",
	"utilization.gpu",
	"memory.used",
	"memory.total",
	"fan.speed",
	"power.draw",
	"enforced.power.limit",
}

// Older captures omit the trailing power limit.
func validNvidiaFieldCount(n int) bool {
	return n == len(nvidiaSmiFields) || n == len(nvidiaSmiFields)-1
}

// NvidiaSmi streams NVIDIA GPU stats from `nvidia-smi --loop`.
type NvidiaSmi struct {
	schedule
	path string
}

var _ perf.Streamer = (*NvidiaSmi)(nil)

func NewNvidiaSmi(s config.NvidiaSmiSettings) *NvidiaSmi {
	path := s.Path
	if path == "" {
		path = "nvidia-smi"
	}
	return &NvidiaSmi{path: path}
}

func (n *NvidiaSmi) Name() string { return config.MonitorNvidiaSmi }

func (n *NvidiaSmi) Stream(ctx context.Context, every time.Duration, emit func([]perf.Metric)) error {
	bin, err := exec.LookPath(n.path)
	if err != nil {
		return err
	}

	busIDs, err := readNvidiaBusIDs(ctx, bin)
	if err != nil {
		return err
	}

	loop := max(1, int(every.Seconds()))
	cmd := exec.CommandContext(ctx, bin,
		"--query-gpu="+strings.Join(nvidiaSmiFields, ","),
		"--format=csv,noheader,nounits",
		"--loop", strconv.Itoa(loop),
	)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	var stderr strings.Builder
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return err
	}

	// nvidia-smi prints one line per GPU per interval. Each line updates
	// that GPU, and every GPU read recently is emitted, because a report
	// replaces the monitor's previous one.
	gpus := newNvidiaGPUs(time.Duration(loop) * time.Second)
	var lastExtrasAt time.Time
	extrasByIndex := make(map[int]NvidiaGPUExtras)
	scanner := bufio.NewScanner(stdout)
	for scanner.Scan() {
		line := scanner.Text()
		if uuid, ok := nvidiaLineUUID(line); ok {
			if _, known := busIDs[uuid]; !known {
				// a GPU appeared after startup
				if ids, err := readNvidiaBusIDs(ctx, bin); err == nil {
					busIDs = ids
				}
			}
		}
		index, metrics, ok := ParseNvidiaSmiLine(line, busIDs)
		if !ok {
			continue
		}
		if len(metrics) > 0 {
			if time.Since(lastExtrasAt) >= 10*time.Second {
				qctx, qcancel := context.WithTimeout(ctx, 1500*time.Millisecond)
				if ex, err := QueryNvidiaExtras(qctx, bin); err == nil {
					extrasByIndex = ex
				}
				qcancel()
				lastExtrasAt = time.Now()
			}
			if ex, hasEx := extrasByIndex[index]; hasEx {
				dev := metrics[0].Device()
				if ex.ClockSM > 0 {
					metrics = append(metrics, perf.NewMetric(perf.MetricGPUClockSM, dev, ex.ClockSM, perf.UnitMHz))
				}
				if ex.ClockMem > 0 {
					metrics = append(metrics, perf.NewMetric(perf.MetricGPUClockMem, dev, ex.ClockMem, perf.UnitMHz))
				}
				throt := 0.0
				if ex.IsThrottled {
					throt = 1.0
				}
				metrics = append(metrics, perf.NewMetric(perf.MetricGPUThrottle, dev, throt, perf.UnitNone))
			}
		}
		emit(gpus.update(index, metrics, time.Now()))
	}

	err = cmd.Wait()
	if ctx.Err() != nil {
		return nil
	}
	if msg := strings.TrimSpace(stderr.String()); msg != "" {
		return fmt.Errorf("nvidia-smi exited: %v: %s", err, msg)
	}
	if err != nil {
		return fmt.Errorf("nvidia-smi exited: %w", err)
	}
	return errors.New("nvidia-smi exited")
}

// readNvidiaBusIDs returns the PCI bus ID of every GPU keyed by UUID. A GPU
// without one maps to "".
func readNvidiaBusIDs(ctx context.Context, bin string) (map[string]string, error) {
	out, err := exec.CommandContext(ctx, bin,
		"--query-gpu=uuid,pci.bus_id",
		"--format=csv,noheader,nounits",
	).Output()
	if err != nil {
		return nil, fmt.Errorf("nvidia-smi: reading PCI bus IDs: %w", err)
	}
	return ParseNvidiaBusIDs(string(out)), nil
}

// ParseNvidiaBusIDs parses `nvidia-smi --query-gpu=uuid,pci.bus_id` CSV
// output into a map of UUID to bus ID.
func ParseNvidiaBusIDs(out string) map[string]string {
	ids := make(map[string]string)
	for _, line := range strings.Split(out, "\n") {
		uuid, bus, ok := strings.Cut(line, ",")
		uuid = strings.TrimSpace(uuid)
		if !ok || uuid == "" {
			continue
		}
		bus = strings.TrimSpace(bus)
		if perf.IsNotAvailable(bus) {
			bus = ""
		}
		ids[uuid] = bus
	}
	return ids
}

// nvidiaLineUUID returns the uuid field of a polling line.
func nvidiaLineUUID(line string) (string, bool) {
	fields := strings.Split(line, ",")
	if !validNvidiaFieldCount(len(fields)) {
		return "", false
	}
	return strings.TrimSpace(fields[2]), true
}

// ParseNvidiaSmiLine parses one line of nvidia-smi CSV output in the order
// of nvidiaSmiFields, looking up each GPU's PCI bus ID by UUID in busIDs.
// Fields reported as N/A or [Not Supported] are left out.
func ParseNvidiaSmiLine(line string, busIDs map[string]string) (index int, metrics []perf.Metric, ok bool) {
	line = strings.TrimSpace(line)
	if line == "" {
		return 0, nil, false
	}
	fields := strings.Split(line, ",")
	if !validNvidiaFieldCount(len(fields)) {
		return 0, nil, false
	}
	for i := range fields {
		fields[i] = strings.TrimSpace(fields[i])
	}

	index, err := strconv.Atoi(fields[0])
	if err != nil {
		return 0, nil, false
	}

	device := perf.Device{
		ID:    perf.GPUDeviceID(config.MonitorNvidiaSmi, busIDs[fields[2]], fields[2], index),
		Index: index,
		Name:  fields[1],
	}
	g := newGPUMetrics(device)

	temp, tempOK := perf.ParseFloat(fields[3])
	g.add(perf.MetricGPUTemp, temp, tempOK, perf.UnitCelsius)
	util, utilOK := perf.ParseFloat(fields[4])
	g.add(perf.MetricGPUUtil, util, utilOK, perf.UnitPercent)
	// GB10 and other unified memory GPUs report memory as N/A (#782).
	used, usedOK := perf.ParseFloat(fields[5])
	g.add(perf.MetricGPUMemUsed, used*mib, usedOK, perf.UnitBytes)
	total, totalOK := perf.ParseFloat(fields[6])
	g.add(perf.MetricGPUMemTotal, total*mib, totalOK && total > 0, perf.UnitBytes)
	fan, fanOK := perf.ParseFloat(fields[7])
	g.add(perf.MetricGPUFan, fan, fanOK, perf.UnitPercent)
	power, powerOK := perf.ParseFloat(fields[8])
	g.add(perf.MetricGPUPower, power, powerOK, perf.UnitWatts)
	if len(fields) == len(nvidiaSmiFields) {
		limit, _ := perf.ParseFloat(fields[9])
		g.addPowerLimit(limit)
	}

	return index, g.out, true
}

// nvidiaGPUs holds the latest readings of each GPU in an nvidia-smi stream.
type nvidiaGPUs struct {
	// maxAge is how long a GPU is kept without a new line: two loop
	// intervals plus slack, so a GPU that stops reporting, e.g. after
	// falling off the bus, is dropped instead of looking live forever.
	maxAge time.Duration
	gpus   map[int]nvidiaGPU
}

type nvidiaGPU struct {
	metrics []perf.Metric
	at      time.Time
}

func newNvidiaGPUs(loop time.Duration) *nvidiaGPUs {
	return &nvidiaGPUs{maxAge: 2*loop + time.Second, gpus: make(map[int]nvidiaGPU)}
}

// update stores the metrics of the GPU at index, read at now, and returns
// the metrics of every GPU read within maxAge, ordered by index.
func (g *nvidiaGPUs) update(index int, metrics []perf.Metric, now time.Time) []perf.Metric {
	g.gpus[index] = nvidiaGPU{metrics: metrics, at: now}
	indexes := make([]int, 0, len(g.gpus))
	n := 0
	for i, gpu := range g.gpus {
		if now.Sub(gpu.at) > g.maxAge {
			delete(g.gpus, i)
			continue
		}
		indexes = append(indexes, i)
		n += len(gpu.metrics)
	}
	sort.Ints(indexes)
	out := make([]perf.Metric, 0, n)
	for _, i := range indexes {
		out = append(out, g.gpus[i].metrics...)
	}
	return out
}

// NvidiaGPUExtras carries auxiliary telemetry not included in the compact
// --loop query (clocks, performance state, and active throttling flags).
type NvidiaGPUExtras struct {
	Index           int     `json:"index"`
	UUID            string  `json:"uuid"`
	ClockSM         float64 `json:"clock_sm_mhz,omitempty"`
	ClockMem        float64 `json:"clock_mem_mhz,omitempty"`
	ClockSMMax      float64 `json:"clock_sm_max_mhz,omitempty"`
	ClockMemMax     float64 `json:"clock_mem_max_mhz,omitempty"`
	PState          string  `json:"pstate,omitempty"`
	ThrottleReasons string  `json:"throttle_reasons,omitempty"`
	IsThrottled     bool    `json:"throttled"`
}

// NvidiaComputeProc reports one running CUDA/compute process reported by
// nvidia-smi --query-compute-apps.
type NvidiaComputeProc struct {
	UUID    string  `json:"gpu_uuid"`
	PID     int     `json:"pid"`
	Name    string  `json:"name"`
	UsedMiB float64 `json:"used_mib"`
}

// ParseNvidiaExtrasCSV parses CSV output from:
// nvidia-smi --query-gpu=index,uuid,clocks.sm,clocks.mem,clocks.max.sm,clocks.max.mem,pstate,clocks_throttle_reasons.active --format=csv,noheader,nounits
func ParseNvidiaExtrasCSV(out string) map[int]NvidiaGPUExtras {
	res := make(map[int]NvidiaGPUExtras)
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Split(line, ",")
		if len(fields) < 8 {
			continue
		}
		for i := range fields {
			fields[i] = strings.TrimSpace(fields[i])
		}
		idx, err := strconv.Atoi(fields[0])
		if err != nil {
			continue
		}
		ex := NvidiaGPUExtras{
			Index:  idx,
			UUID:   fields[1],
			PState: fields[6],
		}
		if perf.IsNotAvailable(ex.PState) {
			ex.PState = ""
		}
		if v, ok := perf.ParseFloat(fields[2]); ok {
			ex.ClockSM = v
		}
		if v, ok := perf.ParseFloat(fields[3]); ok {
			ex.ClockMem = v
		}
		if v, ok := perf.ParseFloat(fields[4]); ok {
			ex.ClockSMMax = v
		}
		if v, ok := perf.ParseFloat(fields[5]); ok {
			ex.ClockMemMax = v
		}
		rawThrottle := strings.Join(fields[7:], ",")
		if !perf.IsNotAvailable(rawThrottle) && rawThrottle != "" && rawThrottle != "0x0000000000000000" && !strings.EqualFold(rawThrottle, "None") {
			ex.ThrottleReasons = rawThrottle
			ex.IsThrottled = isRealNvidiaThrottle(rawThrottle)
		}
		res[idx] = ex
	}
	return res
}

func isRealNvidiaThrottle(raw string) bool {
	s := strings.ToLower(strings.TrimSpace(raw))
	if strings.HasPrefix(s, "0x") {
		v, err := strconv.ParseUint(strings.TrimPrefix(s, "0x"), 16, 64)
		if err != nil {
			return false
		}
		// Only flag abnormal slowdown bits:
		// 0x08 (HW Slowdown), 0x20 (SW Thermal), 0x40 (HW Thermal), 0x80 (HW Power Brake).
		// Benign limiters like GpuIdle (0x1), ApplicationsClocks (0x2), SwPowerCap (0x4),
		// SyncBoost (0x10), DisplayClock (0x100), and Reliability/VRel do not indicate throttling.
		const abnormalMask uint64 = 0x08 | 0x20 | 0x40 | 0x80
		return (v & abnormalMask) != 0
	}
	return strings.Contains(s, "thermal") || strings.Contains(s, "power_brake") || strings.Contains(s, "hw_slowdown")
}

// ParseNvidiaComputeAppsCSV parses CSV output from:
// nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_gpu_memory --format=csv,noheader,nounits
func ParseNvidiaComputeAppsCSV(out string) []NvidiaComputeProc {
	procs := []NvidiaComputeProc{}
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Split(line, ",")
		if len(fields) < 4 {
			continue
		}
		uuid := strings.TrimSpace(fields[0])
		pid, err := strconv.Atoi(strings.TrimSpace(fields[1]))
		if err != nil || pid <= 0 {
			continue
		}
		name := strings.TrimSpace(fields[2])
		usedMiB, ok := perf.ParseFloat(strings.TrimSpace(fields[3]))
		if !ok {
			usedMiB = 0
		}
		procs = append(procs, NvidiaComputeProc{
			UUID:    uuid,
			PID:     pid,
			Name:    name,
			UsedMiB: usedMiB,
		})
	}
	return procs
}

// QueryNvidiaExtras runs nvidia-smi once to fetch SM/memory clocks, pstate, and
// active throttle reasons per GPU index.
func QueryNvidiaExtras(ctx context.Context, path string) (map[int]NvidiaGPUExtras, error) {
	if path == "" {
		path = "nvidia-smi"
	}
	bin, err := exec.LookPath(path)
	if err != nil {
		return nil, err
	}
	out, err := exec.CommandContext(ctx, bin,
		"--query-gpu=index,uuid,clocks.sm,clocks.mem,clocks.max.sm,clocks.max.mem,pstate,clocks_throttle_reasons.active",
		"--format=csv,noheader,nounits",
	).Output()
	if err != nil {
		return nil, fmt.Errorf("nvidia-smi extras: %w", err)
	}
	return ParseNvidiaExtrasCSV(string(out)), nil
}

// QueryNvidiaComputeApps returns running CUDA/compute processes on NVIDIA GPUs.
func QueryNvidiaComputeApps(ctx context.Context, path string) ([]NvidiaComputeProc, error) {
	if path == "" {
		path = "nvidia-smi"
	}
	bin, err := exec.LookPath(path)
	if err != nil {
		return nil, err
	}
	out, err := exec.CommandContext(ctx, bin,
		"--query-compute-apps=gpu_uuid,pid,process_name,used_gpu_memory",
		"--format=csv,noheader,nounits",
	).Output()
	if err != nil {
		return nil, fmt.Errorf("nvidia-smi compute apps: %w", err)
	}
	return ParseNvidiaComputeAppsCSV(string(out)), nil
}
