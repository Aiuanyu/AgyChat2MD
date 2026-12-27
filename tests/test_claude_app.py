import importlib.machinery
import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

_loader = importlib.machinery.SourceFileLoader("agy_export", str(Path(__file__).resolve().parents[1] / "agy-export"))
_spec = importlib.util.spec_from_loader("agy_export", _loader)
agy = importlib.util.module_from_spec(_spec)
import sys
sys.modules["agy_export"] = agy
_loader.exec_module(agy)

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)


def chat(name, hhmm):
    return {"name": name, "uuid": name, "org": "o", "updated_at": f"2026-01-01T{hhmm}:00Z"}


class PickChatTest(unittest.TestCase):
    def test_single_recent_chat_is_picked(self):
        found, msg = agy.pick_claude_chat([chat("old", "09:00"), chat("new", "11:59")], now=NOW)
        self.assertEqual((found["name"], msg), ("new", ""))

    def test_two_active_chats_are_not_guessed(self):
        found, msg = agy.pick_claude_chat([chat("a", "11:57"), chat("b", "11:59")], now=NOW)
        self.assertIsNone(found)
        self.assertIn("a", msg)

    def test_stale_newest_is_not_guessed(self):
        self.assertIsNone(agy.pick_claude_chat([chat("a", "09:00")], now=NOW)[0])

    def test_title_selects_and_reports_ambiguity(self):
        rows = [chat("Trip plan", "11:58"), chat("Trip", "11:59")]
        self.assertEqual(agy.pick_claude_chat(rows, "trip", NOW)[0]["name"], "Trip")
        self.assertIsNone(agy.pick_claude_chat(rows, "tri", NOW)[0])
        self.assertIsNone(agy.pick_claude_chat(rows, "nothing", NOW)[0])

    def test_render_keeps_text_only_turns(self):
        title, md, count = agy.render_claude_app_markdown("id1", "", [
            {"role": "user", "ts": "2026-01-01T00:00:00Z", "text": "hello"},
            {"role": "assistant", "ts": "", "text": ""},
        ])
        self.assertEqual((title, count), ("hello", 1))
        self.assertIn("## 👤 User 1\n<sup>20260101 8:00 +08:00</sup> #Claude/Chat\n", md)

    def test_account_segment_and_missing_model(self):
        turns = [{"role": "user", "ts": "", "text": "q"},
                 {"role": "assistant", "ts": "", "text": "# A", "model": "claude-sonnet-5-6"},
                 {"role": "user", "ts": "", "text": "q2"},
                 {"role": "assistant", "ts": "", "text": "b", "model": "<synthetic>"}]
        md = agy.render_chat_markdown("p", "t", "id", turns, "Work", "Code")
        self.assertIn('author: "Claude/Work/Sonnet-5-6/Code"', md)
        self.assertIn("## 🤖 Claude 1 (claude-sonnet-5-6)\n#Claude/Work/Sonnet-5-6/Code\n\n### A", md)
        self.assertIn("## 🤖 Claude 2\n#Claude/Work/Code\n", md)
        self.assertIn("## 👤 User 2\n#Claude/Work/Code\n", md)

    def test_file_name_follows_title_and_keeps_one_file(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def save(title, body, follow=True):
                md = f'---\ntitle: "{title}"\n---\n{body}\n'
                return agy.save_autoexport(root, "claude", "x", title, md, follow_title=follow)
            first = save("Old name", "a")
            self.assertEqual(save("New name", "ab")["renamed_from"], first["file"])
            self.assertEqual(save("new name", "abc")["file"].split("__")[0], "new name")
            self.assertNotIn("renamed_from", save("Other", "abcd", follow=False))
            self.assertEqual(len(list((root / "Claude").iterdir())), 1)

    def test_replies_from_different_models_stay_apart(self):
        md = agy.render_chat_markdown("p", "t", "id", [
            {"role": "assistant", "ts": "", "text": "a", "model": "claude-sonnet-5-6"},
            {"role": "assistant", "ts": "", "text": "b", "model": "claude-opus-5-6"}], "", "Code")
        self.assertIn("#Claude/Sonnet-5-6/Code", md)
        self.assertIn("#Claude/Opus-5-6/Code", md)

    def test_app_export_states_the_model_caveat_once(self):
        _, md, _ = agy.render_claude_app_markdown("id", "t", [
            {"role": "user", "ts": "", "text": "q"},
            {"role": "assistant", "ts": "", "text": "a", "model": "claude-opus-5-6"}])
        self.assertEqual(md.count("若中途曾換模型則無法追溯"), 1)
        other = agy.render_chat_markdown("p", "t", "id", [{"role": "user", "ts": "", "text": "q"}], "", "Code")
        self.assertNotIn("無法追溯", other)

    def test_gemini_turns_get_per_reply_model_signatures(self):
        _, md, count = agy.render_gemini_web_markdown("abc", "", [
            {"secs": 0, "user": "hi", "reply": "yo", "model": "3.1 Pro"},
            {"secs": 0, "user": "again", "reply": "ok", "model": ""}])
        self.assertEqual(count, 4)
        self.assertIn("## 🤖 Gemini 1 (3.1 Pro)", md)
        self.assertIn("#Gemini/3.1-Pro/Chat", md)
        self.assertIn("## 🤖 Gemini 2\n#Gemini/Chat\n", md)
        self.assertIn('title: "hi"', md)


if __name__ == "__main__":
    unittest.main()
