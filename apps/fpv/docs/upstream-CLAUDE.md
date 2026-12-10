# FPV 動作教練

規格：`docs/spec.md`（唯一依據）。目前階段：Phase 1–4 程式完成，**待 Pocket 實機驗收與新手測試**（見 README「驗收狀態」）。

## 現況
- 輸入：`GamepadInputSource`、校正精靈、profile、更新頻率、`ArmGate`；沒有已校正遙控器時用 `KeyboardSticks`（`app/keyboard-input.ts`，同樣經過 arm gate；遙控器使用中斷線時維持暫停，按鍵才改用鍵盤）。
- 飛控：`fc/command.ts` = rates（Actual／線性、3 組 profile）＋ throttle 曲線 → 角速度目標與推力；`fc/level.ts` 為 Angle／Horizon 自穩（Phase 5 提前做）。飛控模式記在 `ControlFrame.mode`。
- 模擬：`physics/step.ts` 固定 2 ms；`sim/flight-sim.ts` 每步積分機體軸旋轉（`FlightSample.rotation`），可 `held`（空中起始）。
- 技巧契約 `skills/types.ts`（`Skill`／`SkillRun`／`SkillResult`＋選配能力）；`skills/catalog.ts` 是登錄表；`maneuver-skill.ts`、`drill-skill.ts` 為轉接。契約測試 `tests/skill-contract.test.ts` 自動涵蓋每個技巧。
- `training/`：`session.ts`（模擬＋紀錄＋切嘗試，不認得任何技巧）、`training-run.ts`（自由飛行／練習／示範／分段策略）、`attempt-log.ts`、`progress.ts`、`side-rotation.ts`（有左右的技巧：兩向都過才算達標、弱邊、練習自動換向）、`attempt-file.ts`（v2，可讀 v1）。`app/display.ts`：live／replay，所有面板讀同一筆 `Frame.sample`。
- 第二至五級步驟型招式在 `tricks/`（`defs.ts`、`defs-advanced.ts` 資料，`pilot.ts` 示範，`judge.ts` 判定），由 `skills/trick-skill.ts` 轉接；招式定義以 `docs/reference/skills.md`（Tricktionary）為準。範例影片在 `src/config/videos.json`。
- 招式只是資料（`maneuvers/backflip.ts`）；`phases.ts` 階段、`evaluate.ts` 評估、`demo.ts` 以閉迴路腳本產生示範輸入。
- 分析：`analysis/metrics.ts`、`altitude-loss.ts`、`ghosts.ts`，皆為純函式。
- 第一級基本功在 `drills/`（練習定義與評估皆純函式、`demo-pilot.ts` 路徑示範飛行員）；Backflip 在 `maneuvers/`。
- `DummyInputSource`、`ScriptedInputSource` 是假資料，只供版面檢查。
- 下一步：Pocket 實測 → 依結果調門檻與示範參數；新手首堂課測試；再進 Phase 5。
- 通道對應依 `tools/usb-test.html` 的實測報告驗證，不可猜測通道順序。

## 程式規則
- 先讀現有檔案再寫；有疑慮先停下詢問。優先修改，不整檔重寫。
- **依 SOLID、以責任劃分模組，不以行數切分**（2026-12-02）。架構見 `docs/architecture.md`。
  - 單一責任：一個模組只有一個改變的理由；拆檔依責任，不為了湊行數。
  - 開放封閉：新增技巧（等級 1–5）只加技巧模組與資料並登錄到目錄，不改 session、display、面板。
  - 里氏替換：同一介面的實作可互換；所有技巧都通過同一組契約測試。
  - 介面隔離：介面小而專；選配能力（分段、場上標記、左右、錯誤示範）各自是小介面，用不到就不實作。
  - 依賴反轉：上層只依賴抽象；具體實作在組合根（`app/app.ts`）組裝後注入。下層不可依賴上層：`physics`／`fc`／`sim`／`input` ← `skills` ← `training` ← `ui`／`render` ← `app`（組合根）。
- 檔案大小：TypeScript 300 行是警訊（該檢查責任是否混雜），不是切分依據；翻譯表（`src/i18n/*`）與純資料表不受限（保留 TypeScript，漏翻譯才會編譯失敗）。
- Composition over inheritance；explicit over implicit。
- 測行為，不測實作。完成前執行 `npm test` 與 `npm run build`。
- 取捨順序：可測試性 → 可讀性 → 簡單 → 可還原。
- 不可靜默吞掉例外。
- 介面文字一律用 `t('key')`：先加到 `src/i18n/zh-core.ts` 或 `zh-ui.ts`，再補 `en`／`ja`／`uk` 同一個 key（漏翻譯會編譯失敗）。FPV 慣用詞（Acro、Throttle、Yaw、FOV 等）可保留英文。狀態與旗標用英文 id，顯示時才翻譯。
- 不複製 GPL、非商用或無授權專案的程式碼。
