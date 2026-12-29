import { useEffect, useState } from "react";
import {
  buildLogFilename,
  connLogger,
  downloadTextFile,
} from "../services/connection-logger";
import type {
  ConnectionLogEntry,
  LogExportContext,
} from "../services/connection-logger";

interface ConnectionLogPanelProps {
  context: LogExportContext;
}

export function ConnectionLogPanel({ context }: ConnectionLogPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [entries, setEntries] = useState<readonly ConnectionLogEntry[]>(() =>
    connLogger.getEntries()
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const unsub = connLogger.subscribe(() => {
      setEntries([...connLogger.getEntries()]);
    });
    return unsub;
  }, []);

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2500);
  };

  const handleDownload = () => {
    const text = connLogger.exportAsText(context);
    const filename = buildLogFilename(context.role);
    const ok = downloadTextFile(filename, text);
    if (ok) {
      flash(`已下載 ${filename}`);
    } else {
      void navigator.clipboard?.writeText(text).then(
        () => flash("瀏覽器阻擋下載，已改為複製 Log 到剪貼簿"),
        () => flash("無法下載，請點「檢視 Log」手動複製")
      );
    }
  };

  const handleCopy = () => {
    const text = connLogger.exportAsText(context);
    if (!navigator.clipboard?.writeText) {
      setExpanded(true);
      flash("請從下方 Log 區塊全選複製");
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => flash("已複製完整連線 Log 到剪貼簿"),
      () => flash("複製失敗，請點「檢視 Log」手動複製")
    );
  };

  const errorCount = entries.filter((e) => e.level === "ERROR").length;
  const warnCount = entries.filter((e) => e.level === "WARN").length;

  return (
    <section
      className="tw-card"
      style={{
        marginTop: 16,
        padding: 12,
        display: "grid",
        gap: 10,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div style={{ fontSize: 13 }}>
          <strong>連線診斷 Log</strong>{" "}
          <span className="tw-badge">{entries.length} 筆</span>{" "}
          {errorCount > 0 && (
            <span
              className="tw-badge"
              style={{ background: "#ffebe9", color: "#cf222e" }}
            >
              錯誤 {errorCount}
            </span>
          )}{" "}
          {warnCount > 0 && (
            <span className="tw-badge tw-badge-warn">警告 {warnCount}</span>
          )}
          {feedback && (
            <span
              style={{ marginLeft: 8, fontSize: 12, color: "#116329" }}
            >
              {feedback}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tw-btn tw-btn-primary"
            onClick={handleDownload}
          >
            下載連線 Log (.txt)
          </button>
          <button type="button" className="tw-btn" onClick={handleCopy}>
            複製 Log
          </button>
          <button
            type="button"
            className="tw-btn"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? "收合 Log" : "檢視 Log"}
          </button>
          <button
            type="button"
            className="tw-btn"
            onClick={() => connLogger.clear()}
          >
            清除
          </button>
        </div>
      </div>

      {expanded && (
        <pre
          style={{
            margin: 0,
            maxHeight: 260,
            overflow: "auto",
            background: "#0d1117",
            color: "#c9d1d9",
            padding: 10,
            borderRadius: 6,
            fontSize: 11.5,
            lineHeight: 1.45,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {entries.length === 0
            ? "尚無紀錄。請操作連線後再回來檢視或下載。"
            : entries
                .slice(-150)
                .map((e) => {
                  const prefix = `[${e.localTime}] [${e.level}] [${e.stage}] ${e.message}`;
                  return e.detail ? `${prefix} | ${e.detail}` : prefix;
                })
                .join("\n")}
        </pre>
      )}
    </section>
  );
}
