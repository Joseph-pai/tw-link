import { useState } from "react";

interface ServerConfigBarProps {
  serverUrl: string;
  onSave: (url: string, silent?: boolean) => void;
}

export function ServerConfigBar({ serverUrl, onSave }: ServerConfigBarProps) {
  const [draft, setDraft] = useState(serverUrl);
  const [savedHint, setSavedHint] = useState(false);

  return (
    <section className="tw-card" style={{ marginBottom: 16, padding: "12px 16px" }}>
      <div
        style={{
          display: "flex",
          gap: 10,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 13 }}>信令伺服器網址（Netlify）</strong>
        <input
          type="url"
          placeholder="https://your-tw-link.netlify.app"
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            setDraft(val);
            setSavedHint(false);
            onSave(val, true);
          }}
          style={{
            flex: 1,
            minWidth: 240,
            padding: "6px 10px",
            borderRadius: 6,
            border: "1px solid #d0d7de",
            fontSize: 13,
          }}
        />
        <button
          type="button"
          className="tw-btn"
          onClick={() => {
            onSave(draft.trim().replace(/\/$/, ""));
            setSavedHint(true);
          }}
        >
          儲存網址
        </button>
        {savedHint && (
          <span className="tw-badge tw-badge-ok">已套用</span>
        )}
      </div>
      <div className="tw-muted" style={{ marginTop: 6, fontSize: 12 }}>
        免公網 IP、免買網域：部署至 Netlify 後貼上免費的 <code>https://*.netlify.app</code> 網址，資料傳輸優先使用免費公共 STUN 進行 P2P 直連。
      </div>
    </section>
  );
}
