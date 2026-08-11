import React, { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

interface MarkdownKatexRendererProps {
  content: string;
}

// Inline code renderer
function renderCodeStyles(text: string): React.ReactNode {
  const codeParts = text.split(/(`.+?`)/g);
  return codeParts.map((cPart, cIdx) => {
    if (cPart.startsWith("`") && cPart.endsWith("`")) {
      const codeText = cPart.slice(1, -1);
      return (
        <code
          key={`code-${cIdx}`}
          className="bg-slate-100 text-slate-800 px-1 py-0.5 rounded font-mono text-[10.5px] font-bold"
        >
          {codeText}
        </code>
      );
    }
    return cPart;
  });
}

// Bold markdown renderer
function renderInlineStyles(text: string): React.ReactNode {
  if (!text) return "";

  const boldParts = text.split(/(\*\*.+?\*\*)/g);
  return boldParts.flatMap((bPart, bIdx) => {
    if (bPart.startsWith("**") && bPart.endsWith("**")) {
      const boldText = bPart.slice(2, -2);
      return (
        <strong key={`bold-${bIdx}`} className="font-bold text-slate-900">
          {renderCodeStyles(boldText)}
        </strong>
      );
    }
    return renderCodeStyles(bPart);
  });
}

// Mathematical text parsing (splits display math $$...$$ and inline math $...$)
function renderMathText(text: string): React.ReactNode[] {
  if (!text) return [];

  // Split by block math $$...$$
  const blockParts = text.split(/(\$\$.+?\$\$)/gs);

  return blockParts.flatMap((part, bIdx) => {
    if (part.startsWith("$$") && part.endsWith("$$")) {
      const math = part.slice(2, -2).trim();
      try {
        const html = katex.renderToString(math, {
          displayMode: true,
          throwOnError: false,
        });
        return (
          <div
            key={`block-${bIdx}`}
            className="my-3 overflow-x-auto max-w-full select-all"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      } catch (err) {
        return (
          <pre
            key={`block-err-${bIdx}`}
            className="bg-red-50 text-red-700 p-2 rounded text-xs"
          >
            {part}
          </pre>
        );
      }
    } else {
      // Split by inline math $...$
      const inlineParts = part.split(/(\$.+?\$)/g);
      return inlineParts.map((subPart, iIdx) => {
        if (subPart.startsWith("$") && subPart.endsWith("$")) {
          const math = subPart.slice(1, -1).trim();
          try {
            const html = katex.renderToString(math, {
              displayMode: false,
              throwOnError: false,
            });
            return (
              <span
                key={`inline-${bIdx}-${iIdx}`}
                className="inline-block px-0.5 select-all"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch (err) {
            return (
              <code
                key={`inline-err-${bIdx}-${iIdx}`}
                className="bg-red-50 text-red-600 px-1 rounded text-xs"
              >
                {subPart}
              </code>
            );
          }
        } else {
          return <React.Fragment key={`text-${bIdx}-${iIdx}`}>{renderInlineStyles(subPart)}</React.Fragment>;
        }
      });
    }
  });
}

export default function MarkdownKatexRenderer({ content }: MarkdownKatexRendererProps) {
  const parsedBlocks = useMemo(() => {
    if (!content) return [];

    const normalized = content.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");
    const blocks: React.ReactElement[] = [];

    let currentGroup: string[] = [];
    let inCodeBlock = false;
    let codeLang = "";

    const flushCurrentParagraph = (index: number) => {
      if (currentGroup.length === 0) return;

      const textGroup = currentGroup.join("\n").trim();
      currentGroup = [];
      if (!textGroup) return;

      // Extract lists
      if (textGroup.startsWith("- ") || textGroup.startsWith("* ")) {
        // Split by lines starting with - or *
        const items = textGroup.split(/\n[-*]\s+/);
        blocks.push(
          <ul
            key={`ul-${index}`}
            className="list-disc list-inside pl-4 space-y-1.5 my-2.5 text-slate-700 text-xs leading-relaxed"
          >
            {items.map((item, itemIdx) => {
              const cleanItem = itemIdx === 0 ? item.replace(/^[-*]\s+/, "") : item;
              return (
                <li key={`li-${itemIdx}`} className="leading-relaxed">
                  {renderMathText(cleanItem)}
                </li>
              );
            })}
          </ul>
        );
      } else if (/^\d+\.\s+/.test(textGroup)) {
        // Split by digital prefixes
        const items = textGroup.split(/\n\d+\.\s+/);
        blocks.push(
          <ol
            key={`ol-${index}`}
            className="list-decimal list-inside pl-4 space-y-1.5 my-2.5 text-slate-700 text-xs leading-relaxed"
          >
            {items.map((item, itemIdx) => {
              const cleanItem = itemIdx === 0 ? item.replace(/^\d+\.\s+/, "") : item;
              return (
                <li key={`li-${itemIdx}`} className="leading-relaxed">
                  {renderMathText(cleanItem)}
                </li>
              );
            })}
          </ol>
        );
      } else if (textGroup.startsWith("> ")) {
        const cleanQuote = textGroup
          .split("\n")
          .map((l) => l.replace(/^>\s?/, ""))
          .join("\n");
        blocks.push(
          <blockquote
            key={`quote-${index}`}
            className="border-l-4 border-slate-350 bg-slate-50/70 px-4 py-3 rounded-r-lg my-3 text-slate-650 italic leading-relaxed text-[11.5px]"
          >
            {renderMathText(cleanQuote)}
          </blockquote>
        );
      } else {
        blocks.push(
          <p
            key={`p-${index}`}
            className="leading-relaxed text-slate-700 mb-3 text-[11.5px] text-justify font-sans"
          >
            {renderMathText(textGroup)}
          </p>
        );
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Code Block parsing
      if (trimmed.startsWith("```")) {
        if (inCodeBlock) {
          const codeText = currentGroup.join("\n");
          currentGroup = [];
          blocks.push(
            <div
              key={`code-block-${i}`}
              className="my-3 rounded-lg overflow-hidden border border-slate-200 font-mono text-[11px] bg-slate-900 text-slate-100 p-4"
            >
              {codeLang && (
                <div className="text-[10px] text-slate-400 border-b border-slate-800 pb-1.5 mb-2 font-bold flex justify-between select-none uppercase">
                  <span>{codeLang}</span>
                  <span>AI Generated Source</span>
                </div>
              )}
              <pre className="overflow-x-auto whitespace-pre leading-relaxed select-all">
                <code>{codeText}</code>
              </pre>
            </div>
          );
          inCodeBlock = false;
          codeLang = "";
        } else {
          flushCurrentParagraph(i);
          inCodeBlock = true;
          codeLang = trimmed.slice(3).trim();
        }
        continue;
      }

      if (inCodeBlock) {
        currentGroup.push(line);
        continue;
      }

      if (trimmed === "") {
        flushCurrentParagraph(i);
        continue;
      }

      // Heading parsing
      if (trimmed.startsWith("#")) {
        flushCurrentParagraph(i);
        const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (match) {
          const level = match[1].length;
          const textValue = match[2];
          const headingContent = renderMathText(textValue);

          if (level === 1) {
            blocks.push(
              <h1
                key={`h1-${i}`}
                className="text-lg font-black text-slate-900 mt-5 border-b border-slate-200 pb-1.5 leading-snug tracking-tight mb-3 font-sans break-words"
              >
                {headingContent}
              </h1>
            );
          } else if (level === 2) {
            blocks.push(
              <h2
                key={`h2-${i}`}
                className="text-[13.5px] font-extrabold text-slate-800 mt-4.5 border-b border-slate-100 pb-1 leading-snug mb-2.5 font-sans break-words"
              >
                {headingContent}
              </h2>
            );
          } else if (level === 3) {
            blocks.push(
              <h3
                key={`h3-${i}`}
                className="text-[12.5px] font-bold text-slate-850 mt-4 mb-2 font-sans break-words"
              >
                {headingContent}
              </h3>
            );
          } else {
            blocks.push(
              <h4
                key={`h4-${i}`}
                className="text-[11.5px] font-bold text-slate-700 mt-3.5 mb-1.5 font-sans break-words"
              >
                {headingContent}
              </h4>
            );
          }
          continue;
        }
      }

      // Horizontal Rule
      if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
        flushCurrentParagraph(i);
        blocks.push(<hr key={`hr-${i}`} className="border-t border-slate-200 my-4" />);
        continue;
      }

      currentGroup.push(line);
    }

    flushCurrentParagraph(lines.length);
    return blocks;
  }, [content]);

  return <div className="space-y-1">{parsedBlocks}</div>;
}
