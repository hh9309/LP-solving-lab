var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server.ts
var import_express = __toESM(require("express"), 1);
var import_path = __toESM(require("path"), 1);
var import_vite = require("vite");
var import_genai = require("@google/genai");
var import_dotenv = __toESM(require("dotenv"), 1);
import_dotenv.default.config();
async function startServer() {
  const app = (0, import_express.default)();
  const PORT = 3e3;
  app.use(import_express.default.json({ limit: "50mb" }));
  app.post("/api/gemini/explain", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
        return res.json({
          text: `### \u{1F4A1} AI \u5BFC\u5E08\u63D0\u793A\uFF1A\u672A\u914D\u7F6E API \u5BC6\u94A5
\u76EE\u524D\u5B9E\u9A8C\u5BA4\u5904\u4E8E\u3010\u5355\u673A\u79BB\u7EBF\u8FD0\u884C\u3011\u6A21\u5F0F\u3002\u82E5\u60F3\u5F00\u542F\u5B8C\u6574\u7684 **AI \u667A\u80FD\u6B65\u9AA4\u5256\u6790\u4E0E\u4E1A\u52A1\u51B3\u7B56\u6D1E\u5BDF**\uFF0C\u8BF7\u5728 AI Studio \u53F3\u4E0A\u89D2\u7684 **Settings > Secrets** \u83DC\u5355\u4E2D\u6DFB\u52A0\u60A8\u7684 \`GEMINI_API_KEY\`\u3002

\u4E0D\u8FC7\u522B\u62C5\u5FC3\uFF0C\u5B9E\u9A8C\u5BA4\u5DF2\u4E3A\u60A8\u751F\u6210\u4E86\u9AD8\u7CBE\u5EA6\u7684\u6570\u5B66\u5EFA\u6A21\u4FE1\u606F\u4E0E\u5355\u7EAF\u5F62\u6C42\u89E3\u6B65\u9AA4\u8868\uFF0C\u60A8\u53EF\u7EE7\u7EED\u5728\u4E0B\u65B9\u67E5\u770B\u8BE6\u7EC6\u7684\u8FED\u4EE3\u548C Python \u9A8C\u8BC1\u65E5\u5FD7\uFF01`,
          noKey: true
        });
      }
      const ai = new import_genai.GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      });
      const { objective, variables, constraints, simplexSteps, optimalSolution } = req.body;
      const prompt = `
\u4F60\u662F\u4E00\u4F4D\u8D44\u6DF1\u7684\u8FD0\u7B79\u4F18\u5316\u8BB2\u5E08\u4E0E\u4F01\u4E1A\u51B3\u7B56\u987E\u95EE\u3002\u8BF7\u9488\u5BF9\u4EE5\u4E0B\u7EBF\u6027\u89C4\u5212\u95EE\u9898\u8FDB\u884C\u6DF1\u5EA6\u89E3\u6790\u4E0E\u6559\u5B66\u6D1E\u5BDF\uFF1A

\u3010\u95EE\u9898\u5B9A\u4E49\u3011
- \u51B3\u7B56\u53D8\u91CF\uFF1A
${JSON.stringify(variables, null, 2)}
- \u76EE\u6807\u51FD\u6570\uFF1A
${objective.type === "max" ? "\u6700\u5927\u5316" : "\u6700\u5C0F\u5316"} Z = ${objective.expression}
- \u7EA6\u675F\u6761\u4EF6\uFF1A
${constraints.map((c, index) => `(${index + 1}) ${c.expr}`).join("\n")}

\u3010\u6700\u7EC8\u6C42\u89E3\u7ED3\u679C\u3011
- \u6C42\u89E3\u72B6\u6001: ${optimalSolution.status}
- \u6700\u4F18\u76EE\u6807\u51FD\u6570\u503C: Z = ${optimalSolution.objectiveValue}
- \u51B3\u7B56\u53D8\u91CF\u6700\u4F18\u53D6\u503C: ${JSON.stringify(optimalSolution.variables, null, 2)}
- \u7EA6\u675F\u7D27\u7EA6\u6027\uFF08Binding Status\uFF09\u53CA\u677E\u5F1B\u5EA6\uFF08Slack/Surplus\uFF09:
${JSON.stringify(optimalSolution.constraints, null, 2)}

\u3010\u5355\u7EAF\u5F62\u6CD5\u8FED\u4EE3\u7B80\u62A5\u3011
\u8FDB\u884C\u4E86 ${simplexSteps.length} \u6B21\u5355\u7EAF\u5F62\u8FED\u4EE3\uFF1A
${simplexSteps.map((s, i) => `\u8FED\u4EE3 [${i + 1}]: \u5F15\u5165\u57FA\u53D8\u91CF ${s.enteringVar || "\u65E0"}\uFF0C\u6362\u51FA\u57FA\u53D8\u91CF ${s.leavingVar || "\u65E0"}\uFF0C\u5F53\u524D\u76EE\u6807\u51FD\u6570\u503C = ${s.currentZ}`).join("\n")}

\u8BF7\u57FA\u4E8E\u8FD9\u4E9B\u8FD0\u7B79\u6C42\u89E3\u6570\u636E\uFF0C\u7528\u4E2D\u6587\u64B0\u5199\u4E00\u7BC7\u7ED3\u6784\u6E05\u6670\u3001\u8BB2\u89E3\u6DE1\u96C5\u3001\u542F\u53D1\u6027\u5F3A\u7684**\u6C42\u89E3\u62A5\u544A\u4E0E\u667A\u80FD\u6D1E\u5BDF**\uFF0C\u8981\u6C42\u5305\u542B\uFF1A
1. **\u6A21\u578B\u80CC\u666F\u4E0E\u5B9E\u9645\u4E1A\u52A1\u62DF\u8BFB**\uFF1A\u7ED3\u5408\u76EE\u6807\u51FD\u6570\u548C\u51B3\u7B56\u53D8\u91CF\uFF0C\u751F\u52A8\u5730\u8D4B\u4E88\u8BE5\u89C4\u5212\u4E00\u4E2A\u8D34\u5207\u7684\u4F01\u4E1A\u4E1A\u52A1\u573A\u666F\uFF08\u4F8B\u5982\uFF1A\u751F\u4EA7\u5236\u9020\u8D44\u6E90\u5206\u914D\u3001\u5E7F\u544A\u6295\u653E\u7EC4\u5408\u3001\u5E93\u5B58\u91C7\u8D2D\u4F18\u5316\u7B49\uFF09\uFF0C\u8BF4\u660E\u8FD9\u4E9B\u7EA6\u675F\u548C\u76EE\u6807\u7684\u7ECF\u6D4E\u5B66\u542B\u4E49\u3002
2. **\u6C42\u89E3\u8FC7\u7A0B\u5173\u952E\u8F6C\u6298\u70B9\u5256\u6790**\uFF1A\u89E3\u91CA\u4E3A\u4EC0\u4E48\u4ECE\u521D\u59CB\u53EF\u884C\u89E3\u4E00\u6B65\u6B65\u8FED\u4EE3\u5230\u6700\u4F18\u89E3\u3002\u6307\u51FA\u5355\u5F62\u6CD5\u505A\u8FED\u4EE3\u65F6\u4E3B\u8981\u51CF\u5C11\u4E86\u54EA\u4E9B\u68C0\u9A8C\u6570\uFF0C\u6362\u5165\u6362\u51FA\u53D8\u91CF\u7684\u6570\u5B66\u672C\u8D28\u542B\u4E49\u3002
3. **\u8D44\u6E90\u5229\u7528\u7387\u4E0E\u5F71\u5B50\u4EF7\u683C\u5206\u6790\uFF08Shadow Pricing\uFF09**\uFF1A\u6DF1\u5165\u5206\u6790\u54EA\u4E9B\u7EA6\u675F\u662F\u7D27\u7EA6\u675F\uFF08\u5176\u677E\u5F1B\u5EA6/\u5269\u4F59\u5EA6\u4E3A 0\uFF09\uFF0C\u54EA\u4E9B\u662F\u5BBD\u7EA6\u675F\uFF08\u8D44\u6E90\u5BCC\u4F59\uFF09\u3002\u76F4\u89C2\u8BF4\u660E\u5F71\u5B50\u4EF7\u683C\u5728\u4E1A\u52A1\u4E2D\u7684\u610F\u4E49\uFF08\u5373\uFF1A\u5982\u679C\u589E\u52A0 1 \u5355\u4F4D\u8BE5\u8D44\u6E90\uFF0C\u80FD\u5982\u4F55\u63D0\u5347\u6700\u5927\u5229\u6DA6\uFF09\u3002
4. **\u51B3\u7B56\u884C\u52A8\u5EFA\u8BAE**\uFF1A\u4F5C\u4E3A\u987E\u95EE\uFF0C\u7ED9\u51B3\u7B56\u56E2\u961F\u63D0\u51FA 2-3 \u6761\u5207\u5B9E\u53EF\u884C\u7684\u4F18\u5316\u65B9\u6848\u3002

\u8BF7\u4F7F\u7528\u7CBE\u7F8E\u6392\u7248\u7684 Markdown \u8F93\u51FA\uFF0C\u6CE8\u610F\u8BED\u8A00\u901A\u4FD7\u6613\u61C2\uFF0C\u9002\u5408\u6559\u5B66\u4E0E\u51B3\u7B56\u53C2\u8003\uFF0C\u4E0D\u8981\u542B\u6DF7\u3002\u4E0D\u9700\u8981\u81EA\u6211\u4ECB\u7ECD\u3002
`;
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt
      });
      res.json({ text: response.text });
    } catch (error) {
      console.error("Gemini Explain Error:", error);
      res.status(500).json({ error: "AI \u89E3\u91CA\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528: " + error.message });
    }
  });
  if (process.env.NODE_ENV !== "production") {
    const vite = await (0, import_vite.createServer)({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = import_path.default.join(process.cwd(), "dist");
    app.use(import_express.default.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(import_path.default.join(distPath, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express custom server running on http://localhost:${PORT}`);
  });
}
startServer();
//# sourceMappingURL=server.cjs.map
