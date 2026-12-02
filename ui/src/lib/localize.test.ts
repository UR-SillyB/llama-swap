import { describe, expect, it } from "vitest";
import {
  acceleratorKindLabel,
  environmentKindLabel,
  formatInferenceCapacitySummary,
  httpStatusBadgeClass,
  inferenceTierLabel,
  localizeDoctorCheck,
  memoryKindLabel,
  modelStateLabel,
  opsEventTypeLabel,
  osFamilyLabel,
  selectorStrategyLabel,
  taskLabel,
} from "./localize";

describe("localize helpers", () => {
  it("translates model states and selector strategies", () => {
    expect(modelStateLabel("ready")).toBe("已就绪");
    expect(modelStateLabel("stopped")).toBe("已停止");
    expect(modelStateLabel("starting")).toBe("启动中");
    expect(modelStateLabel("stopping")).toBe("停止中");
    expect(selectorStrategyLabel("fit")).toBe("显存适配");
    expect(selectorStrategyLabel("spillover")).toBe("溢出调度");
  });

  it("translates task types and HTTP status badges", () => {
    expect(taskLabel("chat")).toBe("对话");
    expect(taskLabel("embedding")).toBe("向量");
    expect(taskLabel("rerank")).toBe("重排");
    expect(httpStatusBadgeClass(200)).toContain("emerald");
    expect(httpStatusBadgeClass(404)).toContain("amber");
    expect(httpStatusBadgeClass(500)).toContain("rose");
  });

  it("translates hardware labels and capacity summaries", () => {
    expect(acceleratorKindLabel("gpu")).toBe("GPU 显卡");
    expect(memoryKindLabel("dedicated")).toBe("独立显存");
    expect(memoryKindLabel("unified")).toBe("统一内存");
    expect(environmentKindLabel("container")).toBe("容器环境");
    expect(osFamilyLabel("darwin")).toBe("macOS");
    expect(inferenceTierLabel("high")).toBe("高性能算力");
    expect(opsEventTypeLabel("alert")).toBe("告警");

    const summary = formatInferenceCapacitySummary({
      tier: "medium",
      effective_vram_bytes: 24 * 1024 ** 3,
      dedicated_vram_bytes: 24 * 1024 ** 3,
      unified_memory_bytes: 0,
      system_ram_bytes: 64 * 1024 ** 3,
      recommended_max_q4_b: 33,
      recommended_max_q8_b: 19,
      summary: "24.0 GiB effective accelerator memory detected",
    });
    expect(summary).toContain("24.0 GiB");
    expect(summary).toContain("7B–24B");
  });

  it("localizes Doctor diagnostic checks", () => {
    const chk = localizeDoctorCheck({
      id: "ram",
      name: "Physical Memory (RAM)",
      status: "pass",
      value: "32.0 GiB total (18.5 GiB available)",
      detail: "Sufficient host RAM",
    });
    expect(chk.localizedName).toBe("物理内存 (RAM)");
    expect(chk.localizedValue).toContain("总计");
    expect(chk.localizedValue).toContain("可用");
    expect(chk.localizedDetail).toContain("主机内存充足");
  });
});
