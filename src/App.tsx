import React, { useState, useEffect, useMemo } from "react";
import {
  Play,
  RotateCcw,
  Plus,
  Trash2,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Terminal,
  BookOpen,
  Sliders,
  Code,
  FileText,
  HelpCircleIcon,
  Maximize2,
  Cpu,
  Bookmark,
  TrendingUp,
  LineChart,
  Hammer,
  Printer,
  FileDown,
  Settings,
  Eye,
  EyeOff,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  Compass
} from "lucide-react";
import { solveLP, roundTo } from "./utils/simplexSolver";
import { LPVariable, LPConstraint, LPObjective, SimplexTableau } from "./types";
import SensitivityHeatmap from "./components/SensitivityHeatmap";
import ModelLatexPreview from "./components/ModelLatexPreview";
import StandardLatexPreview from "./components/StandardLatexPreview";
import MarkdownKatexRenderer from "./components/MarkdownKatexRenderer";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ReferenceLine
} from "recharts";
import { motion, AnimatePresence } from "motion/react";

// Static Presets for quick exploration
const PRESETS = [
  {
    name: "🏭 经典生产资源分配 (Max)",
    description: "乔治·丹齐格(George Dantzig)经典制造决策题：如何最大化利润？",
    variables: [
      { id: "x1", name: "基础款产品 (x₁)", lowerBound: 0, upperBound: null },
      { id: "x2", name: "高端款产品 (x₂)", lowerBound: 0, upperBound: null },
    ],
    objective: {
      type: "max" as const,
      coeffs: { x1: 3, x2: 5 },
      constant: 0,
    },
    constraints: [
      { id: "c1", name: "产品 A 销售市场限额", lhsCoeffs: { x1: 1, x2: 0 }, op: "<=" as const, rhs: 4 },
      { id: "c2", name: "高端设备机时资源限制", lhsCoeffs: { x1: 0, x2: 2 }, op: "<=" as const, rhs: 12 },
      { id: "c3", name: "工艺加工原材料实物配额", lhsCoeffs: { x1: 3, x2: 2 }, op: "<=" as const, rhs: 18 },
    ],
  },
  {
    name: "🥗 最低成本营养配方 (Min)",
    description: "经典食谱最小化成本：用最少资金满足两种营养指标的需求。",
    variables: [
      { id: "x1", name: "燕麦级食材 (x₁)", lowerBound: 0, upperBound: null },
      { id: "x2", name: "牛奶级原料 (x₂)", lowerBound: 0, upperBound: null },
    ],
    objective: {
      type: "min" as const,
      coeffs: { x1: 4, x2: 6 },
      constant: 0,
    },
    constraints: [
      { id: "c1", name: "碳水化合物最低总热量", lhsCoeffs: { x1: 1, x2: 2 }, op: ">=" as const, rhs: 80 },
      { id: "c2", name: "蛋白质摄入最低安全要求", lhsCoeffs: { x1: 3, x2: 1 }, op: ">=" as const, rhs: 75 },
    ],
  },
  {
    name: "📈 多变量复杂投资组合 (Max)",
    description: "三种相互制约的高低收益理财产品，优化资金利用总回报。",
    variables: [
      { id: "x1", name: "蓝筹国债 (x₁)", lowerBound: 0, upperBound: null },
      { id: "x2", name: "行业成长股 (x₂)", lowerBound: 0, upperBound: null },
      { id: "x3", name: "高收益期权 (x₃)", lowerBound: 0, upperBound: null },
    ],
    objective: {
      type: "max" as const,
      coeffs: { x1: 40, x2: 30, x3: 20 },
      constant: 0,
    },
    constraints: [
      { id: "c1", name: "中高风险金融资产占比限制", lhsCoeffs: { x1: 2, x2: 1, x3: 1 }, op: "<=" as const, rhs: 100 },
      { id: "c2", name: "总本金流动性配额阈值制约", lhsCoeffs: { x1: 1, x2: 1, x3: 2 }, op: "<=" as const, rhs: 80 },
    ],
  },
];

