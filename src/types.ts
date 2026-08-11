/**
 * 线性规划问题类型定义
 */

export interface LPVariable {
  id: string; // e.g., 'x1', 'x2'
  name: string; // User-facing name, e.g., "产品一"
  lowerBound: number; // Defaults to 0
  upperBound: number | null; // null represents +inf
  value?: number; // Calculated optimal value
}

export interface LPConstraint {
  id: string;
  name?: string; // Optional custom descriptive name, e.g., "原材料限额"
  lhsCoeffs: { [varId: string]: number }; // e.g., { 'x1': 2, 'x2': 1 }
  op: "<=" | ">=" | "=";
  rhs: number;
}

export interface LPObjective {
  type: "max" | "min"; // Objective function target
  coeffs: { [varId: string]: number }; // e.g., { 'x1': 40, 'x2': 30 }
  constant: number; // Shift parameter, defaults to 0
}

export interface SimplexTableau {
  iteration: number;
  headers: string[]; // Variable names in columns (e.g., ['x1', 'x2', 's1', 's2', 'RHS'])
  basis: string[]; // Variable names in the basis for each constraint row
  rowCoeffs: number[][]; // Constraint rows coefficients, ending with RHS
  reducedCosts: number[]; // 检验数 row matching headers (RHS index holds -Z or Z)
  objectiveValue: number; // Current objective value (Z)
  pivotRow: number | null; // Pivoting row index (-1 or null if none)
  pivotCol: number | null; // Pivoting column index (-1 or null if none)
  ratios: (number | null)[]; // theta ratio matching each row
  enteringVar: string | null;
  leavingVar: string | null;
  isOptimal: boolean;
  isUnbounded: boolean;
  phase?: 1 | 2; // Which phase we are in (for Two-Phase Simplex)
  phaseDescription?: string; // Descriptive details of the current step
  isPhaseTransition?: boolean; // Marks the pivot where Phase 1 moves to Phase 2
  cjCoeffs?: number[]; // Active objective coefficients for headers in this iteration
  cbCoeffs?: number[]; // Active objective-related basis coefficients in this iteration
}

export interface DualAnalysis {
  constraintId: string;
  expression: string;
  binding: "yes" | "no";
  slack: number;
  shadowPrice: number; // 影子价格
  rhsRange: {
    min: number | string;
    max: number | string;
  };
}

export interface SensitivityAnalysis {
  variableId: string;
  name: string;
  currentCoeff: number;
  coeffRange: {
    min: number | string;
    max: number | string;
  };
}

export interface LPSOlveResult {
  status: "Optimal" | "Unbounded" | "Infeasible" | "IterationLimit";
  variables: { [varId: string]: number };
  objectiveValue: number;
  tableaus: SimplexTableau[];
  slackValues: { [constraintId: string]: number };
  duals: DualAnalysis[];
  sensitivity: SensitivityAnalysis[];
}
