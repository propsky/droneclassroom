# 架構（SOLID，依責任劃分）

2026-12-02。規則見 `CLAUDE.md`「程式規則」。本文件是目標架構與遷移步驟；`docs/spec.md` 仍是功能規格的唯一依據。

## 1. 分層與依賴方向

下層不知道上層。箭頭是「依賴」。

```
app/             組合根：建立具體物件並注入；每幀流程；本機儲存的轉接。依賴下面所有層
   ↓
ui/ render/      面板與場景：只讀「畫面模型」與下層型別，不含訓練規則，不依賴 app/
   ↓
training/        訓練流程：Session（模擬＋紀錄）、TrainingRun（自由飛行／練習／示範／分段）、
                 AttemptLog、通過規則、紀錄檔格式、畫面模型型別。純邏輯，可測試
   ↓
skills/          技巧：目錄、技巧契約、各級技巧模組、元素（評估片段與示範飛行片段）
   ↓
sim/ physics/ fc/ input/ math/ analysis/   飛行模型、輸入、分析：純函式
```

| 層 | 單一責任 | 改變的理由 |
| --- | --- | --- |
| `physics`／`fc`／`sim` | 機體怎麼飛 | 物理或飛控模型改變 |
| `input` | 遙控器 → `ControlFrame` | 裝置或校正流程改變 |
| `analysis` | 從樣本算出量測值（旋轉、掉高原因） | 量測方法改變 |
| `skills` | 「要飛什麼、怎樣算成功、示範怎麼飛」 | 新增或調整技巧 |
| `training` | 「一次嘗試怎麼開始、結束、記錄、計分」 | 訓練流程改變 |
| `app` | 把以上組起來、每幀推進、存取本機資料 | 組裝方式或儲存方式改變 |
| `ui`／`render` | 怎麼顯示 | 版面或視覺改變 |

## 2. 技巧契約（skills）

所有技巧（第一級練習、Backflip、之後的第 2–5 級）都實作同一個契約。session、紀錄、面板只認這個契約，**新增技巧不必改它們**（開放封閉、依賴反轉）。

```ts
interface Skill {                       // 目錄裡的一項：身分與能力
  id: string; level: 1 | 2 | 3 | 4 | 5; kind: 'path' | 'rotation' | 'mixed';
  modes: readonly TrainingMode[];        // 支援的模式（示範／分段／練習）
  sides: readonly Side[] | null;         // 左右之分；null = 只有一種
  mistakes: readonly MistakeInfo[];      // 錯誤版本（示範用）
  suitability: 'full' | 'partial' | 'physics-dependent';
  configure(ctx: SkillContext): SkillRun;  // ctx：場地、飛控設定、機體、方向、選項
}

interface SkillRun {                    // 設定好的一次飛行
  start: StartSpec;                      // 起始狀態、是否空中固定、放開的油門
  judge(samples): SkillResult;           // 純函式：同樣的樣本 → 同樣的結果
  demo(mistake: string | null): DemoRun; // 示範飛行員飛出的輸入與樣本
}

// 選配能力：用不到就不實作（介面隔離）
interface HasCourse   { marks(): Mark[] }                 // 場上標記
interface HasPhases   { guide: PhaseGuide }               // 階段與左右桿提示
interface HasSegments { segmentStart(phase): StartSpec }   // 分段跟做

interface SkillResult {                 // 所有技巧共用的結果格式
  done: boolean; success: boolean;
  phase: string | null;                  // 目前階段（有階段的技巧）
  checks: Check[];                       // 每一項量測值與目標值
  flags: string[];                       // 錯誤代碼（E01–E20），顯示時才翻譯
  insights: Insight[];                   // 補充說明，例如掉高原因分解
  step: string | null;                   // 現在該做什麼
}
```

契約測試（里氏替換）：對目錄裡**每一個**已製作的技巧、每一個方向，自動檢查「正確示範通過自己的評估、每個錯誤示範不通過、同樣樣本得到同樣結果」。新增技巧時不必另寫這類測試。

## 3. 第 2–5 級怎麼加入：元素組合

技巧由「元素」組成。每個元素同時提供**評估片段**和**示範飛行片段**，技巧只是元素的排列（組合優於繼承）。

| 元素 | 評估什麼 | 示範怎麼飛 | 用在 |
| --- | --- | --- | --- |
| `hold` | 位置、高度或姿態維持一段時間 | 路徑飛行員（Angle） | 懸停、Knife edge |
| `path` | 沿直線、圓弧、迴圈、門 | 路徑飛行員 | 第一級、Orbit、Power loop、Dive、Flare |
| `rotate(axis, angle, dir)` | 繞某軸轉多少、放桿時機、偏軸 | 翻轉飛行員（Acro） | Roll、Flip、Yaw spin |
| `exit` | 出場航向、速度、高度範圍 | — | 每一招的結尾、組合技的銜接 |

