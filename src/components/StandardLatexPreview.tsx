import React, { useState, useMemo } from "react";
import { Copy, Check, Info, FileCode, Eye, Shuffle } from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { LPVariable, LPConstraint, LPObjective } from "../types";

interface StandardLatexPreviewProps {
  variables: LPVariable[];
  objective: LPObjective;
  constraints: LPConstraint[];
}

export default function StandardLatexPreview({
  variables,
  objective,
  constraints,
}: StandardLatexPreviewProps) {
  const [previewMode, setPreviewMode] = useState<"algebraic" | "matrix" | "bilingual">("algebraic");
  const [copied, setCopied] = useState<boolean>(false);

  // Helper for formatting variables in LaTeX (e.g., x1 -> x_{1})
  const formatVarLatex = (id: string) => {
    return id.replace(/([a-zA-Z]+)(\d+)/g, "$1_{$2}");
  };

  // Generate the LaTeX source based on the selected mode
  const generatedLatex = useMemo(() => {
    const isMax = objective.type === "max";
    const objKeyword = isMax ? "\\max" : "\\min";

    // Helper to format LHS expression with proper plus/minus signs between terms
    const formatLhsExpr = (coeffs: Record<string, number>, additionalTerms: string[] = []) => {
      const terms: string[] = [];
      variables.forEach((v) => {
        const val = coeffs[v.id];
        if (val === undefined || val === null || isNaN(val) || val === 0) return;
        
        let termStr = "";
        if (val === 1) {
          termStr = formatVarLatex(v.id);
        } else if (val === -1) {
          termStr = `-${formatVarLatex(v.id)}`;
        } else {
          termStr = `${val}${formatVarLatex(v.id)}`;
        }
        terms.push(termStr);
      });

      let expr = "";
      terms.forEach((term, idx) => {
        if (idx === 0) {
          expr += term;
        } else {
          if (term.startsWith("-")) {
            expr += ` - ${term.slice(1)}`;
          } else {
            expr += ` + ${term}`;
          }
        }
      });

      if (expr === "") {
        expr = "0";
      }

      // Add additional terms (e.g., slack/surplus variables)
      additionalTerms.forEach((addTerm) => {
        const trimmed = addTerm.trim();
        if (!trimmed) return;
        
        if (expr === "0") {
          if (trimmed.startsWith("+")) {
            expr = trimmed.slice(1).trim();
          } else {
            expr = trimmed;
          }
        } else {
          if (trimmed.startsWith("+") || trimmed.startsWith("-")) {
            const sign = trimmed[0];
            const rest = trimmed.slice(1).trim();
            expr += ` ${sign} ${rest}`;
          } else {
            expr += ` + ${trimmed}`;
          }
        }
      });

      return expr;
    };

    // Calculate number of active slacks (slack/surplus)
    const slackList = constraints.map((c, idx) => {
      if (c.op === "=") return null;
      return {
        conId: c.id,
        index: idx + 1,
        sign: c.op === "<=" ? "+" : "-",
        op: c.op,
      };
    });

    // 2. Algebraic Mode LaTeX
    if (previewMode === "algebraic" || previewMode === "bilingual") {
      const additionalObjTerms: string[] = [];
      slackList.forEach((s) => {
        if (s) {
          additionalObjTerms.push(`+ 0s_{${s.index}}`);
        }
      });
      const objExpr = formatLhsExpr(objective.coeffs, additionalObjTerms);

      const latexLines: string[] = [];
      latexLines.push(`\\begin{aligned}`);
      
      if (previewMode === "algebraic") {
        latexLines.push(`${objKeyword} \\quad & Z = ${objExpr} \\\\`);
        
        constraints.forEach((c, idx) => {
          const additionalConTerms: string[] = [];
          const slack = slackList[idx];
          if (slack) {
            additionalConTerms.push(`${slack.sign} s_{${slack.index}}`);
          }
          const lhsExpr = formatLhsExpr(c.lhsCoeffs, additionalConTerms);
          latexLines.push(`\\text{s.t.} \\quad & ${lhsExpr} = ${c.rhs} \\\\`);
        });

        const allVars = [
          ...variables.map((v) => formatVarLatex(v.id)),
          ...slackList.filter(Boolean).map((s) => `s_{${s?.index}}`),
        ].join(", ");
        
        latexLines.push(`& ${allVars} \\ge 0`);
      } else {
        // Bilingual/Annotated Mode with rich textbook styling
        latexLines.push(`${objKeyword} \\quad & Z = ${objExpr} && \\text{(标准重构目标函数 - 引入零松弛/剩余常供价值)} \\\\`);
        
        constraints.forEach((c, idx) => {
          const additionalConTerms: string[] = [];
          const slack = slackList[idx];
          if (slack) {
            additionalConTerms.push(`${slack.sign} s_{${slack.index}}`);
          }
          const lhsExpr = formatLhsExpr(c.lhsCoeffs, additionalConTerms);
          const desc = c.name ? c.name : `约束 ${idx + 1}`;
          const slackDesc = slack
            ? ` (引入${slack.op === "<=" ? "松弛变量" : "剩余变量"} s_{${slack.index}} 转化为等式)`
            : " (等式约束，不引入松弛项)";
          latexLines.push(`\\text{s.t.} \\quad & ${lhsExpr} = ${c.rhs} && \\text{(${desc}${slackDesc})} \\\\`);
        });

        variables.forEach((v) => {
          const cleanLabel = v.name.replace(/\(x_\d+\)/g, "").trim();
          latexLines.push(`& ${formatVarLatex(v.id)} \\ge 0 && \\text{(${cleanLabel}非负制约)} \\\\`);
        });

        slackList.forEach((s) => {
          if (s) {
            const constraintDesc = constraints[s.index - 1]?.name || `约束条件 ${s.index}`;
            latexLines.push(`& s_{${s.index}} \\ge 0 && \\text{(${constraintDesc}所对应的松弛/剩余量保障)} \\\\`);
          }
        });

        // Trim trailing \\ if necessary
        const lastLength = latexLines.length;
        if (latexLines[lastLength - 1].endsWith(" \\\\")) {
          latexLines[lastLength - 1] = latexLines[lastLength - 1].slice(0, -3);
        }
      }

      latexLines.push(`\\end{aligned}`);
      return latexLines.join("\n");
    }

    // 3. Matrix & Vector Mode LaTeX
    // Format full explicit matrix mapping! Let's generate:
    // C_T, X, A, b
    const numVars = variables.length;
    const numSlacks = slackList.filter(Boolean).length;
    const activeSlacks = slackList.filter((s): s is NonNullable<typeof s> => s !== null);

    // X Vector
    const xElements = [
      ...variables.map((v) => formatVarLatex(v.id)),
      ...activeSlacks.map((s) => `s_{${s.index}}`)
    ];
    const xVectorTex = `\\mathbf{X} = \\begin{pmatrix} ${xElements.join(" \\\\ ")} \\end{pmatrix}`;

    // C^T Vector
    const cElements = [
      ...variables.map((v) => `${objective.coeffs[v.id] ?? 0}`),
      ...activeSlacks.map(() => "0")
    ];
    const cVectorTex = `\\mathbf{C}^T = \\begin{pmatrix} ${cElements.join(" & ")} \\end{pmatrix}`;

    // b Vector
    const bElements = constraints.map((c) => `${c.rhs}`);
    const bVectorTex = `\\mathbf{b} = \\begin{pmatrix} ${bElements.join(" \\\\ ")} \\end{pmatrix}`;

    // Matrix A
    const aRows: string[] = [];
    constraints.forEach((c, cIdx) => {
      const rowCoeffs: string[] = [];
      // original coefficients
      variables.forEach((v) => {
        rowCoeffs.push(`${c.lhsCoeffs[v.id] ?? 0}`);
      });
      // slack coefficients
      activeSlacks.forEach((s) => {
        if (s.index - 1 === cIdx) {
          rowCoeffs.push(s.sign === "+" ? "1" : "-1");
        } else {
          rowCoeffs.push("0");
        }
      });
      aRows.push(rowCoeffs.join(" & "));
    });
    const aMatrixTex = `\\mathbf{A} = \\begin{pmatrix} ${aRows.join(" \\\\ ")} \\end{pmatrix}`;

    const matrixLatex = [
      `\\begin{aligned}`,
      `\\text{目标向量表示:} \\quad & ${objKeyword} \\ Z = \\mathbf{C}^T \\mathbf{X} \\\\`,
      `\\text{矩阵约束方程:} \\quad & \\mathbf{A} \\mathbf{X} = \\mathbf{b} \\quad (\\mathbf{X} \\ge 0) \\\\`,
      `\\text{其中各系统矩阵为:} \\\\`,
      `& ${cVectorTex} \\\\`,
      `& ${xVectorTex} \\quad ${bVectorTex} \\\\`,
      `& ${aMatrixTex}`,
      `\\end{aligned}`
    ].join("\n");

    return matrixLatex;
  }, [variables, objective, constraints, previewMode]);

  // Convert to HTML
  const renderedLatexHtml = useMemo(() => {
    try {
      return katex.renderToString(generatedLatex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch (err) {
      console.error("LaTeX standard compilation issues", err);
      return `<div class="text-rose-500 font-mono text-center py-2">LaTeX公式编译失败，请确保重构参数有效</div>`;
    }
  }, [generatedLatex]);

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedLatex);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id="standard-form-latex-card" className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center pb-3 border-b border-slate-100 gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5 animate-fade-in">
            <Shuffle className="w-4.5 h-4.5 text-blue-600" />
            重构标准型 LaTeX 实时预览与报告源码复制 (Standard Form LaTeX Formulation)
          </h2>
          <p className="text-[11.5px] text-slate-400 mt-0.5">
            实时将已引入松弛/剩余边界变量后的等式方程系统转化为 LaTeX 模块，即拷即用
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded border border-slate-250 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setPreviewMode("algebraic")}
            className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all cursor-pointer ${
              previewMode === "algebraic"
                ? "bg-white text-blue-700 shadow-3xs"
                : "text-slate-600 hover:text-slate-800"
            }`}
          >
            重构等式组
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("matrix")}
            className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all cursor-pointer ${
              previewMode === "matrix"
                ? "bg-white text-blue-700 shadow-3xs"
                : "text-slate-600 hover:text-slate-800"
            }`}
          >
            矩阵向量集
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("bilingual")}
            className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all cursor-pointer ${
              previewMode === "bilingual"
                ? "bg-white text-blue-700 shadow-3xs"
                : "text-slate-600 hover:text-slate-800"
            }`}
          >
            带注释等式
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Rendered Equation container */}
        <div className="lg:col-span-7 bg-slate-50 border border-slate-250 rounded-lg p-4 flex flex-col justify-center relative min-h-[180px]">
          <div className="absolute top-2 left-2 text-[10px] font-bold text-slate-455 uppercase tracking-widest flex items-center gap-1 bg-white px-1.5 py-0.5 rounded border border-slate-205 shadow-4xs">
            <Eye className="w-3 h-3 text-blue-500" /> 标准型排版公式
          </div>
          <div 
            className="overflow-x-auto py-5 select-all text-slate-800 text-center"
            dangerouslySetInnerHTML={{ __html: renderedLatexHtml }}
          />
        </div>

        {/* KaTeX Copy Source area */}
        <div className="lg:col-span-5 bg-slate-900 rounded-lg p-3 relative flex flex-col justify-between font-mono text-[10px] text-zinc-300 min-h-[181px] border border-slate-800 shadow-md">
          <div className="flex justify-between items-center bg-slate-950 px-2 py-1.5 rounded border border-slate-800 mb-2">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">LaTeX Standard Code</span>
            <button
              type="button"
              onClick={handleCopy}
              className={`px-2.5 py-1 rounded inline-flex items-center gap-1 font-sans text-[10px] font-black transition-all ${
                copied
                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                  : "bg-blue-600 text-white hover:bg-blue-700 border border-transparent shadow-2xs cursor-pointer active:scale-95"
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" /> 已复制!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> 复制 LaTeX 源码
                </>
              )}
            </button>
          </div>
          <pre className="flex-1 overflow-auto bg-transparent p-1.5 leading-relaxed text-blue-200 whitespace-pre select-all max-h-[150px]">
            {generatedLatex}
          </pre>
          <div className="mt-2 text-[9px] text-slate-500 font-sans border-t border-slate-800/80 pt-1.5 flex items-center gap-1.5">
            <Info className="w-3 h-3 text-blue-500 shrink-0" />
            <span>完美兼容等式规范，适用于直接嵌入 {"$\\text{\\LaTeX}$"} 报告环境。</span>
          </div>
        </div>
      </div>
    </div>
  );
}
