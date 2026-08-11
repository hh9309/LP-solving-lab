import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));

  // API Route: AI Explanation of the LP Solve Process
  app.post("/api/gemini/explain", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
        return res.json({
          text: `### 💡 AI 导师提示：未配置 API 密钥
目前实验室处于【单机离线运行】模式。若想开启完整的 **AI 智能步骤剖析与业务决策洞察**，请在 AI Studio 右上角的 **Settings > Secrets** 菜单中添加您的 \`GEMINI_API_KEY\`。

不过别担心，实验室已为您生成了高精度的数学建模信息与单纯形求解步骤表，您可继续在下方查看详细的迭代和 Python 验证日志！`,
          noKey: true
        });
      }

      // Lazy check / instantiate the Gemini SDK
      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const { objective, variables, constraints, simplexSteps, optimalSolution } = req.body;

      const prompt = `
你是一位资深的运筹优化讲师与企业决策顾问。请针对以下线性规划问题进行深度解析与教学洞察：

【问题定义】
- 决策变量：
${JSON.stringify(variables, null, 2)}
- 目标函数：
${objective.type === "max" ? "最大化" : "最小化"} Z = ${objective.expression}
- 约束条件：
${constraints.map((c: any, index: number) => `(${index + 1}) ${c.expr}`).join("\n")}

【最终求解结果】
- 求解状态: ${optimalSolution.status}
- 最优目标函数值: Z = ${optimalSolution.objectiveValue}
- 决策变量最优取值: ${JSON.stringify(optimalSolution.variables, null, 2)}
- 约束紧约性（Binding Status）及松弛度（Slack/Surplus）:
${JSON.stringify(optimalSolution.constraints, null, 2)}

【单纯形法迭代简报】
进行了 ${simplexSteps.length} 次单纯形迭代：
${simplexSteps.map((s: any, i: number) => `迭代 [${i + 1}]: 引入基变量 ${s.enteringVar || "无"}，换出基变量 ${s.leavingVar || "无"}，当前目标函数值 = ${s.currentZ}`).join("\n")}

请基于这些运筹求解数据，用中文撰写一篇结构清晰、讲解淡雅、启发性强的**求解报告与智能洞察**，要求包含：
1. **模型背景与实际业务拟读**：结合目标函数和决策变量，生动地赋予该规划一个贴切的企业业务场景（例如：生产制造资源分配、广告投放组合、库存采购优化等），说明这些约束和目标的经济学含义。
2. **求解过程关键转折点剖析**：解释为什么从初始可行解一步步迭代到最优解。指出单形法做迭代时主要减少了哪些检验数，换入换出变量的数学本质含义。
3. **资源利用率与影子价格分析（Shadow Pricing）**：深入分析哪些约束是紧约束（其松弛度/剩余度为 0），哪些是宽约束（资源富余）。直观说明影子价格在业务中的意义（即：如果增加 1 单位该资源，能如何提升最大利润）。
4. **决策行动建议**：作为顾问，给决策团队提出 2-3 条切实可行的优化方案。

请使用精美排版的 Markdown 输出，注意语言通俗易懂，适合教学与决策参考，不要含混。不需要自我介绍。
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });

      res.json({ text: response.text });
    } catch (error: any) {
      console.error("Gemini Explain Error:", error);
      res.status(500).json({ error: "AI 解释服务暂时不可用: " + error.message });
    }
  });

  // Vite development middleware or production static server
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express custom server running on http://localhost:${PORT}`);
  });
}

startServer();