| 等級 | 組成方式 | 例子 | 新增時要做的事 |
| --- | --- | --- | --- |
| 1 基本功 | `hold`／`path` | 已完成的 9 個練習 | — |
| 2 基本招式 | 單一 `rotate` ＋ 改出 | Roll = `rotate(roll, 360)`；Frontflip = `rotate(pitch, 360, 前)`；Yaw spin = `rotate(yaw, 360)` | **只加資料檔**（軸、角度、門檻、示範參數）。Backflip 先改寫成 `rotate(pitch, 360, 後)`，其他直接比照 |
| 2 混合 | `path` ＋ `rotate` 同時 | Barrel roll、Dive、Flare | 加資料；必要時加一個「同時」組合器 |
| 3 核心花式 | 2–3 個元素依序 | Split-S = `rotate(roll, 180)` → `rotate(pitch, 180)` 下降半圈 → `exit`（航向反轉）；Immelmann 反過來；Power loop = `path`（迴圈） | 加資料；元素之間的銜接條件寫在資料裡 |
| 4 進階花式 | 多軸同時、以姿態（四元數）為目標 | Matty flip、Rodeo、Inverted yaw spin | 先依參考影片定義動作；新增「姿態目標」元素（用四元數比對，不用各軸累積角） |
| 5 組合 | 多個技巧串接 | Power loop → Roll → Dive | 組合技 = 技巧清單；前一招的 `exit` 必須符合下一招的進入條件；錯誤代碼 E16（串接中斷） |

示範飛行員也組合：翻轉飛行員負責 `rotate`，路徑飛行員負責 `hold`／`path`，組合技依序切換。物理模型做不到的招式（撞牆反彈、輕觸物體）在目錄標為 `physics-dependent`，介面上註明。

## 4. 訓練流程（training）

`Session` 只管：推進模擬、記錄樣本、切出一次嘗試。「這次是什麼模式」交給 `TrainingRun` 策略：

| 策略 | 起始 | 輸入來源 | 何時結束 |
| --- | --- | --- | --- |
| 自由飛行 | 起飛墊 | 使用者 | 落地或墜毀 |
| 練習 | 技巧的 `start`（可能空中固定） | 使用者 | 技巧評估 `done` |
| 示範（含錯誤版） | 技巧的 `start` | 示範的輸入；正確版當對照 | 評估 `done` 後停止模擬 |
| 分段 | `segmentStart(phase)` | 使用者 | 評估 `done` |

`AttemptLog` 只存 `SkillResult`（不再分 `evaluation`／`drillResult`）；通過規則（`Progress`）只讀 `SkillResult.success`。

## 5. 遷移步驟

每一步都不改行為；用現有測試加瀏覽器實測驗收，各自一個 commit。

| 步驟 | 內容 |
| --- | --- |
| M1 ✓ | 清理：刪除舊的連續達標（streak／passStreak）；修正反向依賴（嘗試紀錄的型別移到 `training/`，`record` 不再依賴 `app`；`isTyping` 移到 `ui/dom`；`stickForRate` 移到 `fc`） |
| M2 ✓ | 建立 `skills/` 契約；Backflip 與 9 個練習改成實作契約（轉接，不改行為）；目錄改為技巧登錄表；加入契約測試（2026-12-02 完成） |
| M3 ✓ | `training/`：Session 只留模擬與紀錄；四種 `TrainingRun` 策略；`AttemptLog` 只存 `SkillResult` |
| M4 ✓ | 面板改讀 `SkillResult` 與選配能力，移除所有「招式 vs 練習」分支；`input-controller` 移到 `input/`；操作 DOM 的控制器（training-controls、view-controls、trail-inspect、view-prefs）移到 `ui/`。下層不再依賴 `app/` |
| M5 | `app/`：本機儲存的共用轉接（讀取、驗證、保留損壞資料）；每幀流程拆成推進 → 畫面模型 → 面板 |
| M6（旋轉部分 ✓） | 旋轉型招式改為任意軸（`ManeuverDef.axis`），追蹤、指標、示範飛行員都依軸運作；文字改用共用範本（`trick.*`）。第二級 Roll、Double Roll、Frontflip、Double Backflip、Half Yaw、Yaw Spin 只加資料（`maneuvers/rotation-tricks.ts`）。|
| M6（步驟序列 ✓） | `tricks/`：招式＝步驟資料（`rotate`／`hold`／`level`）＋目標（`TrickGoal`）。`pilot.ts` 依步驟在 Acro 閉迴路飛出示範，`judge.ts` 依目標判定，檢查項標 `group`（execution／exit）。第二級 Half Roll、Barrel Roll、Dive、Reverse Dive、Stall、Flare 與第三級 Split-S、Reverse Split-S、Immelmann、Power Loop、Knife Edge、Tic-Toc 由 `skills/trick-skill.ts` 轉接；Tricktionary（`docs/reference/skills.md`）的第 2–5 級步驟招式在 `tricks/defs-advanced.ts`（旋轉步驟可同時打多軸 `also`，等級為草案）；技巧可指定場地 `venue`（基本功＝草地、大動作＝巨蛋）；Orbit（第 3 級，機頭對樹）與 Trippy Spin／倒刷鍋（第 5 級，機尾對樹）為路徑型，沿用練習（`orbitDrill`）；Reverse Orbit＝Orbit 反方向，已含在 Orbit 的左右兩向，不另列 |
