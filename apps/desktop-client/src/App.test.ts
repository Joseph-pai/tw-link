import { describe, expect, it } from "vitest";
import { getSupportedRoles } from "./App";

describe("Phase 0 platform role capabilities", () => {
  it("allows both CONTROLLER and HOST on Windows", () => {
    expect(getSupportedRoles("windows")).toEqual([
      "主控端 (CONTROLLER)",
      "受控端 (HOST)",
    ]);
  });

  it("allows only CONTROLLER on macOS", () => {
    expect(getSupportedRoles("macos")).toEqual(["主控端 (CONTROLLER)"]);
  });

  it("returns empty array for unknown platform", () => {
    expect(getSupportedRoles("unknown")).toEqual([]);
  });
});
