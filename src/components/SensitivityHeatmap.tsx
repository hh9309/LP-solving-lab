import React, { useState, useMemo, useEffect, useRef } from "react";
import { Sliders, RefreshCw, HelpCircle, ArrowLeftRight, Check, Sparkles, Scale, Info, ChevronRight, Zap } from "lucide-react";
import { solveLP, roundTo } from "../utils/simplexSolver";
import { LPVariable, LPConstraint, LPObjective } from "../types";

interface SensitivityHeatmapProps {
  variables: LPVariable[];
  constraints: LPConstraint[];
  objective: LPObjective;
}

export default function SensitivityHeatmap({
  variables,
  constraints,
  objective,
}: SensitivityHeatmapProps) {
  // 1. Selector for reference constraint on the X-axis of the trend chart and heatmap
  const [selectedConId, setSelectedConId] = useState<string>("");

  // 2. Local RHS overloads state to avoid breaking master state step progress
  const [rhsOverrides, setRhsOverrides] = useState<{ [conId: string]: number }>({});
  
  // 3. Keep feedback message state when resetting
  const [resetFeedback, setResetFeedback] = useState<boolean>(false);

  // 4. Adjustment Mode for heatmap matrix: "percentage" or "absolute"
  const [adjustMode, setAdjustMode] = useState<"percentage" | "absolute">("percentage");
  
  // 5. Custom steps size for matrix perturbation columns
  const [stepPercent, setStepPercent] = useState<number>(15); // +/-15% increments
  const [stepValue, setStepValue] = useState<number>(2); // +/-2 absolute increments

  // 6. Interactive hover cursor state for Trend Line Chart
  const [chartHoverX, setChartHoverX] = useState<number | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

  // 7. Hovered cell state for heatmap cells
  const [hoveredCell, setHoveredCell] = useState<{
    conId: string;
    conDesc: string;
    colLabel: string;
    colValue: number;
    shadowPrice: number | null;
    isOptimal: boolean;
    objVal: number | null;
    originalRhs: number;
    parentConId: string;
  } | null>(null);

  // Auto-initialize selected reference constraint
  useEffect(() => {
    if (constraints.length > 0 && (!selectedConId || !constraints.find((c) => c.id === selectedConId))) {
      setSelectedConId(constraints[0].id);
    }
  }, [constraints, selectedConId]);

  // Synchronize base values helper
  const activeRhsMap = useMemo(() => {
    const map: { [id: string]: number } = {};
    constraints.forEach((c) => {
      map[c.id] = c.id in rhsOverrides ? rhsOverrides[c.id] : c.rhs;
    });
    return map;
  }, [constraints, rhsOverrides]);

  // Handle single slider change
  const handleSliderChange = (conId: string, value: number) => {
    setRhsOverrides((prev) => ({
      ...prev,
      [conId]: roundTo(value, 2),
    }));
    // Auto-focus on this constraint for X-axis trend mapping
    setSelectedConId(conId);
  };

  // Reset override parameters
  const resetToMasterRhs = () => {
    setRhsOverrides({});
    setResetFeedback(true);
    setTimeout(() => setResetFeedback(false), 2000);
  };

  // Build temporary current adjusted model constraints list
  const activeConstraints = useMemo(() => {
    return constraints.map((c) => ({
      ...c,
      rhs: activeRhsMap[c.id],
    }));
  }, [constraints, activeRhsMap]);

  // Solve primary model in real-time under sliders' condition
  const currentLPSolution = useMemo(() => {
    return solveLP(variables, activeConstraints, objective, 20, false);
  }, [variables, activeConstraints, objective]);

  // Generate Matrix X-axis column steps: 7 points (-3x, -2x, -1x, 0, +1x, +2x, +3x)
  const columns = useMemo(() => {
    const steps = [-3, -2, -1, 0, 1, 2, 3];
    return steps.map((multiplier) => {
      if (adjustMode === "percentage") {
        const percentChange = multiplier * stepPercent;
        const fraction = percentChange / 100;
        return {
          multiplier: fraction,
          label: `${percentChange > 0 ? "+" : ""}${percentChange}%`,
          offsetText: `RHS × ${roundTo(1 + fraction, 2)}`,
        };
      } else {
        const offset = multiplier * stepValue;
        return {
          multiplier: offset,
          label: `${offset > 0 ? "+" : ""}${offset}`,
          offsetText: `RHS ${offset >= 0 ? "+" : ""}${offset}`,
        };
      }
    });
  }, [adjustMode, stepPercent, stepValue, selectedConId]);

  // Compute the full heatmap matrix under active slider settings
  const heatmapData = useMemo(() => {
    if (constraints.length === 0 || !selectedConId) return [];

    const targetCon = constraints.find((c) => c.id === selectedConId);
    if (!targetCon) return [];

    const currentBaseRhs = activeRhsMap[selectedConId];

    return columns.map((col) => {
      // 1. Calculate shifted RHS for this column's scenario
      let targetNewRhs = currentBaseRhs;
      if (adjustMode === "percentage") {
        targetNewRhs = currentBaseRhs * (1 + col.multiplier);
      } else {
        targetNewRhs = currentBaseRhs + col.multiplier;
      }
      
      targetNewRhs = Math.max(0, roundTo(targetNewRhs, 2));

      // 2. Build test constraints list for matrix evaluation
      const testConstraints = activeConstraints.map((c) =>
        c.id === selectedConId ? { ...c, rhs: targetNewRhs } : c
      );

      // 3. Solve fundamental base case for this scenario coordinate
      const baseRes = solveLP(variables, testConstraints, objective, 20, false);
      const isOptimal = baseRes.status === "Optimal";
      const baseObjValue = isOptimal ? baseRes.objectiveValue : null;

      // 4. For each constraint in the system, calculate its shadow price under this scenario
      const shadowPrices: { [conId: string]: number | null } = {};

      constraints.forEach((con) => {
        if (!isOptimal) {
          shadowPrices[con.id] = null;
          return;
        }

        // Perturb con.id RHS by epsilon
        const eps = 0.05;
        const perturbedCons = testConstraints.map((c) =>
          c.id === con.id ? { ...c, rhs: c.rhs + eps } : c
        );

        const perturbedRes = solveLP(variables, perturbedCons, objective, 20, false);
        if (perturbedRes.status === "Optimal") {
          const deltaZ = perturbedRes.objectiveValue - baseRes.objectiveValue;
          const sp = Math.abs(deltaZ / eps);
          shadowPrices[con.id] = roundTo(sp, 4);
        } else {
          shadowPrices[con.id] = 0;
        }
      });

      return {
        colLabel: col.label,
        colValue: targetNewRhs,
        offsetText: col.offsetText,
        isOptimal,
        status: baseRes.status,
        objectiveValue: baseObjValue,
        shadowPrices,
      };
    });
  }, [variables, constraints, activeConstraints, objective, selectedConId, adjustMode, columns, activeRhsMap]);

  // Find max shadow price to scale the color thresholds
  const maxShadowPrice = useMemo(() => {
    let maxVal = 0.1;
    heatmapData.forEach((col) => {
      if (col.isOptimal) {
        Object.values(col.shadowPrices).forEach((val) => {
          const numVal = val as number | null;
          if (numVal !== null && numVal > maxVal) {
            maxVal = numVal;
          }
        });
      }
    });
    return maxVal;
  }, [heatmapData]);

  // Color generator for heatmaps
  const getCellColor = (price: number | null, isOptimal: boolean) => {
    if (!isOptimal) {
      return "bg-slate-100 text-slate-400 border-dashed border-slate-300 pointer-events-none opacity-40";
    }
    if (price === null) {
      return "bg-slate-50 text-slate-300";
    }
    if (price === 0) {
      return "bg-slate-50 text-slate-400 border border-slate-200/60 hover:bg-slate-100 hover:border-slate-300 hover:text-slate-600";
    }

    const ratio = price / maxShadowPrice;
    if (ratio < 0.2) {
      return "bg-sky-50 text-sky-800 border border-sky-100 hover:bg-sky-100 font-bold hover:scale-105 duration-150";
    } else if (ratio < 0.5) {
      return "bg-sky-200 text-sky-950 border border-sky-305 hover:bg-sky-305 font-bold hover:scale-105 duration-150";
    } else if (ratio < 0.8) {
      return "bg-sky-300 text-sky-900 border border-sky-400 hover:bg-sky-400 font-black hover:scale-105 duration-150";
    } else {
      return "bg-sky-600 text-white border border-sky-700 hover:bg-sky-700 font-black hover:scale-105 duration-150";
    }
  };

  // Generate sweep line coordinates for the dynamic SVG trend chart!
  // To draw a continuous graph, we sweep selectedConId's RHS from 0 to sweepMax
  const trendSweepData = useMemo(() => {
    if (!selectedConId || constraints.length === 0) return [];

    const targetCon = constraints.find((c) => c.id === selectedConId);
    if (!targetCon) return [];

    // Sweep maximum goes up to 2.5x of reference original RHS, or at least 100
    const originalRhs = targetCon.rhs;
    const sweepMax = originalRhs > 0 ? originalRhs * 2.5 : 80;
    const sweepMin = 0;

    const pointsCount = 20; // 20 intervals for fine resolution
    const dataPoints = [];

    for (let i = 0; i < pointsCount; i++) {
      const xVal = roundTo(sweepMin + (i * (sweepMax - sweepMin)) / (pointsCount - 1), 2);
      
      // Override only selectedConId inside this sweep
      const sweepCons = activeConstraints.map((c) =>
        c.id === selectedConId ? { ...c, rhs: xVal } : c
      );

      const res = solveLP(variables, sweepCons, objective, 20, false);
      const isOptimal = res.status === "Optimal";
      const objVal = isOptimal ? res.objectiveValue : null;

      // Calculate shadow price for each constraint in this step
      const shadowPrices: { [conId: string]: number } = {};
      constraints.forEach((con) => {
        if (!isOptimal) {
          shadowPrices[con.id] = 0;
          return;
        }

        // Perturb
        const eps = 0.05;
        const perturbedCons = sweepCons.map((c) =>
          c.id === con.id ? { ...c, rhs: c.rhs + eps } : c
        );
        const pertRes = solveLP(variables, perturbedCons, objective, 20, false);
        if (pertRes.status === "Optimal") {
          const diffZ = pertRes.objectiveValue - res.objectiveValue;
          shadowPrices[con.id] = Math.max(0, roundTo(Math.abs(diffZ) / eps, 2));
        } else {
          shadowPrices[con.id] = 0;
        }
      });

      dataPoints.push({
        x: xVal,
        isOptimal,
        objectiveValue: objVal,
        shadowPrices,
      });
    }

    return dataPoints;
  }, [variables, constraints, activeConstraints, objective, selectedConId]);

  // Find max shadow price in trend to bound SVG Y axis
  const trendMaxY = useMemo(() => {
    let largest = 1.0;
    trendSweepData.forEach((pt) => {
      if (pt.isOptimal) {
        Object.values(pt.shadowPrices).forEach((val) => {
          const numVal = val as number;
          if (numVal > largest) largest = numVal;
        });
      }
    });
    return largest * 1.15; // padding
  }, [trendSweepData]);

  // Svg Layout Coordinates Mapping
  const chartWidth = 540;
  const chartHeight = 220;
  const paddingX = 45;
  const paddingY = 30;

  const sweepMaxRhs = useMemo(() => {
    const targetCon = constraints.find((c) => c.id === selectedConId);
    return targetCon ? (targetCon.rhs > 0 ? targetCon.rhs * 2.5 : 80) : 80;
  }, [constraints, selectedConId]);

  const mapX = (xVal: number) => {
    return paddingX + (xVal / sweepMaxRhs) * (chartWidth - paddingX - 25);
  };

  const mapY = (yVal: number) => {
    return chartHeight - paddingY - (yVal / trendMaxY) * (chartHeight - paddingY - 15);
  };

  // Convert SVG coordinate back to swept RHS x-value for tooltip probing
  const getXValByCoord = (svgX: number) => {
    const ratio = (svgX - paddingX) / (chartWidth - paddingX - 25);
    return Math.max(0, Math.min(sweepMaxRhs, ratio * sweepMaxRhs));
  };

  // Find closest swept point record to the cursor index
  const hoveredPointDetails = useMemo(() => {
    if (chartHoverX === null) return null;
    const probedXVal = getXValByCoord(chartHoverX);
    
    // Find closest swept item
    let closestIndex = 0;
    let minDiff = Infinity;
    trendSweepData.forEach((pt, i) => {
      const diff = Math.abs(pt.x - probedXVal);
      if (diff < minDiff) {
        minDiff = diff;
        closestIndex = i;
      }
    });
    return trendSweepData[closestIndex] || null;
  }, [chartHoverX, trendSweepData, sweepMaxRhs]);

  // Color mappings for constraints
  const getLineColor = (index: number) => {
    const colors = [
      "#6366f1", // Indigo
      "#0ea5e9", // Sky
      "#f43f5e", // Rose
      "#eab308", // Yellow
      "#10b981", // Emerald
      "#a855f7", // Purple
    ];
    return colors[index % colors.length];
  };

  // Generate paths for each constraint shadow price lines
  const linePaths = useMemo(() => {
    return constraints.map((con, idx) => {
      const points = trendSweepData
        .map((pt) => {
          if (!pt.isOptimal) return "";
          const price = pt.shadowPrices[con.id] ?? 0;
          return `${mapX(pt.x)},${mapY(price)}`;
        })
        .filter(Boolean)
        .join(" L ");

      return points ? `M ${points}` : "";
    });
  }, [constraints, trendSweepData, trendMaxY, sweepMaxRhs]);

  const selectedConstraintExpr = useMemo(() => {
    const con = constraints.find((c) => c.id === selectedConId);
    if (!con) return "";
    const terms = Object.entries(con.lhsCoeffs)
      .map(([vId, coeff]) => {
        if (coeff === 0) return "";
        const coeffStr = coeff === 1 ? "" : coeff === -1 ? "-" : `${coeff}`;
        return `${coeffStr}${vId}`;
      })
      .filter(Boolean)
      .join(" + ")
      .replace(/\+ -/g, "- ");
    return `${terms} ${con.op} ${con.rhs}`;
  }, [constraints, selectedConId]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex flex-col gap-6" id="sensitivity-heatmap-root">
      {/* 2-tier Title Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-150">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-600 shadow-sm border border-indigo-100">
            <Sliders className="w-4.5 h-4.5 animate-pulse" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5 uppercase tracking-wide">
              📊 约束影子价格多模态动态分析仪 (Active Constraint & Trend Prober)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
              支持对<strong>每个约束条件批量扰动（RHS）</strong>，实时动画呈现边际影子价格流变曲线，锁定全系统产能瓶颈！
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Reset button with feedback status */}
          <button
            onClick={resetToMasterRhs}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 duration-150 border border-slate-200 text-slate-700 text-[11px] font-bold rounded-md cursor-pointer shadow-2xs"
            title="Reset constraints with defaults"
          >
            {resetFeedback ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 animate-bounce" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
            )}
            {resetFeedback ? "重置成功" : "重置默认常数"}
          </button>

          {/* Toggle mode percentage vs absolute */}
          <div className="flex bg-slate-100 p-0.5 rounded-md border border-slate-200 text-[10px] font-bold text-slate-600">
            <button
              onClick={() => setAdjustMode("percentage")}
              className={`px-2.5 py-1 rounded transition-all cursor-pointer ${
                adjustMode === "percentage" ? "bg-white text-indigo-700 shadow-3xs" : "hover:text-slate-900"
              }`}
            >
              按 % 偏移
            </button>
            <button
              onClick={() => setAdjustMode("absolute")}
              className={`px-2.5 py-1 rounded transition-all cursor-pointer ${
                adjustMode === "absolute" ? "bg-white text-indigo-700 shadow-3xs" : "hover:text-slate-900"
              }`}
            >
              按常数项 ±Δ
            </button>
          </div>
        </div>
      </div>

      {/* TWO COLUMN INTERACTIVE CONTROL & TREND GRAPH ROW */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        
        {/* LEFT COLUMN: EACH CONSTRAINT HAS AN INTERACTIVE SLIDER (xl:col-span-5) */}
        <div className="xl:col-span-5 bg-slate-50/75 border border-slate-150 rounded-xl p-4 flex flex-col justify-between gap-4">
          <div>
            <h4 className="text-[11px] font-bold text-slate-700 uppercase flex items-center gap-1.5 pb-2 border-b border-slate-200/60 mb-3 select-none">
              <Scale className="w-3.5 h-3.5 text-indigo-600" />
              💡 约束条件常数微调 (Dynamic RHS Sliders)
            </h4>

            {/* Slider cards for each constraint */}
            <div className="space-y-3">
              {constraints.map((con, index) => {
                const conIdx = index + 1;
                const currentVal = activeRhsMap[con.id];
                const originalVal = con.rhs;
                const slack = currentLPSolution.slackValues[con.id] ?? 0;
                const isOptimal = currentLPSolution.status === "Optimal";
                
                // Binding criteria: slack is close to zero, meaning resources are fully exhausted
                const isBinding = isOptimal && slack < 0.005;
                const strokeColor = getLineColor(index);

                // Dynamically scale parameters
                const maxRangeLimit = originalVal > 0 ? Math.ceil(originalVal * 2.5) : 100;
                const stepAmount = originalVal > 10 ? 1 : 0.5;

                return (
                  <div
                    key={con.id}
                    className={`p-3 bg-white border rounded-lg transition-all duration-200 shadow-3xs ${
                      selectedConId === con.id
                        ? "border-indigo-400 ring-2 ring-indigo-500/10 bg-indigo-50/5"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {/* Title & metadata */}
                    <div className="flex justify-between items-center mb-1.5 select-none">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-1.5 h-3.5 rounded-full"
                          style={{ backgroundColor: strokeColor }}
                        ></span>
                        <button
                          onClick={() => setSelectedConId(con.id)}
                          className="font-bold text-[11px] text-slate-800 hover:text-indigo-600 transition-colors text-left cursor-pointer"
                        >
                          约束 C{conIdx} (RHS: {currentVal})
                        </button>
                      </div>

                      {/* State badge: Binding vs Slack */}
                      {isOptimal ? (
                        isBinding ? (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-50 text-rose-600 border border-rose-100 flex items-center gap-0.5 animate-pulse">
                            <span className="w-1 h-1 bg-rose-600 rounded-full"></span>
                            核心瓶颈 (Binding)
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center gap-0.5">
                            <span className="w-1 h-1 bg-emerald-600 rounded-full"></span>
                            富余 (s={slack.toFixed(1)})
                          </span>
                        )
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-400">
                          规划无可行解
                        </span>
                      )}
                    </div>

                    {/* Formula descriptor */}
                    <div className="text-[10px] text-slate-400 font-mono mb-2">
                      公式: {Object.entries(con.lhsCoeffs).map(([id, co]) => `${co}${id}`).join(" + ")} ≤ {currentVal}
                    </div>

                    {/* Range slider */}
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min="0"
                        max={maxRangeLimit}
                        step={stepAmount}
                        value={currentVal}
                        onChange={(e) => handleSliderChange(con.id, parseFloat(e.target.value))}
                        className="flex-1 accent-indigo-600 h-1 bg-slate-150 rounded-lg cursor-pointer"
                        style={{ accentColor: strokeColor }}
                      />
                      <div className="w-14 text-right">
                        <span className="font-mono text-[11.5px] font-black text-slate-750 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                          {currentVal}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Quick Stats on current solutions */}
          <div className="bg-slate-900 text-slate-100 p-3 rounded-lg flex items-center justify-between gap-3 text-[11px] font-mono shadow-xs select-text">
            <div>
              <span className="text-slate-400 text-[9px] uppercase font-sans font-bold flex items-center gap-0.5">
                <ChevronRight className="w-3 h-3 text-indigo-400" />
                当前调整下最优利润
              </span>
              <div className="text-emerald-400 font-black text-sm mt-0.5">
                Z = {currentLPSolution.status === "Optimal" ? currentLPSolution.objectiveValue.toFixed(2) : "无解 (Infeasible)"}
              </div>
            </div>
            
            <div className="text-right text-[9.5px] text-slate-400 font-sans leading-tight">
              {currentLPSolution.status === "Optimal" ? (
                <>
                  通过拨动滑块触发灵敏度拟合，<br />
                  <span className="text-indigo-300 font-semibold font-mono">20点/毫秒</span> 级别的边际模型瞬时重绘。
                </>
              ) : (
                <span className="text-rose-400 font-bold">
                  ⚠️ 约束过紧，请增加资源供给！
                </span>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: HIGH FIDELITY ANIMATED INTERACTIVE TREND PLOT (xl:col-span-7) */}
        <div className="xl:col-span-7 border border-slate-150 bg-white shadow-2xs rounded-xl p-4 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 select-none">
              <h4 className="text-[11px] font-bold text-slate-800 uppercase flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500 animate-spin" style={{ animationDuration: "3s" }} />
                📈 影子价格变动趋势曲线 (Dynamic Shadow Price Trend Curves)
              </h4>
              
              {/* Dropdown selectors inside plot headers */}
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
                <span>扫频因子 X 轴:</span>
                <select
                  value={selectedConId}
                  onChange={(e) => setSelectedConId(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase font-bold text-slate-700 cursor-pointer"
                >
                  {constraints.map((c, i) => (
                    <option key={c.id} value={c.id}>
                      RHS 约束 C{i + 1}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <p className="text-[10px] text-slate-400 mt-1">
              展示了以 <strong>C{constraints.findIndex(c => c.id === selectedConId) + 1}</strong> 资源总量为自变量时，
              整个工厂规划中<strong>每一项约束影子价格</strong>的交互流变规律：
            </p>

            {/* SVG CANVAS GRAPH ELEMENT */}
            <div className="relative mt-4">
              <svg
                ref={chartSvgRef}
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full h-auto bg-slate-50/50 rounded-lg border border-slate-150 select-none"
                onMouseMove={(e) => {
                  if (!chartSvgRef.current) return;
                  const rect = chartSvgRef.current.getBoundingClientRect();
                  // Normalize client coordinate to SVG viewBox
                  const svgXCoord = ((e.clientX - rect.left) / rect.width) * chartWidth;
                  if (svgXCoord >= paddingX && svgXCoord <= chartWidth - 25) {
                    setChartHoverX(svgXCoord);
                  } else {
                    setChartHoverX(null);
                  }
                }}
                onMouseLeave={() => setChartHoverX(null)}
              >
                {/* Horizontal reference helper lines (Y-axis grid) */}
                {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
                  const valCoord = r * trendMaxY;
                  const y = mapY(valCoord);
                  return (
                    <g key={i}>
                      <line
                        x1={paddingX}
                        y1={y}
                        x2={chartWidth - 25}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={paddingX - 8}
                        y={y + 3}
                        className="text-[9px] font-mono fill-slate-400 text-right"
                        textAnchor="end"
                      >
                        {valCoord.toFixed(1)}
                      </text>
                    </g>
                  );
                })}

                {/* Vertical grid lines (X-axis grid) */}
                {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
                  const valCoord = r * sweepMaxRhs;
                  const x = mapX(valCoord);
                  return (
                    <g key={i}>
                      <line
                        x1={x}
                        y1={paddingY - 5}
                        x2={x}
                        y2={chartHeight - paddingY}
                        stroke="#e2e8f0"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={x}
                        y={chartHeight - paddingY + 12}
                        className="text-[9px] font-mono fill-slate-400"
                        textAnchor="middle"
                      >
                        {valCoord.toFixed(0)}
                      </text>
                    </g>
                  );
                })}

                {/* Axis Titles */}
                <text
                  x={chartWidth - 23}
                  y={chartHeight - paddingY + 12}
                  className="text-[8px] font-bold fill-slate-500 uppercase font-sans text-right"
                  textAnchor="end"
                >
                  RHS C{constraints.findIndex(c => c.id === selectedConId) + 1}
                </text>
                <text
                  x={paddingX}
                  y={paddingY - 12}
                  className="text-[8px] font-bold fill-slate-500 uppercase font-sans"
                >
                  影子价格 λ (Shadow Price)
                </text>

                {/* Graph Trend Lines with animated transition paths */}
                {linePaths.map((pathStr, idx) => {
                  const color = getLineColor(idx);
                  return (
                    pathStr && (
                      <path
                        key={idx}
                        d={pathStr}
                        fill="none"
                        stroke={color}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="transition-all duration-300 ease-out"
                        style={{
                          filter: "drop-shadow(0px 1.5px 2px rgba(0,0,0,0.04))",
                        }}
                      />
                    )
                  );
                })}

                {/* CURRENT VALUE GLOWING DOT RULER ON X-AXIS */}
                {activeRhsMap[selectedConId] !== undefined && (
                  <g className="transition-all duration-200">
                    {/* Vertical reference ruler */}
                    <line
                      x1={mapX(activeRhsMap[selectedConId])}
                      y1={paddingY - 5}
                      x2={mapX(activeRhsMap[selectedConId])}
                      y2={chartHeight - paddingY}
                      stroke="#818cf8"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />

                    {/* Ruler head anchor */}
                    <circle
                      cx={mapX(activeRhsMap[selectedConId])}
                      cy={chartHeight - paddingY}
                      r="4"
                      className="fill-indigo-600 stroke-white stroke-2"
                    />
                    
                    {/* Small text flag */}
                    <text
                      x={mapX(activeRhsMap[selectedConId])}
                      y={paddingY - 8}
                      className="text-[8px] font-mono fill-indigo-600 font-extrabold"
                      textAnchor="middle"
                    >
                      现值={activeRhsMap[selectedConId]}
                    </text>
                  </g>
                )}

                {/* PROBER CURSOR HUD OVERLAY */}
                {chartHoverX !== null && hoveredPointDetails && (
                  <g>
                    {/* Hover Vertical Needle */}
                    <line
                      x1={mapX(hoveredPointDetails.x)}
                      y1={paddingY - 5}
                      x2={mapX(hoveredPointDetails.x)}
                      y2={chartHeight - paddingY}
                      stroke="#475569"
                      strokeWidth="1"
                    />

                    {/* Nodes representing each line intersected */}
                    {constraints.map((con, idx) => {
                      if (!hoveredPointDetails.isOptimal) return null;
                      const price = hoveredPointDetails.shadowPrices[con.id] ?? 0;
                      return (
                        <circle
                          key={con.id}
                          cx={mapX(hoveredPointDetails.x)}
                          cy={mapY(price)}
                          r="3.5"
                          className="stroke-white stroke"
                          fill={getLineColor(idx)}
                        />
                      );
                    })}
                  </g>
                )}
              </svg>
            </div>
          </div>

          {/* DYNAMIC READOUT DIALOG BOARD based on Graph Cursor Needle */}
          <div className="bg-slate-900 border border-slate-800 text-slate-200 rounded-lg p-3 min-h-[90px] flex flex-col justify-center font-mono text-[10px] select-text">
            {chartHoverX !== null && hoveredPointDetails ? (
              <div className="space-y-1.5 transition-all">
                <div className="flex items-center justify-between border-b border-slate-800 pb-1 text-slate-400 font-sans font-bold text-[9.5px]">
                  <span className="flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-indigo-400" />
                    测算评估点 (RHS = {hoveredPointDetails.x})
                  </span>
                  <span className="text-[8.5px] px-1 bg-emerald-500/10 text-emerald-400 rounded">
                    {hoveredPointDetails.isOptimal ? "系统正常" : "发生无解"}
                  </span>
                </div>
                {hoveredPointDetails.isOptimal ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                    {constraints.map((con, idx) => {
                      const price = hoveredPointDetails.shadowPrices[con.id] ?? 0;
                      return (
                        <div key={con.id} className="flex items-center gap-1.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: getLineColor(idx) }}
                          ></span>
                          <span className="text-slate-300">C{idx+1} 影子价格:</span>
                          <span className={`font-black ${price > 0 ? "text-amber-400" : "text-slate-500"}`}>
                            {price.toFixed(2)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-rose-400 leading-normal text-[9.5px] font-sans">
                    ⚠️ 在此资源极值点规划可行域已压缩至零点，企业规划由于物理界限崩塌将无法获得利润！
                  </p>
                )}
              </div>
            ) : (
              <div className="text-center text-slate-500 py-2 font-sans select-none flex flex-col items-center justify-center">
                <ArrowLeftRight className="w-4 h-4 text-slate-600 mb-1" />
                <span className="text-[10px] font-bold text-slate-450 hover:text-slate-350">
                  指针在曲线图中滑动，悬停即可解剖横向各梯度影子价格 λ
                </span>
                <p className="text-[9px] text-slate-500 mt-0.5 leading-snug">
                  由于约束活性在特定区间具有剧烈的波动，本线状图反映了临界瓶颈点（基价格跳跃）的重要重塑趋势。
                </p>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* HEATMAP MATRIX GRID TABLE */}
      <div className="mt-2">
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 mb-3 select-none">
          <h4 className="text-[11px] font-bold text-slate-800 uppercase flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-indigo-500" />
            📉 资源波动敏度矩阵分析 table
          </h4>
          <span className="text-[9.5px] text-slate-400">
            当调整约束 C{constraints.findIndex(c => c.id === selectedConId) + 1} 时对所有约束影子价格的离散干扰矩阵
          </span>
        </div>

        <div className="relative flex flex-col lg:flex-row gap-6">
          {/* Main Matrix Grid */}
          <div className="flex-1 overflow-x-auto bg-slate-950/2 p-3.5 rounded-xl border border-slate-100 shadow-3xs">
            <div className="min-w-[620px]">
              
              {/* Table Column Offset headers */}
              <div className="grid grid-cols-[120px_repeat(7,_1fr)] gap-2 mb-2">
                <div className="flex items-center justify-end pr-2 text-[9.5px] font-black text-slate-400 uppercase select-none font-sans">
                  梯度变迁系数
                </div>
                {columns.map((col, index) => {
                  const targetConIdx = constraints.findIndex(c => c.id === selectedConId);
                  const isZeroChange = index === 3;
                  return (
                    <div
                      key={index}
                      className={`text-center py-1 rounded flex flex-col font-mono relative transition-all duration-150 ${
                        isZeroChange ? "bg-indigo-50 border border-indigo-200" : ""
                      }`}
                    >
                      <span className={`text-[10.5px] font-black ${isZeroChange ? "text-indigo-800" : "text-slate-500"}`}>
                        {col.label}
                      </span>
                      <span className="text-[8.5px] text-slate-400">
                        (C{targetConIdx + 1}={roundTo(heatmapData[index]?.colValue ?? 0, 1)})
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Rows */}
              <div className="space-y-2">
                {constraints.map((rowCon, rowIndex) => (
                  <div key={rowCon.id} className="grid grid-cols-[120px_repeat(7,_1fr)] gap-2 items-center">
                    
                    {/* Row metadata header */}
                    <div className="flex items-center gap-1.5 pr-2 justify-end select-none">
                      <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-black bg-slate-100 border border-slate-200 text-slate-700 min-w-[32px] text-center">
                        C{rowIndex + 1}
                      </span>
                      <span className="text-[9.5px] font-bold text-slate-405 truncate max-w-[80px]" title={`Constraint ${rowIndex + 1}`}>
                        C{rowIndex + 1} 约束
                      </span>
                    </div>

                    {/* Columns Cells */}
                    {heatmapData.map((col, colIndex) => {
                      const price = col.shadowPrices[rowCon.id];
                      const spText = price === null ? "—" : price === 0 ? "0.00" : price.toFixed(2);
                      const isOptimal = col.isOptimal;
                      const isParentPerturbed = rowCon.id === selectedConId;

                      return (
                        <div
                          key={colIndex}
                          onMouseEnter={() => {
                            setHoveredCell({
                              conId: rowCon.id,
                              conDesc: `C${rowIndex + 1} (约束 ${rowIndex + 1})`,
                              colLabel: col.colLabel,
                              colValue: col.colValue,
                              shadowPrice: price,
                              isOptimal: isOptimal,
                              objVal: col.objectiveValue,
                              originalRhs: activeRhsMap[selectedConId] || 0,
                              parentConId: selectedConId,
                            });
                          }}
                          onMouseLeave={() => setHoveredCell(null)}
                          className={`h-10 rounded-lg flex flex-col justify-center items-center cursor-help transition-all duration-150 border text-center font-mono select-none ${getCellColor(
                            price,
                            isOptimal
                          )} ${isParentPerturbed ? "ring-1 ring-inset ring-indigo-500/20" : ""}`}
                        >
                          {isOptimal ? (
                            <>
                              <span className="text-xs leading-none tracking-tight">{spText}</span>
                              {price !== null && price > 0 && (
                                <span className="text-[8px] opacity-75 mt-0.5 leading-none font-bold">
                                  活性
                                </span>
                              )}
                            </>
                          ) : (
                            <div className="flex flex-col items-center justify-center text-slate-400 scale-90">
                              <span className="text-[8.5px] font-bold">无解</span>
                            </div>
                          )}
                        </div>
                      );
                    })}

                  </div>
                ))}
              </div>

            </div>
          </div>

          {/* Legend panel side table */}
          <div className="w-full lg:w-56 shrink-0 flex flex-col justify-between border border-slate-200 bg-slate-50/50 rounded-xl p-3.5 font-mono text-[9.5px] gap-3">
            <div>
              <h5 className="font-bold text-slate-700 uppercase flex items-center gap-1 pb-1.5 border-b border-slate-200 mb-2 select-none text-[10px]">
                图例阶梯
              </h5>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-slate-50 border border-slate-200 flex items-center justify-center font-bold">0.00</div>
                  <span className="text-slate-550 font-sans">不具活性 (s &gt; 0)</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-800 font-bold">0.5</div>
                  <span className="text-slate-550 font-sans">低活性敏度</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-sky-200 border border-sky-305 flex items-center justify-center text-sky-950 font-bold">2.0</div>
                  <span className="text-slate-550 font-sans">中活性敏度</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-sky-300 border border-sky-400 flex items-center justify-center text-sky-900 font-bold">5.0</div>
                  <span className="text-slate-550 font-sans">高活性敏度</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-sky-600 border border-sky-700 flex items-center justify-center text-white font-bold animate-pulse">8.0</div>
                  <span className="text-slate-550 font-sans font-bold">超核心活性瓶颈</span>
                </div>
              </div>
            </div>

            {/* Matrix hover output */}
            <div className="bg-slate-800 text-slate-350 p-2.5 rounded-lg text-[9px] leading-normal pt-2">
              {hoveredCell ? (
                <div>
                  <span className="text-indigo-400 font-bold font-sans">C{constraints.findIndex(c => c.id === hoveredCell.conId) + 1} 细目解剖:</span>
                  <p className="mt-1">
                    当 C{constraints.findIndex(c => c.id === hoveredCell.parentConId) + 1} RHS 被调为 {hoveredCell.colValue} 时：
                  </p>
                  <p className="mt-1 font-bold text-amber-300">
                    该参数下影子价格 λ = {hoveredCell.shadowPrice !== null ? hoveredCell.shadowPrice.toFixed(3) : "—"}
                  </p>
                </div>
              ) : (
                <span className="text-slate-400 block select-none">
                  💡 悬停在热力图单元格上能即时查看特定的双向资源敏感关系。
                </span>
              )}
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}
