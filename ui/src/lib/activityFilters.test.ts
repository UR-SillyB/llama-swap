import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  appendActivityFilters,
  emptyActivityFilters,
  filtersFromQuery,
  hasActiveFilters,
  normalizeActivityFilters,
  queryPatchFromFilters,
  type ActivityFilters,
} from "./activityFilters";

function build(overrides: Partial<ActivityFilters> = {}): ActivityFilters {
  return { ...emptyActivityFilters(), ...overrides };
}

function paramsFor(filters: ActivityFilters): URLSearchParams {
  const query = new URLSearchParams();
  appendActivityFilters(query, filters);
  return query;
}

describe("emptyActivityFilters", () => {
  it("returns a fresh object each call", () => {
    const first = emptyActivityFilters();
    first.minID = "5";
    expect(emptyActivityFilters().minID).toBe("");
  });
});

describe("appendActivityFilters", () => {
  it("adds nothing for empty filters", () => {
    expect(paramsFor(emptyActivityFilters()).toString()).toBe("");
  });

  it("sets id bounds", () => {
    const query = paramsFor(build({ minID: "5", maxID: "10" }));
    expect(query.get("min_id")).toBe("5");
    expect(query.get("max_id")).toBe("10");
  });

  it("drops blank, non-numeric and out-of-range ids", () => {
    for (const value of ["", "   ", "abc", "0", "-3", "1.5"]) {
      expect(paramsFor(build({ minID: value })).has("min_id")).toBe(false);
    }
  });

  it("never writes a model param while the model pin is unset", () => {
    expect(paramsFor(build({ minID: "2" })).has("model")).toBe(false);
  });

  it("writes the model pin and src prefix", () => {
    const query = paramsFor(build({ model: "fake-fast", src: "tc:" }));
    expect(query.get("model")).toBe("fake-fast");
    expect(query.get("src_prefix")).toBe("tc:");
  });

  it("combines every filter dimension", () => {
    expect(
      paramsFor(
        build({
          model: "m1",
          src: "tc:",
          minID: "2",
          maxID: "9",
          status: "error",
          task: "chat",
          search: "qwen",
          minDurationMs: "5000",
          maxTPS: "8.5",
          hasCapture: "true",
        })
      ).toString()
    ).toBe(
      "model=m1&src_prefix=tc%3A&min_id=2&max_id=9&status=error&task=chat&q=qwen&min_duration_ms=5000&max_tps=8.5&has_capture=true"
    );
  });
});

describe("filtersFromQuery", () => {
  it("keeps the stored filters when the query is empty", () => {
    const base = build({ minID: "3", status: "error" });
    expect(filtersFromQuery(new URLSearchParams(), base)).toEqual(base);
  });

  it("lets URL values override the stored filters", () => {
    const next = filtersFromQuery(
      new URLSearchParams("model=fake-fast&status=error&src=tc:"),
      build({ status: "2xx", minID: "7" })
    );
    expect(next).toEqual(build({ model: "fake-fast", status: "error", src: "tc:", minID: "7" }));
  });

  it("clears a dimension when the parameter is present but empty", () => {
    const next = filtersFromQuery(new URLSearchParams("model=&status=error"), build({ model: "m1" }));
    expect(next.model).toBe("");
    expect(next.status).toBe("error");
  });

  it("ignores parameters the page does not own", () => {
    const base = build({ minID: "3" });
    expect(filtersFromQuery(new URLSearchParams("minID=9&tab=activity"), base)).toEqual(base);
  });
});

describe("queryPatchFromFilters", () => {
  it("maps set values and nulls out empty ones", () => {
    expect(queryPatchFromFilters(build({ model: "m1", status: "error" }))).toEqual({
      model: "m1",
      status: "error",
      src: null,
    });
  });

  it("nulls every owned key for empty filters", () => {
    expect(queryPatchFromFilters(emptyActivityFilters())).toEqual({
      model: null,
      status: null,
      src: null,
    });
  });
});

describe("activeFilterCount", () => {
  it("is zero for empty filters", () => {
    expect(activeFilterCount(emptyActivityFilters())).toBe(0);
    expect(hasActiveFilters(emptyActivityFilters())).toBe(false);
  });

  it("counts each set field", () => {
    expect(activeFilterCount(build({ minID: "1" }))).toBe(1);
    const filters = build({ minID: "1", maxID: "9" });
    expect(activeFilterCount(filters)).toBe(2);
    expect(hasActiveFilters(filters)).toBe(true);
  });
});

describe("normalizeActivityFilters", () => {
  it("falls back to empty for non-objects", () => {
    for (const value of [null, undefined, 42, "nope", true]) {
      expect(normalizeActivityFilters(value)).toEqual(emptyActivityFilters());
    }
  });

  it("keeps valid fields and drops wrongly typed ones", () => {
    expect(normalizeActivityFilters({ minID: "3", maxID: 5 })).toEqual(build({ minID: "3" }));
  });

  it("ignores unknown keys", () => {
    expect(normalizeActivityFilters({ minID: "3", userAgent: "x" })).toEqual(build({ minID: "3" }));
  });

  // Filters persisted by an earlier build that had a date range and a model
  // multi-select must not carry those fields back into the current shape.
  it("drops start, end and models left over in stored filters", () => {
    const restored = normalizeActivityFilters({
      start: "2026-08-01T00:00",
      end: "2026-08-16T00:00",
      models: ["m1", "m2"],
      minID: "2",
    });
    expect(restored).toEqual(build({ minID: "2" }));
    expect(paramsFor(restored).toString()).toBe("min_id=2");
  });
});
