"""老師設定活動物理（activity_physics）— 廣播 / 伺服器記憶 / 遲到者補送 / 老師同步 / 驗證。"""

from fastapi.testclient import TestClient

from tests.conftest import recv_until, teacher_connect

ARENA = {
    "type": "activity_physics",
    "activity": "arena",
    "policy": {"physics": "real", "options": {"altHold": True, "wind": "light"}},
}


def test_設定活動物理廣播到學生並回送老師(client: TestClient, teacher_ticket: str) -> None:
    with teacher_connect(client, teacher_ticket) as t:
        recv_until(t, "student_list")
        with client.websocket_connect("/") as s:
            recv_until(s, "welcome")
            t.send_json({"type": "broadcast", "payload": ARENA})
            # 沒寫的欄位不送（學生端看「有沒有寫」決定鎖不鎖）
            assert recv_until(s, "activity_physics") == ARENA
            assert recv_until(t, "activity_physics") == ARENA


def test_遲到學生與重連老師補送_清掉後不再補送(client: TestClient, teacher_ticket: str) -> None:
    with teacher_connect(client, teacher_ticket) as t:
        recv_until(t, "student_list")
        t.send_json({"type": "broadcast", "payload": ARENA})
        soccer = {
            "type": "activity_physics",
            "activity": "soccer",
            "policy": {"soccerFeel": "beginner"},
        }
        t.send_json({"type": "broadcast", "payload": soccer})
        recv_until(t, "activity_physics")
        recv_until(t, "activity_physics")
        with client.websocket_connect("/") as s:
            recv_until(s, "welcome")
            got = {
                recv_until(s, "activity_physics")["activity"],
                recv_until(s, "activity_physics")["activity"],
            }
            assert got == {"arena", "soccer"}
    with teacher_connect(client, teacher_ticket) as t2:
        recv_until(t2, "student_list")
        assert recv_until(t2, "activity_physics")["activity"] in {"arena", "soccer"}
        # 清掉大亂鬥（policy null）：回送 null，伺服器不再記
        t2.send_json(
            {
                "type": "broadcast",
                "payload": {"type": "activity_physics", "activity": "arena", "policy": None},
            }
        )
        cleared = recv_until(t2, "activity_physics")
        while cleared["activity"] != "arena":
            cleared = recv_until(t2, "activity_physics")
        assert cleared == {"type": "activity_physics", "activity": "arena", "policy": None}
        assert set(client.app.state.roster.activity_physics) == {"soccer"}


def test_欄位不合法整則丟棄(client: TestClient, teacher_ticket: str) -> None:
    with teacher_connect(client, teacher_ticket) as t:
        recv_until(t, "student_list")
        bad = {"type": "activity_physics", "activity": "arena", "policy": {"physics": "turbo"}}
        t.send_json({"type": "broadcast", "payload": bad})
        bad2 = {
            "type": "activity_physics",
            "activity": "arena",
            "policy": {"options": {"wind": "level"}},
        }
        t.send_json({"type": "broadcast", "payload": bad2})
        t.send_json({"type": "broadcast", "payload": ARENA})
        assert recv_until(t, "activity_physics") == ARENA
        assert client.app.state.roster.activity_physics["arena"].policy.physics == "real"
