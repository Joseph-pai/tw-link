# TaiwanLink VPS 選購、申請付費與部署使用指南（方案 B）

本文件針對 **TaiwanLink（上海 ↔ 台北）** 的 **方案 B（WireGuard 全系統 VPN + 自建 TURN 中繼）**，整理便宜、穩定且支援 UDP 的 VPS 推薦、申請付費流程、與實際部署使用方式。

> **小提醒**：
> - 如果您目前只想用 **瀏覽器或支援 HTTP/HTTPS 代理的程式** 走台北出口，使用目前的 **方案 A（`v0.7.8`，免 VPS）** 即可，不必先花錢租 VPS。
> - 如果您需要 **整台上海 Mac 所有程式（TCP + UDP、背景服務、各類海外 AI Agent）自動滿速走台北寬頻出口**，才需要購買一台 VPS 作為中繼節點。

---

## 一、VPS 挑選原則（針對上海 ↔ 台北）

1. **機房位置優先順序**：
   - **最佳**：日本（東京 / 大阪）、新加坡、台灣、香港
   - **不建議**：美國、歐洲（上海 → 美國 → 台北繞太遠，延遲會增加 150–250ms）
2. **必須支援自訂 UDP Port**：
   - WireGuard（`51820/udp` 或 `51821/udp`）與 STUN/TURN（`3478/udp`、`49152-65535/udp`）都需要 UDP。
   - **Netlify / Vercel / Render / Fly.io 免費方案不支援自訂 UDP**，不能用來當 WireGuard 中繼。
3. **規格需求很低**：
   - 只服務自己 1 對 1（上海 ↔ 台北）設備時，**1 vCPU / 512MB–1GB RAM / 10–25GB SSD / 500GB–1TB 月流量** 就非常夠用。
4. **注意大陸線路品質**：
   - 上海連日本／新加坡若走普通國際線路，晚上尖峰可能微卡；若追求極致穩定，可考慮標榜 **CN2 GIA / 大陸優化線路** 的機房（價格稍高）。

---

## 二、便宜又好用的 VPS 推薦比較

| 服務商 | 推薦機房 | 最低參考價格 | 月流量 | 付款方式 | 優缺點總結 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Oracle Cloud Always Free**（甲骨文） | 日本東京/大阪、新加坡、韓國 | **永久免費**（AMD 小機 ×2 或 ARM 4C/24G） | 10 TB | 國際信用卡（僅驗證） | **免費且流量超大**；但註冊風控嚴格、刷卡容易失敗、熱門機房常缺貨 |
| **Vultr** | 東京、大阪、新加坡、韓國 | **US\$5–6 / 月**（1C / 1G） | 1 TB | 信用卡、PayPal、**支付寶** | **最推薦新手**；開機快、按小時計費、可隨時刪機換 IP、支援支付寶 |
| **AWS Lightsail** | 東京、新加坡 | **US\$3.5–5 / 月**（IPv4 版約 \$5） | 1 TB | 國際信用卡 | 大廠穩定、**內含固定公網 IPv4**、帳單好控管（不會突然爆帳單） |
| **Linode (Akamai)** | 東京、新加坡、大阪 | **US\$5 / 月**（1C / 1G） | 1 TB | 信用卡、PayPal | 網路與穩定度極佳、文件齊全，長期跑很省心 |
| **DigitalOcean** | 新加坡 | **US\$4–6 / 月**（1C / 512M–1G） | 500 GB–1 TB | 信用卡、PayPal | 介面最友善、教學資源最多；但亞太只有新加坡（無日本/台灣） |
| **BandwagonHost（搬瓦工）** | 日本／香港／美西 CN2 GIA | 約 **US\$49.99 / 年起**（特價約 \$35–49/年） | 500 GB–1 TB | **支付寶**、PayPal、信用卡 | **上海晚間尖峰最穩**（大陸優化線路），但年付門檻高且常缺貨 |

> *價格與流量為參考區間，實際以各家官網結帳頁面為準。*

