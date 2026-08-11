import React, { useState, useMemo } from "react";
import { Copy, Check, Info, FileCode, Eye } from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { LPVariable, LPConstraint, LPObjective } from "../types";

interface ModelLatexPreviewProps {
  variables: LPVariable[];
  objective: LPObjective;
  constraints: LPConstraint[];
}

export default function ModelLatexPreview({
  variables,
  objective,
  constraints,
}: ModelLatexPreviewProps) {
  const [latexMode, setLatexMode] = useState<"standard" | "annotated">("standard");
  const [copied, setCopied] = useState<boolean>(false);

  // 1. Generate standard or annotated latex code
  const generatedLatex = useMemo(() => {
    const latexVar = (id: string, name: string) => {
      // replace x1 with x_{1}, y12 with y_{12}
      const baseSub = id.replace(/([a-zA-Z]+)(\d+)/g, "$1_{$2}");
      if (latexMode === "annotated") {
        const cleanLabel = name.replace(/\(x_\d+\)/g, "").trim();
        return `${baseSub}\\ \\text{(${cleanLabel})}`;
      }
      return baseSub;
    };

    const formatLhs = (coeffs: Record<string, number>) => {
      const terms: string[] = [];
      variables.forEach((v) => {
        const val = coeffs[v.id];
        if (val === undefined || val === null || isNaN(val)) return;
        
        let termStr = "";
        if (val === 1) {
          termStr = latexVar(v.id, v.name);
        } else if (val === -1) {
          termStr = `-${latexVar(v.id, v.name)}`;
        } else {
          termStr = `${val}${latexVar(v.id, v.name)}`;
        }
        terms.push(termStr);
      });

      if (terms.length === 0) return "0";
      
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
      return expr;
    };

    const objType = objective.type === "max" ? "\\max" : "\\min";
    const objExpr = formatLhs(objective.coeffs);

    const latexLines: string[] = [];
    latexLines.push(`\\begin{aligned}`);

    if (latexMode === "standard") {
      latexLines.push(`${objType} \\quad & Z = ${objExpr} \\\\`);
      constraints.forEach((c) => {
        const lhs = formatLhs(c.lhsCoeffs);
        const op = c.op === "<=" ? "\\le" : c.op === ">=" ? "\\ge" : "=";
        latexLines.push(`\\text{s.t.} \\quad & ${lhs} ${op} ${c.rhs} \\\\`);
      });
      const nonNegVars = variables.map((v) => v.id.replace(/([a-zA-Z]+)(\d+)/g, "$1_{$2}")).join(", ");
      latexLines.push(`& ${nonNegVars} \\ge 0`);
    } else {
      latexLines.push(`${objType} \\quad & Z = ${objExpr} && \\text{(目标函数 - ${objective.type === "max" ? "最大化预期收益" : "最小化总成本"})}\\\\`);
      constraints.forEach((c, idx) => {
        const lhs = formatLhs(c.lhsCoeffs);
        const op = c.op === "<=" ? "\\le" : c.op === ">=" ? "\\ge" : "=";
        const desc = c.name ? c.name : `约束限制条件 ${idx + 1}`;
        latexLines.push(`\\text{s.t.} \\quad & ${lhs} ${op} ${c.rhs} && \\text{(${desc})} \\\\`);
      });
      variables.forEach((v) => {
        const varTex = v.id.replace(/([a-zA-Z]+)(\d+)/g, "$1_{$2}");
        const cleanLabel = v.name.replace(/\(x_\d+\)/g, "").trim();
        latexLines.push(`& ${varTex} \\ge 0 && \\text{(${cleanLabel}非负制约)} \\\\`);
      });
      // Trim trailing \\ if necessary
      const lastLine = latexLines[latexLines.length - 1];
      if (lastLine.endsWith(" \\\\")) {
        latexLines[latexLines.length - 1] = lastLine.slice(0, -3);
      }
    }

    latexLines.push(`\\end{aligned}`);
    return latexLines.join("\n");
  }, [variables, objective, constraints, latexMode]);

  // 2. Render LaTeX equation to markup
  const renderedLatexHtml = useMemo(() => {
    try {
      return katex.renderToString(generatedLatex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch (err) {
      console.error("LaTeX compilation issues", err);
      return `<div class="text-rose-500 font-mono text-center py-2">LaTeX公式渲染异常，请检查模型参数</div>`;
    }
  }, [generatedLatex]);

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedLatex);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id="latex-preview-card" className="bg-white border border-slate-200 rounded-lg p-5 shadow-xs flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center pb-3 border-b border-slate-100 gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
            <FileCode className="w-4.5 h-4.5 text-indigo-600" />
            ④ 数学规划模型实时 LaTeX 预览与源码复制 (LP Model LaTeX Formulation)
          </h2>
          <p className="text-[11.5px] text-slate-400 mt-0.5">
            实时翻译为 Overleaf 学术排版级公式，支持一键复制代码用于课程实验报告撰写
          </p>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded border border-slate-250 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setLatexMode("standard")}
            className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all cursor-pointer ${
              latexMode === "standard"
                ? "bg-white text-indigo-700 shadow-3xs"
                : "text-slate-600 hover:text-slate-800"
            }`}
          >
            学术标准式
          </button>
          <button
            type="button"
            onClick={() => setLatexMode("annotated")}
            className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all cursor-pointer ${
              latexMode === "annotated"
                ? "bg-white text-indigo-700 shadow-3xs"
                : "text-slate-600 hover:text-slate-800"
            }`}
          >
            业务注释式
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Rendered Math display container */}
        <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col justify-center relative min-h-[160px]">
          <div className="absolute top-2 left-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 bg-white px-1.5 py-0.5 rounded border border-slate-200 shadow-4xs">
            <Eye className="w-3 h-3 text-slate-400" /> 实时排版预览
          </div>
          <div 
            className="overflow-x-auto py-5 select-all text-slate-800 text-center"
            dangerouslySetInnerHTML={{ __html: renderedLatexHtml }}
          />
        </div>

        {/* Source code container */}
        <div className="lg:col-span-5 bg-slate-900 rounded-lg p-3 relative flex flex-col justify-between font-mono text-[10px] text-slate-300 min-h-[160px] border border-slate-800 shadow-inner">
          <div className="flex justify-between items-center bg-slate-950 px-2 py-1.5 rounded border border-slate-800 mb-2">
            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">LaTeX Source Code</span>
            <button
              type="button"
              onClick={handleCopy}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 font-sans text-[10px] font-black transition-all ${
                copied
                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                  : "bg-indigo-600/90 text-white hover:bg-indigo-600 border border-transparent shadow-2xs cursor-pointer active:scale-95"
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" /> 已复制!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> 复制代码
                </>
              )}
            </button>
          </div>
          <pre className="flex-1 overflow-auto bg-transparent p-1.5 leading-relaxed text-indigo-350 whitespace-pre select-all max-h-[140px]">
            {generatedLatex}
          </pre>
          <div className="mt-2 text-[9px] text-slate-500 font-sans border-t border-slate-800/80 pt-1.5 flex items-center gap-1.5">
            <Info className="w-3 h-3 text-indigo-500 shrink-0" />
            <span>首选支持 Overleaf 等环境。可直接拷贝引入 <b>{"\\begin{aligned}..."}</b> 段落代码。</span>
          </div>
        </div>
      </div>
    </div>
  );
}
