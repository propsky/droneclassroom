# V2「FPV 動作教練」：架構與擬真路線圖

V2 是 `apps/fpv`，移植自 [AdisonStudio/fpv-trainer](https://github.com/AdisonStudio/fpv-trainer)（MIT，Copyright (c) 2026 Adison Wu）。
原作的物理、技巧、判定、示範都保留；**畫面改寫成 Babylon.js**（和模擬器同一個引擎），並**內嵌在模擬器的同一頁**。
和原作的逐項差異見 `apps/fpv/README.md` 開頭。

## 1. 學生怎麼進來

```
模擬器頂列「選擇關卡」→ 分頁「V2 · FPV 動作教練」
  ├ 自由飛行
  ├ Lv1 基本功（9）   懸停定點、高度控制、直線前進＋煞停……
  ├ Lv2 基本招式（17）Half Roll、Roll、Backflip……
  ├ Lv3 核心花式（16）Split-S、Power Loop、Orbit……
  ├ Lv4 進階花式（14）Matty Flip、Rodeo Flip……
  └ Lv5 組合與流暢度（7）Trippy Spin……
         ↓ 點招式
同一頁蓋上全螢幕 iframe：/v2/?embed=1&lang=zh-TW&skill=<id>&start=1（直接播示範）
         ↓ 左上「← CREAFLY」
postMessage({type:'creafly-v2', action:'close'}) → 拿掉 iframe，模擬器從原狀態繼續
```

- **招式清單**：V2 產生 `public/skills.json`（`src/skills/manifest.ts`，測試保證與目錄一致），模擬器讀 `/v2/skills.json`（`apps/simulator/src/ui/v2Entry.ts`）。
- **進度勾勾**：V2 自己把進度存在同網域 localStorage 的 `fpv-trainer.progress`（每招／每邊／每種飛控模式，3 連過或 5 中 4 等規則）。
  模擬器只讀不寫；V2 寫入時同網域的 `storage` 事件會讓選單即時重畫。有左右邊的招式兩邊都過才打勾。
- **V2 打開時模擬器整個停下**（`apps/simulator/src/ui/v2Overlay.ts` + `main.ts` 主迴圈）：不跑物理、不渲染、不讀搖桿、馬達聲靜音，
  省一份 GPU，也不會兩邊同時吃遙控器。房間連線（WebSocket）照常。
- **老師優先**：老師鎖關卡、傳送全班到某關／足球／大亂鬥、派送活動時，V2 會自動關掉。
- **同網域**：正式站 `/v2/` 本來就同網域；開發時模擬器的 Vite 把 `/v2/` 代理到 V2 的開發伺服器（:5176，base `/v2/`）。
  V2 的 HDR 天空借用模擬器的 `/assets/env/pretoria_gardens_1k.hdr`（V2 開發伺服器把 `/assets` 代理回 :5173）。
- V2 不讀寫模擬器的關卡、進度、帳號，也不經過重播驗證（J-01/J-02）；授權範圍目前不限制 V2。

## 2. 畫面（`apps/fpv/src/render/`，Babylon.js 8）

| 檔案 | 內容 |
|---|---|
| `scene-view.ts` | 一個 `Engine`、一個 `Scene`，**一張全視窗畫布**（`#scene-gl`，在所有介面底下、不吃滑鼠），FPV 與外部視角是兩台相機各畫在自己面板的 viewport。面板原本的 `<canvas>` 留著當位置與滑鼠事件的佔位（面板背景透明）。對外 API 和原作 `SceneView` 一樣，`app.ts`、`ui/` 沒改。 |
| `bjs.ts` | 共用工具：sRGB／線性色、`lit()`（PBR）、`flat()`（不受光、不套色調，標記顏色準確）、`Geo` 三角網格資料與 `toMesh()`（右手座標、繞序轉換、多材質群組）、可部分上傳的動態網格。 |
| `lighting.ts` | 體育館 6 盞投影燈、巨蛋離機最近 4 盞投影燈（其餘改由半球光補）、草地太陽（陰影範圍跟著機體）。光源強度依 Babylon PBR 換算（約原作 ÷ π）。 |
| `arena-*.ts`、`figure8-mesh.ts`、`tree-*.ts`、`weeds.ts`、`obstacle-meshes.ts`、`truck-view.ts` | 三個場地與障礙物。**看得到的外形 = 碰撞外形**（`tests/tree-meshes.test.ts`、`figure8-mesh.test.ts`、`weeds.test.ts` 逐項檢查）。樹、草用 thin instances。 |
| `drone-mesh.ts` | 5 吋穿越機：碳纖機架、上板、立柱、飛控疊板、相機、電池、天線、LED、馬達鐘、三葉槳（依推力轉，高速時槳葉淡出換成槳盤）。前槳紅、後槳白，和原作一樣看得出機頭。 |
| `trail.ts`、`motor-trails.ts`、`tube-trail.ts`、`strobe.ts`、`ghosts.ts`、`reference-view.ts`、`course-view.ts`、`*-ticks.ts`、`*-arrow.ts` | 分析圖層（只在外部視角，`DRONE_MASK`）：軌跡管（可依相位／速度／推力上色）、四馬達軌跡、頻閃、Ghost、示範對照、路線標記、推力與機頭箭頭。 |

色調：PBR＋ACES 色調映射、曝光 1.15；草地有線性霧（450–1300 m）。陰影可在外部視角關掉（慢電腦）。

驗證：`pnpm --filter @creafly/fpv test`（503 項，含上面的「看得到＝撞得到」）、
`V2_ALL_SKILLS=1 pnpm exec playwright test e2e/v2-fpv*.spec.ts --project=chromium`（63 招示範都飛完並通過、內嵌開關）。

## 3. 擬真路線圖（預留的接縫）

目前的飛行模型是原作的剛體模型（`physics/step.ts`）：飛控給「機身角速度目標＋總推力」，角速度一階追目標、推力沿機身上方、
空氣阻力（線性＋平方）、重力、2 ms 固定步長。夠教「搖桿 → 角速度 → 姿態 → 推力方向」的因果，但不是真實四軸。

接縫：`apps/fpv/src/physics/flight-model.ts`

```ts
export interface FlightModel {
  readonly id: string;
  step(s: DroneState, cmd: Command, drone: DroneSpec, arena: Arena, dt, air, tMs): DroneState;
}
// SimConfig.flight?: FlightModel（預設 RATE_BODY = 原作模型）
```

判定、示範、回放、畫面都只看 `DroneState` / `FlightSample`，所以換模型不用動它們。建議的順序：

1. **四馬達混控**：`Command` → 混控器 → 四顆馬達的推力（含馬達轉速延遲、推力曲線、最小怠速）。
   `FlightSample` 加選填的 `motors?: [number, number, number, number]`，畫面的槳轉速、四馬達軌跡改用它（目前用總推力平分）。
   V1 的 `core/realFlight.ts` 已有一套四馬達、混控、角度／角速度迴圈、地面效應、槳洗的模型，可以參考（V1 那套為了伺服器重播只用 + − × ÷ 與 `detSin/detCos`；V2 沒有重播驗證，不受這個限制）。
2. **真正的角速度 PID**：角速度誤差 → 力矩 → 慣量（取代一階追蹤），可調 P/I/D 與 rates，讓「調參」也能教。
3. **空氣動力**：地面效應、渦環狀態（垂直快速下降時推力掉）、前飛升力（translational lift）、槳洗、風切。
4. **電池**：電壓隨放電與負載下降 → 最大推力下降，飛久了變「肉」。
5. **選項**：設定裡加「飛行模型：教學（原作）／擬真」，示範與判定門檻沿用；擬真模型的示範要重新跑過 `tests/` 的技巧契約測試，
   過不了的招式在擬真模式下標「需要調整」。

**進度（CREAFLY）**：1–3 與 5 已做成 `physics/quad.ts`（設定「飛行物理：擬真」，`QUAD` 模型），4 是 `physics/battery.ts`（設定「擬真電池」）。
兩者都只在自己飛時套用，示範與判定門檻仍照原作模型；示範桿量在擬真模型下 63 招有 33 招仍會過，個別招式標「需要調整」還沒做。
還沒做：風切、PID／濾波器給學生調、畫面的四顆槳各自依馬達推力轉（`DroneState.quad.motors` 已經有）。

原則：純函式、固定步長、同樣輸入同樣輸出（示範與回放靠這個重現）；每加一項物理都要有對應的單元測試，
並重跑 `V2_ALL_SKILLS=1` 的 e2e 確認 63 招示範仍然通過。