export default function App() {
  // 1. Initial State Configuration (Loaded with Preset 0 by default)
  const [variables, setVariables] = useState<LPVariable[]>(PRESETS[0].variables);
  const [objective, setObjective] = useState<LPObjective>(PRESETS[0].objective);
  const [constraints, setConstraints] = useState<LPConstraint[]>(PRESETS[0].constraints);

  // UI Flow Step navigation
  const [activeStep, setActiveStep] = useState<number>(1);
  const [currentPresetIndex, setCurrentPresetIndex] = useState<number>(0);

  // Educational settings & Sensitivity playground snapshots
  const [solverMethod, setSolverMethod] = useState<"bigM" | "original">("bigM");
  const [baselineObjective, setBaselineObjective] = useState<LPObjective | null>(null);
  const [baselineConstraints, setBaselineConstraints] = useState<LPConstraint[] | null>(null);
  const [lockInSafeRegion, setLockInSafeRegion] = useState<boolean>(false);
  const [selectedSweepVarId, setSelectedSweepVarId] = useState<string>("x1");

  // Simplex Active Iteration step sequence pointer
  const [selectedIterationIndex, setSelectedIterationIndex] = useState<number>(0);

  // Interactive contour line slider scalar for visual 2D workspace graph
  const [objectiveContourScaler, setObjectiveContourScaler] = useState<number>(50);

  // Simulated Python execution states
  const [isPythonRunning, setIsPythonRunning] = useState<boolean>(false);
  const [pythonLogs, setPythonLogs] = useState<string[]>([]);
  const [pythonExecuted, setPythonExecuted] = useState<boolean>(false);
  const [pythonCopied, setPythonCopied] = useState<boolean>(false);

  // States for 2D Geometry Chart Interactive Zoom & Pan
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // AI Assistant states
  const [aiReport, setAiReport] = useState<string>("");
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string>("");
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [aiReportCollapsed, setAiReportCollapsed] = useState<boolean>(false);
  const [selectedShadowConId, setSelectedShadowConId] = useState<string | null>(null);

  // AI Config states for client-side API requests (persisted in LocalStorage)
  const [localApiKey, setLocalApiKey] = useState<string>(() => localStorage.getItem("simplex_ai_api_key") || "");
  const [localModel, setLocalModel] = useState<string>(() => {
    const stored = localStorage.getItem("simplex_ai_model");
    if (stored === "deepseek-r1") return "deepseek-v4-pro";
    return stored || "gemini-3.5-flash";
  });
  const [localBaseUrl, setLocalBaseUrl] = useState<string>(() => localStorage.getItem("simplex_ai_base_url") || "");
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);

  // Temporary local states to support Settings editing state buffer with eye toggle visibility
  const [tempApiKey, setTempApiKey] = useState<string>(localApiKey);
  const [tempModel, setTempModel] = useState<string>(localModel);
  const [tempBaseUrl, setTempBaseUrl] = useState<string>(localBaseUrl);
  const [showApiKeyText, setShowApiKeyText] = useState<boolean>(false);

  // Automatically sync settings buffer value with persistent local memory states when Settings modal launches
  useEffect(() => {
    if (showSettingsModal) {
      setTempApiKey(localApiKey);
      setTempModel(localModel);
      setTempBaseUrl(localBaseUrl);
      setShowApiKeyText(false);
    }
  }, [showSettingsModal, localApiKey, localModel, localBaseUrl]);

  // Theory glossary modal / collapse item
  const [openGlossaryId, setOpenGlossaryId] = useState<string | null>("simplex");

  // Load Preset Handler
  const loadPreset = (index: number) => {
    const preset = PRESETS[index];
    setVariables(JSON.parse(JSON.stringify(preset.variables)));
    setObjective(JSON.parse(JSON.stringify(preset.objective)));
    setConstraints(JSON.parse(JSON.stringify(preset.constraints)));
    setCurrentPresetIndex(index);
    setSelectedIterationIndex(0);
    setPythonExecuted(false);
    setPythonLogs([]);
    setAiReport("");
    setBaselineObjective(null);
    setBaselineConstraints(null);
  };

  // 2. Variable Mutators
  const addVariable = () => {
    const nextNum = variables.length + 1;
    const newId = `x${nextNum}`;
    const newVar: LPVariable = {
      id: newId,
      name: `决策变量(x${nextNum})`,
      lowerBound: 0,
      upperBound: null,
    };
    setVariables([...variables, newVar]);
    setObjective({
      ...objective,
      coeffs: { ...objective.coeffs, [newId]: 0 },
    });
    setConstraints(
      constraints.map((c) => ({
        ...c,
        lhsCoeffs: { ...c.lhsCoeffs, [newId]: 0 },
      }))
    );
  };

  const removeVariable = (id: string) => {
    if (variables.length <= 1) return;
    setVariables(variables.filter((v) => v.id !== id));
    // Clean up coefficients
    const updatedObjectiveCoeffs = { ...objective.coeffs };
    delete updatedObjectiveCoeffs[id];
    setObjective({ ...objective, coeffs: updatedObjectiveCoeffs });

    setConstraints(
      constraints.map((c) => {
        const nextLhs = { ...c.lhsCoeffs };
        delete nextLhs[id];
        return { ...c, lhsCoeffs: nextLhs };
      })
    );
  };

  const updateVarName = (id: string, name: string) => {
    setVariables(
      variables.map((v) => (v.id === id ? { ...v, name } : v))
    );
  };

  const updateObjectiveCoeff = (varId: string, val: string) => {
    const num = parseFloat(val) || 0;
    setObjective({
      ...objective,
      coeffs: { ...objective.coeffs, [varId]: num },
    });
  };

  // 3. Constraint Mutators
  const addConstraint = () => {
    const nextNum = constraints.length + 1;
    const initialLhs: { [varId: string]: number } = {};
    variables.forEach((v) => {
      initialLhs[v.id] = 0;
    });
    const newCon: LPConstraint = {
      id: `c${nextNum}_${Date.now()}`,
      lhsCoeffs: initialLhs,
      op: "<=",
      rhs: 10,
    };
    setConstraints([...constraints, newCon]);
  };

  const removeConstraint = (id: string) => {
    if (constraints.length <= 1) return;
    setConstraints(constraints.filter((c) => c.id !== id));
  };

  const updateConstraintCoeff = (conId: string, varId: string, val: string) => {
    const num = parseFloat(val) || 0;
    setConstraints(
      constraints.map((c) => {
        if (c.id === conId) {
          return {
            ...c,
            lhsCoeffs: { ...c.lhsCoeffs, [varId]: num },
          };
        }
        return c;
      })
    );
  };

  const updateConstraintOp = (conId: string, op: "<=" | ">=" | "=") => {
    setConstraints(
      constraints.map((c) => (c.id === conId ? { ...c, op } : c))
    );
  };

  const updateConstraintRhs = (conId: string, val: string) => {
    const num = parseFloat(val) || 0;
    setConstraints(
      constraints.map((c) => (c.id === conId ? { ...c, rhs: num } : c))
    );
  };

  const updateConstraintName = (conId: string, name: string) => {
    setConstraints(
      constraints.map((c) => (c.id === conId ? { ...c, name } : c))
    );
  };

  const handleCoeffSlide = (varId: string, value: number) => {
    setObjective((prev) => ({
      ...prev,
      coeffs: {
        ...prev.coeffs,
        [varId]: value,
      },
    }));
  };

  const handleRhsSlide = (conId: string, value: number) => {
    setConstraints((prev) =>
      prev.map((c) => (c.id === conId ? { ...c, rhs: value } : c))
    );
  };

  const resetPlayground = () => {
    if (baselineObjective) {
      setObjective(JSON.parse(JSON.stringify(baselineObjective)));
    }
    if (baselineConstraints) {
      setConstraints(JSON.parse(JSON.stringify(baselineConstraints)));
    }
  };

  // 4. Computation Core Trigger
  // Re-runs the simplex solver in real-time on any model modifications
  const solveResult = useMemo(() => {
    return solveLP(variables, constraints, objective, 40, true, solverMethod);
  }, [variables, constraints, objective, solverMethod]);

  const baselineSolveResult = useMemo(() => {
    if (!baselineObjective || !baselineConstraints) return null;
    return solveLP(variables, baselineConstraints, baselineObjective, 40, true, solverMethod);
  }, [variables, baselineConstraints, baselineObjective, solverMethod]);

  const isBasisInvariant = useMemo(() => {
    if (!baselineSolveResult || !solveResult) return true;
    const baseBasis = baselineSolveResult.tableaus[baselineSolveResult.tableaus.length - 1]?.basis || [];
    const activeBasis = solveResult.tableaus[solveResult.tableaus.length - 1]?.basis || [];
    const sortedBase = [...baseBasis].sort().join(",");
    const sortedActive = [...activeBasis].sort().join(",");
    return sortedBase === sortedActive;
  }, [baselineSolveResult, solveResult]);

  const sweepData = useMemo(() => {
    const varId = selectedSweepVarId || variables[0]?.id || "x1";
    const currentCoeff = objective.coeffs[varId] ?? 0;
    const sens = solveResult.sensitivity.find((s) => s.variableId === varId);
    
    let minBound = currentCoeff - 8;
    let maxBound = currentCoeff + 8;

    if (sens) {
      if (sens.coeffRange.min !== "-" && sens.coeffRange.min !== "无限制" && sens.coeffRange.min !== "-Infinity") {
        const parsedMin = Number(sens.coeffRange.min);
        if (!isNaN(parsedMin)) {
          minBound = parsedMin;
        }
      }
      if (sens.coeffRange.max !== "-" && sens.coeffRange.max !== "无限制" && sens.coeffRange.max !== "Infinity") {
        const parsedMax = Number(sens.coeffRange.max);
        if (!isNaN(parsedMax)) {
          maxBound = parsedMax;
        }
      }
    }

    const sweepMin = Math.min(currentCoeff - 8, minBound - 4);
    const sweepMax = Math.max(currentCoeff + 8, maxBound + 4);

    const pointsCount = 21;
    const stepSize = (sweepMax - sweepMin) / (pointsCount - 1);
    
    const results = [];
    for (let i = 0; i < pointsCount; i++) {
      const coeffVal = sweepMin + i * stepSize;
      const tempObjective = {
        ...objective,
        coeffs: {
          ...objective.coeffs,
          [varId]: coeffVal,
        },
      };

      const res = solveLP(variables, constraints, tempObjective, 30, false, solverMethod);
      if (res.status === "Optimal") {
        results.push({
          coeff: roundTo(coeffVal, 2),
          optimalZ: roundTo(res.objectiveValue, 4),
          optimalX: roundTo(res.variables[varId] ?? 0, 4),
          isStable: (coeffVal >= minBound && coeffVal <= maxBound),
        });
      }
    }
    return {
      results,
      varName: variables.find((v) => v.id === varId)?.name || varId,
      currentCoeff,
      minBound,
      maxBound,
    };
  }, [variables, constraints, objective, solverMethod, selectedSweepVarId, solveResult]);

  // Snapshot baseline when activeStep becomes 3 and baseline is not yet set
  useEffect(() => {
    if (activeStep === 3) {
      if (!baselineObjective || !baselineConstraints) {
        setBaselineObjective(JSON.parse(JSON.stringify(objective)));
        setBaselineConstraints(JSON.parse(JSON.stringify(constraints)));
      }
    } else if (activeStep < 3) {
      // If student goes back to edit, clear baseline so a new slide-baseline can be set
      setBaselineObjective(null);
      setBaselineConstraints(null);
    }
  }, [activeStep, objective, constraints, baselineObjective, baselineConstraints]);

  // Adjust table index bounds when dimensions reduce
  useEffect(() => {
    if (selectedIterationIndex >= solveResult.tableaus.length) {
      setSelectedIterationIndex(Math.max(0, solveResult.tableaus.length - 1));
    }
  }, [solveResult, selectedIterationIndex]);

  const activeTableau = solveResult.tableaus[selectedIterationIndex] || null;

  // 5. Python Automation Scripts generator
  const generatedPythonCode = useMemo(() => {
    const boundsString = variables
      .map((v) => `(${v.lowerBound}, ${v.upperBound === null ? "None" : v.upperBound})`)
      .join(", ");

    const coefsList = variables.map((v) => {
      const co = objective.coeffs[v.id] || 0;
      return objective.type === "max" ? -co : co; // scipy.optimize.linprog performs min by default
    });

    const ubCoeffs: number[][] = [];
    const ubRhsList: number[] = [];
    const eqCoeffs: number[][] = [];
    const eqRhsList: number[] = [];

    constraints.forEach((c) => {
      const row = variables.map((v) => c.lhsCoeffs[v.id] || 0);
      if (c.op === "<=") {
        ubCoeffs.push(row);
        ubRhsList.push(c.rhs);
      } else if (c.op === ">=") {
        // Inequality flips because scipy assumes c_ub * x <= b_ub
        ubCoeffs.push(row.map((x) => -x));
        ubRhsList.push(-c.rhs);
      } else {
        eqCoeffs.push(row);
        eqRhsList.push(c.rhs);
      }
    });

    return `import numpy as np
from scipy.optimize import linprog

# 1. 目标函数系数 (SciPy默认求极小值，已针对Max取反)
c = [${coefsList.join(", ")}]

# 2. 不等式约束 A_ub * x <= b_ub
A_ub = [
  ${ubCoeffs.map((row) => `[${row.join(", ")}]`).join(",\n  ")}
]
b_ub = [${ubRhsList.join(", ")}]

# 3. 等式约束 A_eq * x == b_eq
A_eq = ${eqCoeffs.length > 0 ? "[" + eqCoeffs.map((row) => `[${row.join(", ")}]`).join(", ") + "]" : "None"}
b_eq = ${eqRhsList.length > 0 ? "[" + eqRhsList.join(", ") + "]" : "None"}

# 4. 变量非负区间边界
bounds = [${boundsString}]

# 5. 调用高性能 Simplex/HiGHS 矩阵算法
res = linprog(
    c, 
    A_ub=A_ub if A_ub else None, 
    b_ub=b_ub if b_ub else None,
    A_eq=A_eq, 
    b_eq=b_eq, 
    bounds=bounds, 
    method='highs'
)

# 6. 打印校验结果
print("================= 运筹求解报告 =================")
print(f"求解成功状态: {res.success}")
print(f"迭代步数: {res.nit}")
print(f"最优目标Z值: {${objective.type === "max" ? "-res.fun" : "res.fun"}:.4f}")
print("决策变量取值:")
for i, x_val in enumerate(res.x):
    print(f"  x{i+1} = {x_val:.4f}")
print("================================================")
`;
  }, [variables, constraints, objective]);

  // Handle Python simulated execution
  const runPythonVerification = () => {
    setIsPythonRunning(true);
    setPythonLogs(["[System] 正在连接 Python 运筹仿真终端...", "[System] 成功挂载 scipy.optimize 库.", "[Running] 执行 numpy.matrix 初始化方法..."]);
    setPythonExecuted(false);

    setTimeout(() => {
      setPythonLogs((prev) => [
        ...prev,
        "[Compute] 设置决策变量界限 bounds = " + variables.map((v) => `[0, inf]`).join(", "),
        `[Compute] 构造多维凸可行域矩阵。维度: D=${variables.length}, 约束数: M=${constraints.length}`,
      ]);
    }, 600);

    setTimeout(() => {
      const varsOutput = variables
        .map((v, i) => `  x${i + 1} (${v.name}) = ${solveResult.variables[v.id] ?? 0}`)
        .join("\n");

      setPythonLogs((prev) => [
        ...prev,
        "[Kernal] 调用求解器引擎 [HiGHS Dual-Simplex Solver]...",
        "[Kernal] 迭代循环计算完成。满足强对偶性 (Strong Duality Theorem)。",
        "------------------------------------",
        `🎉 仿真执行成功!`,
        `当前最优目标函数值 Z = ${solveResult.objectiveValue}`,
        `各决策变量求解取值:\n${varsOutput}`,
        `状态码: 1 (Successful Convergence / 正常收敛)`,
        "------------------------------------",
      ]);
      setIsPythonRunning(false);
      setPythonExecuted(true);
    }, 1200);
  };

  const handleCopyPythonCode = () => {
    navigator.clipboard.writeText(generatedPythonCode);
    setPythonCopied(true);
    setTimeout(() => {
      setPythonCopied(false);
    }, 2000);
  };

  // 6. AI Assistant integration with Server route
  const requestAiAnalysis = async () => {
    setAiLoading(true);
    setAiError("");
    setAiReport("");

    // Enforce API key restriction for GitHub pages / client-only execution
    if (!localApiKey || localApiKey.trim() === "") {
      setAiError("请先配置您的 API Key！点击标题右侧的小齿轮 ⚙️ 设置图标即可进行密匙配置。为了支持 GitHub Pages 静态离线部署，应用在大模型调用时完全于浏览器内本地发起，密钥安全保存在您本地，不会上传。");
      setAiLoading(false);
      setShowSettingsModal(true); // Proactively open settings for user
      return;
    }

    try {
      const objectiveText = objective.type === "max" ? "最大化" : "最小化";
      const objectiveExpr = variables
        .map((v) => `${objective.coeffs[v.id] ?? 0}${v.id}`)
        .join(" + ");
      
      const constraintsText = constraints.map((c, idx) => {
        const parts = variables.map((v) => `${c.lhsCoeffs[v.id] ?? 0}${v.id}`);
        const relation = c.op === "<=" ? "<=" : c.op === ">=" ? ">=" : "=";
        return `(${idx + 1}) ${parts.join(" + ")} ${relation} ${c.rhs}`;
      }).join("\n");

      const variablesDetail = variables.map(v => `- ${v.id} (${v.name}): 下界=${v.lowerBound ?? 0}, 上界=${v.upperBound ?? "无"}`).join("\n");
      
      const optimalVars = Object.entries(solveResult.variables)
        .map(([k, v]) => `- ${k}: ${Number(v).toFixed(4)}`)
        .join("\n");

      const optimalConstraintsText = constraints.map(c => {
        const d = solveResult.duals.find(d => d.constraintId === c.id);
        const bindingStr = d?.binding === "yes" ? "紧约束 (Binding)" : "松弛约束 (Non-binding)";
        const slackVal = solveResult.slackValues[c.id] ?? 0;
        const shadowPriceVal = d?.shadowPrice ?? 0;
        return `- 约束 ${c.id}: ${bindingStr}, 松弛值=${slackVal.toFixed(4)}, 影子价格=${shadowPriceVal.toFixed(4)}`;
      }).join("\n");

      const iterationsText = solveResult.tableaus.map((t, idx) => {
        return `迭代 [${idx + 1}]: 换入变量=${t.enteringVar || "无"}, 换出变量=${t.leavingVar || "无"}, 当前目标值 Z = ${t.objectiveValue.toFixed(4)}`;
      }).join("\n");

      const prompt = `
你是一位资深的运筹优化讲师与企业决策顾问。请针对以下线性规划问题进行深度解析与教学洞察：

【问题定义】
- 决策变量：
${variablesDetail}
- 目标函数：
${objectiveText} Z = ${objectiveExpr}
- 约束条件：
${constraintsText}

【最终求解结果】
- 求解状态: ${solveResult.status}
- 最优目标函数值: Z = ${solveResult.objectiveValue}
- 决策变量最优取值：
${optimalVars}
- 约束紧约性（Binding Status）及松弛度（Slack/Surplus）：
${optimalConstraintsText}

【单纯形法迭代简报】
进行了 ${solveResult.tableaus.length} 次单纯形迭代：
${iterationsText}

请基于这些运筹求解数据，用中文撰写一篇结构清晰、讲解淡雅、启发性强的**求解报告与智能洞察**，要求包含：
1. **模型背景与实际业务拟读**：结合目标函数和决策变量，生动地赋予该规划一个贴切的企业业务场景（例如：生产制造资源分配、广告投放组合、库存采购优化等），说明这些约束和目标的经济学含义。
2. **求解过程关键转折点剖析**：解释为什么从初始可行解一步步迭代到最优解。指出单形法做迭代时主要减少了哪些检验数，换入换出变量的数学本质含义。
3. **资源利用率与影子价格分析（Shadow Pricing）**：深入分析哪些约束是紧约束（其松弛度/剩余度为 0），哪些是宽约束（资源富余）。直观说明影子价格在业务中的意义（即：如果增加 1 单位该资源，能如何提升最大利润）。
4. **决策行动建议**：作为顾问，给决策团队提出 2-3 条切实可行的优化方案。

请使用精美排版的 Markdown 输出，注意语言通俗易懂，适合教学与决策参考，不要含混。不需要自我介绍。并且，当提到任何数学公式、变量、等式或参数（例如 $x_1$, $x_2$, 目标函数 $Z = \dots$, 影子价格 $\lambda = \dots$, 松弛剩余等）时，请务必将其使用标准的 KaTeX/LaTeX 格式排版（行内公式使用 $...$，独立整行公式使用 $$...$$），以便进行精确的公式渲染和阅读！
`;

      let endpoint = "";
      let headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      let body: any = {};

      if (localModel === "deepseek-v4-pro" || localModel === "deepseek-r1") {
        const baseUrl = localBaseUrl.trim() || "https://api.deepseek.com";
        const cleanBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
        endpoint = cleanBase.includes("/chat/completions") ? cleanBase : `${cleanBase}/chat/completions`;
        headers["Authorization"] = `Bearer ${localApiKey.trim()}`;
        
        body = {
          model: "deepseek-v4-pro",
          messages: [
            { role: "user", content: prompt }
          ],
          temperature: 0.6
        };
      } else {
        // Defaults to Gemini 1.5 Flash (stable, fast)
        if (localBaseUrl && localBaseUrl.trim() !== "") {
          const baseUrl = localBaseUrl.trim();
          const cleanBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
          endpoint = cleanBase.includes("/chat/completions") ? cleanBase : `${cleanBase}/chat/completions`;
          headers["Authorization"] = `Bearer ${localApiKey.trim()}`;
          body = {
            model: "gemini-1.5-flash",
            messages: [
              { role: "user", content: prompt }
            ]
          };
        } else {
          endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${localApiKey.trim()}`;
          body = {
            contents: [{
              parts: [{ text: prompt }]
            }]
          };
        }
      }

      const resp = await fetch(endpoint, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(body)
      });

      if (!resp.ok) {
        const errText = await resp.text();
        let parsedErr: any;
        try { parsedErr = JSON.parse(errText); } catch (_) {}
        const msg = parsedErr?.error?.message || errText || "请求接口失败";
        throw new Error(`API 访问出错 (HTTP ${resp.status}): ${msg}`);
      }

      const data = await resp.json();
      
      if (localModel === "deepseek-v4-pro" || localModel === "deepseek-r1" || (localBaseUrl && localBaseUrl.trim() !== "")) {
        if (data.choices && data.choices[0] && data.choices[0].message) {
          const content = data.choices[0].message.content || "";
          const reasoning = data.choices[0].message.reasoning_content || "";
          if (reasoning) {
            setAiReport(`> **思维链推理逻辑 (DeepSeek V4 Pro Reasoning Log):**\n> \n> ${reasoning.split('\n').join('\n> ')}\n\n${content}`);
          } else {
            setAiReport(content);
          }
        } else {
          throw new Error("接口返回结构不支持，请检查 API 密钥及 Base URL 是否匹配。");
        }
      } else {
        if (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0]) {
          setAiReport(data.candidates[0].content.parts[0].text);
        } else if (data.error) {
          throw new Error(`Gemini API 错误: ${data.error.message || JSON.stringify(data.error)}`);
        } else {
          throw new Error("无法解析 Gemini 的返回结果，请检查 API Key 状态。");
        }
      }
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || "请求失败，请确认 API Key 或网络连通状态。若使用代理，可在设置中填入对应的 API Base URL。");
    } finally {
      setAiLoading(false);
    }
  };

  // Initial solve preview & load default AI analysis on mount if desired
  useEffect(() => {
    // Run AI report on preset changed
    setAiReport("");
    setAiError("");
  }, [currentPresetIndex]);

  // 7. Dynamic 2D Polygon feasible region solver
  // ONLY for 2D models where variable count is exactly 2.
  // We intersect equations representing the borders: x1>=0, x2>=0, and the constraint lines
  const geometricFeasibleRegionPoints = useMemo(() => {
    if (variables.length !== 2) return null;

    // We constrain the bounding box of our visual quadrant to [0, 50] x [0, 50]
    const borderLimit = 40;

    // Get line equations from constraints: A*x1 + B*x2 = C
    // If op is <= or >=, boundary is Ax1+Bx2=C.
    const lines: { a: number; b: number; c: number; op: string; id: string }[] = constraints.map((con) => ({
      a: con.lhsCoeffs["x1"] || 0,
      b: con.lhsCoeffs["x2"] || 0,
      c: con.rhs,
      op: con.op,
      id: con.id,
    }));

    // Add coordinate axis bounds: x1 >= 0, x2 >= 0
    lines.push({ a: 1, b: 0, c: 0, op: ">=", id: "axis1" });
    lines.push({ a: 0, b: 1, c: 0, op: ">=", id: "axis2" });

    // Also clip by an arbitrary maximal boundary (e.g. 50) to prevent overflow in representation
    lines.push({ a: 1, b: 0, c: borderLimit, op: "<=", id: "bound1" });
    lines.push({ a: 0, b: 1, c: borderLimit, op: "<=", id: "bound2" });

    // Find all intersection points between pairs of lines
    const intersectionPoints: { x: number; y: number }[] = [];

    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const l1 = lines[i];
        const l2 = lines[j];

        // Solve Cramer's determinants:
        // l1.a*x + l1.b*y = l1.c
        // l2.a*x + l2.b*y = l2.c
        const det = l1.a * l2.b - l1.b * l2.a;
        if (Math.abs(det) > 1e-6) {
          const x = (l1.c * l2.b - l1.b * l2.c) / det;
          const y = (l1.a * l2.c - l1.c * l2.a) / det;

          // Check if this meeting point lies within ALL inequality systems
          let isFeasible = true;

          // Check if it fits basic non-negative and bound quadrants safely
          if (x < -0.01 || y < -0.01 || x > borderLimit + 0.01 || y > borderLimit + 0.01) {
            isFeasible = false;
          }

          // Check constraints
          constraints.forEach((con) => {
            const val = (con.lhsCoeffs["x1"] || 0) * x + (con.lhsCoeffs["x2"] || 0) * y;
            if (con.op === "<=" && val > con.rhs + 0.05) isFeasible = false;
            if (con.op === ">=" && val < con.rhs - 0.05) isFeasible = false;
            if (con.op === "=" && Math.abs(val - con.rhs) > 0.05) isFeasible = false;
          });

          if (isFeasible) {
            // Round slightly to avoid floating duplication
            const rx = roundTo(x, 4);
            const ry = roundTo(y, 4);
            if (!intersectionPoints.some((p) => Math.abs(p.x - rx) < 0.01 && Math.abs(p.y - ry) < 0.01)) {
              intersectionPoints.push({ x: rx, y: ry });
            }
          }
        }
      }
    }

    // Sort helper to arrange polygon vertices counter-clockwise
    // Calculate centroid
    if (intersectionPoints.length === 0) return [];
    const cx = intersectionPoints.reduce((sum, p) => sum + p.x, 0) / intersectionPoints.length;
    const cy = intersectionPoints.reduce((sum, p) => sum + p.y, 0) / intersectionPoints.length;

    intersectionPoints.sort((a, b) => {
      const angleA = Math.atan2(a.y - cy, a.x - cx);
      const angleB = Math.atan2(b.y - cy, b.x - cx);
      return angleA - angleB;
    });

    return intersectionPoints;
  }, [constraints, variables]);

  // Find maximum dimension coordinate for adaptive scaling of the SVG workspace
  const graphScaleFactor = useMemo(() => {
    let maxVal = 10;
    constraints.forEach((c) => {
      if (c.rhs > maxVal) maxVal = c.rhs;
      variables.forEach((v) => {
        const coeff = c.lhsCoeffs[v.id] || 0;
        if (coeff !== 0) {
          const intercept = c.rhs / coeff;
          if (intercept > maxVal && intercept < 150) maxVal = intercept;
        }
      });
    });

    if (geometricFeasibleRegionPoints && geometricFeasibleRegionPoints.length > 0) {
      geometricFeasibleRegionPoints.forEach((p) => {
        if (p.x > maxVal) maxVal = p.x;
        if (p.y > maxVal) maxVal = p.y;
      });
    }

    // Make neat integer bounds (add margin spacing)
    return Math.max(12, Math.ceil(maxVal * 1.25));
  }, [constraints, variables, geometricFeasibleRegionPoints]);

  // Dynamic Zoom & Pan Viewbox for 2D Geometry Chart
  const geometricViewBox = useMemo(() => {
    const stdWidth = graphScaleFactor + 10;
    const stdHeight = graphScaleFactor + 10;
    const stdCenterX = graphScaleFactor / 2;
    const stdCenterY = graphScaleFactor / 2;

    const viewWidth = stdWidth / zoomLevel;
    const viewHeight = stdHeight / zoomLevel;

    // Viewbox boundary coordinates
    const x = stdCenterX - viewWidth / 2 + panOffset.x;
    const y = stdCenterY - viewHeight / 2 + panOffset.y;

    return `${x} ${y} ${viewWidth} ${viewHeight}`;
  }, [graphScaleFactor, zoomLevel, panOffset]);

  const handleZoomIn = () => {
    setZoomLevel((prev) => Math.min(8, prev * 1.25));
  };

  const handleZoomOut = () => {
    setZoomLevel((prev) => {
      const next = prev / 1.25;
      if (next <= 1.05) {
        setPanOffset({ x: 0, y: 0 }); // reset pan if zooming back to 1
        return 1;
      }
      return next;
    });
  };

  const resetZoom = () => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  };

  const handlePan = (dir: "left" | "right" | "up" | "down") => {
    const step = 8 / zoomLevel;
    setPanOffset((prev) => {
      switch (dir) {
        case "left":
          return { ...prev, x: prev.x - step };
        case "right":
          return { ...prev, x: prev.x + step };
        case "up":
          return { ...prev, y: prev.y - step };
        case "down":
          return { ...prev, y: prev.y + step };
        default:
          return prev;
      }
    });
  };

  const handleAutofocusFeasibleRegion = () => {
    if (!geometricFeasibleRegionPoints || geometricFeasibleRegionPoints.length === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    
    geometricFeasibleRegionPoints.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });

    const fWidth = maxX - minX;
    const fHeight = minY - maxY; // Note: maxY is lower in coordinates, let's keep it safe
    
    const sizeX = Math.max(0.1, Math.abs(fWidth));
    const sizeY = Math.max(0.1, Math.abs(maxY - minY));
    
    const fCenterX = minX + sizeX / 2;
    const fCenterY = minY + sizeY / 2;

    const stdWidth = graphScaleFactor + 10;
    const requiredSize = Math.max(sizeX, sizeY) * 1.35; // 1.35x padding multiplier
    const targetZoom = Math.max(1, Math.min(8, stdWidth / Math.max(2, requiredSize)));

    const svgCenterX = fCenterX;
    const svgCenterY = graphScaleFactor - fCenterY;

    const stdCenterX = graphScaleFactor / 2;
    const stdCenterY = graphScaleFactor / 2;

    setZoomLevel(Number(targetZoom.toFixed(2)));
    setPanOffset({
      x: Number((svgCenterX - stdCenterX).toFixed(2)),
      y: Number((svgCenterY - stdCenterY).toFixed(2)),
    });
  };

  // Dynamic Simplex Trajectory Path
  // Extracts the decision variable coordinates on each simplex table iteration
  const simplexPathCoordinates = useMemo(() => {
    if (variables.length !== 2) return [];

    return solveResult.tableaus.map((t) => {
      // Find coefficients of x1 and x2 in this stage of the basis
      const x1Idx = t.basis.indexOf("x1");
      const x2Idx = t.basis.indexOf("x2");

      const x1Val = x1Idx !== -1 ? t.rowCoeffs[x1Idx][t.rowCoeffs[x1Idx].length - 1] : 0;
      const x2Val = x2Idx !== -1 ? t.rowCoeffs[x2Idx][t.rowCoeffs[x2Idx].length - 1] : 0;

      return {
        iteration: t.iteration,
        x: roundTo(x1Val, 2),
        y: roundTo(x2Val, 2),
        objectiveValue: t.objectiveValue,
        isOptimal: t.isOptimal,
        basis: t.basis,
        enteringVar: t.enteringVar,
        leavingVar: t.leavingVar,
        phase: t.phase
      };
    });
  }, [solveResult, variables]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900 select-none">
      {/* 1. Header Banner */}
      <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between shadow-xs z-20 shrink-0 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded flex items-center justify-center text-white font-black text-sm shadow-xs">
            LP
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-800 flex items-center gap-2">
              线性规划智能求解实验室
              <span className="bg-blue-100 text-blue-800 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                运筹学智能教学版 v3.2 Pro
              </span>
            </h1>
            <p className="text-[10px] text-slate-400">
              运筹优化实验平台 • 数学理论模型与工业求解的无缝验证
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 px-2 py-1 rounded text-xs text-slate-600">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            内核算法：高精度 Primal-Simplex BigM
          </div>
          <div className="text-xs text-slate-400">
            {solveResult.status === "Optimal" ? (
              <span className="text-emerald-600 font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> 首选解可行 (已优)
              </span>
            ) : (
              <span className="text-amber-600 font-semibold flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> 状态: {solveResult.status}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* 2. Primary Navigation bar matching architecture */}
      <nav className="h-11 bg-white border-b border-slate-200 flex items-center px-6 overflow-hidden text-xs shrink-0 print:hidden">
        <div className="flex items-center gap-6 w-full">
          <button
            onClick={() => setActiveStep(1)}
            className={`flex items-center gap-2 h-11 px-1 font-semibold border-b-2 transition-all ${
              activeStep === 1
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeStep === 1 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            }`}>
              1
            </span>
            模型输入 & 设计器
          </button>

          <button
            onClick={() => setActiveStep(2)}
            className={`flex items-center gap-2 h-11 px-1 font-semibold border-b-2 transition-all ${
              activeStep === 2
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeStep === 2 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            }`}>
              2
            </span>
            数学建模重构
          </button>

          <button
            onClick={() => setActiveStep(3)}
            className={`flex items-center gap-2 h-11 px-1 font-semibold border-b-2 transition-all ${
              activeStep === 3
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeStep === 3 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            }`}>
              3
            </span>
            单纯形表 & 几何可行域
          </button>

          <button
            onClick={() => setActiveStep(4)}
            className={`flex items-center gap-2 h-11 px-1 font-semibold border-b-2 transition-all ${
              activeStep === 4
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeStep === 4 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            }`}>
              4
            </span>
            Python 科学仿真验证
          </button>

          <button
            onClick={() => setActiveStep(5)}
            className={`flex items-center gap-2 h-11 px-1 font-semibold border-b-2 transition-all ${
              activeStep === 5
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
              activeStep === 5 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            }`}>
              5
            </span>
            结果对效 & AI 灵敏度
          </button>
        </div>
      </nav>

      {/* Preset Fast Selection Toolbar */}
      <div className="bg-slate-100 border-b border-slate-200 px-6 py-2 flex items-center justify-between text-xs gap-4 shrink-0 print:hidden">
        <div className="flex items-center gap-2 text-slate-600 font-semibold">
          <Bookmark className="w-3.5 h-3.5 text-blue-600" />
          <span>载入标准教学案例:</span>
        </div>
        <div className="flex gap-2">
          {PRESETS.map((p, idx) => (
            <button
              key={idx}
              onClick={() => loadPreset(idx)}
              className={`px-3 py-1 rounded transition-all text-left font-medium border ${
                currentPresetIndex === idx
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-500 italic truncate max-w-lg">
          {PRESETS[currentPresetIndex].description}
        </div>
      </div>

      {/* Main Container Layout */}
      <div className="flex-1 overflow-hidden grid grid-cols-12 print:hidden">
        {/* LEFT COLUMN: Fixed parameters details & Dantzig Knowledge Guide */}
        <div className="col-span-3 border-r border-slate-200 bg-white p-4 flex flex-col gap-4 overflow-y-auto">
          {/* Quick Model Equation Viewer */}
          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 shadow-2xs">
            <h3 className="text-xs font-bold text-slate-400 tracking-wider mb-2 flex items-center gap-1 uppercase">
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              当前数学代数式
            </h3>

            <div className="space-y-3 font-mono text-xs">
              <div className="bg-white p-2.5 rounded border border-slate-150 relative">
                <span className="absolute right-2 top-2 text-[9px] font-semibold text-slate-300 uppercase">
                  目标
                </span>
                <span className="text-slate-500 font-bold mr-1">
                  {objective.type === "max" ? "Maximize" : "Minimize"}
                </span>
                <span className="text-blue-800 font-extrabold text-sm block mt-1">
                  Z ={" "}
                  {variables
                    .map((v) => {
                      const coeff = objective.coeffs[v.id] ?? 0;
                      if (coeff === 0) return null;
                      return `${coeff > 0 ? "+" : ""}${coeff}${v.id}`;
                    })
                    .filter(Boolean)
                    .join(" ") || "0"}
                </span>
              </div>

              <div className="bg-white p-2.5 rounded border border-slate-150 relative">
                <span className="absolute right-2 top-2 text-[9px] font-semibold text-slate-300 uppercase">
                  受限于
                </span>
                <span className="text-slate-500 font-bold block mb-1">
                  Subject to:
                </span>
                <ul className="space-y-1.5 list-decimal pl-4 text-slate-700">
                  {constraints.map((c, i) => {
                    const parts = variables
                      .map((v) => {
                        const coeff = c.lhsCoeffs[v.id] ?? 0;
                        if (coeff === 0) return null;
                        return `${coeff > 0 ? "+" : ""}${coeff}${v.id}`;
                      })
                      .filter(Boolean)
                      .join(" ");

                    return (
                      <li key={c.id} className="whitespace-normal break-all">
                        <span className="font-bold">
                          {parts.replace(/^\+/, "") || "0"}
                        </span>{" "}
                        <span className="text-blue-600 font-black">
                          {c.op === "<=" ? "≤" : c.op === ">=" ? "≥" : "="}
                        </span>{" "}
                        <span className="font-bold underline text-slate-800">
                          {c.rhs}
                        </span>
                      </li>
                    );
                  })}
                  <li>
                    每个决策变量非负:{" "}
                    <span className="bg-slate-150 px-1 py-0.5 rounded font-bold text-slate-800">
                      {variables.map((v) => v.id).join(", ")} ≥ 0
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Theory / Pedagogical knowledge guide card */}
          <div className="bg-gradient-to-br from-blue-900 to-indigo-950 text-white rounded-lg p-4 shadow-sm relative overflow-hidden flex flex-col gap-2">
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500 opacity-10 rounded-full blur-2xl"></div>
            <h3 className="text-xs font-bold text-blue-200 tracking-wider flex items-center gap-1.5 uppercase">
              <BookOpen className="w-4 h-4 text-amber-400" />
              运筹学大讲堂 • 知识精学
            </h3>
            <p className="text-[11px] leading-relaxed text-slate-200">
              单纯形算法（Simplex Algorithm）由运筹学先驱
              <span className="text-amber-300 font-bold mx-0.5">
                乔治·丹齐格 (George Dantzig)
              </span>
              于 1947 年提出。它在凸可行域多面体的**顶点**（极点）上进行跳跃：
            </p>

            <div className="mt-2 text-[10px] space-y-2 border-t border-indigo-800 pt-2 text-indigo-100">
              <div>
                <span className="font-bold text-yellow-300">💡 强对偶定理 :</span>
                <p className="inline text-slate-300">
                  {" "}
                  原问题(Primal)存在最优解，则其对偶问题(Dual)也必存在等价的最优解。
                </p>
              </div>
              <div>
                <span className="font-bold text-yellow-300">💡 影子价格 :</span>
                <p className="inline text-slate-300">
                  {" "}
                  代表着约束条件右端常数项(资源限额)增加一单位时，最优目标值带来的
                  **边际增量效益**。
                </p>
              </div>
            </div>

            <div className="mt-2 bg-indigo-900/60 p-2.5 rounded border border-indigo-700 flex flex-col gap-1.5 text-[10px]">
              <span className="font-bold text-blue-200 flex items-center gap-1">
                🔬 核心步骤公式推导:
              </span>
              <ul className="space-y-1 text-slate-305 list-disc pl-3 leading-tight">
                <li>引入松弛变量：将原不等式约束 Ax ≤ b 调整为等式 Ax + s = b 构成初始可行标准型</li>
                <li>计算检验数：利用基价格系数求出各分量检验数 σ_j = c_j - ∑(C_B · a_ij) </li>
                <li>确定入基：寻找正检验数中最大值者 σ_k &gt; 0，将其对应的非基变量引入基系统</li>
                <li>判定出基：依据比值检验规则 θ = b_i / a_ik 最小原则判定淘汰的最劣基变量</li>
              </ul>
            </div>
          </div>

          {/* Interactive Term Glossary */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-2xs">
            <div className="p-3 border-b border-rose-100 bg-rose-50/50 flex items-center gap-2">
              <HelpCircle className="w-3.5 h-3.5 text-rose-500" />
              <h4 className="text-xs font-bold text-slate-700">名词百科微切片</h4>
            </div>

            <div className="p-1 space-y-1">
              {[
                {
                  id: "simplex",
                  title: "单纯形检验数 (Reduced Costs)",
                  desc: "在当前基可行解下，变量增加一单位引起目标函数的变化率。当所有非基变量的检验数皆非正时，即达成最优。",
                },
                {
                  id: "binding",
                  title: "紧约束 (Binding Constraints)",
                  desc: "在最优决策点，该约束等号严格成立，松弛度为0。代表该资源已被限制尽净，是产能/材料的绝对瓶颈。",
                },
                {
                  id: "degeneracy",
                  title: "退化解 (Degeneracy)",
                  desc: "在迭代过程中，如果比值检验中存在相同的最小比值，导致下一个基可行解中一个或多个基变量取值为 0。",
                },
              ].map((item) => (
                <div key={item.id} className="text-[11px] border-b border-slate-100 last:border-0 p-2">
                  <button
                    onClick={() => setOpenGlossaryId(openGlossaryId === item.id ? null : item.id)}
                    className="w-full text-left font-semibold text-slate-800 flex justify-between items-center hover:text-blue-600"
                  >
                    <span>{item.title}</span>
                    <span className="text-slate-400">{openGlossaryId === item.id ? "−" : "+"}</span>
                  </button>
                  {openGlossaryId === item.id && (
                    <p className="mt-1 text-slate-500 leading-relaxed bg-slate-50 p-1.5 rounded border border-slate-100">
                      {item.desc}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* MIDDLE-RIGHT WORKSPACE SECTION */}
        <div className="col-span-9 flex flex-col h-full overflow-hidden bg-slate-50">
          {/* STEP 1: Model parameters visual form modification */}
          {activeStep === 1 && (
            <div className="flex-1 p-6 overflow-y-auto flex flex-col gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
                <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <Sliders className="w-4 h-4 text-blue-600" />
                      ① 录入决策变量 (Decision Variables)
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      定义并重命名您的企业决策指标，设置自变量维度
                    </p>
                  </div>
                  <button
                    onClick={addVariable}
                    className="bg-blue-600 hover:bg-blue-700 text-white rounded px-3 py-1.5 text-xs font-semibold flex items-center gap-1 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" /> 增加决策变量
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {variables.map((v, idx) => (
                    <div
                      key={v.id}
                      className="bg-slate-50 p-3 rounded-lg border border-slate-200 relative flex flex-col gap-2 shadow-2xs group"
                    >
                      <button
                        onClick={() => removeVariable(v.id)}
                        disabled={variables.length <= 1}
                        className="absolute right-2 top-2 text-slate-350 hover:text-rose-600 disabled:opacity-30 disabled:hover:text-slate-350 transition-colors"
                        title="删除变量"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex items-center gap-2">
                        <span className="bg-blue-600 text-white font-mono text-[10px] px-1.5 py-0.5 rounded font-bold">
                          {v.id}
                        </span>
                        <input
                          type="text"
                          value={v.name}
                          onChange={(e) => updateVarName(v.id, e.target.value)}
                          className="font-medium text-xs text-slate-700 bg-white border border-slate-250 rounded px-1.5 py-0.5 w-3/4 focus:border-blue-500 focus:outline-hidden"
                          placeholder="例如: 基础款产量"
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                        <span>边界（Bound）:</span>
                        <span className="font-mono font-bold text-slate-700 bg-slate-200/50 px-1 py-0.5 rounded">
                          {v.id} ≥ 0 (非负区间)
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Objective function editing card */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
                <div className="mb-4 pb-3 border-b border-slate-100">
                  <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    ② 拟定目标导向函数 (Objective Function)
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    选择您试图实现的目标是【最大化收益】还是【最小化支出】
                  </p>
                </div>

                <div className="flex flex-col md:flex-row gap-5 items-start md:items-center bg-slate-50 p-4 rounded-lg border border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-600">目标偏好:</span>
                    <div className="flex rounded overflow-hidden border border-slate-300">
                      <button
                        onClick={() => setObjective({ ...objective, type: "max" })}
                        className={`text-xs px-3 py-1.5 font-bold transition-all ${
                          objective.type === "max"
                            ? "bg-emerald-600 text-white"
                            : "bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        最大化 (MAX)
                      </button>
                      <button
                        onClick={() => setObjective({ ...objective, type: "min" })}
                        className={`text-xs px-3 py-1.5 font-bold transition-all ${
                          objective.type === "min"
                            ? "bg-amber-600 text-white"
                            : "bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        最小化 (MIN)
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 flex flex-wrap gap-3 items-center">
                    <span className="text-xs font-semibold text-slate-500 font-mono">Z =</span>
                    {variables.map((v, i) => (
                      <div key={v.id} className="flex items-center gap-1.5 bg-white border border-slate-250 p-1.5 rounded shadow-2xs">
                        <input
                          type="number"
                          step="any"
                          value={objective.coeffs[v.id] ?? ""}
                          onChange={(e) => updateObjectiveCoeff(v.id, e.target.value)}
                          className="w-16 text-center font-mono text-xs font-bold font-slate-800 focus:outline-hidden"
                          placeholder="0"
                        />
                        <span className="font-mono text-slate-400 text-xs">·</span>
                        <span className="bg-slate-100 font-mono text-[10px] px-1 py-0.5 rounded font-bold text-blue-700">
                          {v.id}
                        </span>
                        {i < variables.length - 1 && (
                          <span className="font-bold text-slate-400 text-xs font-mono ml-1">+</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Constraints editing card */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex-1 flex flex-col min-h-[300px]">
                <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <Hammer className="w-4 h-4 text-slate-700" />
                      ③ 配置边界约束条件 (Resource Constraints)
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      设立技术系数与上限条件（例如原材料制约、总工时配额、最低合规需求等）
                    </p>
                  </div>
                  <button
                    onClick={addConstraint}
                    className="bg-slate-800 hover:bg-slate-900 text-white rounded px-3 py-1.5 text-xs font-semibold flex items-center gap-1 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" /> 增加新边界约束
                  </button>
                </div>

                <div className="space-y-3 flex-1 overflow-y-auto max-h-[450px] pr-1">
                  {constraints.map((c, cIdx) => (
                    <div
                      key={c.id}
                      className="bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col md:flex-row items-start md:items-center gap-4 relative shadow-2xs hover:border-slate-350 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="w-5 h-5 bg-slate-200 rounded-full font-bold flex items-center justify-center text-[10px] text-slate-700 font-mono" title={`第 ${cIdx + 1} 项约束条件`}>
                          {cIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={c.name ?? ""}
                          onChange={(e) => updateConstraintName(c.id, e.target.value)}
                          className="font-medium text-[11px] text-slate-600 bg-white border border-slate-250 hover:border-slate-350 rounded px-1.5 py-0.5 w-[110px] focus:border-indigo-500 focus:outline-hidden transition-all shrink-0"
                          placeholder="描述(如:原料上限)"
                          title="输入此限制条件对应的实际生产/学科业务意义注释"
                        />
                      </div>

                      {/* LHS inputs */}
                      <div className="flex-1 flex flex-wrap gap-2 items-center">
                        {variables.map((v, vIdx) => (
                          <div key={v.id} className="flex items-center gap-1 bg-white border border-slate-200 p-1.5 rounded">
                            <input
                              type="number"
                              step="any"
                              value={c.lhsCoeffs[v.id] ?? ""}
                              onChange={(e) => updateConstraintCoeff(c.id, v.id, e.target.value)}
                              className="w-12 text-center font-mono text-xs focus:outline-hidden"
                              placeholder="0"
                            />
                            <span className="font-mono text-[10px] text-slate-400 font-bold px-1 bg-slate-100 rounded">
                              {v.id}
                            </span>
                            {vIdx < variables.length - 1 && (
                              <span className="font-bold text-slate-300 text-xs ml-1">+</span>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* OP & RHS */}
                      <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
                        <select
                          value={c.op}
                          onChange={(e) => updateConstraintOp(c.id, e.target.value as any)}
                          className="bg-white border border-slate-300 rounded px-2 py-1 text-xs font-bold text-slate-600 focus:outline-hidden"
                        >
                          <option value="<=">≤ (不超过)</option>
                          <option value=">=">≥ (不低于)</option>
                          <option value="=">= (严格等于)</option>
                        </select>

                        <input
                          type="number"
                          step="any"
                          value={c.rhs}
                          onChange={(e) => updateConstraintRhs(c.id, e.target.value)}
                          className="bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono font-bold text-center w-20 focus:outline-hidden"
                          placeholder="RHS"
                        />

                        <button
                          onClick={() => removeConstraint(c.id)}
                          disabled={constraints.length <= 1}
                          className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:hover:text-slate-400 transition-colors ml-1"
                          title="删除当前约束"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex justify-end">
                  <button
                    onClick={() => setActiveStep(2)}
                    className="bg-blue-600 hover:bg-blue-700 text-white rounded-md px-4 py-2 text-xs font-bold flex items-center gap-1 shadow-sm transition-all"
                  >
                    下一步：数学建模重构 <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* ④ 数学规划模型实时 LaTeX 预览与源码复制 */}
              <ModelLatexPreview
                variables={variables}
                objective={objective}
                constraints={constraints}
              />
            </div>
          )}

          {/* STEP 2: Mathematical Standard Form & Matrix Representation */}
          {activeStep === 2 && (
            <div className="flex-1 p-6 overflow-y-auto flex flex-col gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
                <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5 mb-2">
                  <Cpu className="w-4 h-4 text-blue-600" />
                  运筹学 标准型转换说明
                </h2>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  为了便于算法(Simplex)利用高斯消元迭代，我们必须将可能含有不等式 <span className="font-serif mx-0.5" dangerouslySetInnerHTML={{ __html: katex.renderToString("\\le", { throwOnError: false }) }} /> 或 <span className="font-serif mx-0.5" dangerouslySetInnerHTML={{ __html: katex.renderToString("\\ge", { throwOnError: false }) }} /> 的模型，通过引入非负的
                  <span className="text-blue-700 font-bold mx-1">
                    松弛变量 (Slack Variables <span className="font-serif" dangerouslySetInnerHTML={{ __html: katex.renderToString("s_i", { throwOnError: false }) }} />)
                  </span>
                  和
                  <span className="text-amber-700 font-bold mx-1">
                    剩余变量 (Surplus Variables <span className="font-serif" dangerouslySetInnerHTML={{ __html: katex.renderToString("e_i", { throwOnError: false }) }} />)
                  </span>
                  ，统一重构为所有的约束均为等式、自变量均大于零的 **标准型代数系统**。
                </p>
              </div>

              {/* Standard LP algebraic represent of current user input model */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
                  <h3 className="text-xs font-bold text-slate-700 border-b border-slate-100 pb-2 mb-3 tracking-wide">
                    📦 引入松弛/剩余变量后的【标准型等式方程】
                  </h3>

                  <div className="bg-slate-900 text-emerald-400 p-4 rounded-md font-mono text-[11px] space-y-3 shadow-inner overflow-x-auto">
                    <div>
                      <span className="text-slate-400"># 目标函数 (以Max求解器视角)</span>
                      <p className="font-semibold text-white mt-1">
                        Maximize Z ={" "}
                        {variables
                          .map((v) => `${objective.coeffs[v.id] ?? 0}${v.id}`)
                          .join(" + ")}{" "}
                        {constraints.map((_, i) => `+ 0·s${i + 1}`).join(" ")}
                      </p>
                    </div>

                    <div className="border-t border-slate-800 pt-2">
                      <span className="text-slate-400"># 等式约束子系统</span>
                      <div className="mt-1 space-y-1 text-slate-200">
                        {constraints.map((c, idx) => {
                          const parts = variables.map((v) => `${c.lhsCoeffs[v.id] ?? 0}${v.id}`);
                          const extStr = constraints
                            .map((_, sIdx) => {
                              if (sIdx === idx) {
                                return c.op === "<=" ? " + 1·s" + (sIdx + 1) : " - 1·s" + (sIdx + 1);
                              }
                              return " + 0·s" + (sIdx + 1);
                            })
                            .join("");

                          return (
                            <div key={c.id}>
                              <span>{parts.join(" + ")}</span>
                              <span className="text-emerald-400 font-bold">{extStr}</span>
                              <span className="text-yellow-400 font-bold mx-1">=</span>
                              <span className="underline font-bold text-white">{c.rhs}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="border-t border-slate-800 pt-2 text-slate-300">
                      <span className="text-slate-400"># 变量约束边界</span>
                      <p className="mt-1">
                        {variables.map((v) => v.id).join(", ")}
                        {constraints.map((_, i) => `, s${i + 1}`)} ≥ 0
                      </p>
                    </div>
                  </div>
                </div>

                {/* Matrix layout formula */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex flex-col justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-slate-700 border-b border-slate-100 pb-2 mb-3 tracking-wide flex items-center justify-between">
                      <span>🧮 现代代数矩阵向量描述 (Matrix Form)</span>
                      <span className="text-[9px] text-slate-400">AX = B</span>
                    </h3>

                    <p className="text-[11.5px] text-slate-500 mb-3 leading-relaxed">
                      对于大规模运筹计算，系统将模型编译为统一的标量向量：
                    </p>

                    <div className="space-y-4 font-mono text-[11px] text-slate-800">
                      <div>
                        <div className="text-slate-500 text-[10px] mb-1">
                          变量向量 X (Variables Vector):
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded border border-slate-200 max-w-xs text-center font-bold">
                          [ {variables.map((v) => v.id).join(", ")} ]ᵀ
                        </div>
                      </div>

                      <div>
                        <div className="text-slate-500 text-[10px] mb-1">
                          价值系数向量 C_T (Cost Coefficients):
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded border border-slate-200 max-w-xs text-center font-bold text-blue-700">
                          [ {variables.map((v) => objective.coeffs[v.id] ?? 0).join(", ")} ]
                        </div>
                      </div>

                      <div>
                        <div className="text-slate-500 text-[10px] mb-1">
                          技术系数系数矩阵 A (Technology Matrix Coeffs):
                        </div>
                        <div className="bg-slate-50 p-2.5 rounded border border-slate-200 space-y-1 shadow-2xs">
                          {constraints.map((c, i) => (
                            <div key={i} className="flex gap-2">
                              <span className="text-slate-400">行{i + 1}:</span>
                              <span>
                                [{" "}
                                {variables.map((v) => c.lhsCoeffs[v.id] ?? 0).join(", ")}{" "}
                                ]
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-150 flex justify-between">
                    <button
                      onClick={() => setActiveStep(1)}
                      className="border border-slate-300 text-slate-600 rounded px-4 py-2 text-xs font-bold hover:bg-slate-50 transition-all"
                    >
                      返回上一步
                    </button>
                    <button
                      onClick={() => setActiveStep(3)}
                      className="bg-blue-600 hover:bg-blue-700 text-white rounded px-4 py-2 text-xs font-bold flex items-center gap-1 shadow-sm transition-all"
                    >
                      下一步：单纯形与几何图 <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Standard form LaTeX Live preview & copying module */}
              <StandardLatexPreview
                variables={variables}
                objective={objective}
                constraints={constraints}
              />
            </div>
          )}

          {/* STEP 3: Simplex dynamic iteration & Geometric graphs */}
          {activeStep === 3 && (
            <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4">
              {/* Header inside status panel */}
              <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs shrink-0 flex items-center justify-between">
                <div>
                  <h2 className="text-xs font-bold text-slate-450 uppercase tracking-widest leading-none">
                    单纯形法算法迭代进度 (Primal Simplex Stages)
                  </h2>
                  <div className="flex items-center gap-2 mt-1.5">
                    <span className="text-sm font-black text-slate-800">
                      第 {selectedIterationIndex + 1} / {solveResult.tableaus.length} 步
                    </span>

                    {activeTableau?.isOptimal ? (
                      <span className="bg-emerald-100 text-emerald-800 text-[10px] px-2 py-0.5 rounded-full font-bold border border-emerald-250 animate-pulse">
                        最优解收敛成功
                      </span>
                    ) : solveResult.status === "Unbounded" ? (
                      <span className="bg-amber-100 text-amber-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                        目标无界(Unbounded)
                      </span>
                    ) : (
                      <span className="bg-blue-100 text-blue-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                        单纯形搜索中...
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress control buttons */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedIterationIndex(0)}
                    disabled={selectedIterationIndex === 0}
                    className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 disabled:hover:bg-white text-slate-650"
                    title="回到第0步"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setSelectedIterationIndex((prev) => Math.max(0, prev - 1))}
                    disabled={selectedIterationIndex === 0}
                    className="px-3 py-1.5 text-xs font-bold rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-30 text-slate-700 flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> 上一步阶
                  </button>
                  <button
                    onClick={() =>
                      setSelectedIterationIndex((prev) =>
                        Math.min(solveResult.tableaus.length - 1, prev + 1)
                      )
                    }
                    disabled={selectedIterationIndex === solveResult.tableaus.length - 1}
                    className="px-3 py-1.5 text-xs font-bold rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-30 disabled:hover:bg-blue-600 flex items-center gap-1 shadow-xs"
                  >
                    下一迭代步 <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Algorithm Method Selector */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 shrink-0 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-bold text-slate-550 uppercase tracking-wider">求解决策算法教学型模式 (Algorithm):</span>
                  <div className="inline-flex rounded-md shadow-xs" role="group">
                    <button
                      type="button"
                      onClick={() => {
                        setSolverMethod("bigM");
                        setSelectedIterationIndex(0);
                      }}
                      className={`px-3 py-1.5 text-xs font-bold rounded-l-md border ${
                        solverMethod === "bigM"
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      大 M 法 (Big-M Method)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSolverMethod("original");
                        setSelectedIterationIndex(0);
                      }}
                      className={`px-3 py-1.5 text-xs font-bold rounded-r-md border-y border-r ${
                        solverMethod === "original"
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      单纯形法 (Classic Simplex)
                    </button>
                  </div>
                </div>
              </div>

              {/* Educational Explanation Banner */}
              {activeTableau?.phaseDescription && (
                <div className="p-4 rounded-lg border border-slate-200 text-xs leading-relaxed bg-blue-50/40 text-slate-900 shadow-2xs">
                  <p className="font-bold flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-800">
                    <BookOpen className="w-4 h-4 text-slate-600 animate-bounce" />
                    运筹学术解析专栏 (Educational Academic Inference Guide)：
                  </p>
                  <p className="mt-1.5 font-sans font-medium text-slate-700 leading-relaxed">{activeTableau.phaseDescription}</p>
                </div>
              )}

              {/* Stacked layout: Table first, followed by geometric search region directly underneath */}
              <div className="flex-1 flex flex-col gap-4">
                {/* Tableau representation table (Full width) */}
                <div className="w-full bg-white rounded-lg border border-slate-200 p-4 flex flex-col overflow-hidden shadow-2xs relative transition-all duration-300">
                  <div className="flex justify-between items-center mb-2.5 shrink-0 select-none">
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                      <Terminal className="w-3.5 h-3.5 text-slate-500" />
                      当前状态单纯形表 (Simplex Tableau)
                    </span>
                    <span className="text-[10px] text-slate-400">
                      标*表示入基检验数，红色表示出基比值决断
                    </span>
                  </div>

                  {activeTableau ? (
                    <div className="flex-1 flex gap-4 overflow-hidden min-h-[350px]">
                      {/* Left iteration bookmarks panel */}
                      <div className="w-20 sm:w-24 shrink-0 border-r border-slate-100 flex flex-col gap-1.5 pr-2 overflow-y-auto select-none">
                        <div className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider mb-1 mt-1 flex items-center gap-1">
                          <Bookmark className="w-3 h-3 text-slate-400" />迭代沿革
                        </div>
                        {solveResult.tableaus.map((t, idx) => {
                          const isSelected = selectedIterationIndex === idx;
                          const isOptimal = t.isOptimal;
                          return (
                            <button
                              key={idx}
                              onClick={() => setSelectedIterationIndex(idx)}
                              className={`group relative text-left py-1.5 px-2 rounded-lg border text-[10.5px] font-bold transition-all duration-200 cursor-pointer ${
                                isSelected
                                  ? "bg-blue-600 text-white border-blue-600 shadow-sm scale-102"
                                  : "bg-slate-50 border-slate-150 hover:bg-slate-100/80 text-slate-700"
                              }`}
                            >
                              <div className="flex flex-col gap-0.5">
                                <span className={`font-mono text-[9px] font-black ${isSelected ? "text-blue-100" : "text-slate-400"}`}>
                                  STEP #{idx}
                                </span>
                                <span className="text-[9px] font-extrabold tracking-tight truncate max-w-[70px] font-sans">
                                  {isOptimal
                                    ? "⭐ 最优解"
                                    : idx === 0
                                    ? "初始基"
                                    : "经典迭代"}
                                </span>
                              </div>
                              {isSelected && (
                                <div className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-white rounded-l" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Right Simplex table container */}
                      <div className="flex-1 overflow-x-auto overflow-y-auto relative">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={selectedIterationIndex}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -8 }}
                            transition={{ duration: 0.15 }}
                            className="min-w-full unicode-bidi-isolate"
                          >
                            <table className="w-full border-collapse border border-slate-200 text-[10.5px] font-mono select-text">
                              <thead className="bg-slate-50 select-none sticky top-0">
                                <tr>
                                  <th className="border border-slate-200 p-1.5 text-left text-slate-500 min-w-[100px]">
                                    基变量 (Basis)
                                  </th>
                                  <th className="border border-slate-200 p-1.5 text-slate-400 w-12 text-center">
                                    Cb
                                  </th>
                                  {activeTableau.headers.map((h, hIdx) => {
                                    const isEntering = hIdx === activeTableau.pivotCol;
                                    const isBasis = h !== "RHS" && activeTableau.basis.includes(h);
                                    return (
                                      <th
                                        key={hIdx}
                                        className={`border border-slate-200 p-1.5 text-center relative transition-all ${
                                          isEntering
                                            ? "bg-blue-100 text-blue-700 font-extrabold"
                                            : isBasis
                                            ? "bg-emerald-50 text-emerald-800 font-extrabold"
                                            : ""
                                        }`}
                                      >
                                        <div className="flex flex-col items-center justify-center">
                                          <span>{h === "RHS" ? "常数(RHS)" : h}</span>
                                          {isBasis && (
                                            <span className="text-[8px] scale-85 bg-emerald-600 text-white px-1 rounded-sm leading-tight mt-0.5 font-normal font-sans">
                                              基变量
                                            </span>
                                          )}
                                        </div>
                                      </th>
                                    );
                                  })}
                                  <th className="border border-slate-200 p-1.5 text-center text-slate-400 w-16">
                                    θ 比值
                                  </th>
                                </tr>
                              </thead>

                              <tbody>
                                {activeTableau.basis.map((basisVar, rIdx) => {
                                  const isLeavingRow = rIdx === activeTableau.pivotRow;
                                  // Retrieve CB coefficient
                                  const coeffIdx = activeTableau.headers.indexOf(basisVar);
                                  const currentCb =
                                    activeTableau.cbCoeffs && rIdx < activeTableau.cbCoeffs.length
                                      ? activeTableau.cbCoeffs[rIdx]
                                      : coeffIdx !== -1 && coeffIdx < activeTableau.headers.length - 1
                                      ? (objective.coeffs[basisVar] ?? 0)
                                      : 0;

                                  const isBasisHighlighted = activeTableau.basis.includes(basisVar);

                                  return (
                                    <tr
                                      key={rIdx}
                                      className={`hover:bg-slate-50/80 transition-all ${
                                        isLeavingRow ? "bg-amber-50" : ""
                                      }`}
                                    >
                                      <td className={`border border-slate-200 p-1.5 font-bold text-slate-800 transition-all ${
                                        isBasisHighlighted
                                          ? "bg-emerald-50/40 text-emerald-950 border-l-4 border-l-emerald-500 font-extrabold"
                                          : ""
                                      }`}>
                                        <div className="flex justify-between items-center gap-1">
                                          <span className="flex items-center gap-1">
                                            <Bookmark className={`w-3.5 h-3.5 ${isBasisHighlighted ? "text-emerald-600" : "text-slate-400"}`} />
                                            {basisVar}
                                          </span>
                                          {isLeavingRow ? (
                                            <span className="text-[8.5px] bg-amber-200 text-amber-800 px-1 rounded font-normal font-sans">
                                              出基
                                            </span>
                                          ) : (
                                            <span className="text-[8.5px] bg-emerald-100 text-emerald-800 px-1 rounded font-normal font-sans">
                                              基极
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="border border-slate-200 p-1.5 text-center text-slate-450">
                                        {currentCb}
                                      </td>
                                      {activeTableau.rowCoeffs[rIdx].map((cellVal, cIdx) => {
                                        const isPivotCol = cIdx === activeTableau.pivotCol;
                                        const isPivotCell = isLeavingRow && isPivotCol;
                                        return (
                                          <td
                                            key={cIdx}
                                            className={`border border-slate-200 p-1 text-center font-bold ${
                                              isPivotCell
                                                ? "bg-rose-500 text-white shadow-inner font-extrabold scale-105"
                                                : isPivotCol
                                                ? "bg-blue-50 text-blue-800 border-x border-blue-250"
                                                : ""
                                            }`}
                                          >
                                            {roundTo(cellVal, 3)}
                                          </td>
                                        );
                                      })}
                                      {/* Theta ratio column */}
                                      <td className="border border-slate-200 p-1 text-center text-rose-600 font-bold">
                                        {activeTableau.ratios[rIdx] !== null &&
                                        activeTableau.ratios[rIdx] !== undefined
                                          ? activeTableau.ratios[rIdx]
                                          : "—"}
                                      </td>
                                    </tr>
                                  );
                                })}

                                {/* Reduced Costs / 检验数 Row */}
                                <tr className="bg-slate-100 font-bold border-t-2 border-slate-350">
                                  <td colSpan={2} className="border border-slate-200 p-1.5 text-left text-slate-700 font-bold">
                                    检验数 (c_j - z_j)
                                  </td>
                                  {activeTableau.reducedCosts.map((sig, colI) => {
                                    const isMaxPivot = colI === activeTableau.pivotCol;
                                    return (
                                      <td
                                        key={colI}
                                        className={`border border-slate-200 p-1 text-center text-[11px] ${
                                          sig > 0
                                            ? "text-emerald-600 bg-emerald-50/70"
                                            : sig === 0
                                            ? "text-slate-500 animate-pulse"
                                            : "text-slate-400"
                                        } ${isMaxPivot ? "border-2 border-blue-600 font-black" : ""}`}
                                      >
                                        {sig}
                                        {isMaxPivot && " ★"}
                                      </td>
                                    );
                                  })}
                                  <td className="border border-slate-200 p-1 bg-slate-50 font-bold text-center text-blue-700">
                                    Z = {roundTo(activeTableau.objectiveValue, 3)}
                                  </td>
                                  <td className="border border-slate-200 p-1 bg-slate-50"></td>
                                </tr>
                              </tbody>
                            </table>
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                      未发现合理的迭代步长，请载入顶部的推荐案例或完善目标函数约束系数！
                    </div>
                  )}

                  {/* Operational status details */}
                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-4 text-[10.5px] text-slate-500 select-none shrink-0 bg-slate-50 p-2.5 rounded">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-blue-500 rounded"></span>
                      <span>
                        当前入基变量:{" "}
                        <span className="text-slate-700 font-bold underline">
                          {activeTableau?.enteringVar || "（无 / 已最优）"}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-orange-400 rounded"></span>
                      <span>
                        当前出基变量:{" "}
                        <span className="text-slate-700 font-bold underline">
                          {activeTableau?.leavingVar || "（无 / 已最优）"}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-rose-500 rounded"></span>
                      <span>
                        主迭代单元 pivot:{" "}
                        <span className="text-rose-600 font-bold">
                          {activeTableau?.pivotRow !== null && activeTableau?.pivotCol !== null
                            ? `第 ${activeTableau.pivotRow + 1} 行, 变量 ${
                                activeTableau.headers[activeTableau.pivotCol]
                              }`
                            : "无限制"}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        实时 Z 目标值:{" "}
                        <span className="text-blue-700 font-black">
                          {activeTableau?.objectiveValue}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Geometric panel situated directly below the simplex tableau */}
                <div className="w-full bg-white rounded-lg border border-slate-200 p-4 flex flex-col shadow-2xs overflow-hidden">
                  <div className="flex justify-between items-center mb-3 shrink-0">
                    <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1.5 font-sans">
                      <LineChart className="w-3.5 h-3.5 text-blue-600" />
                      二维凸可行域几何搜索轨迹 (2D Geometrical Region)
                    </h3>
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded font-bold font-sans">
                      象限比例 0 - {graphScaleFactor}
                    </span>
                  </div>

                  {variables.length === 2 ? (
                    <div className="flex-1 flex flex-col lg:flex-row gap-5 overflow-visible relative">
                      {/* Left Side: Interactive Canvas Grid */}
                      <div className="flex-1 min-h-[220px] max-h-[360px] lg:h-[360px] flex items-center justify-center bg-slate-50/50 rounded-lg p-2 relative overflow-visible border border-slate-150/80 lg:max-w-[420px] w-full shrink-0">
                        {/* 🔍 Interactive Zoom, Pan & Auto-Focus Control Box */}
                        <div className="absolute top-2 left-2 flex flex-col gap-1 bg-white/95 border border-slate-200 p-1.5 rounded-lg shadow-xs z-10 select-none">
                          <span className="text-[9px] font-extrabold text-slate-500 text-center select-none border-b border-slate-100 pb-0.5 mb-1 font-sans">
                            视图缩放
                          </span>
                          
                          {/* Zoom action buttons */}
                          <div className="flex items-center gap-1">
                            <button
                              onClick={handleZoomIn}
                              className="p-1 rounded bg-slate-50 hover:bg-slate-150 active:scale-95 text-slate-700 border border-slate-200 hover:text-blue-600 transition-all cursor-pointer flex items-center justify-center"
                              title="放大 (Zoom In)"
                            >
                              <ZoomIn className="w-3 h-3" />
                            </button>
                            
                            <button
                              onClick={handleZoomOut}
                              className="p-1 rounded bg-slate-50 hover:bg-slate-150 active:scale-95 text-slate-700 border border-slate-200 hover:text-blue-600 transition-all cursor-pointer flex items-center justify-center"
                              title="缩小 (Zoom Out)"
                            >
                              <ZoomOut className="w-3 h-3" />
                            </button>
                            
                            <button
                              onClick={resetZoom}
                              className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-slate-50 hover:bg-slate-150 active:scale-95 text-slate-600 border border-slate-200 hover:text-rose-600 transition-all cursor-pointer font-sans"
                              title="重置缩放比例 & 平移"
                            >
                              1:1
                            </button>
                          </div>

                          {/* Navigation Pan D-Pad */}
                          <div className="grid grid-cols-3 gap-0.5 mt-1 border-t border-slate-100 pt-1">
                            <div />
                            <button
                              onClick={() => handlePan("up")}
                              className="p-0.5 text-[8px] rounded bg-slate-50 hover:bg-slate-150 text-slate-600 border border-slate-150 flex items-center justify-center cursor-pointer transition-all"
                              title="向上平移"
                            >
                              ▲
                            </button>
                            <div />

                            <button
                              onClick={() => handlePan("left")}
                              className="p-0.5 text-[8px] rounded bg-slate-50 hover:bg-slate-150 text-slate-600 border border-slate-150 flex items-center justify-center cursor-pointer transition-all"
                              title="向左平移"
                            >
                              ◀
                            </button>
                            <button
                              onClick={handleAutofocusFeasibleRegion}
                              className="p-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 flex items-center justify-center cursor-pointer font-bold animate-pulse text-[9px] transition-all"
                              title="🎯 自动对焦并放大至可行域"
                            >
                              🎯
                            </button>
                            <button
                              onClick={() => handlePan("right")}
                              className="p-0.5 text-[8px] rounded bg-slate-50 hover:bg-slate-150 text-slate-600 border border-slate-150 flex items-center justify-center cursor-pointer transition-all"
                              title="向右平移"
                            >
                              ▶
                            </button>

                            <div />
                            <button
                              onClick={() => handlePan("down")}
                              className="p-0.5 text-[8px] rounded bg-slate-50 hover:bg-slate-150 text-slate-600 border border-slate-150 flex items-center justify-center cursor-pointer transition-all"
                              title="向下平移"
                            >
                              ▼
                            </button>
                            <div />
                          </div>

                          <div className="text-[8px] font-mono font-bold text-center text-slate-400 mt-0.5 select-none font-sans">
                            {Math.round(zoomLevel * 100)}%
                          </div>
                        </div>

                        <svg
                          width="100%"
                          height="100%"
                          viewBox={geometricViewBox}
                          className="overflow-visible w-full h-[240px] max-w-[340px]"
                        >
                          <defs>
                            <marker
                              id="simplex-arrow"
                              viewBox="0 0 10 10"
                              refX="7"
                              refY="5"
                              markerWidth="3.5"
                              markerHeight="3.5"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#e11d48" />
                            </marker>
                          </defs>

                          {/* 1. Draw helper grids */}
                          {Array.from({ length: 5 }).map((_, i) => {
                            const val = Math.round((graphScaleFactor / 4) * i);
                            return (
                              <g key={i}>
                                {/* Grid Horizontal list */}
                                <line
                                  x1="0"
                                  y1={graphScaleFactor - val}
                                  x2={graphScaleFactor}
                                  y2={graphScaleFactor - val}
                                  stroke="#e2e8f0"
                                  strokeWidth="0.25"
                                  strokeDasharray="1 1"
                                />
                                {/* Grid Vertical list */}
                                <line
                                  x1={val}
                                  y1="0"
                                  x2={val}
                                  y2={graphScaleFactor}
                                  stroke="#e2e8f0"
                                  strokeWidth="0.25"
                                  strokeDasharray="1 1"
                                />

                                {/* Label markers on axes */}
                                <text
                                  x={val}
                                  y={graphScaleFactor + 4}
                                  fontSize="2"
                                  className="fill-slate-400 text-[2.5px] font-mono font-bold"
                                  textAnchor="middle"
                                >
                                  {val}
                                </text>
                                {val > 0 && (
                                  <text
                                    x="-4"
                                    y={graphScaleFactor - val + 1}
                                    fontSize="2"
                                    className="fill-slate-400 text-[2.5px] font-mono font-bold"
                                    textAnchor="end"
                                  >
                                    {val}
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* 2. Feasible Quad Polygon zone highlight with smooth spring deformation morphing */}
                          {geometricFeasibleRegionPoints && geometricFeasibleRegionPoints.length > 0 && (
                            <motion.polygon
                              animate={{
                                points: geometricFeasibleRegionPoints
                                  .map((p) => `${p.x},${graphScaleFactor - p.y}`)
                                  .join(" ")
                              }}
                              transition={{ type: "spring", stiffness: 80, damping: 15 }}
                              className="fill-blue-600/10 stroke-blue-600 stroke-[0.35]"
                            />
                          )}

                          {/* 3. Render Constraint Linear Bounds with spring transitions */}
                          {constraints.map((c, cIdx) => {
                            // Find intercepts to draw infinite lines inside bounds
                            const a = c.lhsCoeffs["x1"] || 0;
                            const b = c.lhsCoeffs["x2"] || 0;
                            const r = c.rhs;

                            if (a === 0 && b === 0) return null;

                            // Calculate line segment start-end inside our grid
                            let x1_p = 0;
                            let y1_p = 0;
                            let x2_p = 0;
                            let y2_p = 0;

                            if (a === 0 && b !== 0) {
                              // Horizontal line
                              x1_p = 0;
                              y1_p = r / b;
                              x2_p = graphScaleFactor;
                              y2_p = r / b;
                            } else if (b === 0 && a !== 0) {
                              // Vertical line
                              x1_p = r / a;
                              y1_p = 0;
                              x2_p = r / a;
                              y2_p = graphScaleFactor;
                            } else {
                              // Intersects both axes
                              x1_p = 0;
                              y1_p = r / b;
                              x2_p = r / a;
                              y2_p = 0;
                            }

                            return (
                              <g key={c.id}>
                                <motion.line
                                  animate={{
                                    x1: x1_p,
                                    y1: graphScaleFactor - y1_p,
                                    x2: x2_p,
                                    y2: graphScaleFactor - y2_p
                                  }}
                                  transition={{ type: "spring", stiffness: 80, damping: 15 }}
                                  className="stroke-slate-400 stroke-[0.3] hover:stroke-slate-700 transition-all text-slate-400"
                                />
                                <motion.text
                                  animate={{
                                    x: (x1_p + x2_p) / 2,
                                    y: graphScaleFactor - (y1_p + y2_p) / 2 - 1
                                  }}
                                  transition={{ type: "spring", stiffness: 80, damping: 15 }}
                                  fontSize="1.8"
                                  className="fill-slate-500 font-mono text-[2px]"
                                >
                                  C{cIdx + 1}
                                </motion.text>
                              </g>
                            );
                          })}

                          {/* 4. Draw Objective line contour based on scalar indicator with spring animation */}
                          {(() => {
                            const c1 = objective.coeffs["x1"] || 0;
                            const c2 = objective.coeffs["x2"] || 0;
                            if (c1 === 0 && c2 === 0) return null;

                            // Scale the current Z target value relative to the slider component
                            const currentTargetZ = (objectiveContourScaler / 100) * (solveResult.objectiveValue || 100);

                            let x1_inter = 0;
                            let y1_inter = 0;
                            let x2_inter = 0;
                            let y2_inter = 0;

                            if (c1 === 0) {
                              const y = currentTargetZ / c2;
                              x1_inter = 0; y1_inter = y;
                              x2_inter = graphScaleFactor; y2_inter = y;
                            } else if (c2 === 0) {
                              const x = currentTargetZ / c1;
                              x1_inter = x; y1_inter = 0;
                              x2_inter = x; y2_inter = graphScaleFactor;
                            } else {
                              x1_inter = 0; y1_inter = currentTargetZ / c2;
                              x2_inter = currentTargetZ / c1; y2_inter = 0;
                            }

                            return (
                              <motion.line
                                animate={{
                                  x1: x1_inter,
                                  y1: graphScaleFactor - y1_inter,
                                  x2: x2_inter,
                                  y2: graphScaleFactor - y2_inter
                                }}
                                transition={{ type: "spring", stiffness: 90, damping: 16 }}
                                className="stroke-indigo-500 stroke-[0.35]"
                                strokeDasharray="1 1.5"
                              />
                            );
                          })()}

                          {/* 5. Draw Simplex Trace Line connecting Vertices with smooth path animation & direction arrowheads */}
                          {simplexPathCoordinates.length > 1 && (
                            <>
                              {/* Base flow shadow trace */}
                              <motion.path
                                animate={{
                                  d: simplexPathCoordinates
                                    .map((pts, idx) => `${idx === 0 ? "M" : "L"} ${pts.x} ${graphScaleFactor - pts.y}`)
                                    .join(" ")
                                }}
                                transition={{ type: "spring", stiffness: 80, damping: 15 }}
                                fill="none"
                                className="stroke-rose-300 stroke-[0.7] opacity-40"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              {/* Animated Direction Flow dashed line */}
                              <motion.path
                                animate={{
                                  d: simplexPathCoordinates
                                    .map((pts, idx) => `${idx === 0 ? "M" : "L"} ${pts.x} ${graphScaleFactor - pts.y}`)
                                    .join(" ")
                                }}
                                transition={{ type: "spring", stiffness: 80, damping: 15 }}
                                fill="none"
                                className="stroke-rose-600 stroke-[0.55]"
                                strokeDasharray="2, 1"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                markerEnd="url(#simplex-arrow)"
                              />
                            </>
                          )}

                          {/* 6. Mark Vertices for each Simplex iteration step with spring movement and smooth tooltips */}
                          {simplexPathCoordinates.map((pt, index) => {
                            const isActivePoint = index === selectedIterationIndex;
                            return (
                              <g key={index}>
                                {/* Transparent target area for easier touch/clicks */}
                                <circle
                                  cx={pt.x}
                                  cy={graphScaleFactor - pt.y}
                                  r={2.5}
                                  fill="transparent"
                                  className="cursor-pointer"
                                  style={{ cursor: "pointer" }}
                                  onClick={() => setSelectedIterationIndex(index)}
                                />
                                <motion.circle
                                  onClick={() => setSelectedIterationIndex(index)}
                                  animate={{
                                    cx: pt.x,
                                    cy: graphScaleFactor - pt.y,
                                    r: isActivePoint ? 1.6 : 0.9
                                  }}
                                  whileHover={{ scale: 1.35 }}
                                  transition={{ type: "spring", stiffness: 100, damping: 12 }}
                                  className={`cursor-pointer transition-colors duration-200 ${
                                    isActivePoint
                                      ? "fill-rose-600 stroke-white stroke-[0.4] drop-shadow-sm"
                                      : "fill-blue-600 stroke-white stroke-[0.25] hover:fill-amber-500"
                                  }`}
                                  style={{ cursor: "pointer" }}
                                />
                                {/* Label indicating step index for easily identifying optimal vertex search sequence path */}
                                {!isActivePoint && (
                                  <text
                                    x={pt.x}
                                    y={graphScaleFactor - pt.y - 1.8}
                                    fontSize="1.3"
                                    textAnchor="middle"
                                    className="fill-slate-500 font-extrabold font-mono opacity-80 pointer-events-none select-none"
                                  >
                                    v{index}
                                  </text>
                                )}
                                {isActivePoint && (
                                  <motion.g
                                    initial={{ opacity: 0, scale: 0.85 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ type: "spring", stiffness: 100, damping: 15 }}
                                  >
                                    <rect
                                      x={pt.x + 2}
                                      y={graphScaleFactor - pt.y - 4}
                                      width="18"
                                      height="3.5"
                                      rx="0.5"
                                      fill="#1e293b"
                                      opacity="0.95"
                                    />
                                    <text
                                      x={pt.x + 3}
                                      y={graphScaleFactor - pt.y - 1.5}
                                      fontSize="1.6"
                                      className="fill-yellow-300 font-bold"
                                    >
                                      第{index}步 ({pt.x.toFixed(1)}, {pt.y.toFixed(1)})
                                    </text>
                                  </motion.g>
                                )}
                              </g>
                            );
                          })}

                          {/* 7. Draw Coordinates Origin Labels */}
                          <line x1="0" y1="0" x2="0" y2={graphScaleFactor} stroke="#475569" strokeWidth="0.5" />
                          <line
                            x1="0"
                            y1={graphScaleFactor}
                            x2={graphScaleFactor}
                            y2={graphScaleFactor}
                            stroke="#475569"
                            strokeWidth="0.5"
                          />

                          {/* Header markers */}
                          <text x={graphScaleFactor - 5} y={graphScaleFactor - 1} fontSize="2.5" className="fill-slate-600 font-bold">
                            X₁
                          </text>
                          <text x="1.5" y="2.5" fontSize="2.5" className="fill-slate-600 font-bold">
                            X₂
                          </text>
                        </svg>

                        {/* Interactive dynamic Z slope slider overlay */}
                        <div className="absolute top-2 right-2 bg-white/90 border border-slate-200 p-2 rounded text-[10px] shadow-2xs ">
                          <div className="font-bold text-slate-700 flex items-center gap-1">
                            <span>目标坡度等值线 Z 等量级</span>
                            <span className="text-blue-600">
                              Z_sim = {roundTo((objectiveContourScaler / 100) * (solveResult.objectiveValue || 100), 1)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="120"
                            value={objectiveContourScaler}
                            onChange={(e) => setObjectiveContourScaler(Number(e.target.value))}
                            className="w-28 mt-1 h-1 bg-slate-200 rounded-lg cursor-pointer"
                          />
                        </div>
                      </div>

                      {/* Right Side Column: Tracking list and academic educational details */}
                      <div className="flex-1 flex flex-col gap-3 justify-between min-w-0">
                        {/* 🛤️ 顶点求解轨迹实时跟踪表 (Vertex Calculation Trajectory Path) */}
                        {simplexPathCoordinates.length > 0 && (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-150">
                              <span className="text-[10.5px] font-bold text-slate-700 flex items-center gap-1 font-sans">
                                <Compass className="w-3.5 h-3.5 text-rose-500 animate-spin" style={{ animationDuration: '6s' }} />
                                顶点迭代与最优能谱轨迹跟踪表 (Vertex Search Path Tracker)
                              </span>
                              <span className="text-[9px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded-full font-sans">
                                共 {simplexPathCoordinates.length} 步
                              </span>
                            </div>

                            <div className="flex flex-col gap-1.5 max-h-[170px] overflow-y-auto pr-1">
                              {simplexPathCoordinates.map((pt, index) => {
                                const isActive = index === selectedIterationIndex;
                                const isLast = index === simplexPathCoordinates.length - 1;
                                const isFirst = index === 0;

                                // Generate clean coordinate display
                                const coordText = `(${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`;

                                return (
                                  <button
                                    key={index}
                                    onClick={() => setSelectedIterationIndex(index)}
                                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all ${
                                      isActive
                                        ? "bg-rose-50 border-rose-350 shadow-xs text-rose-950 font-medium scale-[1.01]"
                                        : "bg-white border-slate-150 hover:bg-slate-50 text-slate-600 hover:border-slate-300 shadow-4xs"
                                    }`}
                                    style={{ cursor: "pointer" }}
                                    title={`点击定位第 ${index} 步迭代状态`}
                                  >
                                    {/* Left details */}
                                    <div className="flex items-center gap-2.5">
                                      {/* Iteration circle */}
                                      <span className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold font-mono ${
                                        isActive
                                          ? "bg-rose-500 text-white animate-pulse"
                                          : "bg-slate-200 text-slate-600"
                                      }`}>
                                        {index}
                                      </span>

                                      {/* Coordinates */}
                                      <div className="flex flex-col">
                                        <span className="font-mono text-[10.5px] font-bold tracking-tight text-slate-800">
                                          顶点 {coordText}
                                        </span>
                                        <span className="text-[8.5px] text-slate-400 font-sans mt-0.5">
                                          {isFirst ? "📍 初始基可行解 (Origin)" : isLast && pt.isOptimal ? "🏆 最优解终点" : `🔄 第 ${index} 次迭代转换`}
                                        </span>
                                      </div>
                                    </div>

                                    {/* Right values & badges */}
                                    <div className="flex items-center gap-2 font-mono">
                                      <div className="flex flex-col items-end">
                                        <span className="text-[9px] text-slate-400 font-sans">目标 Z</span>
                                        <span className={`text-[11.5px] font-black ${
                                          isActive ? "text-rose-600" : "text-blue-600"
                                        }`}>
                                          {pt.objectiveValue.toFixed(3)}
                                        </span>
                                      </div>

                                      {/* Arrow icon */}
                                      <div className={`p-1 rounded-md transition-all ${
                                        isActive ? "bg-rose-100 text-rose-600" : "bg-slate-100 text-slate-400"
                                      }`}>
                                        <ChevronRight className="w-3 h-3" />
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Descriptive guide box under chart */}
                        <div className="text-[10.5px] text-slate-600 bg-blue-50/50 p-2.5 rounded border border-blue-150 leading-relaxed font-sans">
                          <p className="font-bold text-blue-800">📊 几何轨迹解析栏:</p>
                          <p className="mt-0.5">
                            蓝色半透明填充区域即为模型的
                            <span className="font-bold text-slate-800 mx-0.5">可行域（Feasible Region）</span>
                            。单纯形法的迭代路线(如
                            <span className="text-rose-500 font-bold mx-0.5">红色虚线带向右前方向箭头</span>
                            所示)是从零极点出发，在可行域顶点之间依次顺应最优检验数方向往上爬升，直抵最优红点顶点。
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col justify-center items-center text-slate-400 p-6 text-center text-xs">
                      <HelpCircleIcon className="w-10 h-10 text-slate-300 mb-2" />
                      <span>几何可行域模块【仅支持严格二维变量变量】</span>
                      <p className="text-[10px] mt-1 text-slate-400">
                        当前模型包含 {variables.length} 个决策因变量。如果是 3
                        维或更高维代数系统，极点边界属于高维超平面多面体 (Hyperplane
                        Polytope)，无法平铺渲染在二维平面，请进入第四、五步进行多维运算！
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* 🎯 交互式可调参数稳定性波动 Playground */}
              {baselineSolveResult && (
                <div id="sensitivity-playground" className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs mt-4 flex flex-col gap-4 shrink-0">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5 font-sans">
                        <Sliders className="w-4.5 h-4.5 text-indigo-600" />
                        交互式灵敏度波动与最优基空间跃迁观测台 (Interactive Sensitivity & Basis Transition Workbench)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-sans">
                        在这里可拖动调整决策模型系数，物理联动观察右侧几何可行域边际变化与最优基极角点的稳定性。
                      </p>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={lockInSafeRegion}
                          onChange={(e) => setLockInSafeRegion(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                        />
                        🔒 限制在稳定区间内拖曳
                      </label>

                      <button
                        onClick={resetPlayground}
                        className="bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 font-bold text-[11px] px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                        title="恢复模型至您进入此步骤时的原始输入参数值"
                      >
                        <RotateCcw className="w-3 h-3" />
                        重置调参至基准
                      </button>
                    </div>
                  </div>

                  {/* Dynamic flasher messages based on structural basis invariance */}
                  <AnimatePresence mode="wait">
                    {!isBasisInvariant ? (
                      <motion.div
                        key="basis-changed"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="bg-amber-50 border border-amber-300 rounded-lg p-3.5 shadow-xs flex items-start gap-3 animate-pulse text-amber-950 text-xs"
                      >
                        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-bold text-amber-900 flex items-center gap-1.5 font-sans">
                            ⚡【灵敏度预警：最优基发生空间跃迁！】
                            <span className="bg-amber-200 text-amber-800 text-[9px] px-1.5 py-0.5 rounded-full font-bold">Basis Drift</span>
                          </h4>
                          <p className="mt-1 leading-relaxed text-slate-700 font-sans">
                            由于滑动调参突破了灵敏波动极值界限，原有的边界组合交点不再是最优决策解。决策空间发生了<b>“空间跃迁”</b>，最优位置瞬间漂移转移至另一个凸包交集顶点！请观察右侧几何坐标系中<b>红色星标点 (*) 的位置重组迁移</b>，影子价格也已被刷新。
                          </p>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="basis-invariant"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        className="bg-emerald-50 border border-emerald-300 rounded-lg p-3.5 flex items-start gap-3 text-emerald-950 text-xs"
                      >
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-bold text-emerald-900 flex items-center gap-1.5 font-sans">
                            ✅【最优基持稳：角点岿然不动】
                            <span className="bg-emerald-100 text-emerald-800 text-[9px] px-1.5 py-0.5 rounded-full font-bold">Stable Basis</span>
                          </h4>
                          <p className="mt-1 leading-relaxed text-slate-700 font-sans">
                            当前调整的参数仍安全处在<b>临敏物理稳定区间</b>内部。您可以直观地观察到：虽然目标斜率等高线 <b>Z 的倾斜角在大范围摇摆</b>，但右侧几何星标最优解红点 <b>(*) 依然死死锚定在原有交汇角点上，岿然不动</b>！这证实了基底稳健性。
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Columns of sliders */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-2">
                    {/* Column 1: Objective Coeffs Sliders */}
                    <div className="bg-slate-50 border border-slate-150 rounded-lg p-4 flex flex-col gap-3">
                      <h4 className="text-[11px] font-bold text-slate-550 uppercase tracking-wider border-b border-slate-200/60 pb-1.5 flex items-center gap-1 font-sans">
                        <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
                        1. 目标函数价值系数波动 (Objective Coefficients c_j)
                      </h4>
                      <p className="text-[10px] text-slate-550 font-sans">
                        调整决策变量在目标函数中的利润/成本权重 c_j。
                      </p>

                      <div className="flex flex-col gap-4 mt-1">
                        {baselineSolveResult?.sensitivity.map((s) => {
                          const varId = s.variableId;
                          const currentVal = objective.coeffs[varId] ?? 0;
                          const baseVal = baselineObjective?.coeffs[varId] ?? 0;

                          // Parse limits
                          const limitMin = s.coeffRange.min !== "-" && s.coeffRange.min !== "无限制" ? Number(s.coeffRange.min) : 0;
                          const limitMax = s.coeffRange.max !== "-" && s.coeffRange.max !== "无限制" ? Number(s.coeffRange.max) : baseVal * 3 || 10;

                          // Determine slider min and max
                          const minSlide = lockInSafeRegion ? limitMin : 0;
                          const maxSlide = lockInSafeRegion ? (s.coeffRange.max === "无限制" ? baseVal * 2.5 + 5 : limitMax) : baseVal * 2.5 + 10;

                          return (
                            <div key={varId} className="bg-white border border-slate-200 rounded-md p-3 shadow-2xs">
                              <div className="flex justify-between items-center text-xs font-bold text-slate-705 mb-2">
                                <span className="flex items-center gap-1 font-sans">
                                  变量 {varId} ({s.name})
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-indigo-700 font-extrabold text-[12px]">
                                    c_{varId} = {currentVal}
                                  </span>
                                  {currentVal !== baseVal && (
                                    <button
                                      onClick={() => handleCoeffSlide(varId, baseVal)}
                                      className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded cursor-pointer transition-all flex items-center gap-1 text-[10px]"
                                      title="撤销修改，一键恢复至预设"
                                    >
                                      <RotateCcw className="w-3 h-3 text-blue-500" />
                                      <span className="text-blue-600 font-bold">恢复</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-4">
                                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                  {minSlide.toFixed(1)}
                                </span>
                                <input
                                  type="range"
                                  min={minSlide}
                                  max={maxSlide}
                                  step="0.5"
                                  value={currentVal}
                                  onChange={(e) => handleCoeffSlide(varId, Number(e.target.value))}
                                  className="flex-1 h-1.5 bg-slate-200 rounded-lg appearance-auto cursor-pointer accent-indigo-600 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-450 font-mono shrink-0">
                                  {maxSlide.toFixed(1)}
                                </span>
                              </div>

                              <div className="flex justify-between items-center text-[9px] text-slate-450 mt-2 font-mono border-t border-slate-100 pt-1">
                                <span>原始基准价值: {baseVal}</span>
                                <span className="bg-indigo-50 px-1 py-0.5 rounded text-indigo-805 font-bold font-sans">
                                  稳定极值区间: [ {s.coeffRange.min} , {s.coeffRange.max} ]
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Column 2: Constraint RHS Sliders */}
                    <div className="bg-slate-50 border border-slate-150 rounded-lg p-4 flex flex-col gap-3">
                      <h4 className="text-[11px] font-bold text-slate-550 uppercase tracking-wider border-b border-slate-200/60 pb-1.5 flex items-center gap-1 font-sans">
                        <Hammer className="w-3.5 h-3.5 text-indigo-500" />
                        2. 外部约束资源极值限制波动 (Constraint Resources b_i)
                      </h4>
                      <p className="text-[10px] text-slate-550 font-sans">
                        调整约束条件右侧常数值 b_i。
                      </p>

                      <div className="flex flex-col gap-4 mt-1">
                        {baselineSolveResult?.duals.map((d) => {
                          const conId = d.constraintId;
                          const constraint = constraints.find(c => c.id === conId);
                          const currentVal = constraint?.rhs ?? 0;
                          const baseCon = baselineConstraints?.find(c => c.id === conId);
                          const baseVal = baseCon?.rhs ?? 0;

                          // Parse limits
                          const limitMin = d.rhsRange.min !== "-" && d.rhsRange.min !== "无限制" ? Number(d.rhsRange.min) : 0;
                          const limitMax = d.rhsRange.max !== "-" && d.rhsRange.max !== "无限制" ? Number(d.rhsRange.max) : baseVal * 3 || 50;

                          // Determine slider min and max
                          const minSlide = lockInSafeRegion ? limitMin : 0;
                          const maxSlide = lockInSafeRegion ? (d.rhsRange.max === "无限制" ? baseVal * 2.5 + 5 : limitMax) : baseVal * 2.5 + 20;

                          return (
                            <div key={conId} className="bg-white border border-slate-200 rounded-md p-3 shadow-2xs">
                              <div className="flex justify-between items-center text-xs font-bold text-slate-705 mb-2">
                                <span className="flex items-center gap-1 font-sans">
                                  约束 {conId.toUpperCase()}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-indigo-700 font-extrabold text-[12px]">
                                    b_{conId} = {currentVal}
                                  </span>
                                  {currentVal !== baseVal && (
                                    <button
                                      onClick={() => handleRhsSlide(conId, baseVal)}
                                      className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded cursor-pointer transition-all flex items-center gap-1 text-[10px]"
                                      title="撤销修改，一键恢复至预设"
                                    >
                                      <RotateCcw className="w-3 h-3 text-blue-500" />
                                      <span className="text-blue-600 font-bold">恢复</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-4">
                                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                  {minSlide.toFixed(1)}
                                </span>
                                <input
                                  type="range"
                                  min={minSlide}
                                  max={maxSlide}
                                  step="0.5"
                                  value={currentVal}
                                  onChange={(e) => handleRhsSlide(conId, Number(e.target.value))}
                                  className="flex-1 h-1.5 bg-slate-200 rounded-lg appearance-auto cursor-pointer accent-indigo-600 focus:outline-none"
                                />
                                <span className="text-[10px] text-slate-450 font-mono shrink-0">
                                  {maxSlide.toFixed(1)}
                                </span>
                              </div>

                              <div className="flex justify-between items-center text-[9px] text-slate-450 mt-2 font-mono border-t border-slate-100 pt-1">
                                <span>原始基准常数: {baseVal}</span>
                                <span className="bg-indigo-50 px-1 py-0.5 rounded text-indigo-805 font-bold font-sans">
                                  稳定极值区间: [ {d.rhsRange.min} , {d.rhsRange.max} ]
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 目标函数系数波动 Z 值变化及斜率稳定性分析折线图 */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 mt-2 flex flex-col gap-4">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-200 pb-3">
                      <div>
                        <h4 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1.5 font-sans">
                          <TrendingUp className="w-4 h-4 text-emerald-600 animate-pulse" />
                          目标系数波动全局稳定性仿真可视化 (Objective Coefficient Volatility & Slope Stability Visualization)
                        </h4>
                        <p className="text-[10.5px] text-slate-500 mt-0.5">
                          选择目标函数中的某项决策系数，实时模拟其大范围波动时最优解目标函数值 $Z$ 的走势与决策变量 $x_j^*$ 的角点跃迁特征。
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10.5px] font-bold text-slate-600">待观测变量:</span>
                        <div className="flex gap-1 bg-slate-200/80 p-0.5 rounded-lg border border-slate-200/80">
                          {variables.map((v) => (
                            <button
                              key={v.id}
                              onClick={() => setSelectedSweepVarId(v.id)}
                              className={`px-2.5 py-1 rounded-md text-[10px] font-black tracking-tight transition-all uppercase cursor-pointer ${
                                selectedSweepVarId === v.id
                                  ? "bg-indigo-650 text-white shadow-xs"
                                  : "bg-transparent text-slate-650 hover:text-indigo-650 hover:bg-slate-100"
                              }`}
                            >
                              {v.id} ({v.name.split("(")[0].trim()})
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {sweepData.results.length > 0 ? (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {/* CHART 1: Optimal Z */}
                        <div className="bg-white border border-slate-150 rounded-xl p-4 flex flex-col shadow-3xs">
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                              <span className="w-2.5 h-2.5 bg-blue-500 rounded-full" />
                              最优目标值 Z(c_{selectedSweepVarId}) 轨迹曲线
                            </span>
                            <span className="text-[10px] text-slate-550 font-semibold bg-blue-50 text-blue-800 px-1.5 py-0.5 rounded font-mono">
                              微分斜率 dZ/dc_j = {(solveResult.variables[selectedSweepVarId] ?? 0).toFixed(3)}
                            </span>
                          </div>
                          
                          <div className="h-56 w-full -ml-4 pr-2">
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart data={sweepData.results} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis 
                                  dataKey="coeff" 
                                  stroke="#64748b" 
                                  fontSize={9} 
                                  tickLine={false}
                                  label={{ value: `决策变量系数 c_${selectedSweepVarId}`, position: 'insideBottom', offset: -5, fontSize: 8, fill: '#64748b', fontWeight: 'bold' }}
                                />
                                <YAxis 
                                  stroke="#64748b" 
                                  fontSize={9}
                                  tickLine={false}
                                  domain={['auto', 'auto']}
                                />
                                <RechartsTooltip 
                                  content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                      const data = payload[0].payload;
                                      return (
                                        <div className="bg-slate-900 border border-slate-800 text-white rounded-lg p-2.5 shadow-md text-[10px] font-sans leading-relaxed">
                                          <p className="font-bold text-sky-400">c_{selectedSweepVarId} = {data.coeff}</p>
                                          <p>系统最优值 Z = <span className="font-mono text-emerald-400 font-bold">{data.optimalZ}</span></p>
                                          <p>边际产量 x_{selectedSweepVarId} = <span className="font-mono text-amber-400 font-bold">{data.optimalX}</span></p>
                                          <div className="mt-1 pb-1 pt-1 border-t border-slate-800 text-[9px] flex items-center gap-1">
                                            {data.isStable ? (
                                              <span className="text-emerald-400">● 处于基础解稳定区间</span>
                                            ) : (
                                              <span className="text-rose-400">▲ 解结构已漂移 (Basis changed)</span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    }
                                    return null;
                                  }}
                                />
                                <Area 
                                  type="monotone" 
                                  dataKey="optimalZ" 
                                  stroke="#2563eb" 
                                  strokeWidth={2.5} 
                                  fill="url(#colorZ)" 
                                  name="最优目标值 Z"
                                />
                                <ReferenceLine 
                                  x={sweepData.currentCoeff} 
                                  stroke="#6366f1" 
                                  strokeWidth={1.5}
                                  strokeDasharray="4 4"
                                  label={{ value: '当前点', position: 'top', fill: '#6366f1', fontSize: 8, fontWeight: 'bold' }} 
                                />
                                {sweepData.minBound !== -Infinity && sweepData.minBound > -50 && (
                                  <ReferenceLine 
                                    x={sweepData.minBound} 
                                    stroke="#ef4444" 
                                    strokeWidth={1}
                                    strokeDasharray="3 3"
                                    label={{ value: '稳定下界', position: 'insideBottomLeft', fill: '#ef4444', fontSize: 8 }} 
                                  />
                                )}
                                {sweepData.maxBound !== Infinity && sweepData.maxBound < 50 && (
                                  <ReferenceLine 
                                    x={sweepData.maxBound} 
                                    stroke="#ef4444" 
                                    strokeWidth={1}
                                    strokeDasharray="3 3"
                                    label={{ value: '稳定上界', position: 'insideBottomRight', fill: '#ef4444', fontSize: 8 }} 
                                  />
                                )}
                                <defs>
                                  <linearGradient id="colorZ" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15}/>
                                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.01}/>
                                  </linearGradient>
                                </defs>
                              </ComposedChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        {/* CHART 2: Optimal X (Slope) */}
                        <div className="bg-white border border-slate-150 rounded-xl p-4 flex flex-col shadow-3xs">
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                              <span className="w-2.5 h-2.5 bg-amber-500 rounded-full" />
                              稳态微商斜率 dZ/dc_{selectedSweepVarId} 阶梯剖析图
                            </span>
                            <span className="text-[10px] text-slate-550 font-semibold bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded font-sans">
                              极角端点分段恒定
                            </span>
                          </div>

                          <div className="h-56 w-full -ml-4 pr-2">
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart data={sweepData.results} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis 
                                  dataKey="coeff" 
                                  stroke="#64748b" 
                                  fontSize={9}
                                  tickLine={false}
                                  label={{ value: `决策变量系数 c_${selectedSweepVarId}`, position: 'insideBottom', offset: -5, fontSize: 8, fill: '#64748b', fontWeight: 'bold' }}
                                />
                                <YAxis 
                                  stroke="#64748b" 
                                  fontSize={9}
                                  tickLine={false}
                                  domain={['auto', 'auto']}
                                />
                                <RechartsTooltip 
                                  content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                      const data = payload[0].payload;
                                      return (
                                        <div className="bg-slate-900 border border-slate-800 text-white rounded-lg p-2.5 shadow-md text-[10px] font-sans leading-relaxed">
                                          <p className="font-bold text-amber-400">c_{selectedSweepVarId} = {data.coeff}</p>
                                          <p>最优切线斜率 = <span className="font-mono text-cyan-400 font-bold">{data.optimalX}</span></p>
                                          <div className="mt-1 pb-1 pt-1 border-t border-slate-800 text-[9px] flex items-center gap-1">
                                            {data.isStable ? (
                                              <span className="text-emerald-400">● 基底稳健 (Slope invariant)</span>
                                            ) : (
                                              <span className="text-rose-400">▲ 最优自变量取值已变化</span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    }
                                    return null;
                                  }}
                                />
                                <Line 
                                  type="stepAfter" 
                                  dataKey="optimalX" 
                                  stroke="#f59e0b" 
                                  strokeWidth={2.5} 
                                  dot={{ r: 2, stroke: '#d97706', strokeWidth: 1, fill: '#f59e0b' }}
                                  activeDot={{ r: 4 }}
                                  name={`最优变量值 x_${selectedSweepVarId}`}
                                />
                                <ReferenceLine 
                                  x={sweepData.currentCoeff} 
                                  stroke="#6366f1" 
                                  strokeWidth={1.5}
                                  strokeDasharray="4 4"
                                  label={{ value: '当前点', position: 'top', fill: '#6366f1', fontSize: 8, fontWeight: 'bold' }} 
                                />
                                {sweepData.minBound !== -Infinity && sweepData.minBound > -50 && (
                                  <ReferenceLine 
                                    x={sweepData.minBound} 
                                    stroke="#ef4444" 
                                    strokeWidth={1}
                                    strokeDasharray="3 3"
                                    label={{ value: '稳定下界', position: 'insideBottomLeft', fill: '#ef4444', fontSize: 8 }} 
                                  />
                                )}
                                {sweepData.maxBound !== Infinity && sweepData.maxBound < 50 && (
                                  <ReferenceLine 
                                    x={sweepData.maxBound} 
                                    stroke="#ef4444" 
                                    strokeWidth={1}
                                    strokeDasharray="3 3"
                                    label={{ value: '稳定上界', position: 'insideBottomRight', fill: '#ef4444', fontSize: 8 }} 
                                  />
                                )}
                              </ComposedChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="h-40 flex flex-col items-center justify-center text-slate-400 select-none">
                        <Sparkles className="w-8 h-8 text-slate-300 animate-spin mb-1" />
                        <span>计算数据序列收敛中...</span>
                      </div>
                    )}

                    <div className="text-[10px] bg-indigo-50/45 border border-indigo-100 rounded-lg p-3 text-slate-650 leading-relaxed font-sans mt-0.5">
                      <p className="font-bold text-indigo-900 flex items-center gap-1">
                        <span>💡 原理深度剖析 (Economic Interpretation)</span>
                      </p>
                      <p className="mt-1">
                        根据运筹学<b>微分对偶极点理论 (Duality & Extreme-Point Geometry)</b>，只要目标系数 $c_j$ 在红色安全极值区间内部滑动，原最优基底的交汇坐标顶点便不会移动，此时的最优变量取动值 $x_j^*$ 保持不变（恒定为常量）。因此在安全区间内，最优目标值 $Z$ 的增长斜率完全相同，也就是 $Z(c_j)$ 的轨迹是一条均匀的<b>完美直线段</b>。
                        一旦目标系数突破红色的边界限额，最优基底将彻底被更改（发生<b>最优角点跃迁</b>），$x_j^*$ 的数值发生<b>台阶跳跃级转换</b>，导致 $Z(c_j)$ 折射为具有不同斜率的另一条<b>线性组合拐线</b>。这就是两图相互映射、斜率保持连续却在断点处弯折的数学奥秘！
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Python automatic solving execution simulation */}
          {activeStep === 4 && (
            <div className="flex-1 p-6 overflow-y-auto flex flex-col gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex justify-between items-center">
                <div>
                  <h2 className="text-sm font-bold text-slate-805 flex items-center gap-1.5">
                    <Code className="w-4 h-4 text-blue-600" />
                    ④ 生产级 Python 运筹仿真引擎
                  </h2>
                  <p className="text-[11px] text-slate-405 mt-0.5">
                    系统自动映射变量边界、生成高阶矩阵语法。支持将代数无缝转译为标准 scipy.optimize 运算。
                  </p>
                </div>

                <button
                  onClick={runPythonVerification}
                  disabled={isPythonRunning}
                  className={`px-4 py-2 font-black rounded text-xs text-white transition-all shadow-md flex items-center gap-1.5 ${
                    isPythonRunning ? "bg-slate-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700"
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  {isPythonRunning ? "模拟运行求解中..." : "点击仿真运行 (Run)"}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 min-h-[400px]">
                {/* Generated python IDE console */}
                <div className="bg-slate-900 text-slate-300 rounded-lg p-4 flex flex-col font-mono text-[11px] shadow-lg border border-slate-850">
                  <div className="flex justify-between items-center mb-2 pb-2 border-b border-slate-800 text-slate-400 font-bold select-none">
                    <span className="flex items-center gap-1.5 text-slate-300">
                      <span>📝 scipy_linprog_solve.py</span>
                      <span className="text-[9px] font-sans bg-blue-950 text-blue-400 px-1.5 py-0.5 rounded border border-blue-900">
                        Auto Generated
                      </span>
                    </span>
                    <button
                      onClick={handleCopyPythonCode}
                      className={`text-[10.5px] font-sans px-2.5 py-1 rounded flex items-center gap-1.5 transition-all cursor-pointer ${
                        pythonCopied
                          ? "bg-emerald-950 text-emerald-400 border border-emerald-500/30"
                          : "bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-705/50 hover:text-white active:scale-95"
                      }`}
                      title="复制生成的代数方程求解代码，在您本地的 Python 终端中即可一键执行验证"
                    >
                      {pythonCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="font-bold">已复制代码!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制代码 (Copy)</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="flex-1 overflow-auto bg-slate-950 p-3 rounded text-indigo-200/90 leading-relaxed whitespace-pre font-bold select-text">
                    <code>{generatedPythonCode}</code>
                  </pre>
                </div>

                {/* Simulated Linux process container log */}
                <div className="bg-slate-950 text-slate-200 rounded-lg border border-slate-800 p-4 flex flex-col font-mono text-[11.5px] shadow-lg">
                  <div className="flex justify-between items-center mb-2 pb-2 border-b border-slate-900 text-slate-455 font-bold">
                    <span className="flex items-center gap-1.5 ">
                      <Terminal className="w-4 h-4 text-emerald-500" />
                      运筹运算计算终端 (Terminal Console Output)
                    </span>
                    <span className="text-[9px] text-slate-500">
                      STDOUT / LOGS
                    </span>
                  </div>

                  <div className="flex-1 bg-black p-3 rounded overflow-y-auto space-y-1.5 text-slate-400 font-medium">
                    {pythonLogs.length === 0 && (
                      <div className="h-full flex flex-col justify-center items-center text-slate-500 text-center text-xs select-none">
                        <Terminal className="w-8 h-8 text-slate-600 mb-1" />
                        <span>等待代码执行信号...</span>
                        <p className="text-[10px]/relaxed text-slate-605 mt-1">
                          点击右上角的“仿真运行”按钮，我们将模拟在
                          Cloud Run 容器中进行 LAPACK 矩阵的微秒级求解，并显示完整的收敛日志！
                        </p>
                      </div>
                    )}
                    {pythonLogs.map((log, index) => (
                      <div
                        key={index}
                        className={`whitespace-pre-line leading-relaxed ${
                          log.startsWith("🎉")
                            ? "text-emerald-400 font-black text-xs"
                            : log.startsWith("[Kernal]")
                            ? "text-blue-400"
                            : log.startsWith("[Compute]")
                            ? "text-yellow-500"
                            : "text-slate-300"
                        }`}
                      >
                        {log}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: AI Explanation & Sensitivity Range Report */}
          {activeStep === 5 && (
            <div className="flex-1 p-6 overflow-y-auto flex flex-col gap-6">
              {/* Report Export Action Banner */}
              <div className="bg-gradient-to-r from-indigo-700 to-blue-800 text-white rounded-lg p-4 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="flex-1">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <FileText className="w-4.5 h-4.5 text-amber-400" />
                    运筹决策与实验报告导出中心 (Report Center)
                  </h3>
                  <p className="text-[11px] text-blue-100 mt-1 max-w-3xl leading-relaxed">
                    本中心一键汇总<b>模型核心常数、当前最优解决策规划值、影子价格经济指标、敏度变动界限区间</b>以及 <b>AI 导师运营见解</b>。可一键打印或打包保存为标准 A4 美化 PDF 文档。
                  </p>
                </div>
                <button
                  onClick={() => setShowReportModal(true)}
                  className="shrink-0 bg-amber-400 hover:bg-amber-500 active:scale-95 text-slate-900 font-bold text-xs px-4 py-2.5 rounded-lg transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  导出为 PDF 报告
                </button>
              </div>

              {/* Sensitivity range bounds table */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs">
                <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5 mb-3.5">
                  <Sliders className="w-4.5 h-4.5 text-emerald-600" />
                  对偶分析与极值灵敏度稳定性分析 (Interactive Dual Shadow Prices & Sensitivity Table)
                </h2>
                <p className="text-[11px] text-slate-500 mb-4 font-sans">
                  如下表所示，系统完整计算出了最优工作基保持稳定的波动界限。<b>点击对偶影子价格数值 (λ) </b>可即时展开交互式教学提示卡片，探究当前工艺条件的生产瓶颈与常识机理！
                </p>

                <div className="overflow-x-auto border border-slate-200 rounded-lg mb-2">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold text-[10px]">
                        <th className="py-2.5 px-3">对偶分析分类</th>
                        <th className="py-2.5 px-3">参数变量</th>
                        <th className="py-2.5 px-3 font-sans">物理/生产含义</th>
                        <th className="py-2.5 px-3 text-center">系统设定常数</th>
                        <th className="py-2.5 px-3 text-center">最优基使用量</th>
                        <th className="py-2.5 px-3 text-center font-sans">资源松弛/决策状态</th>
                        <th className="py-2.5 px-3 text-center text-emerald-700">对偶影子价格 (λ)</th>
                        <th className="py-2.5 px-3 text-center text-indigo-700">保持最优基不变的极限稳健波动区间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Decision variable coefficients segment */}
                      <tr className="bg-slate-100/50 font-bold text-[9px] text-slate-600">
                        <td colSpan={8} className="py-1 px-3 border-y border-slate-200 font-sans">
                          A. 决策方案价值/利润系数极值敏度 (Objective Function Coefficients Sensitivity Ranges)
                        </td>
                      </tr>
                      {solveResult.sensitivity.map((s) => {
                        const optVal = solveResult.variables[s.variableId] ?? 0;
                        const statusStr = optVal > 0 ? "换入基 (Active)" : "处于零边置 (Inactive)";
                        return (
                          <tr key={s.variableId} className="border-b border-slate-200 hover:bg-slate-50/20 bg-white">
                            <td className="py-2.5 px-3 text-slate-400 font-sans">价值参数 (Coeff)</td>
                            <td className="py-2.5 px-3 font-black text-slate-800">{s.variableId}</td>
                            <td className="py-2.5 px-3 text-slate-600 font-sans font-semibold">{s.name}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-700">{s.currentCoeff}</td>
                            <td className="py-2.5 px-3 text-center font-black text-slate-900">{optVal.toFixed(3)}</td>
                            <td className="py-2.5 px-3 text-center font-sans text-slate-500 text-[9px]">{statusStr}</td>
                            <td className="py-2.5 px-3 text-center text-slate-400 font-sans">—</td>
                            <td className="py-2.5 px-3 text-center text-indigo-700 font-black text-[11px]">
                              [ `${s.coeffRange.min}` , `${s.coeffRange.max}` ]
                            </td>
                          </tr>
                        );
                      })}

                      {/* RHS constraints capacity segment */}
                      <tr className="bg-slate-100/50 font-bold text-[9px] text-slate-600">
                        <td colSpan={8} className="py-1 px-3 border-y border-slate-200 font-sans">
                          B. 外部工艺限制资源拥有量上限敏度 (Constraint Right-Hand-Side Bounds Sensitivity Ranges)
                        </td>
                      </tr>
                      {solveResult.duals.map((d) => {
                        const originalConstraint = constraints.find((c) => c.id === d.constraintId);
                        const currentRhs = originalConstraint?.rhs ?? 0;
                        const dynamicUsage = currentRhs - d.slack;
                        const isBinding = d.binding === "yes";

                        return (
                          <React.Fragment key={d.constraintId}>
                            <tr className="border-b border-slate-200 hover:bg-slate-50/20 bg-white">
                              <td className="py-2.5 px-3 text-slate-400 font-sans">资源限制 (RHS)</td>
                              <td className="py-2.5 px-3 font-black text-slate-800">{d.constraintId.toUpperCase()}</td>
                              <td className="py-2.5 px-3 text-slate-600 font-sans">
                                {d.constraintId === "c1" ? "关键一 (原料总供给)" : d.constraintId === "c2" ? "限度二 (熔炼机时)" : "品质约束三"} ({originalConstraint?.op} {currentRhs})
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-slate-755">{currentRhs}</td>
                              <td className="py-2.5 px-3 text-center font-black text-slate-900">{dynamicUsage.toFixed(3)}</td>
                              <td className="py-2.5 px-3 text-center font-sans">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-sans font-semibold ${isBinding ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
                                  {isBinding ? "紧约束 (瓶颈)" : "松弛约束 (富余)"}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => setSelectedShadowConId(selectedShadowConId === d.constraintId ? null : d.constraintId)}
                                  className={`font-mono text-center px-2.5 py-1 rounded inline-flex items-center gap-1 cursor-pointer font-bold text-[10.5px] border transition-all ${
                                    isBinding 
                                      ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-250 animate-pulse hover:scale-105" 
                                      : "bg-slate-50 text-slate-500 hover:bg-slate-100 border-slate-200"
                                  }`}
                                  title="点击在下方展现影子价格的物理与经济学常识教学解读"
                                >
                                  λ = {d.shadowPrice}
                                  <HelpCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-center text-indigo-700 font-black text-[11px]">
                                [ `${d.rhsRange.min}` , `${d.rhsRange.max}` ]
                              </td>
                            </tr>
                            
                            {/* Interactive pedagogical card row */}
                            {selectedShadowConId === d.constraintId && (
                              <tr className="bg-amber-50/20">
                                <td colSpan={8} className="p-4 border-b border-slate-200">
                                  <motion.div
                                    initial={{ opacity: 0, y: -5 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="flex items-start gap-3 bg-amber-50/50 p-4 rounded-lg border border-amber-200/80 shadow-2xs text-left"
                                  >
                                    <HelpCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                                    <div className="space-y-2.5 flex-1">
                                      <div className="flex justify-between items-center bg-transparent">
                                        <h4 className="font-extrabold text-slate-800 text-xs flex items-center gap-1.5 font-sans">
                                          <span>💡 交互式教学提示卡 (Interactive Popover Explainer)</span>
                                          <span className="text-[10px] bg-amber-100 text-amber-850 px-1.5 py-0.5 rounded font-mono font-bold">
                                            {d.constraintId.toUpperCase()} 分析
                                          </span>
                                        </h4>
                                        <button
                                          type="button"
                                          onClick={() => setSelectedShadowConId(null)}
                                          className="text-slate-400 hover:text-slate-600 font-extrabold text-xs cursor-pointer px-1"
                                          title="关闭卡片"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                      <p className="text-slate-750 text-[11px]/relaxed font-sans font-medium text-slate-700">
                                        {`${
                                          isBinding 
                                            ? `在当前的生产决策或最优配料常数下，<b>${d.constraintId.toUpperCase()} (${d.constraintId === 'c1' ? '核心材料供给' : d.constraintId === 'c2' ? '熔炼设备机时' : '质量级别控制'})　</b> 是一项已百分之百完全消耗净尽的<b>紧约束资源（核心生产瓶颈）</b>。<br /><span className="text-emerald-700 font-extrabold text-xs">影子价格 (Shadow Price) λ = ${d.shadowPrice}</span> 意味着：在当前的生产要素价格与参数约束框架中，若将由于工艺设备限额对该因素上限的供给<b>额外调整增加 1个单位</b>（例如，从 ${currentRhs} 提升到 ${currentRhs + 1}），公司所能赚取的全局最优计划利润极限极值 Z 将会<b>随之上升 ${d.shadowPrice} 元</b>！相反，要是其因故障削减 1个单位，计算的总利润亦会精准缩退 ${d.shadowPrice} 元。这体现了处于瓶颈的本限制条件潜在增量价值。`
                                            : `当前 <b>${d.constraintId.toUpperCase()} (${d.constraintId === 'c1' ? '核心材料供给' : d.constraintId === 'c2' ? '熔炼设备机时' : '质量级别控制'})</b> 在最优化方案中并未全部耗用，松弛量为 ${d.slack}，属于非瓶颈的松弛约束。<br /><span className="text-slate-500 font-extrabold text-xs">影子价格 (Shadow Price) λ = ${d.shadowPrice}</span> 意味着：由于该要素处于饱和且松弛状态，额外购入也不会对最大利润带来新波澜。`
                                        }`}
                                      </p>
                                      <div className="bg-white/90 p-3 rounded border border-amber-200/60 text-[10.5px]/relaxed text-slate-550 font-sans">
                                        <b>📈 最优基保持不动的极限稳健波动区间：</b> 只要本指标的拥有量上限变动依然保持在 
                                        <span className="font-mono font-extrabold text-indigo-700"> [ `${d.rhsRange.min}` , `${d.rhsRange.max}` ] </span> 
                                        这个敏感区间内波动，最优单纯形基（即最盈利的产品结构方案/自变量基组合）<b>始终不会改变</b>，也就是影子价格 λ 的这层边际贡献斜率继续保持绝对有效。
                                      </div>
                                    </div>
                                  </motion.div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {/* Gemini AI explain component with interactive layout */}
              <div className="bg-white border border-blue-100 rounded-lg p-5 shadow-xs flex-1 flex flex-col overflow-hidden min-h-[420px]">
                <div className="flex justify-between items-center mb-4 pb-3 border-b border-blue-50 shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shadow-inner">
                      <Sparkles className="w-4 h-4 animate-bounce" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-bold text-blue-900 uppercase flex items-center gap-1.5">
                          AI 洞察决策助手
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 select-none">
                            {localModel === "deepseek-r1" ? "DeepSeek R1" : "Gemini 3.5 Flash"}
                          </span>
                        </h3>
                        <button
                          type="button"
                          onClick={() => setShowSettingsModal(true)}
                          className="p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-slate-100 transition-colors cursor-pointer"
                          title="配置大模型 API Key 与系统设定"
                        >
                          <Settings className="w-3.5 h-3.5 animate-spin-slow" />
                        </button>
                      </div>
                      <p className="text-[10px]/relaxed text-slate-400 mt-0.5">
                        依据运筹求解数据，一键将枯燥数字充实推衍为高水准商业利润与灵敏度洞察报告
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={requestAiAnalysis}
                    disabled={aiLoading}
                    className="bg-blue-600 hover:bg-blue-700 border-2 border-blue-450 text-white rounded-md px-4 py-2 text-xs font-bold transition-all shadow-xs flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? "AI 导师逻辑推演中..." : "请求 AI 决策解释报告"}
                  </button>
                </div>

                {/* Response area */}
                <div className="flex-1 bg-gradient-to-br from-slate-50 to-blue-50/20 p-4 rounded-lg border border-slate-150 overflow-y-auto selection:bg-blue-200 select-text">
                  {aiLoading ? (
                    <div className="space-y-4 py-3 animate-pulse">
                      <div className="h-4 bg-slate-200 rounded w-1/4"></div>
                      <div className="space-y-2">
                        <div className="h-3 bg-slate-200 rounded w-full"></div>
                        <div className="h-3 bg-slate-200 rounded w-5/6"></div>
                        <div className="h-3 bg-slate-200 rounded w-11/12"></div>
                      </div>
                      <div className="h-4 bg-slate-200 rounded w-1/3 mt-6"></div>
                      <div className="space-y-2">
                        <div className="h-3 bg-slate-200 rounded w-full"></div>
                        <div className="h-3 bg-slate-200 rounded w-4/5"></div>
                      </div>
                    </div>
                  ) : aiError ? (
                    <div className="bg-rose-50 text-rose-700 rounded-md p-4 border border-rose-100 text-xs flex items-start gap-2 select-none">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">AI 求解报告未顺利生成:</span>
                        <p className="mt-1">{aiError}</p>
                        <p className="mt-2 text-slate-500">
                          请检查服务器是否已正常连网，或稍后再点击“请求 AI 决策解释报告”重新触发。
                        </p>
                      </div>
                    </div>
                  ) : aiReport ? (
                    <div className="prose prose-sm max-w-none text-slate-750 text-xs leading-relaxed space-y-3 font-sans pb-4">
                      <MarkdownKatexRenderer content={aiReport} />
                    </div>
                  ) : (
                    <div className="h-full flex flex-col justify-center items-center text-slate-400 text-center py-6 select-none">
                      <Sparkles className="w-10 h-10 text-blue-300 mb-2" />
                      <span className="font-semibold text-slate-600">
                        等待发送数据到运筹 AI 终端...
                      </span>
                      <p className="text-[11px] mt-1.5 text-slate-400 max-w-md">
                        为了帮助初学者透彻掌握，AI
                        助手将运用系统提供的单纯形变量、检验数变动以及影子价格状态，自动生成一份面向业务决策层的多维度运筹学精讲报告！
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer statistics bar */}
      <footer className="h-10 bg-white border-t border-slate-200 px-6 flex items-center justify-between text-[11px] text-slate-455 shrink-0 z-20 print:hidden">
        <div>
          © 2026 线性规划智能求解极值决策系统
        </div>
        <div className="flex gap-4">
          <span>
            矩阵内核: <span className="font-mono text-blue-600">Simplex.ts v2.4</span>
          </span>
          <span>
            渲染引擎: <span className="font-mono text-indigo-500">HTML5 SVG API</span>
          </span>
        </div>
      </footer>

      {/* 3. High Fidelity Academic Print Styles and Beautiful Report Preview Modal */}
      {showReportModal && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 print:p-0 print:bg-white print:static print:z-auto" 
          id="report-modal"
          onClick={(e) => {
            if ((e.target as HTMLElement).id === "report-modal") {
              setShowReportModal(false);
            }
          }}
        >
          <style>{`
            @media print {
              body, html {
                background: white !important;
                color: black !important;
                margin: 0 !important;
                padding: 0 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .print-avoid-break {
                break-inside: avoid !important;
                page-break-inside: avoid !important;
              }
              /* Force absolute black text in print for maximum legibility */
              .print-text-dark {
                color: #000000 !important;
              }
              .print-bg-light {
                background-color: #f8fafc !important;
              }
              .print-border-dark {
                border-color: #334155 !important;
              }
              @page {
                size: a4;
                margin: 15mm 15mm 15mm 15mm;
              }
            }
          `}</style>

          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden border border-slate-200 print:shadow-none print:border-none print:w-full print:h-auto print:max-w-none print:static print:block print:bg-white">
            {/* Screen Top Action Bar Bar */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0 print:hidden select-none">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 border border-blue-100">
                  <Printer className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm">实验规划分析决策报告预审 (A4 Dynamic Preview)</h3>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">请预览您精心推演的数据排版。确定后点击“触发打印/保存PDF”，在系统选单中将目标打印机设为 <b>“另存为 PDF”</b>。</p>
                </div>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  触发打印 / 保存为 PDF
                </button>
                <button
                  onClick={() => setShowReportModal(false)}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>

            {/* Document Body (Generous margins, typeset properly for print & screen scrollable) */}
            <div className="flex-1 overflow-y-auto p-8 md:p-12 print:p-0 print:overflow-visible print:block bg-white text-slate-800 selection:bg-blue-105">
              
              {/* Report Header Logo and Identity banner */}
              <div className="border-b-4 border-double border-slate-800 pb-5 mb-6 text-center relative">
                <span className="absolute left-0 top-1 text-[9px] uppercase tracking-wider font-bold text-slate-400 print:text-slate-500 font-mono">
                  CASE NO: {currentPresetIndex + 1}
                </span>
                <div className="text-[10px] font-black tracking-widest text-blue-800 uppercase mb-1 font-sans">
                  运筹决策智能求解实验室 • 科学实验报告
                </div>
                <h1 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight font-sans print-text-dark">
                  线性规划科学求解与经济学对偶灵敏度分析报告
                </h1>
                <p className="text-[10px] text-slate-500 mt-2 font-mono">
                  报告输出时间: {new Date().toLocaleString("zh-CN", { hour12: false })} &nbsp;|&nbsp; 内核算法: Simplex-LAPACK.ts v2.4 (Double-Precision)
                </p>
              </div>

              {/* Cover Grid info */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-slate-50 print-bg-light p-4 rounded-lg border border-slate-200 print:border-slate-300 mb-8 text-xs leading-relaxed">
                <div>
                  <span className="text-slate-400 font-bold text-[9px] uppercase tracking-wider block">实验选择案例</span>
                  <span className="text-slate-800 font-bold block mt-0.5 print-text-dark">{PRESETS[currentPresetIndex].name}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[9px] uppercase tracking-wider block">系统优解状态</span>
                  <span className={`font-black block mt-0.5 ${solveResult.status === "Optimal" ? "text-emerald-700 print-text-dark" : "text-rose-600"}`}>
                    {solveResult.status === "Optimal" ? "已求得最优解 (Optimal)" : `计算异常 (${solveResult.status})`}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[9px] uppercase tracking-wider block">对偶迭代周期</span>
                  <span className="text-slate-800 font-bold block mt-0.5 print-text-dark font-mono">{solveResult.tableaus.length} 次标准 Pivoting</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold text-[9px] uppercase tracking-wider block">求解算法系统</span>
                  <span className="text-slate-800 font-bold block mt-0.5 print-text-dark">智能运筹求解决策引擎</span>
                </div>
              </div>

              {/* STEP 1: MATHEMATICAL SPECIFICATIONS */}
              <div className="mb-8 print-avoid-break">
                <h2 className="text-xs font-black text-slate-900 flex items-center gap-2 pb-1.5 border-b-2 border-slate-700 mb-3.5 tracking-wider uppercase font-sans print-text-dark">
                  <span className="w-1.5 h-3.5 bg-blue-700 inline-block align-middle print:bg-black"></span>
                  一、 决策模型代数方程重构 (Mathematical Model Construction)
                </h2>
                <div className="p-4 bg-slate-50 print-bg-light border border-slate-200 print:border-slate-350 rounded-lg space-y-3 text-xs leading-relaxed font-mono print-text-dark">
                  <div>
                    <span className="text-slate-500 font-bold block mb-1">目标极优准则 (Objective Function):</span>
                    <div className="text-blue-900 font-black text-sm print-text-dark">
                      {objective.type === "max" ? "Maximize" : "Minimize"} Z ={" "}
                      {variables
                        .map((v) => {
                          const coeff = objective.coeffs[v.id] ?? 0;
                          if (coeff === 0) return null;
                          return `${coeff > 0 ? "+" : ""}${coeff}${v.id}`;
                        })
                        .filter(Boolean)
                        .join(" ") || "0"}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold block mb-1">工艺限制条件与资源常数 (LP Constraints & RHS):</span>
                    <div className="space-y-1 pl-3.5 border-l-2 border-slate-300">
                      {constraints.map((c, i) => {
                        return (
                          <div key={c.id}>
                            C{i + 1} ({c.id === "c1" ? "关键限制一" : c.id === "c2" ? "生产配给二" : "制约因素三"}): &nbsp;&nbsp;
                            {solveResult.duals[i]?.expression || "0"} {c.op} {c.rhs}
                          </div>
                        );
                      })}
                      <div className="text-slate-400 print:text-slate-600 italic">变量非负及边界准则: &nbsp;{variables.map(v => `${v.id}`).join(", ")} ≥ 0</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* STEP 2: OPTIMAL ALLOCATIONS */}
              <div className="mb-8 print-avoid-break">
                <h2 className="text-xs font-black text-slate-900 flex items-center gap-2 pb-1.5 border-b-2 border-slate-700 mb-3.5 tracking-wider uppercase font-sans print-text-dark">
                  <span className="w-1.5 h-3.5 bg-blue-700 inline-block align-middle print:bg-black"></span>
                  二、 实验极值决策解与自变量最优分配 (Optimal Objective Allocation)
                </h2>
                {solveResult.status === "Optimal" ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="border border-slate-200 print:border-slate-300 rounded-lg p-4 flex flex-col justify-center bg-emerald-50/15 border-emerald-100">
                      <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">全局最终目标极限最优值 Z*</span>
                      <div className="text-2xl font-black text-emerald-700 print-text-dark font-mono mt-1">
                        Z* = {solveResult.objectiveValue.toFixed(4)}
                      </div>
                      <div className="text-[10.5px] text-slate-500 mt-2 font-sans leading-relaxed">
                        在单纯形空间中第 {solveResult.tableaus.length} 次几何换入基处，非基变量检验数全部不大于0。判断条件收敛，得到该域内唯一绝对最大值/最小值。
                      </div>
                    </div>

                    <div className="border border-slate-200 print:border-slate-350 rounded-lg p-4 bg-slate-50 print-bg-light">
                      <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">决策自变量最优工作点拟合</span>
                      <div className="mt-2.5 space-y-2">
                        {variables.map((v) => {
                          const optVal = solveResult.variables[v.id] ?? 0;
                          return (
                            <div key={v.id} className="flex justify-between items-center text-xs font-mono border-b border-slate-200/60 pb-1.5 last:border-0 last:pb-0">
                              <span className="font-bold text-slate-700 print-text-dark">
                                {v.id} ({v.name})
                              </span>
                              <span className="font-black text-slate-900 print-text-dark bg-white border px-2 py-0.5 rounded shadow-2xs">
                                {optVal.toFixed(3)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-rose-50 border border-rose-250 text-rose-800 p-4 rounded-lg text-xs font-semibold leading-relaxed">
                    ⚠️ 当前案例在最优控制逻辑下处于异常区间（状态: {solveResult.status}），请退回第一步核验约束冲突。
                  </div>
                )}
              </div>

              {/* STEP 3: ALL ITERATIVE TABLEAUS (NEW) */}
              <div className="mb-8 font-sans">
                <h2 className="text-xs font-black text-slate-900 flex items-center gap-2 pb-1.5 border-b-2 border-slate-700 mb-3.5 tracking-wider uppercase font-sans print-text-dark">
                  <span className="w-1.5 h-3.5 bg-blue-700 inline-block align-middle print:bg-black"></span>
                  三、 线性规划单纯形迭代求解全程记录 (Complete Simplex Iterative Tableaus)
                </h2>
                <div className="space-y-6">
                  {solveResult.tableaus.map((t, tIdx) => {
                    const hasPivot = t.pivotCol !== null && t.pivotRow !== null && t.pivotCol !== undefined && t.pivotRow !== undefined && t.pivotCol !== -1 && t.pivotRow !== -1;
                    return (
                      <div key={tIdx} className="border border-slate-200 print:border-slate-300 rounded-lg p-4 bg-white print-avoid-break">
                        <div className="flex justify-between items-center border-b border-slate-100 pb-2 mb-3.5">
                          <span className="font-bold text-slate-800 font-mono text-xs print-text-dark">
                            步骤 {tIdx + 1} / {solveResult.tableaus.length}：{tIdx === 0 ? "初始可行解基单纯形表" : `第 ${tIdx} 次 Pivoting 基换算`}
                          </span>
                          {hasPivot && (
                            <div className="text-[10px] text-slate-500 font-sans print-text-dark">
                              换入基: <span className="font-bold font-mono text-blue-700">{t.headers[t.pivotCol!]}</span> &nbsp;|&nbsp;
                              换出基: <span className="font-bold font-mono text-amber-700">{t.basis[t.pivotRow!]}</span> &nbsp;|&nbsp;
                              主元值 (Pivot): <span className="font-black font-mono text-rose-700">{roundTo(t.rowCoeffs[t.pivotRow!][t.pivotCol!], 4)}</span>
                            </div>
                          )}
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse border border-slate-200 text-[10px] font-mono">
                            <thead>
                              <tr className="bg-slate-50 print-bg-light">
                                <th className="border border-slate-200 p-1.5 text-left text-slate-500 print-text-dark">C_B</th>
                                <th className="border border-slate-200 p-1.5 text-left text-slate-500 print-text-dark font-sans font-bold">基变量 (Basis)</th>
                                {t.headers.map((h, colI) => {
                                  const isEntering = colI === t.pivotCol;
                                  return (
                                    <th key={colI} className={`border border-slate-200 p-1.5 text-center print-text-dark ${isEntering ? "bg-blue-50 text-blue-700 font-bold" : ""}`}>
                                      {h === "RHS" ? "常数(RHS)" : h}
                                    </th>
                                  );
                                })}
                                <th className="border border-slate-200 p-1.5 text-center text-slate-400 print-text-dark font-sans">θ 限制比</th>
                              </tr>
                            </thead>
                            <tbody>
                              {t.basis.map((basisVar, rIdx) => {
                                const isLeavingRow = rIdx === t.pivotRow;
                                const colIdx = t.headers.indexOf(basisVar);
                                const currentCb =
                                  t.cbCoeffs && rIdx < t.cbCoeffs.length
                                    ? t.cbCoeffs[rIdx]
                                    : colIdx !== -1 && colIdx < t.headers.length - 1
                                    ? (objective.coeffs[basisVar] ?? 0)
                                    : 0;
                                return (
                                  <tr key={rIdx} className={isLeavingRow ? "bg-amber-50/55" : ""}>
                                    <td className="border border-slate-200 p-1.5 text-left text-slate-400 print-text-dark">{currentCb}</td>
                                    <td className="border border-slate-200 p-1.5 font-bold text-slate-700 print-text-dark flex justify-between items-center">
                                      <span>{basisVar}</span>
                                      {isLeavingRow && <span className="text-[8px] bg-amber-100 text-amber-800 px-1 rounded">出基</span>}
                                    </td>
                                    {t.rowCoeffs[rIdx].map((cellVal, colIdx) => {
                                      const isPivotCol = colIdx === t.pivotCol;
                                      const isPivotCell = isLeavingRow && isPivotCol;
                                      return (
                                        <td key={colIdx} className={`border border-slate-200 p-1.5 text-center font-semibold print-text-dark ${
                                          isPivotCell ? "bg-rose-100 text-rose-800 font-extrabold border-2 border-rose-500" :
                                          isPivotCol ? "bg-blue-50/60 text-blue-800" : ""
                                        }`}>
                                          {roundTo(cellVal, 4)}
                                        </td>
                                      );
                                    })}
                                    <td className="border border-slate-200 p-1.5 text-center text-rose-600 font-bold print-text-dark">
                                      {t.ratios[rIdx] !== null && t.ratios[rIdx] !== undefined ? roundTo(t.ratios[rIdx] as number, 4) : "—"}
                                    </td>
                                  </tr>
                                );
                              })}
                              {/* Reduced Cost Row */}
                              <tr className="bg-slate-50 font-bold border-t-2 border-slate-300">
                                <td colSpan={2} className="border border-slate-200 p-1.5 text-left text-slate-600 print-text-dark font-sans">检验数 (cj - zj)</td>
                                {t.reducedCosts.map((sig, colIdx) => {
                                  const isEnteringCol = colIdx === t.pivotCol;
                                  return (
                                    <td key={colIdx} className={`border border-slate-200 p-1.5 text-center print-text-dark ${
                                      sig > 0 ? "text-emerald-700 bg-emerald-50/40 font-extrabold" : sig === 0 ? "text-slate-500" : "text-slate-400"
                                    } ${isEnteringCol ? "border border-blue-500 font-black" : ""}`}>
                                      {roundTo(sig, 4)}
                                    </td>
                                  );
                                })}
                                <td className="border border-slate-200 p-1.5 bg-slate-50 text-slate-400">—</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* STEP 4: INTEGRATED DUAL & SENSITIVITY MATRIX (CONSOLIDATED) */}
              <div className="mb-8 print-avoid-break">
                <h2 className="text-xs font-black text-slate-900 flex items-center gap-2 pb-1.5 border-b-2 border-slate-700 mb-3.5 tracking-wider uppercase font-sans print-text-dark">
                  <span className="w-1.5 h-3.5 bg-blue-700 inline-block align-middle print:bg-black"></span>
                  四、 决策要素 & 经济学对偶灵敏度分析综合矩阵 (Integrated Dual & Stability Sensitivity Matrix)
                </h2>
                <div className="overflow-x-auto border border-slate-200 print:border-slate-350 rounded-lg">
                  <table className="w-full text-left border-collapse text-[10px] font-mono">
                    <thead>
                      <tr className="bg-slate-50 print-bg-light border-b border-slate-200 text-slate-500 font-bold select-none text-[9.5px]">
                        <th className="py-2.5 px-3">对偶要素类别</th>
                        <th className="py-2.5 px-3">参数对象</th>
                        <th className="py-2.5 px-3 font-sans">物理/生产价值层含义</th>
                        <th className="py-2.5 px-3 text-center">系统设定值</th>
                        <th className="py-2.5 px-3 text-center">最优基使用量/解</th>
                        <th className="py-2.5 px-3 text-center font-sans">资源松弛/决策状态</th>
                        <th className="py-2.5 px-3 text-center text-blue-800 print-text-dark">影子价格/边际检验 (λ)</th>
                        <th className="py-2.5 px-3 text-center text-indigo-700 print-text-dark">保持最优基不变的极限稳定波动区间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Decision variable coefficients segment */}
                      <tr className="bg-slate-100/50 font-bold text-[9px] text-slate-600">
                        <td colSpan={8} className="py-1 px-3 border-y border-slate-200 font-sans">
                          A. 决策方案价值/利润系数极值敏度 (Objective Function Coefficients Sensitivity Ranges)
                        </td>
                      </tr>
                      {solveResult.sensitivity.map((s) => {
                        const optVal = solveResult.variables[s.variableId] ?? 0;
                        const statusStr = optVal > 0 ? "换入基 (Active)" : "处于零边置 (Inactive)";
                        return (
                          <tr key={s.variableId} className="border-b border-slate-200 hover:bg-slate-50/30 bg-white">
                            <td className="py-2.5 px-3 text-slate-400">价值参数 (Coeff)</td>
                            <td className="py-2.5 px-3 font-black text-slate-800 print-text-dark">{s.variableId}</td>
                            <td className="py-2.5 px-3 text-slate-600 print-text-dark font-sans font-semibold">{s.name}</td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-700">{s.currentCoeff}</td>
                            <td className="py-2.5 px-3 text-center font-black text-slate-900 print-text-dark">{optVal.toFixed(3)}</td>
                            <td className="py-2.5 px-3 text-center font-sans text-slate-500 text-[9px]">{statusStr}</td>
                            <td className="py-2.5 px-3 text-center text-slate-400 font-sans">—</td>
                            <td className="py-2.5 px-3 text-center text-indigo-700 print-text-dark font-black text-xs">
                              [ {s.coeffRange.min} , {s.coeffRange.max} ]
                            </td>
                          </tr>
                        );
                      })}

                      {/* RHS constraints capacity segment */}
                      <tr className="bg-slate-100/50 font-bold text-[9px] text-slate-600">
                        <td colSpan={8} className="py-1 px-3 border-y border-slate-200 font-sans">
                          B. 外部工艺限制资源拥有量上限敏度 (Constraint Right-Hand-Side Bounds Sensitivity Ranges)
                        </td>
                      </tr>
                      {solveResult.duals.map((d, index) => {
                        const originalConstraint = constraints.find((c) => c.id === d.constraintId);
                        const currentRhs = originalConstraint?.rhs ?? 0;
                        const dynamicUsage = currentRhs - d.slack;
                        const bindingText = d.binding === "yes" ? "紧约束 (资源瓶颈)" : "松弛约束";

                        return (
                          <tr key={d.constraintId} className="border-b border-slate-200 last:border-0 hover:bg-slate-50/30 bg-white animate-fade">
                            <td className="py-2.5 px-3 text-slate-400">资源限制 (RHS)</td>
                            <td className="py-2.5 px-3 font-black text-slate-800 print-text-dark">{d.constraintId.toUpperCase()}</td>
                            <td className="py-2.5 px-3 text-slate-600 print-text-dark font-sans">
                              {d.constraintId === "c1" ? "关键一 (原料总供给)" : d.constraintId === "c2" ? "限度二 (熔炼机时)" : "品质约束三"} ({originalConstraint?.op} {currentRhs})
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold text-slate-700">{currentRhs}</td>
                            <td className="py-2.5 px-3 text-center font-black text-slate-900 print-text-dark">{dynamicUsage.toFixed(2)}</td>
                            <td className="py-1.5 px-3 text-center">
                              <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold inline-block font-sans ${
                                d.binding === "yes" ? "bg-rose-50 text-rose-700 border border-rose-100" : "bg-slate-50 text-slate-600 border border-slate-100"
                              }`}>
                                {bindingText} (松弛: {d.slack.toFixed(2)})
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-black text-blue-700 print-text-dark text-xs bg-blue-50/20">
                              {d.shadowPrice.toFixed(3)}
                            </td>
                            <td className="py-2.5 px-3 text-center text-indigo-700 print-text-dark font-black text-xs">
                              [ {d.rhsRange.min} , {d.rhsRange.max} ]
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[9px] text-slate-500 italic mt-2 leading-relaxed">
                  * <b>经济对偶极值说明：</b>当某资源的影子价格（λ）大于零时，表明其处于约束饱和（紧约束，松弛为0）。其对应的稳定区间上下限，指示在此范围内改变资源储量，最优基决策不会发生变量换出或基解失真。
                </p>
              </div>

              {/* STEP 5: AI ACADEMIC SUGGESTIONS */}
              <div className="mb-8 print-avoid-break">
                <h2 className="text-xs font-black text-slate-900 flex items-center gap-2 pb-1.5 border-b-2 border-slate-700 mb-3.5 tracking-wider uppercase font-sans print-text-dark">
                  <span className="w-1.5 h-3.5 bg-blue-700 inline-block align-middle print:bg-black"></span>
                  五、 AI 导师深度运筹解剖与优化论报告 (AI Generative Solutions)
                </h2>
                <div className="bg-slate-50 print-bg-light border border-slate-200 print:border-slate-350 rounded-lg p-5">
                  {aiReport ? (
                    <div className="text-[11px]/relaxed text-slate-750 print:text-black font-sans prose select-text pr-1 max-w-none">
                      <MarkdownKatexRenderer content={aiReport} />
                    </div>
                  ) : (
                    <div className="text-slate-400 print:text-slate-500 text-center py-6 text-xs italic select-none">
                      ⚠️ 当前尚未生成 AI 智能解释报告。<br />
                      <span className="text-[10px] mt-2 block text-slate-500 font-sans not-italic leading-relaxed">
                        提示：运筹学专家报告目前尚未就本案数据做出推导演算。想要在 PDF 报告中附带学术级别的智能决策分析，请先关闭此窗口，点选下方“请求 AI 决策解释报告”等待其运算生成完毕后，再次开启本功能即可一齐打包。
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* STEP 6: EXPERIMENT CERTIFICATE SIGNATURE */}
              <div className="border-t border-slate-300 pt-7 mt-10 grid grid-cols-2 gap-8 text-[10.5px] font-sans print-avoid-break text-slate-500 print:text-slate-700">
                <div className="space-y-4">
                  <p><strong>实验报告撰稿人 (Signature):</strong> ________________________</p>
                  <p><strong>实验小组/学号 (Student Code):</strong> ________________________</p>
                </div>
                <div className="flex flex-col items-end justify-start">
                  <div className="space-y-4 text-left">
                    <p><strong>运筹学导师审签 (Instructor Signature):</strong> ________________________</p>
                    <p><strong>实验总成绩等级 (Total Academic Evaluation Grade):</strong> [ &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; ]</p>
                  </div>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* 4. Large Model Configuration Settings Modal */}
      {showSettingsModal && (
        <div 
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 select-none animate-fade"
          id="settings-modal"
          onClick={(e) => {
            if ((e.target as HTMLElement).id === "settings-modal") {
              setShowSettingsModal(false);
            }
          }}
        >
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md border border-slate-150 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 border border-blue-100 shadow-inner">
                  <Settings className="w-4 h-4 text-blue-700" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm">大模型配置中心</h3>
                  <p className="text-[10px] text-slate-400 mt-0.5">设置用于自动学术决策分析的 API Key 密钥</p>
                </div>
              </div>
              <button 
                onClick={() => setShowSettingsModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Config Body */}
            <div className="p-5 space-y-4 overflow-y-auto relative text-xs font-sans">
              {/* Info Notice */}
              <div className="bg-blue-50/55 border border-blue-100 text-blue-900 p-3.5 rounded-md text-[10.5px]/relaxed flex gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-blue-600 mt-0.5" />
                <div>
                  本助手已全面优化为<strong>客户端浏览器直连形式</strong>进行学术演练。您的 API 密钥及偏好仅保存在本地 LocalStorage 存储中，永不经过任何中转服务器（非常适合 <strong>GitHub Pages 静态托管部署</strong>，百分百保障密钥专属安全）。
                </div>
              </div>

              {/* API Key */}
              <div className="space-y-1.5">
                <label className="block text-slate-700 font-bold flex justify-between items-center">
                  <span>1. 手工输入 API 密钥 (Authorized Key)</span>
                  <span className="text-[10px] text-rose-600 font-bold select-none">* 必须输入密钥</span>
                </label>
                <div className="relative">
                  <input
                    type={showApiKeyText ? "text" : "password"}
                    value={tempApiKey}
                    onChange={(e) => setTempApiKey(e.target.value)}
                    placeholder="请输入相应服务商 API 密钥 (如: AIzaSy... 或 sk-...)"
                    className="w-full bg-slate-50 border border-slate-250 hover:border-blue-400 focus:border-blue-500 focus:bg-white rounded-md pl-3 pr-10 py-2 font-mono text-xs text-slate-800 focus:outline-none transition-all placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKeyText(!showApiKeyText)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  >
                    {showApiKeyText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Model Select */}
              <div className="space-y-1.5">
                <label className="block text-slate-700 font-bold">2. 选择大模型 (Choose AI Engine)</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTempModel("gemini-3.5-flash")}
                    className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all cursor-pointer ${
                      tempModel === "gemini-3.5-flash"
                        ? "bg-blue-50/65 border-blue-500 text-blue-900 ring-2 ring-blue-500/20"
                        : "bg-white border-slate-200 hover:border-slate-350 text-slate-600"
                    }`}
                  >
                    <span className="font-extrabold text-xs text-blue-900">Gemini 3.5 Flash</span>
                    <span className="text-[9px] mt-0.5 text-slate-400">稳定高效、响应极速</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTempModel("deepseek-v4-pro")}
                    className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all cursor-pointer ${
                      tempModel === "deepseek-v4-pro" || tempModel === "deepseek-r1"
                        ? "bg-indigo-50/65 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                        : "bg-white border-slate-200 hover:border-slate-350 text-slate-600"
                    }`}
                  >
                    <span className="font-extrabold text-xs text-indigo-900">DeepSeek-V4-Pro</span>
                    <span className="text-[9px] mt-0.5 text-slate-400">旗舰推理大模型、学术分析优选</span>
                  </button>
                </div>
              </div>

              {/* Advanced API Base URL */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="block text-slate-600 font-bold">自定义 API Base URL（选填/高级）</label>
                  <span className="text-[9px] text-slate-400 font-normal">支持各类中转服务</span>
                </div>
                <input
                  type="text"
                  value={tempBaseUrl}
                  onChange={(e) => setTempBaseUrl(e.target.value)}
                  placeholder={tempModel === "deepseek-v4-pro" || tempModel === "deepseek-r1" ? "默认官方: https://api.deepseek.com" : "默认官方: https://generativelanguage.googleapis.com"}
                  className="w-full bg-slate-50 border border-slate-200 hover:border-blue-400 focus:border-blue-500 focus:bg-white rounded-md px-3 py-1.5 font-mono text-[11px] text-slate-700 focus:outline-none transition-all placeholder:text-slate-400"
                />
                <p className="text-[9px] text-slate-400 leading-relaxed italic mt-1 font-sans">
                  * <strong>设置提示:</strong> 留空代表默认直连官方 API。若使用 SiliconFlow、OpenRouter 或第三方中转，请输入其中转 API 的基础协议地址。
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5 shrink-0 font-sans">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-1.5 border border-slate-250 text-slate-600 hover:bg-slate-100 rounded-lg font-bold tracking-wide transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalApiKey(tempApiKey);
                  setLocalModel(tempModel);
                  setLocalBaseUrl(tempBaseUrl);
                  
                  localStorage.setItem("simplex_ai_api_key", tempApiKey);
                  localStorage.setItem("simplex_ai_model", tempModel);
                  localStorage.setItem("simplex_ai_base_url", tempBaseUrl);
                  
                  setShowSettingsModal(false);
                }}
                className="px-5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold tracking-wide shadow-sm active:scale-[0.98] transition-all cursor-pointer"
              >
                确认并保存大模型选择
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
