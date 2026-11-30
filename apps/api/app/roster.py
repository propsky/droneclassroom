"""roster.py — in-memory 學生名冊 / 進度 / 老師扇出（每個房間一份，見 rooms.py）。

行為對齊 apps/server/src/students.ts：
- 學生連上先發 welcome { id: "s<n>" }（id 由 RoomManager 全域遞增配發，
  因為帶 ?room= 的學生要到 register 才知道進哪一房）
- register 同名 = 重連：踢掉舊連線（close code 4000）、繼承進度（同名只在同一房內比對）
- progress / complete_level → 對所有老師扇出 student_update
- 名冊變動（上線 / 註冊 / 斷線）→ 對所有老師扇出完整 student_list
- 學生斷線：已註冊者保留名冊、標記 connected=False（供重連繼承）；
  未註冊者（name 仍為 '?'）直接移除，避免老師後台堆積幽靈列
- 這裡的「老師」= 目前選定本房為作用房的老師連線（RoomManager.select 進出）

所有狀態封裝在本類別（一房一份，掛在 Room.roster），無模組級全域可變狀態。
"""

import contextlib
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from fastapi import WebSocket
from starlette.websockets import WebSocketState

from .protocol import (
    WS_CLOSE_REPLACED,
    ActivityPhysicsPayload,
    LoadLevelPayload,
    LockLevelPayload,
    StudentBrief,
    StudentInfo,
    StudentListMsg,
    StudentUpdateMsg,
    TeacherBroadcastPayload,
)

logger = logging.getLogger("creafly.api.roster")

# ---------- 防作弊判定門檻（標記不阻擋：只在名冊標 suspect，由老師人工判斷）----------

# 宣稱用時下限：任何關卡光起飛都不只 1 秒，低於此值必是偽造的 complete_level
SUSPECT_MIN_TIME_MS = 1000.0
# 宣稱用時 < 伺服器觀察經過時間的一半 → 可疑。取 0.5 而非 1.0 是保守值：
# progress 到實際開始玩之間學生可能發呆 / 看題目，觀察時間天然偏長
SUSPECT_ELAPSED_RATIO = 0.5
# 緩衝：吸收網路延遲與 client / server 計時起點的落差。新 client 會送 level_start
# 對齊觀察起點（誤差只剩網路延遲）；舊 client 觀察起點是 progress（關卡載入），
# 學生看說明 / 聽講解都算進觀察時間 → 緩衝放寬到 15 秒避免整班誤標
SUSPECT_ELAPSED_SLACK_MS = 15000.0

# 心跳過期門檻：超過此秒數沒收到該生任何訊息（含 ping）→ 名冊顯示為「失聯」。
# 只對送過 ping 的 client 生效（舊 client 不送心跳，不能因此誤判掉線）
HEARTBEAT_STALE_SEC = 25.0


@dataclass
class StudentRecord:
    """名冊上的一位學生（in-memory，重啟即清空 — 與 legacy 相同）。

    ws 為 None 表示已斷線（名冊保留，等待同名 register 重連繼承）。
    """

    id: str
    ws: WebSocket | None
    name: str = "?"
    emoji: str = "?"
    level: str | None = None
    time: float | None = None
    # 帳號模式進場的學生（students 表 id）；訪客為 None。ws.py register 時設定
    student_id: int | None = None
    # 防作弊：一旦標記保留到重新 register；levelId → 收到 progress / level_start 的 monotonic 秒
    suspect: bool = False
    suspect_reasons: list[str] = field(default_factory=list)
    level_started_at: dict[str, float] = field(default_factory=dict)
    # enforce / demo_only：register 時快取的允許關卡；None = 不限制（open 模式）
    allowed_level_ids: frozenset[str] | None = None
    # 心跳：最後收到任何訊息的 monotonic 秒；pinged = 這個 client 會送心跳（新版）。
    # 注意：class body 內名稱 `time` 被上面的欄位遮蔽 → 用 lambda 延遲到呼叫時解析模組
    last_seen: float = field(default_factory=lambda: time.monotonic())
    pinged: bool = False

    @property
    def connected(self) -> bool:
        """連線中 = 尚未斷線且 socket 仍在 CONNECTED 狀態。"""
        return self.ws is not None and self.ws.client_state == WebSocketState.CONNECTED

    @property
    def alive(self) -> bool:
        """名冊顯示用：連線中且（會送心跳的 client）近期有回應。

        Wi-Fi 掉線 / iPad 睡眠時 TCP 可能數十秒不斷 → connected 仍 True；
        心跳過期就當失聯顯示，讓老師看得到真實網路狀態。
        """
        if not self.connected:
            return False
        if not self.pinged:
            return True  # 舊 client 不送心跳 → 只能信 socket 狀態
        return (time.monotonic() - self.last_seen) < HEARTBEAT_STALE_SEC