### 怎麼選？
- **不想花錢、願意試手氣** → **Oracle Cloud Always Free**（選東京／新加坡／韓國）。
- **想快速開通、最容易付款（支援支付寶）、隨時可取消** → **Vultr（東京或新加坡，US\$5–6/月）**。
- **想要大廠穩定、固定價格不爆帳單** → **AWS Lightsail（東京或新加坡，US\$5/月）**。
- **上海晚上看影片／用 AI Agent 最求極致低延遲** → **BandwagonHost（搬瓦工）CN2 GIA**（或香港／日本優化線路 VPS）。

---

## 三、申請與付費步驟（以 Vultr 為例）

### 步驟 1：註冊帳號
1. 前往官網：<https://www.vultr.com/>
2. 輸入 Email 與密碼註冊，並前往信箱點擊驗證連結。
3. 建議立刻在帳號設定開啟 **兩步驟驗證（2FA）**。

### 步驟 2：儲值／綁定付款方式
1. 登入後點左側 **Billing**。
2. 選擇付款方式：
   - **支付寶（Alipay）**：最方便，單次儲值 US\$5–10 即可先測試一個月。
   - **信用卡 / PayPal**：綁定後依實際使用時數扣款。
3. **成本控管提醒**：Vultr 是按小時計費，如果不想再使用，務必把機器 **Destroy（刪除）** 才會停止計費（單純關機仍會計費）。

### 步驟 3：建立一台 Ubuntu VPS
1. 點左上角 **Deploy +**（或 **Products → Deploy New Server**）。
2. 依序選擇：
   - **Choose Type**：`Cloud Compute - Shared CPU`（Regular Performance 最便宜）
   - **Location**：`Tokyo`（東京）、`Osaka`（大阪）或 `Singapore`（新加坡）
   - **Image（作業系統）**：`Ubuntu 24.04 LTS x64`
   - **Plan（方案）**：選 **US\$5/月 或 US\$6/月**（1 vCPU / 1 GB RAM）
   - **Auto Backups**：取消勾選（可省 \$1/月，中繼節點無重要資料）
   - **SSH Keys**（建議）：可貼上自己 Mac 的公鑰（`~/.ssh/id_ed25519.pub`），免記密碼更安全
   - **Hostname**：例如 `twlink-relay`
3. 點 **Deploy Now**，等待約 1 分鐘狀態變為 **Running**。
4. 記下頁面上顯示的 **IP Address（公網 IPv4）** 與 **root 密碼**（若沒用 SSH Key）。

---

## 四、連線到 VPS 並完成基礎設定

在您的 Mac 打開 **終端機**，將 `<VPS_IP>` 換成您的 VPS 公網 IP：

```bash
ssh root@<VPS_IP>
```

首次連線會詢問是否信任指紋，輸入 `yes` 後貼上密碼（輸入時不會顯示字元，貼上後按 Enter 即可）。

登入後執行系統更新並安裝 Docker：

```bash
apt update && apt upgrade -y
apt install -y curl git ufw ca-certificates
curl -fsSL https://get.docker.com | sh
docker --version
```

---

## 五、開放防火牆連接埠（非常重要）

TaiwanLink 中繼需要開放以下連接埠：

| 連接埠 | 協定 | 用途 |
| :--- | :--- | :--- |
| `22` | TCP | SSH 遠端管理 |
| `3478` | TCP + UDP | STUN / TURN 基礎通道 |
| `443` | TCP | TURNS / 備援通道（防火牆嚴格環境用） |
| `49152-65535` | UDP | TURN 中繼動態埠範圍 |
| `51820` / `51821` | UDP | WireGuard 全系統 VPN 隧道 |

### 1. 設定 VPS 內部防火牆（`ufw`）
```bash
ufw allow 22/tcp
ufw allow 3478/tcp
ufw allow 3478/udp
ufw allow 443/tcp
ufw allow 49152:65535/udp
ufw allow 51820:51821/udp
ufw --force enable
ufw status
```

### 2. 設定雲端廠商面板防火牆（若有啟用）
- **Vultr**：左側 `Network → Firewall`（預設未掛載防火牆則無須設定；若有掛載請新增上述規則）。
- **AWS Lightsail**：進入實例 → `Networking` → `IPv4 Firewall` → 新增上述 TCP / UDP 規則。
- **Oracle Cloud**：`VCN → Security List → Ingress Rules`（且系統內常有預設 `iptables` 阻擋，需同步放行）。

