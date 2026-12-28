# Netlify 免費部署指南（零公網 IP、零網域）

此模式使用 **Netlify Functions（HTTP API + 輪詢信令）+ 免費 PostgreSQL（Neon / Supabase）+ 免費公共 STUN（P2P 直連）**。

## 步驟 1：建立免費 PostgreSQL（推薦 Neon）
1. 註冊並登入 [Neon](https://neon.tech/)（免費方案）。
2. 建立專案，取得連線字串 `DATABASE_URL`（形如 `postgres://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`）。
3. 在 Neon 的 SQL Editor 依序執行本專案兩個 Migration 檔案：
   - [001_init.sql](../services/control-plane/src/db/migrations/001_init.sql)
   - [002_signaling_queue.sql](../services/control-plane/src/db/migrations/002_signaling_queue.sql)

## 步驟 2：部署到 Netlify
1. 登入 [Netlify](https://www.netlify.com/) → **Add new site** → **Import an existing project** → 選擇 `Joseph-pai/tw-link`。
2. Netlify 會自動讀取根目錄的 [netlify.toml](../netlify.toml)（無須改設定）。
3. 前往 **Site configuration → Environment variables** 新增：
   - `DATABASE_URL`：貼上 Neon 連線字串
   - *（選填）* `TURN_URLS` 與 `TURN_SHARED_SECRET`：若嚴格 NAT 下 P2P 失敗，再填入 TURN 備援資訊
4. 點選 **Deploy**。完成後會拿到免費 HTTPS 網址：`https://你的站名.netlify.app`。

## 步驟 3：驗證健康檢查
瀏覽器打開：
```text
https://你的站名.netlify.app/health
```
應回傳：
```json
{
  "ok": true,
  "mode": "netlify-polling",
  "postgresConfigured": true,
  "iceMode": "public-stun-first"
}
```

## 步驟 4：填入 TaiwanLink 桌面程式
開啟上海端（`.dmg`）與台北端（`.exe`），在頂端「**信令伺服器網址（Netlify）**」貼上 `https://你的站名.netlify.app` 並點擊「儲存網址」。

> **提醒**：本模式在 Netlify Functions 入口已備妥完整 REST 與輪詢介面；若要在跨 Serverless 實例的正式環境持久化，請於下一步將 `netlify/functions/api.ts` 中的 `ControlPlaneStore` / `PollingSignalingQueue` 接到 `pg` 連線池查詢 `001_init.sql` 與 `002_signaling_queue.sql`。
> 另外，Netlify 不支援 UDP 中繼；嚴格對稱型 NAT 環境下仍建議搭配 TURN 備援（如 Cloudflare Calls TURN）。
