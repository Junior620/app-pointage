import { describe, expect, it } from "vitest";
import { excludedEmployees } from "./excluded";

describe("salariés retirés d'une paie", () => {
  it("la dernière action sur un salarié l'emporte, les étapes du circuit sont ignorées", () => {
    const history = [
      { action: "submit" },
      { action: "removePayslip", employeeId: "a", employeeName: "A" },
      { action: "removePayslip", employeeId: "b", employeeName: "B" },
      { action: "restoreEmployee", employeeId: "a", employeeName: "A" },
    ];
    expect([...excludedEmployees(history)]).toEqual([["b", "B"]]);
    expect(excludedEmployees([...history, { action: "removePayslip", employeeId: "a", employeeName: "A" }]).size).toBe(2);
    expect(excludedEmployees(null).size).toBe(0);
  });
});