---

## 六、部署 TaiwanLink 自建中繼（`services/relay`）

### 步驟 1：下載專案中的 Relay 設定
```bash
cd /opt
git clone https://github.com/Joseph-pai/tw-link.git
cd tw-link/services/relay
cp turnserver.conf.example turnserver.conf
```

### 步驟 2：產生安全密鑰並編輯 `turnserver.conf`
先產生一組高強度隨機密鑰（請自行保存，**不要貼給任何人或上傳 Git**）：

```bash
openssl rand -hex 32
```

編輯設定檔：

```bash
nano turnserver.conf
```

將下列欄位替換成您自己的值：
- `external-ip=<VPS_IP>`（填入您的 VPS 公網 IPv4）
- `realm=twlink-relay`（或您自己的網域）
- `static-auth-secret=<剛剛產生的隨機密鑰>`

存檔離開：`Ctrl + O` → `Enter` → `Ctrl + X`。

### 步驟 3：啟動 coturn 中繼容器
```bash
docker compose up -d
docker compose ps
docker compose logs --tail=50
```

看到 container 狀態為 `Up` 且無錯誤訊息，代表您的專屬 **STUN/TURN 中繼** 已經上線！

---

## 七、如何在 TaiwanLink 中使用這台 VPS

### 用法 1：先替換現有的 Metered TURN（立刻加速方案 A + 遠端桌面）
部署好 `coturn` 後，您不再受限於 Metered 免費額度與公共節點，可直接改成**只服務您兩台電腦的專屬中繼**：

1. 在您的 **Netlify 後台 → Site configuration → Environment variables** 更新：
   - `TURN_URLS`：`turn:<VPS_IP>:3478?transport=udp,turn:<VPS_IP>:3478?transport=tcp`
   - `TURN_SHARED_SECRET`：填入步驟六產生的 `<隨機密鑰>`（若改用靜態帳密則設定 `TURN_USERNAME` 與 `TURN_CREDENTIAL`）
2. 觸發 Netlify **Trigger deploy → Deploy site** 讓新環境變數生效。
3. 重新開啟上海與台北的 TaiwanLink，連線就會改走您自己的專屬中繼節點。

### 用法 2：升級為 WireGuard 全系統 VPN（方案 B）
有了這台 VPS 後，後續即可在 VPS 上安裝 WireGuard（`apt install -y wireguard`），把 VPS 設為 `51820/udp` 中繼節點：
- **台北 Windows** 主動撥入 VPS（取得內網 IP `10.99.0.1`），開啟 NAT / IP Forwarding 轉發上網流量。
- **上海 Mac** 主動撥入 VPS（取得內網 IP `10.99.0.2`），`AllowedIPs = 0.0.0.0/0`（全流量）或指定分流 CIDR。
- **優點**：
  - 兩地都不需要公網固定 IP、也不需要設定家用路由器。
  - **整台上海 Mac 所有程式（瀏覽器、終端機、所有 AI Agent、TCP + UDP）** 都會自動走台北寬頻出口。

*(需要實際啟用 WireGuard 全系統自動化設定時，可告知我再一起把 VPS 腳本與桌面端整合進下一版。)*

---

## 八、安全與維運檢查清單

- [ ] **勿將任何私鑰、root 密碼、`TURN_SHARED_SECRET` 提交到 GitHub**。
- [ ] **建議改用 SSH 金鑰登入**，並停用密碼登入（保護 VPS 不被暴力破解）。
- [ ] **定期更新系統與容器**：每月執行一次 `apt update && apt upgrade -y` 與 `docker compose pull && docker compose up -d`。
- [ ] **監控月流量**：在 VPS 後台留意流量額度（1TB/月對個人網頁與遠端桌面通常綽綽有餘）。
- [ ] **如果停用某家 VPS**：務必點 **Destroy / Delete Instance**，避免持續扣款。
- [ ] **先前測試過的 Metered TURN 憑證**：切換完成後建議至 Metered 後台刪除或重置舊憑證。
