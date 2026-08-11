import {
  LPVariable,
  LPConstraint,
  LPObjective,
  SimplexTableau,
  DualAnalysis,
  SensitivityAnalysis,
  LPSOlveResult,
} from "../types";

// Helper to round numbers to prevent floating-point anomalies (e.g., 0.0000000001 -> 0)
export function roundTo(val: number, decimals: number = 6): number {
  const p = Math.pow(10, decimals);
  return Math.round(val * p) / p;
}

/**
 * Solves a multi-dimensional Linear Program using the Simplex method (Primal)
 * with the Big M method or Two-Phase method for artificial variables.
 */
export function solveLP(
  variables: LPVariable[],
  constraints: LPConstraint[],
  objective: LPObjective,
  maxIterations: number = 40,
  computeSensitivity: boolean = true,
  solverMethod: "bigM" | "original" = "bigM"
): LPSOlveResult {
  const vars = [...variables];
  const cons = [...constraints];
  const obj = { ...objective };

  // 1. Convert minimization to maximization if needed
  const isMin = obj.type === "min";

  // Map to store decision variable indices
  const decVarIds = vars.map((v) => v.id);

  // 2. Normalize constraints so that all RHS are non-negative
  const normalizedCons = cons.map((c) => {
    if (c.rhs < 0) {
      const newLhs: { [varId: string]: number } = {};
      for (const [vId, coeff] of Object.entries(c.lhsCoeffs)) {
        newLhs[vId] = -coeff;
      }
      let newOp: "<=" | ">=" | "=" = c.op;
      if (c.op === "<=") newOp = ">=";
      else if (c.op === ">=") newOp = "<=";

      return {
        id: c.id,
        lhsCoeffs: newLhs,
        op: newOp,
        rhs: -c.rhs,
        name: c.name,
      };
    }
    return { ...c };
  });

  // 3. Build Simplex Table column list
  // Columns: [Decision Variables] [Slack Variables] [Surplus/Artificial Variables] [RHS]
  const tableauHeaders: string[] = [...decVarIds];

  // Identifiers for generated variables
  interface GeneratedVar {
    id: string;
    type: "slack" | "surplus" | "artificial";
    constraintId: string;
    coeffObj: number; // Coeff in MAX objective
  }

  const genVars: GeneratedVar[] = [];
  const rowMapping: {
    constraintId: string;
    slackId?: string;
    surplusId?: string;
    artificialId?: string;
  }[] = [];

  // Big M value
  const BigM = 10000;

  normalizedCons.forEach((con) => {
    const mapping: any = { constraintId: con.id };

    if (con.op === "<=") {
      const sId = `s_${con.id}`;
      genVars.push({
        id: sId,
        type: "slack",
        constraintId: con.id,
        coeffObj: 0,
      });
      mapping.slackId = sId;
    } else if (con.op === ">=") {
      const sId = `s_${con.id}`;
      genVars.push({
        id: sId,
        type: "surplus",
        constraintId: con.id,
        coeffObj: 0,
      });
      mapping.surplusId = sId;

      if (solverMethod !== "original") {
        const aId = `a_${con.id}`;
        genVars.push({
          id: aId,
          type: "artificial",
          constraintId: con.id,
          coeffObj: -BigM, // Penalize heavily in Maximization
        });
        mapping.artificialId = aId;
      }
    } else {
      // "=" constraint
      if (solverMethod !== "original") {
        const aId = `a_${con.id}`;
        genVars.push({
          id: aId,
          type: "artificial",
          constraintId: con.id,
          coeffObj: -BigM,
        });
        mapping.artificialId = aId;
      } else {
        // In original simplex with "=", we can create a slack-like generated variable to form the basis
        const sId = `s_${con.id}`;
        genVars.push({
          id: sId,
          type: "slack",
          constraintId: con.id,
          coeffObj: 0,
        });
        mapping.slackId = sId;
      }
    }
    rowMapping.push(mapping);
  });

  // Complete columns in headers
  genVars.forEach((gv) => tableauHeaders.push(gv.id));
  tableauHeaders.push("RHS");

  // Determine initial Basis and Row Coefficients
  const basis: string[] = [];
  const rowCoeffs: number[][] = [];

  normalizedCons.forEach((con, rowIndex) => {
    const row: number[] = new Array(tableauHeaders.length).fill(0);

    // 1. Fill decision variable coefficients
    decVarIds.forEach((vId, colIndex) => {
      row[colIndex] = con.lhsCoeffs[vId] || 0;
    });

    // 2. Fill generated variables
    const mapping = rowMapping[rowIndex];
    if (mapping.slackId) {
      const colIdx = tableauHeaders.indexOf(mapping.slackId);
      row[colIdx] = 1;
      basis.push(mapping.slackId);
    } else if (mapping.artificialId) {
      if (mapping.surplusId) {
        const surpIdx = tableauHeaders.indexOf(mapping.surplusId);
        row[surpIdx] = -1;
      }
      const artIdx = tableauHeaders.indexOf(mapping.artificialId);
      row[artIdx] = 1;
      basis.push(mapping.artificialId);
    } else if (mapping.surplusId) {
      const surpIdx = tableauHeaders.indexOf(mapping.surplusId);
      row[surpIdx] = -1;
      basis.push(mapping.surplusId);
    }

    // 3. Fill RHS
    row[row.length - 1] = con.rhs;
    rowCoeffs.push(row);
  });

  // Calculate objective coefficient array for columns (excluding RHS)
  const c_j_original: number[] = new Array(tableauHeaders.length - 1).fill(0);
  decVarIds.forEach((vId, idx) => {
    // For Min, objective is multiplied by -1 since we solve Max
    const sign = isMin ? -1 : 1;
    c_j_original[idx] = (obj.coeffs[vId] || 0) * sign;
  });

  genVars.forEach((gv) => {
    const idx = tableauHeaders.indexOf(gv.id);
    c_j_original[idx] = gv.coeffObj;
  });

  // Check if we actually need artificial variables
  const hasArtificials = genVars.some((gv) => gv.type === "artificial");
  const useTwoPhase = false;

  let currentHeaders = [...tableauHeaders];
  let currentTableauCoeffs = rowCoeffs.map((row) => [...row]);
  let currentBasis = [...basis];

  // Normalize initial row coefficients so that the basic variable for each row has coefficient +1
  for (let r = 0; r < currentTableauCoeffs.length; r++) {
    const bVar = currentBasis[r];
    const bColIdx = currentHeaders.indexOf(bVar);
    if (bColIdx !== -1) {
      const bCoeff = currentTableauCoeffs[r][bColIdx];
      if (bCoeff !== 0 && bCoeff !== 1) {
        for (let c = 0; c < currentTableauCoeffs[r].length; c++) {
          currentTableauCoeffs[r][c] = roundTo(currentTableauCoeffs[r][c] / bCoeff, 8);
        }
      }
    }
  }
  const tableausList: SimplexTableau[] = [];
  let iter = 0;
  let status: "Optimal" | "Unbounded" | "Infeasible" | "IterationLimit" = "IterationLimit";

  if (!useTwoPhase) {
    // === 1. PRIMAL SIMPLEX WITH BIG M ===
    const c_j_bigM = [...c_j_original];

    while (iter < maxIterations) {
      const reducedCosts = new Array(currentHeaders.length - 1).fill(0);
      const CB = currentBasis.map((bVar) => {
        const idx = currentHeaders.indexOf(bVar);
        return idx !== -1 ? c_j_bigM[idx] : 0;
      });

      for (let c = 0; c < currentHeaders.length - 1; c++) {
        let sum = 0;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          sum += CB[r] * currentTableauCoeffs[r][c];
        }
        reducedCosts[c] = roundTo(c_j_bigM[c] - sum, 6);
      }

      let rhsSum = 0;
      for (let r = 0; r < currentTableauCoeffs.length; r++) {
        rhsSum += CB[r] * currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];
      }
      const objectiveVal = roundTo(rhsSum, 6);

      let pivotColIdx: number | null = null;
      let maxSigma = 0;
      for (let c = 0; c < reducedCosts.length; c++) {
        if (reducedCosts[c] > maxSigma + 1e-6) {
          maxSigma = reducedCosts[c];
          pivotColIdx = c;
        }
      }

      const isOptimalState = pivotColIdx === null;

      let pivotRowIdx: number | null = null;
      let ratios: (number | null)[] = new Array(currentTableauCoeffs.length).fill(null);
      let enteringVarName: string | null = null;
      let leavingVarName: string | null = null;

      if (!isOptimalState && pivotColIdx !== null) {
        enteringVarName = currentHeaders[pivotColIdx];
        let minRatio = Infinity;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          const val = currentTableauCoeffs[r][pivotColIdx];
          const rhs = currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];

          if (val > 1e-9) {
            const ratio = rhs / val;
            ratios[r] = roundTo(ratio, 4);
            if (ratio < minRatio) {
              minRatio = ratio;
              pivotRowIdx = r;
            }
          } else {
            ratios[r] = null;
          }
        }

        if (pivotRowIdx === null) {
          status = "Unbounded";
          break;
        } else {
          leavingVarName = currentBasis[pivotRowIdx];
        }
      }

      tableausList.push({
        iteration: iter,
        headers: [...currentHeaders],
        basis: [...currentBasis],
        rowCoeffs: currentTableauCoeffs.map((row) => [...row]),
        reducedCosts: [...reducedCosts],
        objectiveValue: isMin ? -objectiveVal : objectiveVal,
        pivotRow: pivotRowIdx,
        pivotCol: pivotColIdx,
        ratios: ratios,
        enteringVar: enteringVarName,
        leavingVar: leavingVarName,
        isOptimal: isOptimalState,
        isUnbounded: false,
        phase: 1,
        phaseDescription: solverMethod === "original"
          ? (isOptimalState
              ? "「最原始单纯形法收敛」：未引入人工变量的经典原始单纯形表已极佳收敛，所有检验数均为非正数，成功锁定最大利益最优点。"
              : "「经典检验数迭代中」：最原始单纯形法直接标准型转换。正处于基可行解极点之间沿着最陡检验数上升边缘爬升逼近。")
          : (isOptimalState
              ? "大 M 罚项单纯形表已收敛并求出极值，检验数皆不大于零。"
              : "大 M 罚项统一搜索中。通过向人工变量施加惩罚项 M = -10000 确保其优先出基。"),
        cjCoeffs: [...c_j_bigM],
        cbCoeffs: [...CB],
      });

      if (isOptimalState) {
        status = "Optimal";
        let artificialResidualVal = 0;
        currentBasis.forEach((bVar, rIdx) => {
          if (bVar.startsWith("a_")) {
            artificialResidualVal += currentTableauCoeffs[rIdx][currentTableauCoeffs[rIdx].length - 1];
          }
        });
        if (artificialResidualVal > 1e-4) {
          status = "Infeasible";
        }
        break;
      }

      if (pivotRowIdx !== null && pivotColIdx !== null) {
        const nextCoeffs = currentTableauCoeffs.map((row) => [...row]);
        const pivotVal = currentTableauCoeffs[pivotRowIdx][pivotColIdx];

        for (let c = 0; c < nextCoeffs[pivotRowIdx].length; c++) {
          nextCoeffs[pivotRowIdx][c] = roundTo(currentTableauCoeffs[pivotRowIdx][c] / pivotVal, 8);
        }

        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          if (r === pivotRowIdx) continue;
          const factor = currentTableauCoeffs[r][pivotColIdx];
          for (let c = 0; c < nextCoeffs[r].length; c++) {
            nextCoeffs[r][c] = roundTo(
              currentTableauCoeffs[r][c] - factor * nextCoeffs[pivotRowIdx][c],
              8
            );
          }
        }

        currentBasis[pivotRowIdx] = currentHeaders[pivotColIdx];
        currentTableauCoeffs = nextCoeffs;
      }

      iter++;
    }
  } else {
    // === 2. TWO-PHASE SIMPLEX METHOD ===
    // --- Phase 1: Minimize target w = sum(a_i) -> Maximize Z_w = -sum(a_i)
    const c_j_phase1 = new Array(currentHeaders.length - 1).fill(0);
    genVars.forEach((gv) => {
      if (gv.type === "artificial") {
        const idx = currentHeaders.indexOf(gv.id);
        if (idx !== -1) c_j_phase1[idx] = -1;
      }
    });

    let phase1Optimal = false;
    while (iter < maxIterations && !phase1Optimal) {
      const reducedCosts = new Array(currentHeaders.length - 1).fill(0);
      const CB = currentBasis.map((bVar) => {
        const idx = currentHeaders.indexOf(bVar);
        return idx !== -1 ? c_j_phase1[idx] : 0;
      });

      for (let c = 0; c < currentHeaders.length - 1; c++) {
        let sum = 0;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          sum += CB[r] * currentTableauCoeffs[r][c];
        }
        reducedCosts[c] = roundTo(c_j_phase1[c] - sum, 6);
      }

      let rhsSum = 0;
      for (let r = 0; r < currentTableauCoeffs.length; r++) {
        rhsSum += CB[r] * currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];
      }
      const objectiveVal = roundTo(rhsSum, 6);

      let pivotColIdx: number | null = null;
      let maxSigma = 0;
      for (let c = 0; c < reducedCosts.length; c++) {
        if (reducedCosts[c] > maxSigma + 1e-6) {
          maxSigma = reducedCosts[c];
          pivotColIdx = c;
        }
      }

      const isOptimalState = pivotColIdx === null;

      let pivotRowIdx: number | null = null;
      let ratios: (number | null)[] = new Array(currentTableauCoeffs.length).fill(null);
      let enteringVarName: string | null = null;
      let leavingVarName: string | null = null;

      if (!isOptimalState && pivotColIdx !== null) {
        enteringVarName = currentHeaders[pivotColIdx];
        let minRatio = Infinity;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          const val = currentTableauCoeffs[r][pivotColIdx];
          const rhs = currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];

          if (val > 1e-9) {
            const ratio = rhs / val;
            ratios[r] = roundTo(ratio, 4);
            if (ratio < minRatio) {
              minRatio = ratio;
              pivotRowIdx = r;
            }
          } else {
            ratios[r] = null;
          }
        }

        if (pivotRowIdx === null) {
          status = "Unbounded";
          break;
        } else {
          leavingVarName = currentBasis[pivotRowIdx];
        }
      }

      tableausList.push({
        iteration: iter,
        headers: [...currentHeaders],
        basis: [...currentBasis],
        rowCoeffs: currentTableauCoeffs.map((row) => [...row]),
        reducedCosts: [...reducedCosts],
        objectiveValue: objectiveVal, // Shows Phase 1 objective sum (w)
        pivotRow: pivotRowIdx,
        pivotCol: pivotColIdx,
        ratios: ratios,
        enteringVar: enteringVarName,
        leavingVar: leavingVarName,
        isOptimal: isOptimalState,
        isUnbounded: false,
        phase: 1,
        phaseDescription: isOptimalState
          ? "「第一阶段极佳收敛」：人工变量均已被清除或最小化，系统进入可行性判定环节。"
          : "「第一阶段迭代」：驱淘人工变量中。在此阶段检验数基于人工项权重 -1 计算，直至人工项消除 Z_w = 0。",
        cjCoeffs: [...c_j_phase1],
        cbCoeffs: [...CB],
      });

      if (isOptimalState) {
        phase1Optimal = true;
        // Verify infeasibility
        let artificialResidualVal = 0;
        currentBasis.forEach((bVar, rIdx) => {
          if (bVar.startsWith("a_")) {
            artificialResidualVal += currentTableauCoeffs[rIdx][currentTableauCoeffs[rIdx].length - 1];
          }
        });
        if (artificialResidualVal > 1e-4) {
          status = "Infeasible";
        } else {
          status = "Optimal"; // Feasible candidate for Phase 2
        }
        break;
      }

      if (pivotRowIdx !== null && pivotColIdx !== null) {
        const nextCoeffs = currentTableauCoeffs.map((row) => [...row]);
        const pivotVal = currentTableauCoeffs[pivotRowIdx][pivotColIdx];

        for (let c = 0; c < nextCoeffs[pivotRowIdx].length; c++) {
          nextCoeffs[pivotRowIdx][c] = roundTo(currentTableauCoeffs[pivotRowIdx][c] / pivotVal, 8);
        }

        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          if (r === pivotRowIdx) continue;
          const factor = currentTableauCoeffs[r][pivotColIdx];
          for (let c = 0; c < nextCoeffs[r].length; c++) {
            nextCoeffs[r][c] = roundTo(
              currentTableauCoeffs[r][c] - factor * nextCoeffs[pivotRowIdx][c],
              8
            );
          }
        }

        currentBasis[pivotRowIdx] = currentHeaders[pivotColIdx];
        currentTableauCoeffs = nextCoeffs;
      }

      iter++;
    }

    // --- Transition from Phase 1 to Phase 2
    if (status === "Optimal" && phase1Optimal) {
      // Find columns that are NOT artificial variables
      const phase2Headers = currentHeaders.filter((h) => !h.startsWith("a_"));
      const artIndices = currentHeaders
        .map((h, i) => (h.startsWith("a_") ? i : -1))
        .filter((i) => i !== -1);

      // Construct rows without artificial variable cells
      const phase2RowCoeffs = currentTableauCoeffs.map((row) => {
        return row.filter((_, colIdx) => !artIndices.includes(colIdx));
      });

      // Restore original C_j but without artificials (and adjusted for min if any)
      const c_j_phase2 = new Array(phase2Headers.length - 1).fill(0);
      decVarIds.forEach((vId, idx) => {
        const sign = isMin ? -1 : 1;
        c_j_phase2[idx] = (obj.coeffs[vId] || 0) * sign;
      });

      // Update state markers
      currentHeaders = phase2Headers;
      currentTableauCoeffs = phase2RowCoeffs;

      const CB_phase2 = currentBasis.map((bName) => {
        const idx = currentHeaders.indexOf(bName);
        return idx !== -1 ? c_j_phase2[idx] : 0;
      });

      // Re-calculate modern reduced costs
      const reducedCosts_phase2 = new Array(currentHeaders.length - 1).fill(0);
      for (let c = 0; c < currentHeaders.length - 1; c++) {
        let sum = 0;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          sum += CB_phase2[r] * currentTableauCoeffs[r][c];
        }
        reducedCosts_phase2[c] = roundTo(c_j_phase2[c] - sum, 6);
      }

      // Objective Z value in transition
      let rhsSum_phase2 = 0;
      for (let r = 0; r < currentTableauCoeffs.length; r++) {
        rhsSum_phase2 += CB_phase2[r] * currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];
      }
      const objectiveVal_phase2 = roundTo(rhsSum_phase2, 6);

      // Record trans milestone
      tableausList.push({
        iteration: iter,
        headers: [...currentHeaders],
        basis: [...currentBasis],
        rowCoeffs: currentTableauCoeffs.map((row) => [...row]),
        reducedCosts: [...reducedCosts_phase2],
        objectiveValue: isMin ? -objectiveVal_phase2 : objectiveVal_phase2,
        pivotRow: null,
        pivotCol: null,
        ratios: new Array(currentTableauCoeffs.length).fill(null),
        enteringVar: null,
        leavingVar: null,
        isOptimal: false,
        isUnbounded: false,
        phase: 2,
        isPhaseTransition: true,
        phaseDescription: "「两阶段过渡点」：第一阶段成功消除人工干扰（Z_w = 0）。从此步开始丢弃人工变量列并加载原目标系数，校正原目标检验数、准备冲刺求解最优解。",
        cjCoeffs: [...c_j_phase2],
        cbCoeffs: [...CB_phase2],
      });

      iter++;

      // --- Phase 2: Solve the actual LP
      let phase2Optimal = false;
      while (iter < maxIterations && !phase2Optimal) {
        const rc = new Array(currentHeaders.length - 1).fill(0);
        const CB = currentBasis.map((bName) => {
          const idx = currentHeaders.indexOf(bName);
          return idx !== -1 ? c_j_phase2[idx] : 0;
        });

        for (let c = 0; c < currentHeaders.length - 1; c++) {
          let sum = 0;
          for (let r = 0; r < currentTableauCoeffs.length; r++) {
            sum += CB[r] * currentTableauCoeffs[r][c];
          }
          rc[c] = roundTo(c_j_phase2[c] - sum, 6);
        }

        let rhsS = 0;
        for (let r = 0; r < currentTableauCoeffs.length; r++) {
          rhsS += CB[r] * currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];
        }
        const objV = roundTo(rhsS, 6);

        let pivotColIdx: number | null = null;
        let maxSigma = 0;
        for (let c = 0; c < rc.length; c++) {
          if (rc[c] > maxSigma + 1e-6) {
            maxSigma = rc[c];
            pivotColIdx = c;
          }
        }

        const isOptimalPhase2 = pivotColIdx === null;

        let pivotRowIdx: number | null = null;
        let ratios: (number | null)[] = new Array(currentTableauCoeffs.length).fill(null);
        let enteringVarName: string | null = null;
        let leavingVarName: string | null = null;

        if (!isOptimalPhase2 && pivotColIdx !== null) {
          enteringVarName = currentHeaders[pivotColIdx];
          let minRatio = Infinity;
          for (let r = 0; r < currentTableauCoeffs.length; r++) {
            const val = currentTableauCoeffs[r][pivotColIdx];
            const rhs = currentTableauCoeffs[r][currentTableauCoeffs[r].length - 1];

            if (val > 1e-9) {
              const ratio = rhs / val;
              ratios[r] = roundTo(ratio, 4);
              if (ratio < minRatio) {
                minRatio = ratio;
                pivotRowIdx = r;
              }
            } else {
              ratios[r] = null;
            }
          }

          if (pivotRowIdx === null) {
            status = "Unbounded";
            break;
          } else {
            leavingVarName = currentBasis[pivotRowIdx];
          }
        }

        tableausList.push({
          iteration: iter,
          headers: [...currentHeaders],
          basis: [...currentBasis],
          rowCoeffs: currentTableauCoeffs.map((row) => [...row]),
          reducedCosts: [...rc],
          objectiveValue: isMin ? -objV : objV,
          pivotRow: pivotRowIdx,
          pivotCol: pivotColIdx,
          ratios: ratios,
          enteringVar: enteringVarName,
          leavingVar: leavingVarName,
          isOptimal: isOptimalPhase2,
          isUnbounded: false,
          phase: 2,
          phaseDescription: isOptimalPhase2
            ? "「第二阶段收敛」：恢复后的真实目标函数最优化求解完毕，检验数皆不大于零，系统锁定最优角点。"
            : "「第二阶段迭代」：去除人工干扰后搜索原始目标的最优解基底中，通过标准代数 Pivoting 换步搜索。",
          cjCoeffs: [...c_j_phase2],
          cbCoeffs: [...CB],
        });

        if (isOptimalPhase2) {
          status = "Optimal";
          phase2Optimal = true;
          break;
        }

        if (pivotRowIdx !== null && pivotColIdx !== null) {
          const nextCoeffs = currentTableauCoeffs.map((row) => [...row]);
          const pivotVal = currentTableauCoeffs[pivotRowIdx][pivotColIdx];

          for (let c = 0; c < nextCoeffs[pivotRowIdx].length; c++) {
            nextCoeffs[pivotRowIdx][c] = roundTo(currentTableauCoeffs[pivotRowIdx][c] / pivotVal, 8);
          }

          for (let r = 0; r < currentTableauCoeffs.length; r++) {
            if (r === pivotRowIdx) continue;
            const factor = currentTableauCoeffs[r][pivotColIdx];
            for (let c = 0; c < nextCoeffs[r].length; c++) {
              nextCoeffs[r][c] = roundTo(
                currentTableauCoeffs[r][c] - factor * nextCoeffs[pivotRowIdx][c],
                8
              );
            }
          }

          currentBasis[pivotRowIdx] = currentHeaders[pivotColIdx];
          currentTableauCoeffs = nextCoeffs;
        }

        iter++;
      }
    }
  }

  // Extract Optimal Variable Values
  const ansVars: { [varId: string]: number } = {};
  decVarIds.forEach((vId) => {
    const basisIdx = currentBasis.indexOf(vId);
    if (basisIdx !== -1) {
      ansVars[vId] = roundTo(currentTableauCoeffs[basisIdx][currentTableauCoeffs[basisIdx].length - 1], 4);
    } else {
      ansVars[vId] = 0;
    }
  });

  // Calculate Slack and Surplus Variable values
  const slackValues: { [constraintId: string]: number } = {};
  cons.forEach((con) => {
    // Evaluate LHS at optimal solution
    let lhsSum = 0;
    for (const [vId, coeff] of Object.entries(con.lhsCoeffs)) {
      lhsSum += coeff * (ansVars[vId] || 0);
    }
    slackValues[con.id] = roundTo(Math.abs(con.rhs - lhsSum), 4);
  });

  // Calculate mathematical dual/shadow prices and exact stability ranges for constraints and weights
  let duals: DualAnalysis[] = [];
  let sensitivity: SensitivityAnalysis[] = [];
  if (computeSensitivity) {
    const [d, s] = calculateSensitivityAndDuals(
      vars,
      cons,
      obj,
      ansVars,
      isMin,
      status === "Optimal",
      tableausList.length > 0 ? tableausList[tableausList.length - 1] : undefined
    );
    duals = d;
    sensitivity = s;
  }

  return {
    status,
    variables: ansVars,
    objectiveValue: isMin
      ? -tableausList[tableausList.length - 1]?.objectiveValue || 0
      : tableausList[tableausList.length - 1]?.objectiveValue || 0,
    tableaus: tableausList,
    slackValues,
    duals,
    sensitivity,
  };
}