class Roster:
    """學生名冊 + 老師連線集合；所有扇出對 dead socket 的 send 皆 try/except 清理。"""

    def __init__(
        self,
        known_levels: frozenset[str] = frozenset(),
        on_change: Callable[[], None] | None = None,
    ) -> None:
        self._students: list[StudentRecord] = []
        self._teachers: set[WebSocket] = set()
        # 已知關卡 id（來自 /api/levels 快取）：complete_level 帶未知 levelId → suspect
        self._known_levels = known_levels
        # 名冊人數變動時的回呼（RoomManager 用來推房間列表）；None = 不通知
        self._on_change = on_change
        # 老師鎖定關卡選擇（伺服器記住 → 遲到學生連上時補送鎖定狀態與課程關卡）
        self.level_locked = False
        # 老師最後一次廣播的關卡（load_level / race_start）；鎖定中遲到者補載入用
        self.current_level_id: str | None = None
        # 老師設定的活動物理（arena / soccer → 設定）；遲到學生與重連老師補送
        self.activity_physics: dict[str, ActivityPhysicsPayload] = {}

    def set_activity_physics(self, payload: ActivityPhysicsPayload) -> None:
        """記住老師的活動物理；policy 是空的（全部學生自選）就清掉。"""
        policy = payload.policy
        empty = policy is None or (
            policy.physics is None
            and policy.soccerFeel is None
            and (policy.options is None or not policy.options.model_dump(exclude_none=True))
        )
        if empty:
            self.activity_physics.pop(payload.activity, None)
        else:
            self.activity_physics[payload.activity] = payload

    # ---------- 連線生命週期 ----------

    @property
    def students(self) -> tuple[StudentRecord, ...]:
        """名冊快照（含斷線保留的）；RoomManager 算人數 / 找學生用。"""
        return tuple(self._students)

    def find(self, student_id: str) -> StudentRecord | None:
        """依 id 找名冊上的學生（踢人用）。"""
        return next((s for s in self._students if s.id == student_id), None)

    def _notify_change(self) -> None:
        if self._on_change is not None:
            self._on_change()

    async def add_student(self, record: StudentRecord) -> None:
        """學生進房（record 已配發 id 並收過 welcome）：掛上名冊、通知老師。

        補課：老師廣播過關卡（current_level_id 有值）→ 遲到 / 重整 / 斷線重連的
        學生一律補載入該關（舊版只在「鎖定中」才補，沒鎖定時重連的學生會停在
        預設關、跟全班脫節）；鎖定狀態另外補送（影響學生能不能自行換關）。
        """
        self._students.append(record)
        if record.ws is not None:
            if self.level_locked:
                await send_safe(
                    record.ws, LockLevelPayload(type="lock_level", locked=True).model_dump_json()
                )
            for physics in self.activity_physics.values():
                await send_safe(record.ws, physics.wire())
            if self.current_level_id is not None:
                await send_safe(
                    record.ws,
                    LoadLevelPayload(
                        type="load_level", levelId=self.current_level_id
                    ).model_dump_json(),
                )
        await self.broadcast_to_teachers(self._student_list_payload())
        self._notify_change()

    async def remove_student(self, record: StudentRecord) -> None:
        """學生斷線：已註冊者標記離線保留名冊；未註冊者移除；通知老師。

        若 record 已被同名 register 取代（不在名冊上）則不動作。
        """
        if record not in self._students:
            return
        logger.info("[WS] 學生斷線：%s%s", record.name, record.emoji)
        record.ws = None
        if record.name == "?":
            # 從未 register 的連線沒有可繼承的進度，直接移除
            self._students.remove(record)
        await self.broadcast_to_teachers(self._student_list_payload())
        self._notify_change()

    async def detach(self, record: StudentRecord) -> None:
        """把學生整筆移出名冊（換房 / 被踢），連線本身不動；不在名冊上則不動作。"""
        if record not in self._students:
            return
        self._students.remove(record)
        await self.broadcast_to_teachers(self._student_list_payload())
        self._notify_change()

    async def add_teacher(self, ws: WebSocket) -> None:
        """老師連上：先給一份完整名冊；鎖定中再補送鎖定狀態（重整 / 多裝置同步開關）。

        未鎖定不送 —— 老師端開關預設即未鎖定，且維持訊息流與既有 client 相容。
        """
        self._teachers.add(ws)
        await send_safe(ws, self._student_list_payload().model_dump_json())
        if self.level_locked:
            await send_safe(ws, LockLevelPayload(type="lock_level", locked=True).model_dump_json())
        for physics in self.activity_physics.values():
            await send_safe(ws, physics.wire())

    def remove_teacher(self, ws: WebSocket) -> None:
        """老師斷線：移出集合。"""
        self._teachers.discard(ws)

    @property
    def teacher_count(self) -> int:
        """還看著這間房的老師連線數。0 = 沒人能按開始，等待名單要放開。"""
        return len(self._teachers)

    # ---------- 學生協定 ----------

    async def register(self, record: StudentRecord, name: str, emoji: str) -> None:
        """register：同名 = 重連。

        移除舊的同名紀錄（含斷線保留的），舊連線以 close code 4000 踢掉，
        並沿用舊進度（學生重新整理後排行 / 成績不會消失）。
        """
        record.name = name
        record.emoji = emoji
        # 計時起點歸零（新連線重新觀察）；suspect 不歸零 —— 同名重連既然繼承進度，
        # 就一併繼承標記，否則學生重整頁面即可洗白（標記只能由老師人工處置後重啟清除）
        record.level_started_at.clear()
        for other in [s for s in self._students if s is not record and s.name == name]:
            if other.level is not None and record.level is None:
                record.level = other.level
                record.time = other.time
            record.suspect = record.suspect or other.suspect
            for r in other.suspect_reasons:
                if r not in record.suspect_reasons:
                    record.suspect_reasons.append(r)
            self._students.remove(other)
            if other.ws is not None:
                # dead socket 關閉失敗可忽略
                with contextlib.suppress(Exception):
                    await other.ws.close(code=WS_CLOSE_REPLACED, reason="replaced by reconnect")
            logger.info("[WS] %s%s 重連，取代舊連線 %s", record.name, record.emoji, other.id)
        logger.info("[WS] 學生上線：%s%s (%s)", record.name, record.emoji, record.id)
        await self.broadcast_to_teachers(self._student_list_payload())
        self._notify_change()

    async def progress(self, record: StudentRecord, level_id: str) -> None:
        """progress：更新目前關卡 + 記下伺服器觀察的開始時間（防作弊比對用）。"""
        record.level = level_id
        record.level_started_at[level_id] = time.monotonic()
        await self.broadcast_to_teachers(self._student_update_payload(record))

    def level_start(self, record: StudentRecord, level_id: str) -> None:
        """level_start：學生計時真正起算（按開始 / 倒數結束）→ 覆寫觀察計時起點。

        progress 在關卡載入就送、學生看說明的時間會虛增觀察時間；以這一刻為準，
        規則 3（用時 < 觀察時間一半）才是真正的作弊偵測而不是誤報製造機。
        """
        record.level = level_id
        record.level_started_at[level_id] = time.monotonic()

    async def complete_level(
        self, record: StudentRecord, level_id: str, time_ms: float, *, offline: bool = False
    ) -> list[str]:
        """complete_level：記錄關卡 + 用時；先過防作弊判定（標記不阻擋）。

        回傳本次的可疑原因清單（空 = 乾淨）—— 帳號模式入庫時進稽核 payload。
        """
        reasons = self._flag_if_suspect(record, level_id, time_ms, offline=offline)
        record.level = level_id
        record.time = time_ms
        logger.info(
            "[WS] %s%s 完成 %s 用時 %.1fs", record.name, record.emoji, level_id, time_ms / 1000
        )
        await self.broadcast_to_teachers(self._student_update_payload(record))
        return reasons

    def _flag_if_suspect(
        self, record: StudentRecord, level_id: str, time_ms: float, *, offline: bool = False
    ) -> list[str]:
        """防作弊判定：任一條件成立就把該生標成 suspect（保留到重新 register）；回傳原因清單。

        offline = 離線補傳：完成當下不在線，伺服器無從對時 —— 跳過「沒收到 progress」與
        經過時間比對（兩者都靠伺服器觀察計時），稽核 payload 留 offline 痕跡由呼叫端負責；
        與對時無關的規則（未知關卡、< 1 秒）照擋。
        """
        reasons: list[str] = []
        if level_id not in self._known_levels:
            reasons.append(f"未知關卡 {level_id}")
        started = record.level_started_at.get(level_id)
        if not offline:
            if started is None:
                # 正常 client 一定先發 progress 才 complete；直接 complete = 偽造訊息
                reasons.append("沒有先收到 progress")
            else:
                elapsed_ms = (time.monotonic() - started) * 1000
                if time_ms < elapsed_ms * SUSPECT_ELAPSED_RATIO - SUSPECT_ELAPSED_SLACK_MS:
                    reasons.append(f"宣稱用時 {time_ms:.0f}ms 但伺服器觀察 {elapsed_ms:.0f}ms")
        if time_ms < SUSPECT_MIN_TIME_MS:
            reasons.append(f"用時 {time_ms:.0f}ms < {SUSPECT_MIN_TIME_MS:.0f}ms")
        if reasons:
            record.suspect = True
            for r in reasons:
                if r not in record.suspect_reasons:
                    record.suspect_reasons.append(r)
            logger.warning(
                "[防作弊] %s%s 完成 %s 標記可疑：%s",
                record.name,
                record.emoji,
                level_id,
                "；".join(reasons),
            )
        return reasons

    # ---------- 賽局防作弊（games/ 呼叫）----------

    async def flag_suspect(self, record: StudentRecord, reason: str) -> None:
        """賽局位置級違規累積達門檻 → 標 suspect（沿用既有機制：標記不阻擋），即時通知老師。"""
        logger.warning("[防作弊] %s%s 標記可疑：%s", record.name, record.emoji, reason)
        if reason not in record.suspect_reasons:
            record.suspect_reasons.append(reason)
        if record.suspect:
            return
        record.suspect = True
        await self.broadcast_to_teachers(self._student_update_payload(record))

    # ---------- 扇出 ----------

    async def broadcast_to_teachers(self, msg: StudentListMsg | StudentUpdateMsg) -> None:
        """對所有老師扇出；send 失敗（dead socket）就地移除。"""
        await self.send_raw_to_teachers(msg.model_dump_json())

    async def send_raw_to_teachers(self, data: str) -> None:
        """對所有老師扇出已序列化的 JSON 字串（賽局訊息共用）；dead socket 就地移除。"""
        for teacher in list(self._teachers):
            if not await send_safe(teacher, data):
                self._teachers.discard(teacher)

    async def broadcast_to_students(self, payload: TeacherBroadcastPayload) -> None:
        """老師 broadcast（已通過白名單驗證的 payload）→ 全體在線學生。"""
        await self.broadcast_raw_to_students(payload.model_dump_json())

    async def broadcast_raw_to_students(self, data: str) -> None:
        """已序列化的 JSON → 全體在線學生。"""
        for record in list(self._students):
            if record.ws is not None:
                await send_safe(record.ws, data)

    # ---------- payload 組裝 ----------

    def _student_list_payload(self) -> StudentListMsg:
        now = time.monotonic()
        return StudentListMsg(
            students=[
                StudentInfo(
                    id=s.id,
                    name=s.name,
                    emoji=s.emoji,
                    # alive = socket 在線且心跳沒過期（Wi-Fi 掉線 / 裝置睡眠時
                    # TCP 可能數十秒不斷 → 老師要看到真實網路狀態）
                    connected=s.alive,
                    level=s.level,
                    time=s.time,
                    suspect=s.suspect,
                    suspectReasons=list(s.suspect_reasons),
                    lastSeenSec=round(now - s.last_seen, 1) if s.connected else None,
                    studentId=s.student_id,
                )
                for s in self._students
            ]
        )

    def _student_update_payload(self, s: StudentRecord) -> StudentUpdateMsg:
        return StudentUpdateMsg(
            student=StudentBrief(
                id=s.id,
                name=s.name,
                emoji=s.emoji,
                level=s.level,
                time=s.time,
                suspect=s.suspect,
                suspectReasons=list(s.suspect_reasons),
                studentId=s.student_id,
            )
        )


async def send_safe(ws: WebSocket, data: str) -> bool:
    """安全送出：dead socket 的 send 失敗回 False，由呼叫端清理。

    公開給 games/（賽局扇出）共用，行為與名冊扇出一致。
    """
    if ws.client_state != WebSocketState.CONNECTED:
        return False
    try:
        await ws.send_text(data)
    except Exception:  # noqa: BLE001 — 斷線競態下 send 可能拋各種例外，一律視為失敗
        return False
    return True