/**
 * Perturbation analysis engine to compute high-accuracy Shadow Prices, Slack values,
 * and exact analytical Valid Range of coefficients and resources.
 */
function calculateSensitivityAndDuals(
  variables: LPVariable[],
  constraints: LPConstraint[],
  objective: LPObjective,
  optimalSolutionVars: { [varId: string]: number },
  isMin: boolean,
  isOptimal: boolean,
  finalTableau?: SimplexTableau
): [DualAnalysis[], SensitivityAnalysis[]] {
  const duals: DualAnalysis[] = [];
  const sensitivity: SensitivityAnalysis[] = [];

  if (!isOptimal) {
    // Return blank if problem is not feasible or optimal
    return [
      constraints.map((c) => ({
        constraintId: c.id,
        expression: formatConstraintExpr(c, variables),
        binding: "no",
        slack: 0,
        shadowPrice: 0,
        rhsRange: { min: "-", max: "-" },
      })),
      variables.map((v) => ({
        variableId: v.id,
        name: v.name,
        currentCoeff: objective.coeffs[v.id] || 0,
        coeffRange: { min: "-", max: "-" },
      })),
    ];
  }

  // Backup solver helper to re-evaluate the objective value with updated constraint parameters if needed
  const reSolveValue = (
    tempCons: LPConstraint[],
    tempObj: LPObjective
  ): number | null => {
    const res = solveLP(variables, tempCons, tempObj, 15, false);
    return res.status === "Optimal" ? res.objectiveValue : null;
  };

  const baseObjVal = reSolveValue(constraints, objective);

  // 1. Dual Analysis & RHS Bounds (RHS Sensitivity)
  constraints.forEach((con) => {
    // Find binding state
    let lhsVal = 0;
    for (const [vId, coeff] of Object.entries(con.lhsCoeffs)) {
      lhsVal += coeff * (optimalSolutionVars[vId] || 0);
    }
    const slackVal = roundTo(Math.abs(con.rhs - lhsVal), 4);
    const isBinding = slackVal < 1e-4;

    // Perturb RHS up by epsilon to estimate shadow price
    const eps = 0.01;
    const perturbedConsUp = constraints.map((c) => {
      if (c.id === con.id) {
        return { ...c, rhs: c.rhs + eps };
      }
      return c;
    });
    const objValPerturbedUp = reSolveValue(perturbedConsUp, objective);

    let shadowPrice = 0;
    if (objValPerturbedUp !== null && baseObjVal !== null) {
      shadowPrice = roundTo((objValPerturbedUp - baseObjVal) / eps, 4);
      shadowPrice = Math.abs(shadowPrice);
    }

    // ANALYTICAL EXACT RANGE FOR RHS LIMITS
    let rhMin: number | string = "-";
    let rhMax: number | string = "-";

    if (finalTableau) {
      // Find the initial basic variable associated with this constraint row
      const targetVar = con.op === "<=" ? `s_${con.id}` : `a_${con.id}`;
      const colIdx = finalTableau.headers.indexOf(targetVar);

      if (colIdx !== -1) {
        let minDeltaN = -Infinity;
        let maxDeltaN = Infinity;

        for (let k = 0; k < finalTableau.basis.length; k++) {
          const y = finalTableau.rowCoeffs[k][colIdx];
          const lastColIdx = finalTableau.rowCoeffs[k].length - 1;
          const rhsVal = finalTableau.rowCoeffs[k][lastColIdx];

          if (Math.abs(y) > 1e-9) {
            const ratio = -rhsVal / y;
            if (y > 0) {
              minDeltaN = Math.max(minDeltaN, ratio);
            } else {
              maxDeltaN = Math.min(maxDeltaN, ratio);
            }
          }
        }

        const signFactor = con.rhs < 0 ? -1 : 1;
        if (signFactor === 1) {
          const lower = minDeltaN === -Infinity ? 0 : Math.max(0, con.rhs + minDeltaN);
          const upper = maxDeltaN === Infinity ? "无限制" : con.rhs + maxDeltaN;
          rhMin = typeof lower === "number" ? roundTo(lower, 2) : lower;
          rhMax = typeof upper === "number" ? roundTo(upper, 2) : upper;
        } else {
          const lower = maxDeltaN === Infinity ? 0 : Math.max(0, con.rhs - maxDeltaN);
          const upper = minDeltaN === -Infinity ? "无限制" : con.rhs - minDeltaN;
          rhMin = typeof lower === "number" ? roundTo(lower, 2) : lower;
          rhMax = typeof upper === "number" ? roundTo(upper, 2) : upper;
        }
      }
    }

    // Fallback if analytical range wasn't computed successfully
    if (rhMin === "-" || rhMax === "-") {
      let step = 1;
      let minBound = con.rhs;
      while (step < 50) {
        const discount = step * (con.rhs > 10 ? 2 : 0.5);
        const testRhs = Math.max(0, con.rhs - discount);
        if (testRhs === 0) {
          minBound = 0;
          break;
        }
        const testCons = constraints.map((c) => (c.id === con.id ? { ...c, rhs: testRhs } : c));
        const testRes = solveLP(variables, testCons, objective, 15, false);
        if (testRes.status === "Optimal") {
          minBound = testRhs;
        } else {
          break;
        }
        step++;
      }
      rhMin = roundTo(minBound, 1);

      step = 1;
      let maxBound: number | string = "无限制";
      let isUnboundedUp = true;
      while (step < 50) {
        const increment = step * (con.rhs > 10 ? 2 : 0.5);
        const testRhs = con.rhs + increment;
        const testCons = constraints.map((c) => (c.id === con.id ? { ...c, rhs: testRhs } : c));
        const testRes = solveLP(variables, testCons, objective, 15, false);
        if (testRes.status === "Optimal") {
          maxBound = testRhs;
        } else {
          isUnboundedUp = false;
          break;
        }
        step++;
      }
      rhMax = isUnboundedUp ? "无限制" : roundTo(Number(maxBound), 1);
    }

    duals.push({
      constraintId: con.id,
      expression: formatConstraintExpr(con, variables),
      binding: isBinding ? "yes" : "no",
      slack: slackVal,
      shadowPrice: isBinding ? Math.max(shadowPrice, 0) : 0,
      rhsRange: {
        min: rhMin,
        max: rhMax,
      },
    });
  });

  // 2. Objective Coefficients Bounds (Objective Sensitivity)
  variables.forEach((v) => {
    const currentC = objective.coeffs[v.id] || 0;
    
    let cMin: number | string = "-";
    let cMax: number | string = "-";

    if (finalTableau) {
      const colIdx = finalTableau.headers.indexOf(v.id);
      const basisIdx = finalTableau.basis.indexOf(v.id);

      if (colIdx !== -1) {
        if (basisIdx === -1) {
          // Non-basic variable
          const sigma = finalTableau.reducedCosts[colIdx];
          if (!isMin) {
            cMin = 0; // Standard decision variable coefficient is non-negative
            cMax = roundTo(currentC - sigma, 2);
          } else {
            cMin = roundTo(currentC + sigma, 2);
            cMax = "无限制";
          }
        } else {
          // Basic variable in row basisIdx
          const r = basisIdx;
          let minDelta = -Infinity;
          let maxDelta = Infinity;

          for (let j = 0; j < finalTableau.headers.length - 1; j++) {
            const colName = finalTableau.headers[j];
            if (finalTableau.basis.includes(colName) || colName.startsWith("a_")) {
              continue;
            }
            const y = finalTableau.rowCoeffs[r][j];
            const sigma = finalTableau.reducedCosts[j];

            if (Math.abs(y) > 1e-9) {
              const ratio = sigma / y;
              if (y > 0) {
                minDelta = Math.max(minDelta, ratio);
              } else {
                maxDelta = Math.min(maxDelta, ratio);
              }
            }
          }

          if (!isMin) {
            const lowerVal = minDelta === -Infinity ? 0 : Math.max(0, currentC + minDelta);
            const upperVal = maxDelta === Infinity ? "无限制" : currentC + maxDelta;
            cMin = typeof lowerVal === "number" ? roundTo(lowerVal, 2) : lowerVal;
            cMax = typeof upperVal === "number" ? roundTo(upperVal, 2) : upperVal;
          } else {
            const lowerVal = maxDelta === Infinity ? 0 : Math.max(0, currentC - maxDelta);
            const upperVal = minDelta === -Infinity ? "无限制" : currentC - minDelta;
            cMin = typeof lowerVal === "number" ? roundTo(lowerVal, 2) : lowerVal;
            cMax = typeof upperVal === "number" ? roundTo(upperVal, 2) : upperVal;
          }
        }
      }
    }

    // Fallback if analytical range wasn't computed successfully
    if (cMin === "-" || cMax === "-") {
      let step = 1;
      let minC = currentC;
      while (step < 30) {
        const testC = currentC - step * (Math.abs(currentC) > 10 ? 2 : 0.5);
        const testObj = {
          ...objective,
          coeffs: { ...objective.coeffs, [v.id]: testC },
        };
        const testRes = solveLP(variables, constraints, testObj, 15, false);
        if (testRes.status === "Optimal") {
          let matching = true;
          for (const [vId, val] of Object.entries(testRes.variables)) {
            if (Math.abs(val - (optimalSolutionVars[vId] || 0)) > 0.5) {
              matching = false;
              break;
            }
          }
          if (matching) {
            minC = testC;
          } else {
            break;
          }
        } else {
          break;
        }
        step++;
      }
      cMin = roundTo(minC, 1);

      step = 1;
      let maxC: number | string = "无限制";
      let isUnboundedC = true;
      while (step < 30) {
        const testC = currentC + step * (Math.abs(currentC) > 10 ? 2 : 0.5);
        const testObj = {
          ...objective,
          coeffs: { ...objective.coeffs, [v.id]: testC },
        };
        const testRes = solveLP(variables, constraints, testObj, 15, false);
        if (testRes.status === "Optimal") {
          let matching = true;
          for (const [vId, val] of Object.entries(testRes.variables)) {
            if (Math.abs(val - (optimalSolutionVars[vId] || 0)) > 0.5) {
              matching = false;
              break;
            }
          }
          if (matching) {
            maxC = testC;
          } else {
            isUnboundedC = false;
            break;
          }
        } else {
          isUnboundedC = false;
          break;
        }
        step++;
      }
      cMax = isUnboundedC ? "无限制" : roundTo(Number(maxC), 1);
    }

    sensitivity.push({
      variableId: v.id,
      name: v.name,
      currentCoeff: currentC,
      coeffRange: {
        min: cMin,
        max: cMax,
      },
    });
  });

  return [duals, sensitivity];
}

function formatConstraintExpr(con: LPConstraint, variables: LPVariable[]): string {
  const parts: string[] = [];
  variables.forEach((v) => {
    const coeff = con.lhsCoeffs[v.id];
    if (coeff !== undefined && coeff !== 0) {
      const sign = coeff > 0 ? (parts.length > 0 ? " + " : "") : " - ";
      const absCoeff = Math.abs(coeff);
      const coeffStr = absCoeff === 1 ? "" : absCoeff.toString();
      parts.push(`${sign}${coeffStr}${v.id}`);
    }
  });
  const opStr = con.op === "<=" ? "≤" : con.op === ">=" ? "≥" : "=";
  return `${parts.join("")} ${opStr} ${con.rhs}`;
}
